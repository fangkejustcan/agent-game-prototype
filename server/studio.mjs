import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { playtestRequest } from './playtest.mjs'
import { Reels, reelBrief } from './reels.mjs'
import { imagePath, mediaVersion, readFrame, visualCue } from '../src/broadcast.mjs'
import {
  changedCode,
  mediaContext,
  openingBrief,
  resolveFrame,
  validDrawing,
  visualSkill,
} from './director.mjs'
import { Codex } from './codex.mjs'
import { validate, ranges, roles } from './project.mjs'
import { defaultPreferences, presenterFor, resolveChoice } from '../src/cast.mjs'
import { mergePreferences, validateModels } from './preferences.mjs'

const toolFor = (text) =>
  /角色|模型|外观|围巾|颜色|大小|场景|天空|黄昏|夜晚/.test(text)
    ? 'look'
    : /移动|速度|跑|二段|双跳/.test(text)
      ? 'move'
      : 'jump'
const tools = ['jump', 'look', 'move']
const wantsChange = (s) =>
  !/不要|不用|先别|暂不|如何|怎么|为什么|能否解释|原理|讲讲|如果|会怎样|只想|看看|面板|工具|调节器|调试器|解释|说明|介绍|分析/.test(
    s,
  ) &&
  /转交|发给|让工程|帮我|请把|改成|换成|调到|设为|设置|提高|降低|变成|变大|变小|调高|调低|调快|调慢|加上|增加|添加|减少|加一|开启|打开|关闭|启用|禁用|实现|支持|加入|更高|高一|更快|快一|慢一|低一|大一|小一|改为|调为|切到|切换|做一个|做个|我想要|我希望|跳高点|跳低点|变快|变慢|跳到.{0,4}格/.test(
    s,
  )
const titles = {
  height: '跳跃高度',
  airtime: '滞空时间',
  speed: '移动速度',
  size: '角色大小',
  scarf: '围巾颜色',
  doubleJump: '二段跳',
  sky: '天空',
}
const values = { day: '白昼', sunset: '黄昏', night: '夜晚', true: '开启', false: '关闭' }
function describe(patch) {
  return Object.entries(patch)
    .map(
      ([k, v]) =>
        titles[k] +
        ' ' +
        (values[v] ?? v) +
        ({ height: ' 格', airtime: ' 秒', speed: ' px/s', size: '×' }[k] || ''),
    )
    .join('、')
}

export function parseLocal(s, p) {
  const result = {}
  const number = (key, re, by, negative) => {
    const n = s.match(re)?.[1]
    const [min, max] = ranges[key]
    result[key] = n ? Number(n) : Math.min(max, Math.max(min, +(p[key] + (negative ? -by : by)).toFixed(2)))
  }
  if (/二段跳|双跳|两段跳/.test(s)) result.doubleJump = !/关闭|禁用|取消|去掉|移除/.test(s)
  if (
    /跳跃高度|跳高|跳得|跳的|跳跃.{0,6}[高低格]|跳.{0,6}[高低格]|[高低].{0,4}跳/.test(
      s.replace(/二段跳|双跳/g, ''),
    )
  )
    number('height', /跳[^0-9]*([0-9.]+)/, 0.5, /低|降|减/.test(s))
  if (/滞空|空中时间/.test(s)) number('airtime', /(?:滞空|空中时间)[^0-9]*([0-9.]+)/, 0.1, /短|降|减/.test(s))
  if (/移速|移动|跑|走路|速度/.test(s))
    number('speed', /(?:移速|移动|跑|速度)[^0-9]*([0-9.]+)/, 20, /慢|降|减/.test(s))
  if (/(模型|主角|角色|小猫).{0,8}(大|小|缩放|倍)/.test(s))
    number('size', /([\d.]+)\s*(?:倍|×)/, 0.2, /小|缩|减/.test(s))
  if (/黄昏|夕阳|傍晚|日落/.test(s)) result.sky = 'sunset'
  else if (/晚上|夜晚|黑夜|夜景|夜空|夜间/.test(s)) result.sky = 'night'
  else if (/晴天|白天|白昼|日间/.test(s)) result.sky = 'day'
  if (/围巾/.test(s))
    for (const [name, color] of Object.entries({
      蓝: '#4285ff',
      绿: '#a3e635',
      红: '#ff4935',
      黄: '#ffcb22',
      紫: '#b276ff',
      粉: '#ff73bb',
    })) {
      if (s.includes(name)) result.scarf = color
    }
  return result
}

export class Studio {
  constructor(project, publish, reference, store) {
    this.store = store
    this.preferences = store?.value || defaultPreferences()
    this.reference = reference
    this.reels = new Reels()
    this.sentFeedback = new Set()
    this.captureQueue = Promise.resolve()
    this.captureEpoch = 0
    this.renders = new Map()
    this.pendingReels = []
    this.project = project
    this.publish = publish
    this.connected = false
    this.panel = 'jump'
    this.custom = null
    this.messages = []
    this.logs = []
    this.started = Date.now()
    this.serial = Promise.resolve()
    this.queued = {}
    this.busy = {}
    this.responded = {}
    this.streams = new Map()
    this.evidence = new Map()
    this.lastDiff = new Map()
    this.lastPlan = ''
    this.lastProgress = ''
    this.lastSpoken = ''
    this.drawing = null
  }

