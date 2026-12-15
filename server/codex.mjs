import { loadHostSkill, planText } from './director.mjs'
import { keyOptions, keyHome } from './credentials.mjs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const shared =
  '当前是 DevCast 中打开的本地游戏工程。用户最新的明确修改优先。使用简体中文，简洁。只说明可公开的设计选择、代码、结果和验证情况。不要输出私有推理。不要修改 Git 元数据、切换分支、提交或合并，工作树由 DevCast 管理。'
const prompts = {
  engineer:
    shared +
    ' 你是游戏工程师。只在当前工作树开发此游戏，修改根目录中的 HTML、CSS、JS 或素材，保持 iframe postMessage 预览协议。tuning.js 保持 window.tuning = JSON 对象格式，使用已有键。优先响应用户需求，分步实现并验证。每个重要里程碑发一条简短进度。不要启动常驻服务。',
  host:
    shared +
    ' 你在独立解说工作树。遵循本轮路由，只有观众要求时可在图外结尾追加 [[jump]] 打开跳跃曲线面板、[[look]] 打开角色和场景面板，或 [[move]] 打开移动与二段跳面板。如果用户希望组合不同控件，可用 [[panel:面板名|字段列表]] 生成自定义面板。面板名不超过16字。字段可从 height,airtime,speed,size,scarf,sky,doubleJump 中选1到5个，以英文逗号分隔，例如 [[panel:跑跳手感|height,speed,doubleJump]]。',
}

export async function threadInstructions(role, tuning) {
  if (role === 'engineer') {
    const brief = tuning
      ? prompts.engineer
      : shared +
        ' 你是游戏工程师。直接在当前文件夹开发，先读工程约定并保护已有修改。空项目优先写能直接在浏览器运行的 index.html 和相对路径的本地素材，支持预览。不启动常驻服务。重要里程碑请简要汇报。'
    return (
      brief +
      '\n开始开发时就简短公开接下来的计划。每个重要改动后公开它对玩家的具体影响。制作美术时分阶段保存可展示的中间成果，说明相对路径与绘制对象。程序绘制的部件还没有在游戏首屏出现时，尽早输出真实的 PNG/SVG 预览或复用原绘制函数的 *.preview.html 独立预览页，方便直播直接转播，不要临摹。尊重用户对文件结构的要求。'
    )
  }
  const brief = tuning
    ? prompts.host
    : shared + ' 你在独立解说工作树。按本轮路由说明转交需求。当前工程无内置角色调节器，不要输出面板指令。'
  return brief + '\n' + (await loadHostSkill())
}

// On a clean Windows profile Codex silently downgrades workspace-write to
// read-only until a sandbox backend is selected. Scope the default to these
// threads so both account and temporary API-key sessions work without UAC.
export async function sandboxConfig(client, platform = process.platform) {
  if (platform !== 'win32') return
  const readiness = await client.request('windowsSandbox/readiness', {}).catch(() => null)
  if (readiness?.status === 'notConfigured') return { 'windows.sandbox': 'unelevated' }
}

export function verifySandbox(role, sandbox) {
  if (role === 'engineer' && sandbox?.type !== 'workspaceWrite')
    throw Error('工程 Codex 未获得项目写权限。请检查 Codex 沙盒设置和项目文件夹权限，再重新连接。')
  if (role === 'host' && sandbox?.type !== 'readOnly')
    throw Error('解说 Codex 未能以只读模式启动，请检查 Codex 沙盒设置。')
}

// JSON-RPC over the CLI stdio transport. Only public messages and edits reach the studio.
export class Codex {
  constructor(event) {
    this.event = event
    this.sequence = 0
    this.pending = new Map()
    this.threads = {}
    this.turns = {}
    this.lanes = {}
    this.defaults = {}
    this.running = {}
  }

  async initialize(cwd, credentials) {
    const win = process.platform === 'win32'
    const exe = process.env.DEVCAST_CODEX
    const env = { ...process.env }
    let session
    if (credentials) {
      session = await keyHome(credentials.base)
      cwd = env.CODEX_HOME = session.home
      delete env.OPENAI_API_KEY
      delete env.OPENAI_BASE_URL
      delete env.CODEX_API_KEY
      this.keyMode = true
      this.customModel = credentials.model
    }
    const child = (this.child = spawn(
      exe || (win ? 'cmd.exe' : 'codex'),
      !exe && win ? ['/d', '/s', '/c', 'codex.cmd app-server'] : ['app-server'],
      { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    ))
    if (session) {
      // On Windows a helper may keep stdio handles open after the CLI exits.
      child.once('exit', session.cleanup)
      child.once('error', session.cleanup)
    }
    this.lines = createInterface({ input: child.stdout })
    this.lines.on('line', (line) => {
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        return
      }
      this.receive(msg)
    })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.once('error', () => this.lost('无法运行 Codex CLI，请检查安装及 PATH'))
    child.once('exit', () => this.lost('Codex CLI 已退出'))
    await this.request('initialize', { clientInfo: { name: 'devcast', version: '0.3.0' } })
    this.send({ method: 'initialized', params: {} })
    if (credentials) {
      const { config } = await this.request('config/read', { includeLayers: false })
      if (
        config.cli_auth_credentials_store !== 'ephemeral' ||
        config.model_provider !== 'devcast' ||
        config.model_providers?.devcast?.base_url !== credentials.base
      )
        throw Error('无法启用临时 API Key，请升级 Codex CLI 或重新安装 DevCast。')
      await this.request('account/login/start', { type: 'apiKey', apiKey: credentials.key })
    }
  }