  // An explicit local service upgrade can carry over published output.
  // Never resume pending work, replay commands, or infer a connected thread.
  restoreBroadcast(snapshot) {
    if (
      !snapshot?.project?.id ||
      snapshot.project.id !== this.project.info.id ||
      snapshot.history?.[0]?.sha !== this.project.history[0].sha
    )
      throw Error('直播记录和当前项目版本不一致')
    this.messages = snapshot.messages.filter((m) => !m.streaming).slice(-100)
    this.logs = snapshot.logs.slice(0, 100)
    this.reels.restore(snapshot.reels, snapshot.shots)
    this.started = snapshot.started
    this.lastProgress = this.messages.filter((m) => m.role === 'engineer' && !m.patch).at(-1)?.text || ''
    this.say('system', '已恢复直播记录，重新创建的 Codex 线程将从当前工程继续。')
  }

  init() {
    const { history, trees } = this.project
    for (const v of history.slice(0, 10).reverse()) this.log('engineer', v.title, v.time, v.sha)
    if (!this.project.tuning) {
      this.say(
        'engineer',
        '已打开「' +
          this.project.info.name +
          '」' +
          (this.project.preview ? '，可以直接预览。' : '，工程工作树已就绪。'),
      )
      this.say(
        'host',
        this.project.preview
          ? '连接 Codex 后可以问我项目结构，或让我把修改需求转交给工程。'
          : '连接 Codex 后，描述你想做的游戏并选择「转交工程」。根目录出现 index.html 后就能在这里预览。',
      )
      return
    }
    const isSeed = history[0].title === '优化跳跃手感' && !trees[0].dirty
    this.say(
      'engineer',
      isSeed ? '角色跳跃逻辑已更新，支持独立调整跳跃高度和滞空时间。' : '当前工程 · ' + history[0].title,
      { time: this.started - 48000, patch: history[0].sha },
    )
    this.say(
      'host',
      isSeed
        ? '小猫现在能跳了。打开跳跃调节器，拖动曲线就能试跳。'
        : '已载入最近的开发进度。可以直接调参，也可以问我代码细节，或让我转交修改需求。',
      { time: this.started - 31000, ...(isSeed && { panel: 'jump' }) },
    )
  }

  state() {
    return {
      ...this.project.state(),
      preferences: this.preferences,
      defaults: this.client?.defaults,
      playableBuild: this.playableBuild,
      connected: this.connected,
      keyMode: !!this.client?.keyMode,
      reels: this.reels.list(),
      visualHost: {
        skill: visualSkill,
        phase: this.connected ? this.drawing?.kind || 'idle' : 'offline',
      },
      responded: this.responded,
      started: this.started,
      panel: this.panel,
      custom: this.custom,
      messages: this.messages,
      logs: this.logs,
      busy: this.busy,
      queued: this.queued,
    }
  }
  emit() {
    this.publish(this.state())
  }
  log(role, text, time = Date.now(), sha) {
    this.logs = [{ id: randomUUID(), time, role, text, sha }, ...this.logs].slice(0, 100)
  }
  say(role, text, props = {}) {
    const msg = {
      id: randomUUID(),
      role,
      text,
      time: Date.now(),
      ...(role === 'host' && { presenter: this.preferences.presenter }),
      ...props,
    }
    this.messages = [...this.messages, msg].slice(-100)
    return msg
  }

  lock(work) {
    const next = this.serial.then(work)
    this.serial = next.catch(() => {})
    return next
  }

  failure(e) {
    const msg = e.message?.slice(0, 450) || '操作失败'
    this.say('system', msg)
    this.log('system', msg)
    this.emit()
  }

  async models(refresh = false) {
    if (this.catalogRequest) return this.catalogRequest
    if (!refresh && this.catalog && Date.now() - this.catalogAt < 300000) return this.catalog
    const request = this.connected ? this.client.models() : Codex.inspectModels(this.project.dirs.engineer)
    this.catalogRequest = request
    try {
      const result = await request
      if (this.catalogRequest === request) {
        this.catalog = result
        this.catalogAt = Date.now()
      }
      return result
    } finally {
      if (this.catalogRequest === request) this.catalogRequest = null
    }
  }

  async configure(patch) {
    const next = mergePreferences(this.preferences, patch)
    if (roles.some((role) => patch[role]?.model || patch[role]?.effort))
      validateModels(patch, await this.models(), this.client?.defaults)
    await this.store?.save(next)
    this.preferences = next
  }

  async connect(Client = Codex, credentials) {
    if (this.client) throw Error('Codex 正在连接或已连接')
    const client = new Client((e) => {
      if (this.client === client) this.handle(e).catch((err) => this.failure(err))
    })
    this.client = client
    this.catalogRequest = null
    try {
      await client.connect(this.project.dirs, !!this.project.tuning, credentials)
      const hasChoice = roles.some((role) => this.preferences[role].model || this.preferences[role].effort)
      if (client.models && (credentials || !this.catalog || Date.now() - this.catalogAt > 300000)) {
        try {
          this.catalog = await client.models()
          this.catalogAt = Date.now()
        } catch (error) {
          if (hasChoice) throw error
          this.catalog = null
        }
      }
      if (this.client !== client) throw Error('Codex 连接已中断')
      if (hasChoice) validateModels(this.preferences, this.catalog, client.defaults)
      this.connected = true
      this.responded = {}
      this.lastSpoken = ''
      this.log('system', '解说已加载 ' + visualSkill + ' · 自动开播')
      this.say('system', '双 Codex 已连接 · 解说正在选择开场画面')
      // Start exactly once per new host thread, independently of viewers and engineering activity.
      const { preview, artPages = [], assets = [] } = this.project
      if (preview) this.capture('paint', ['index.html'])
      // Include pre-existing, standalone art even if the game starts on a menu.
      if (assets.length) this.capture('catalog', assets.slice(0, 12))
      if (artPages.length) this.capture('preview', [artPages[0]])
      this.submit('host', openingBrief(this.project, this.lastProgress, this.lastPlan), 'opening').catch(
        (e) => {
          if (this.client === client) this.failure(e)
        },
      )
    } catch (e) {
      if (this.client === client) {
        if (this.connected) this.disconnect('开场导播启动失败，请重新连接 Codex')
        else {
          this.client = null
          this.catalog = null
          client.close()
        }
      }
      throw e
    }
  }

  disconnect(message = '已切换至本地演示') {
    clearTimeout(this.narrateTimer)
    this.narrateTimer = null
    this.cancelCaptures()
    this.catalog = null
    this.catalogRequest = null
    this.client?.close()
    this.client = null
    this.connected = false
    this.busy = {}
    this.responded = {}
    this.removePartial()
    this.hostStream = ''
    this.streamTask = null
    this.awaitingRelay = null
    this.evidence.clear()
    this.drawing = null
    this.say('system', message)
    this.log('system', message)
    this.emit()
  }

  async submit(role, text, kind = 'progress', reel, feedbackImages) {
    if (!this.connected) throw Error('Codex 未连接')
    const client = this.client
    const options = resolveChoice(
      this.preferences[role],
      role,
      this.catalog,
      client.defaults?.[role],
      kind === 'feedback',
    )
    const activeModel = client.turns?.[role] && client.running?.[role]?.model
    const vision = this.catalog?.models.find((m) => m.id === (activeModel || options.model))?.images !== false
    let task
    if (role === 'host') {
      const media = mediaContext(this.project, text, kind)
      if (
        !reel &&
        kind === 'audience' &&
        !/切回|回到实机|直接试玩|看游戏/.test(text.split('最近的工程变更')[0])
      ) {
        const topic = text.split('用户原话：').pop().split('当前设置')[0]
        const recent = Array.from(this.reels.items.values()).reverse()
        const process = /绘制|画了|画的|画图|绘图|画布|特写|生成|过程|回放|局部|canvas/i.test(topic)
        if (
          process ||
          (!media.asset && /看看|想看|展示|转播|镜头|角色|人物|造型|外观|素材|资产/.test(topic))
        ) {
          reel =
            recent.find((r) => r.info.labels.some((label) => topic.includes(label))) ||
            recent.find((r) => r.info.kind === 'paint' && r.info.version === media.version) ||
            recent[0]
        }
      }
      const presenter = presenterFor(this.preferences.presenter)
      task = this.drawing = {
        presenter: presenter.id,
        kind,
        started: Date.now(),
        ok: false,
        topic: text.slice(0, 2400),
        ...media,
        reel,
      }
      text = [
        visualCue,
        '本轮解说员是' + presenter.name + '。' + presenter.direction,
        '原图、实机和过程优先。仅在需要图解或透明标注时使用上述画风。不要自我介绍。',
        reel ? reelBrief(reel.info) : media.directions,
        text,
      ].join('\n')
    }
    this.busy[role] = true
    this.emit()
    try {
      let image
      if (!vision) {
        if (task || feedbackImages?.length)
          text += '\n当前模型仅接收文字。参考截图只展示给观众，不推测图中细节。'
        feedbackImages = undefined
      } else if (task?.reel) {
        image = task.reel.guide
        if (!image) text += '\n本次没有参考图，只按已知事实讲解。'
      } else if (task?.source && this.reference) {
        image = await this.reference(this.project, task).catch(() => null)
        if (this.drawing !== task || this.client !== client) return
        task.hasReference = !!image
        text += image
          ? '\n下图是 ' +
            (task.asset || '游戏入口初始画面') +
            ' 在 960×540 下的参考。优先用透明圈注指出本轮重点，实机操作后画面可能变化。'
          : '\n本轮无参考截图。无法确认位置时只切镜头，不要猜测。'
      }
      await client.input(role, text, image, feedbackImages, options)
      if (this.client !== client && kind === 'feedback') throw Error('连接已中断，无法确认试玩反馈是否送达')
    } catch (e) {
      if (this.client !== client) {
        if (kind === 'feedback') throw e
        return
      }
      this.busy[role] = !!client.turns[role]
      if (role === 'host' && !this.busy.host) this.drawing = null
      this.emit()
      throw e
    }
  }

  removePartial(role) {
    for (const [id, m] of this.streams) {
      if (role && m.role !== role) continue
      this.streams.delete(id)
      this.messages = this.messages.filter((v) => v !== m)
    }
  }