  // Inspect the installed provider without creating threads or starting a turn.
  static async inspectModels(cwd) {
    const client = new Codex(() => {})
    try {
      await client.initialize(cwd)
      const { account, requiresOpenaiAuth } = await client.request('account/read', { refreshToken: false })
      return { ...(await client.models()), signedIn: !!account || requiresOpenaiAuth === false }
    } finally {
      client.close()
    }
  }

  async models() {
    const models = []
    const seen = new Set()
    let cursor
    do {
      const page = await this.request('model/list', { limit: 100, cursor })
      for (const row of page.data) {
        const id = row.model || row.id
        if (!id || row.hidden || models.some((m) => m.id === id)) continue
        const efforts = [
          ...new Set((row.supportedReasoningEfforts || []).map((v) => v.reasoningEffort).filter(Boolean)),
        ]
        models.push({
          id,
          name: row.displayName || id,
          efforts,
          effort: row.defaultReasoningEffort || efforts[0],
          isDefault: !!row.isDefault,
          images: !row.inputModalities || row.inputModalities.includes('image'),
        })
      }
      cursor = page.nextCursor
      if (seen.has(cursor)) break
      seen.add(cursor)
    } while (cursor)
    if (this.customModel && !models.some((m) => m.id === this.customModel))
      models.unshift({ id: this.customModel, name: this.customModel, efforts: [], images: true })
    if (!models.length) throw Error('Codex 没有返回可选模型')
    const { config } = await this.request('config/read', { includeLayers: false }).catch(() => ({}))
    const fallback = models.find((m) => m.isDefault) || models[0]
    return {
      models,
      defaults: {
        model: this.customModel || config?.model || fallback.id,
        effort: config?.model_reasoning_effort || fallback.effort,
      },
    }
  }

  async connect(dirs, tuning = true, credentials) {
    try {
      await this.initialize(dirs.engineer, keyOptions(credentials))
      const auth = await this.request('account/read', { refreshToken: false })
      if (!auth.account && auth.requiresOpenaiAuth !== false)
        throw Error('请先点击「登录 ChatGPT」完成授权，或切换到 API Key。')
      const config = await sandboxConfig(this)
      for (const role of ['engineer', 'host']) {
        const data = await this.request('thread/start', {
          cwd: dirs[role],
          config,
          ...(this.customModel && { model: this.customModel }),
          developerInstructions: await threadInstructions(role, tuning),
          approvalPolicy: 'never',
          sandbox: role === 'engineer' ? 'workspace-write' : 'read-only',
          ephemeral: true,
        })
        verifySandbox(role, data.sandbox)
        this.threads[role] = data.thread.id
        this.defaults[role] = { model: data.model, effort: data.reasoningEffort }
      }
    } catch (e) {
      this.close()
      throw e
    }
  }

  send(data) {
    if (!this.child || this.closed) throw Error('Codex 未连接')
    this.child.stdin.write(JSON.stringify(data) + '\n')
  }

  request(method, params) {
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(Error('Codex 连接超时 · ' + method))
      }, 30000)
      this.pending.set(id, { resolve, reject, timer })
      this.send({ id, method, params })
    })
  }

  receive({ method, id, params: p, result, error }) {
    if (!method) {
      const call = this.pending.get(id)
      if (!call) return
      clearTimeout(call.timer)
      this.pending.delete(id)
      if (error)
        call.reject(Error(this.keyMode ? 'Codex 请求失败，请检查 API Key、服务地址和模型。' : error.message))
      else call.resolve(result)
      return
    }
    if (id != null) {
      this.send({ id, error: { code: -32601, message: 'Unsupported interactive request' } })
      return
    }
    if (method === 'account/login/completed') {
      this.event({ type: 'login', loginId: p.loginId, success: p.success })
      return
    }
    const role = Object.keys(this.threads).find((r) => this.threads[r] === p?.threadId)
    if (!role) return
    if (method === 'turn/started') {
      this.turns[role] = p.turn.id
      if (role === 'engineer') this.event({ type: 'begin', role })
    }
    if (role === 'engineer' && method === 'turn/plan/updated' && Array.isArray(p.plan)) {
      this.event({ type: 'plan', role, text: planText(p.plan) })
    }
    if (role === 'engineer' && method === 'item/completed' && p.item.type === 'plan') {
      this.event({ type: 'plan', role, text: p.item.text })
    }
    if (method === 'turn/completed') {
      if (this.turns[role] === p.turn.id) {
        delete this.turns[role]
        delete this.running[role]
      }
      // A provider can echo a rejected bearer token in its error body.
      const code = p.turn.error?.codexErrorInfo?.httpConnectionFailed?.httpStatusCode
      const authRejected = code === 401 || code === 403
      if ((this.keyMode || authRejected) && p.turn.status === 'failed') {
        const hint =
          code === 401 || code === 403
            ? 'API Key 无效或没有权限'
            : code === 429
              ? '请求过多或额度不足'
              : '请求失败，请检查网络、模型和服务地址是否支持 Responses API'
        this.event({
          type: 'done',
          role,
          authRejected,
          turn: { id: p.turn.id, status: 'failed', error: { message: hint + '。可断开后重新连接。' } },
        })
      } else this.event({ type: 'done', role, turn: p.turn })
    }
    if (method === 'item/agentMessage/delta') this.event({ type: 'delta', role, id: p.itemId, text: p.delta })
    if (method === 'item/completed' && p.item.type === 'agentMessage')
      this.event({ type: 'message', role, id: p.item.id, text: p.item.text })
    if (role === 'engineer' && method === 'item/completed' && p.item.type === 'imageView')
      this.event({ type: 'viewed', role, file: p.item.path })
    if (role === 'engineer' && method === 'item/started' && p.item.type === 'imageGeneration')
      this.event({ type: 'generated', role, status: 'started' })
    if (role === 'engineer' && method === 'item/completed' && p.item.type === 'imageGeneration') {
      const data = p.item.result
      let image
      const failed = !!p.item.failure || p.item.status === 'failed'
      if (typeof data === 'string' && data.length < 9000000 && !failed) {
        const raw = data.replace(/^data:image\/(?:png|webp|jpeg);base64,/, '')
        const format = raw.startsWith('iVBORw0KGgo')
          ? 'png'
          : raw.startsWith('/9j/')
            ? 'jpeg'
            : raw.startsWith('UklGR')
              ? 'webp'
              : null
        if (format && /^[a-zA-Z0-9+/=]+$/.test(raw)) image = 'data:image/' + format + ';base64,' + raw
      }
      this.event({
        type: 'generated',
        role,
        image,
        file: failed ? null : p.item.savedPath,
        status: failed ? 'failed' : p.item.status,
      })
    }
    if (method === 'item/completed' && p.item.type === 'fileChange')
      this.event({
        type: 'edit',
        role,
        files: p.item.changes.map((c) => c.path),
        changes: p.item.changes,
        status: p.item.status,
      })
    if (method === 'turn/diff/updated' && role === 'engineer')
      this.event({ type: 'diff', role, text: p.diff })
  }

  // Serialize only RPC handshakes. A later user message steers an active turn immediately.
  input(role, text, image, feedbackImages, options) {
    const submit = async () => {
      const input = [{ type: 'text', text, text_elements: [] }]
      if (role === 'host' && image) input.push({ type: 'image', url: image })
      if (role === 'engineer' && feedbackImages)
        for (const url of feedbackImages) input.push({ type: 'image', url })
      const threadId = this.threads[role]
      const turn = this.turns[role]
      if (turn) {
        try {
          await this.request('turn/steer', { threadId, expectedTurnId: turn, input })
          return
        } catch (e) {
          if (this.turns[role] === turn) throw e
        }
      }
      this.running[role] = options
      const reply = await this.request('turn/start', {
        threadId,
        input,
        // turn/start overrides persist in the CLI. Reapply the chosen model and
        // effort each time, including when a user restores the original defaults.
        ...(options ?? (role === 'host' || feedbackImages ? { effort: 'low' } : {})),
      })
      if (reply.turn.status === 'inProgress') this.turns[role] = reply.turn.id
    }
    const op = (this.lanes[role] || Promise.resolve()).then(submit)
    this.lanes[role] = op.catch(() => {})
    return op
  }

  async interrupt(role) {
    const turnId = this.turns[role]
    if (turnId) await this.request('turn/interrupt', { threadId: this.threads[role], turnId })
  }

  lost(message) {
    if (this.closed) return
    this.close()
    this.event({ type: 'lost', message })
  }

  close() {
    this.closed = true
    this.lines?.close()
    this.child?.stdin.end()
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(Error('Codex 连接已中断'))
    }
    this.pending.clear()
    this.child?.kill()
    // Sandbox helpers may keep a duplicate pipe open after the CLI exits.
    this.child?.stdout.destroy()
    this.child?.stderr.destroy()
  }
}