  cancelCaptures() {
    this.captureEpoch++
    this.renders.clear()
    this.pendingReels = []
  }

  capture(kind, files, generated) {
    if (!this.connected || !this.reference?.images) return
    const project = this.project,
      epoch = this.captureEpoch
    let version = mediaVersion(project)
    const entry = kind === 'preview' ? files[0] : kind === 'paint' ? 'index.html' : null
    const current = () =>
      epoch === this.captureEpoch && this.connected && !this.inactive && this.project === project
    // Coalesce only pending runs of the same page. Saved files retain their own bytes.
    const token = Symbol()
    if (entry) this.renders.set(entry, token)
    // Start reading before queueing. Later file saves must not replace these bytes.
    const bytes = ['save', 'catalog', 'view'].includes(kind)
      ? Promise.all(
          files.map(async (file) => {
            const data = await project.readFile('engineer', file).catch(() => null)
            if (!data) return null
            const ext = file.split('.').pop().toLowerCase()
            const format = { jpg: 'jpeg', svg: 'svg+xml' }[ext] || ext
            return { label: file, url: 'data:image/' + format + ';base64,' + data.toString('base64') }
          }),
        )
      : null
    const work = async () => {
      if (!current()) return
      let shots
      if (entry) {
        // A commit can land while the reference iframe is loading.
        for (let pass = 0; pass < 2; pass++) {
          if (!current() || this.renders.get(entry) !== token) return
          version = mediaVersion(project)
          shots = await this.reference.paint(project, version, entry)
          if (version === mediaVersion(project)) break
        }
        if (version !== mediaVersion(project)) return
        if (entry !== 'index.html' && shots?.length > 1) kind = 'paint'
      } else {
        const images = generated
          ? [{ label: '工程图像生成结果', url: generated }]
          : (await bytes).filter(Boolean)
        if (!images.length) return
        const saved = await this.reference.images(images.map((f) => f.url))
        shots = images.map((f, i) => ({ label: f.label, image: saved[i] }))
      }
      if (!current()) return
      const item = this.reels.add(kind, files, version, shots)
      if (!item) return
      this.log('host', item.info.title + ' · ' + item.frames.length + ' 帧')
      // Viewers see the original frames before the host's contact sheet is ready.
      this.emit()
      if (!item.guide) {
        const guide = await this.reference
          .images(
            item.frames.map((f) => f.image),
            true,
          )
          .catch(() => null)
        if (!current()) return
        this.reels.setGuide(item, guide)
      }
      this.pendingReels.push(item.info.id)
      this.flushNarration()
    }
    this.captureQueue = this.captureQueue
      .then(work)
      .catch(() => {
        if (current()) {
          this.log('system', '本次未能截取绘制过程，保留原画面。')
          this.emit()
        }
      })
      .finally(() => {
        if (entry && this.renders.get(entry) === token) this.renders.delete(entry)
      })
    return this.captureQueue
  }

  mediaChanged(previous, files) {
    if (!this.connected) return
    const { preview, assets = [], artPages = [] } = this.project
    const changes = Array.isArray(files) ? files : [files]
    const pictures = [
      ...new Set([
        ...changes.filter((f) => imagePath(f) && assets.includes(f)),
        ...assets.filter((f) => !previous.assets?.includes(f)),
      ]),
    ]
    for (let i = 0; i < pictures.length; i += 12) this.capture('save', pictures.slice(i, i + 12))
    const code = changes.filter(
      (f) =>
        /\.(?:html|m?js|jsx|tsx?|css|json|glsl|frag|vert|gd|cs|lua|py|shader|glb|mp3|ogg|wav)$/i.test(f) &&
        !f.endsWith('.min.js'),
    )
    const pages = artPages.filter((f) => changes.includes(f) || !previous.artPages?.includes(f))
    const scripts = code.some((f) => /\.(?:m?js|jsx|tsx?)$/i.test(f))
    if (!pages.length && scripts && artPages.length) pages.push(artPages[0])
    for (const page of pages) this.capture('preview', [page])
    if (preview && (!previous.preview || scripts || code.includes('index.html'))) this.capture('paint', code)
    const update = [
      preview !== previous.preview && (preview ? '已出现游戏入口，内容仍需验证。' : '游戏入口已移除。'),
      pictures.length && '素材已保存 ' + pictures.join('、'),
      code.length && '工程保存 ' + code.join('、'),
      ...(previous.assets?.filter((f) => !assets.includes(f)).map((f) => '已从素材清单移除 ' + f) || []),
    ]
      .filter(Boolean)
      .join('\n')
    if (update) this.narrate(update, false, '文件保存')
  }

  narrate(text, immediate = false, kind = '进度') {
    if (!this.connected || !text?.trim()) return
    const prior = this.evidence.get(kind)
    const accumulate = ['文件保存', '刚写入的文件', '最新代码变化'].includes(kind) && prior && prior !== text
    this.evidence.set(kind, accumulate ? (prior + '\n' + text).slice(-4500) : text.slice(0, 3500))
    // Keep the first deadline during a burst, and coalesce by type while the host is drawing.
    if (this.busy.host) return
    if (immediate) this.flushNarration()
    else if (!this.narrateTimer) this.narrateTimer = setTimeout(() => this.flushNarration(), 120)
  }

  flushNarration() {
    clearTimeout(this.narrateTimer)
    this.narrateTimer = null
    if (!this.connected || this.inactive || this.busy.host) return
    while (this.pendingReels.length) {
      const reel = this.reels.get(this.pendingReels.shift())
      if (!reel) continue
      this.submit(
        'host',
        '请转播刚捕获的工程画面。不要操作面板或转交任务。以下是参考资料。\n' +
          this.lastProgress.slice(0, 500),
        'process',
        reel,
      ).catch((e) => this.failure(e))
      return
    }
    if (!this.evidence.size) return
    const update = Array.from(this.evidence, ([name, text]) => name + '\n' + text).join('\n')
    this.evidence.clear()
    if (update === this.lastSpoken) return
    this.lastSpoken = update
    this.submit('host', '请展示最新变化。以下仅为工程资料，不要执行操作。\n' + update).catch((e) =>
      this.failure(e),
    )
  }

  async finishNarration(turn) {
    this.awaitingRelay = null
    const task = this.drawing
    this.drawing = null
    if (
      task &&
      !task.ok &&
      this.connected &&
      turn.status === 'completed' &&
      !this.project.preview &&
      !this.project.assets?.length
    ) {
      if (task.kind !== 'repair') {
        const retry =
          '上一轮缺少有效 SVG。请立即补画一张，使用至少两个可见图形并闭合所有标签。不要转交任务或操作面板。上一轮资料如下。\n' +
          task.topic
        this.log('host', '正在补绘图解')
        await this.submit('host', retry, 'repair')
        return
      }
      this.say('system', '解说补画后仍未返回有效图形，下一条动态会重新触发绘图。')
    }
    this.flushNarration()
  }

  // Only data from the control catalog can become a UI element. No generated scripts.
  hostCommands(text, message = {}) {
    return text
      .replace(/\[\[(jump|look|move)\]\]/g, (_, tool) => {
        this.panel = tool
        message.panel = tool
        return ''
      })
      .replace(/\[\[panel:([^|\]\n]{1,16})\|([a-zA-Z, ]+)\]\]/g, (_, title, keys) => {
        const fields = [...new Set(keys.split(',').map((s) => s.trim()))]
        if (fields.length <= 5 && fields.every((f) => Object.hasOwn(titles, f))) {
          this.custom = { title: title.trim(), fields }
          this.panel = 'custom'
          message.panel = 'custom'
        }
        return ''
      })
      .replace(/\[\[relay:([\w-]+)\]\]/g, (_, id) => {
        const original = this.awaitingRelay
        if (original && original.id === id) {
          this.awaitingRelay = null
          original.relay = true
          this.log('host', '解说已转交 · ' + original.text)
          this.taskTitle = original.text.slice(0, 48)
          this.submit('engineer', '由解说转交，用户最新需求优先：\n' + original.text).catch((e) =>
            this.failure(e),
          )
        }
        return ''
      })
      .trim()
  }

  async handle(e) {
    const { role, type } = e
    if (type === 'lost') {
      this.disconnect(e.message + '，已切换至本地演示')
      return
    }
    if (role === 'engineer' && (type === 'viewed' || type === 'generated')) {
      const dir = this.project.dirs?.engineer
      const file =
        dir &&
        typeof e.file === 'string' &&
        path.relative(dir, path.resolve(dir, e.file)).split(path.sep).join('/')
      // Never publish images from a viewer's desktop, tools directory or another project.
      if (type === 'viewed') {
        if (imagePath(file) && this.project.assets?.includes(file)) this.capture('view', [file])
        return
      }
      if (e.image) this.capture('generated', [], e.image)
      else if (imagePath(file)) this.changed?.(file)
      const status =
        e.status === 'failed'
          ? '图像生成未完成'
          : e.status === 'started'
            ? '工程正在生成图像，等待结果'
            : '工程生成了图像'
      this.log(role, status)
      if (e.image) this.evidence.delete('图片生成')
      else this.narrate(status, false, '图片生成')
      this.emit()
      return
    }
    if (role === 'engineer' && type === 'begin') {
      this.lastDiff.clear()
      this.lastPlan = ''
      this.lastSpoken = ''
      return
    }
    if (role === 'engineer' && type === 'plan' && e.text && this.lastPlan !== e.text) {
      this.lastPlan = e.text
      this.log(role, '公开计划 · ' + e.text.slice(0, 280))
      this.narrate(e.text, true, '公开计划')
      this.emit()
      return
    }
    if (type === 'message' || type === 'delta') {
      this.responded[role] = true
      let m = this.streams.get(e.id)
      if (!m) {
        this.removePartial(role)
        if (role === 'host') {
          this.hostStream = ''
          // A viewer can steer while the previous frame is still streaming.
          // Credit the completed drawing only to the request that began it.
          this.streamTask = this.drawing
        }
        m = this.say(role, '', {
          streaming: true,
          ...(role === 'host' && {
            presenter: this.streamTask?.presenter || this.preferences.presenter,
            camera: this.streamTask?.kind,
            requested: this.streamTask?.started,
          }),
        })
        this.streams.set(e.id, m)
      }
      if (type === 'delta') {
        if (role === 'host') {
          const raw = (this.hostStream || '') + e.text
          this.hostStream = raw
          const { frame: candidate, caption } = readFrame(raw, true)
          const frame = candidate && resolveFrame(this.project, candidate, this.streamTask)
          // Never broadcast each token of an unfinished path as a full state update.
          if (
            m.text === caption &&
            m.frame?.source === frame?.source &&
            m.frame?.asset === frame?.asset &&
            m.frame?.title === frame?.title &&
            m.frame?.svg === frame?.svg
          )
            return
          m.text = caption
          m.frame = frame
        } else m.text += e.text
      } else {
        m.streaming = false
        if (role === 'host') {
          this.hostStream = ''
          const { frame: candidate, caption } = readFrame(e.text)
          const task = this.streamTask
          const frame = resolveFrame(this.project, candidate, task)
          const valid = !!frame && (frame.source || validDrawing(frame.svg))
          this.streamTask = null
          if (task && valid) task.ok = true
          m.frame = valid ? frame : null
          m.text =
            task !== this.drawing || ['repair', 'opening', 'process', 'feedback'].includes(task?.kind)
              ? caption.replace(/\[\[[^\]]*\]\]/g, '').trim()
              : this.hostCommands(caption, m)
          if (!m.text && !m.frame && !m.panel) this.messages = this.messages.filter((v) => v !== m)
        } else m.text = e.text.trim()
        this.streams.delete(e.id)
        if (!m.text && role === 'engineer') m.text = '工程进度已更新。'
        if (role === 'engineer') {
          this.lastProgress = m.text
          this.log(role, m.text.slice(0, 240))
          this.narrate(m.text)
        }
      }
      this.emit()
    }
    if (type === 'edit' && role === 'engineer') {
      const names = e.files.map((s) => path.basename(s)).join('、')
      this.log(role, (e.status === 'failed' ? '编辑未完成 ' : '编辑了 ') + names)
      if (!e.status || e.status === 'completed') {
        // Editor events also reach nested files on non-recursive file watchers.
        for (const file of e.files) {
          const dir = this.project.dirs?.engineer
          if (dir && this.changed) this.changed(path.relative(dir, path.resolve(dir, file)))
        }
        const details = (e.changes || [])
          .filter((c) => !c.path.endsWith('.min.js'))
          .slice(-4)
          .map(
            (c) =>
              path.basename(c.path) +
              '\n' +
              (c.diff || '')
                .split('\n')
                .filter((l) => l.length < 600)
                .join('\n')
                .slice(0, 1050),
          )
          .join('\n')
        this.narrate(details || names, false, '刚写入的文件')
      }
      this.emit()
    }
    if (type === 'diff' && role === 'engineer') {
      this.narrate(changedCode(e.text, this.lastDiff), false, '最新代码变化')
    }
    if (type === 'done') {
      this.removePartial(role)
      if (!this.client?.turns[role]) this.busy[role] = false
      // An opened CLI thread has not yet proven that the provider accepts the key.
      // Do not replay captured footage against a rejected credential or stop active edits.
      if (role === 'host' && e.authRejected && !this.busy.engineer && !this.busy.host) {
        this.disconnect(
          '登录已失效或 API Key 无权访问此模型。请点「连接 Codex」重新登录，或检查密钥、服务地址和模型。',
        )
        return
      }
      if (role === 'host' && !this.busy.host) {
        this.hostStream = ''
        this.streamTask = null
        await this.finishNarration(e.turn)
      }
      if (e.turn.status === 'failed') this.failure(Error(e.turn.error?.message || 'Codex 任务失败'))
      else if (e.turn.status === 'interrupted') this.say('system', '已停止本轮任务')
      if (role === 'engineer')
        await this.lock(async () => {
          if (this.busy.engineer) return
          const p = this.project
          let changed = false
          if (e.turn.status === 'completed') {
            changed = await p.commit('engineer', this.taskTitle || '更新游戏工程')
            if (changed) {
              await p.scan()
              if (!p.trees[1].dirty && !p.trees[1].ahead) await p.merge('host')
            }
          }
          await p.scan()
          if (changed) {
            this.log('engineer', p.history[0].title, Date.now(), p.history[0].sha)
            this.say('engineer', p.preview ? '已保存可试玩版本。' : '已保存当前进度。', {
              patch: p.history[0].sha,
            })
            this.narrate(
              '已保存 ' +
                p.history[0].title +
                '\n' +
                this.lastPlan +
                '\n' +
                (this.lastDiff.size ? '' : p.diff.slice(0, 1800)),
              true,
              '版本已提交',
            )
          }
          this.emit()
          if (Object.keys(this.queued).length) await this.applyQueued()
          if (changed && p.preview) this.playableBuild = p.history[0].sha
        })
      this.emit()
    }
  }

  async applyQueued() {
    if (!Object.keys(this.queued).length) return
    const patch = this.queued
    const text = describe(patch)
    const changed = await this.project.tune(patch, '调整' + text)
    this.queued = {}
    await this.project.scan()
    const sha = this.project.history[0].sha
    if (changed) {
      this.log('host', '用户调参 · ' + text, Date.now(), sha)
      this.narrate(text, true, '用户已应用的参数')
    }
    this.say(
      'host',
      changed ? '已应用到工程，两个工作树已同步。' + text + '。' : '当前工程已经是这组参数。',
      changed ? { patch: sha } : {},
    )
    this.emit()
  }

  async tune(changes) {
    if (!this.project.tuning) throw Error('当前项目未接入调参功能')
    Object.assign(this.queued, validate(changes))
    if (this.busy.engineer) {
      this.say('host', '已优先记录这组参数，工程保存后会按你的设置合入。')
      this.emit()
      if (this.connected)
        await this.submit(
          'engineer',
          '用户优先设置：' + describe(changes) + '。结束时系统会自动应用，请保留这些设置。',
        )
      return
    }
    await this.applyQueued()
  }

  async playtest(body) {
    if (!this.connected) throw Error('请先连接 Codex，反馈仍保存在本机')
    const { prompt, summary, images, lines, ids } = playtestRequest(this.project, body)
    if (ids.every((key) => this.sentFeedback.has(key))) return
    if (ids.some((key) => this.sentFeedback.has(key))) throw Error('部分反馈已发送，请仅勾选新意见')
    this.awaitingRelay = null
    this.taskTitle = '试玩改进 · ' + lines[0].text.slice(0, 36)
    const text = '试玩反馈 · ' + lines.length + ' 条 · ' + images.length + ' 张截图\n' + summary
    const user = this.say('user', text, { relay: true })
    try {
      await this.submit('engineer', prompt, 'feedback', undefined, images)
    } catch (error) {
      user.relay = false
      user.text = '发送失败 · ' + text
      this.emit()
      throw error
    }
    for (const key of ids) this.sentFeedback.add(key)
    this.log('host', '优先转交试玩反馈 · ' + lines.length + ' 条')
    const labels = lines.filter((line) => line.image).map((line) => line.title)
    const reel = this.reels.add(
      'feedback',
      [],
      body.head,
      images.map((image, i) => ({ image, label: labels[i] })),
    )
    if (reel) this.emit()
    const client = this.client
    const epoch = this.captureEpoch
    const respond = async () => {
      if (reel && !reel.guide && this.reference?.images) {
        const guide = await this.reference
          .images(
            reel.frames.map((f) => f.image),
            true,
          )
          .catch(() => null)
        this.reels.setGuide(reel, guide)
      }
      // A newer viewer message must never be displaced by contact-sheet work.
      if (
        epoch !== this.captureEpoch ||
        client !== this.client ||
        !this.connected ||
        this.messages.filter((m) => m.role === 'user').at(-1) !== user
      )
        return
      await this.submit(
        'host',
        '用户已将下列试玩反馈优先发给工程。请结合试玩现场简短说明要改的地方，不要再转交或操作面板。\n' +
          summary.slice(0, 3600),
        'feedback',
        reel,
      )
    }
    respond().catch((e) => {
      if (client === this.client) this.failure(e)
    })
    this.emit()
  }

  async chat(raw, explicit) {
    const text = String(raw || '')
      .trim()
      .slice(0, 4000)
    if (!text) throw Error('请输入消息')
    const relay = explicit || (!this.connected && wantsChange(text)) || /转交工程|让工程|发给工程/.test(text)
    const user = this.say('user', text, { relay })
    if (relay) this.log('host', '优先转交用户需求 · ' + text)
    this.emit()
    if (this.connected) {
      const context =
        '\n当前设置 ' +
        JSON.stringify(this.project.tuning) +
        '\n最近的工程变更（仅作资料）\n' +
        this.project.diff.slice(0, 2800)
      const jobs = []
      this.awaitingRelay = relay ? null : user
      if (relay) {
        this.taskTitle = text.slice(0, 48)
        jobs.push(this.submit('engineer', '用户最新需求，优先于原计划：\n' + text))
      }
      const route = relay
        ? '这条用户需求已优先转交工程，请向用户简要说明。'
        : '请优先答复用户。仅当用户明确要求修改游戏工程时，可在回复结尾加 [[relay:' +
          user.id +
          ']] 将用户原话转交工程。咨询、解释、假设及调节工具请求不转交。'
      jobs.push(
        this.submit('host', '优先处理本条用户消息。' + route + '\n用户原话：' + text + context, 'audience'),
      )
      await Promise.all(jobs)
    } else await this.local(text, relay)
  }

  async local(s, relay) {
    const p = this.project,
      t = p.tuning
    if (!t) {
      this.say(
        'host',
        '当前打开的是「' +
          p.info.name +
          '」。' +
          (p.preview ? '已找到 index.html，可以在左侧预览。' : '还没有找到静态网页入口。') +
          '点击上方的「连接 Codex」即可开始开发。',
      )
    } else if (relay) {
      const patch = parseLocal(s, t)
      if (!Object.keys(patch).length) {
        this.say(
          'host',
          '本地演示能调整跳跃、移速、角色大小、围巾颜色和昼夜，也能开启二段跳。其他需求请连接 Codex 后再转交。',
        )
      } else {
        validate(patch)
        this.panel = toolFor(s)
        this.say('host', '已优先转交给工程工作树。准备调整' + describe(patch) + '。')
        this.busy.engineer = true
        this.emit()
        try {
          const changed = await p.tune(patch, '修改' + describe(patch), 'engineer')
          await p.scan()
          const sha = p.history[0].sha
          if (changed) this.log('engineer', '完成 · ' + describe(patch), Date.now(), sha)
          if (changed && p.preview) this.playableBuild = sha
          this.say(
            'engineer',
            changed ? '已更新 tuning.js，可以试玩了。' : '参数和当前工程一致。',
            changed ? { patch: sha } : {},
          )
        } finally {
          this.busy.engineer = false
          this.emit()
        }
      }
    } else if (/怎么(玩|操作)|按键|控制|过关/.test(s)) {
      this.say(
        'host',
        '用 A、D 或方向键左右移动，空格跳跃。走到平台边缘再起跳，经过红旗会保存检查点。按 R 可以重来。',
      )
    } else if (/工作树|合并|版本|回放/.test(s)) {
      this.say(
        'host',
        '点「回看」可以试玩历史版本。在「工程」里打开「工作树」，可以拉取工程进度到解说，也可以把调整合回工程。',
      )
    } else if (
      /代码|原理|重力|曲线|为什么|算法|跳|移动|角色|大小|外观|场景|模型|围巾|调节|面板|天空|速度|跑/.test(s)
    ) {
      this.panel = toolFor(s)
      const h = t.height * 20,
        a = t.airtime
      this.say(
        'host',
        this.panel === 'jump'
          ? 'player.js 用跳跃高度和滞空时间算出起跳速度与重力。现在起跳速度是 ' +
              Math.round((4 * h) / a) +
              ' px/s，重力是 ' +
              Math.round((8 * h) / a ** 2) +
              ' px/s²。保持高度不变，延长滞空时间就会更轻盈。'
          : this.panel === 'move'
            ? '移动速度决定同一次跳跃能跨多远。现在全速起跳可以移动约 ' +
              ((t.speed * t.airtime) / 20).toFixed(1) +
              ' 格，也可以在这里开启二段跳。'
            : '可以先试不同的角色大小、围巾颜色和天空光线。调整只影响预览，应用后才会保存版本。',
        { panel: this.panel },
      )
    } else if (/进度|哪|做了|现在|刚才/.test(s)) {
      this.say(
        'host',
        '最新版本是「' +
          p.history[0].title +
          '」。工程和解说分别有 ' +
          p.trees[0].ahead +
          '、' +
          p.trees[1].ahead +
          ' 个独立提交，可以在「代码变更」里查看实际差异。',
      )
    } else {
      this.say(
        'host',
        '本地演示支持询问跳跃原理、查看项目进度和调参。试试「打开角色面板」或「让工程开启二段跳」。连接 Codex 后可以自由对话。',
      )
    }
    this.emit()
  }

  async action(body) {
    return this.lock(async () => {
      if (this.inactive) throw Error('该项目已切换，请重试')
      const { type, role } = body
      switch (type) {
        case 'configure':
          await this.configure(body.preferences)
          break
        case 'connect':
          if (this.client) throw Error('Codex 正在连接或已连接')
          if (body.preferences) await this.configure(body.preferences)
          await this.connect(Codex, body.credentials)
          break
        case 'disconnect':
          if (Object.values(this.busy).some(Boolean)) throw Error('请先停止正在执行的任务')
          this.disconnect()
          break
        case 'stop':
          if (!this.connected) throw Error('当前处于演示模式')
          clearTimeout(this.narrateTimer)
          this.narrateTimer = null
          this.drawing = null
          this.cancelCaptures()
          this.evidence.clear()
          this.lastSpoken = ''
          this.awaitingRelay = null
          if (!this.client.turns.host) this.busy.host = false
          await Promise.all(roles.map((r) => this.client.interrupt(r)))
          break
        case 'playtest':
          await this.playtest(body)
          break
        case 'chat':
          await this.chat(body.text, body.relay === true)
          break
        case 'panel':
          if (!tools.includes(body.panel) && !(body.panel === 'custom' && this.custom))
            throw Error('未知工具')
          this.panel = body.panel
          break
        case 'tune':
          await this.tune(body.changes)
          break
        case 'refresh':
          await this.project.scan()
          break
        case 'merge':
        case 'commit': {
          if (!roles.includes(role)) throw Error('请选择工作树')
          if (this.busy.engineer) throw Error('工程正在编辑，暂时无法合并')
          const head = this.project.history[0].sha
          if (type === 'commit')
            await this.project.commit(role, '保存' + (role === 'engineer' ? '工程' : '解说') + '的工作进度')
          else await this.project.merge(role)
          await this.project.scan()
          const note =
            type === 'commit'
              ? '已保存工作树改动'
              : role === 'host'
                ? '已拉取工程分支至解说'
                : '已将解说分支合入工程'
          this.log(role, note)
          this.say('system', note)
          if (Object.keys(this.queued).length) await this.applyQueued()
          if (role === 'engineer' && this.project.preview && head !== this.project.history[0].sha)
            this.playableBuild = this.project.history[0].sha
          break
        }
        default:
          throw Error('未知操作')
      }
      this.emit()
    })
  }
}
