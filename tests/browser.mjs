import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import path from 'node:path'
import { createReference } from '../server/reference.mjs'
import { Project } from '../server/project.mjs'
import { fixture } from './fixture.mjs'

const f = await fixture()
// Simulate a 0.2 installation with existing playable history.
await new Project(f.dir).init()
const port = 19000 + Math.floor(Math.random() * 9000)
const url = 'http://127.0.0.1:' + port
// The Windows release can also exercise its staged server + production UI.
const staged = process.env.DEVCAST_TEST_APP
const server = spawn(process.execPath, ['server/index.mjs', staged ? '--built' : '--dev'], {
  cwd: staged || process.cwd(),
  windowsHide: true,
  stdio: 'inherit',
  env: { ...process.env, DEVCAST_HOME: f.dir, PORT: String(port) },
})
const state = async () => await (await fetch(url + '/api/state')).json()
let browser
try {
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw Error('Server stopped')
    try {
      await state()
      break
    } catch {
      await wait(300)
    }
  }
  const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined)
  browser = await chromium.launch({
    channel,
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const catalog = {
    defaults: { model: 'base', effort: 'medium' },
    models: [
      { id: 'base', name: 'Base', effort: 'medium', efforts: ['low', 'medium', 'high'] },
      { id: 'quick', name: 'Quick', effort: 'low', efforts: ['low', 'medium'] },
    ],
  }
  await page.route('**/api/models?**', (r) => r.fulfill({ json: catalog }))
  const play = () => page.frames().find((f) => f.url().includes('/play/') && !f.url().includes('?still'))
  const ask = async (text) => {
    await page.locator('textarea').fill(text)
    await page.locator('textarea').press('Enter')
  }
  const expectGame = async (predicate) => {
    for (let i = 0; i < 120; i++) {
      const frame = play()
      if (frame && (await frame.evaluate(predicate).catch(() => false))) return
      await wait(50)
    }
    throw Error('Game condition timed out: ' + predicate)
  }
  const loaded = async () => {
    await page.waitForSelector('.screen iframe')
    await page.waitForFunction(() => !document.querySelector('.loading'))
    await expectGame(() => typeof player !== 'undefined')
  }
  await page.getByRole('heading', { name: '新建项目' }).waitFor()
  assert.equal((await state()).project, null)
  assert.equal(await page.locator('iframe').count(), 0)
  assert.equal(await button('创建并打开').isDisabled(), true)
  await page.locator('.start-recent').getByText('Skybound', { exact: true }).click()
  await loaded()
  assert.equal(await page.locator('.topbar .new-project').isVisible(), true)
  // Headless browsers may have no working voices. Exercise the toggle without playing audio.
  await page.evaluate(() => {
    window.speechSynthesis.speak = () => {}
  })
  await button('开启语音解说').locator('.lucide-volume-x').waitFor()
  await button('开启语音解说').click()
  await button('关闭语音解说').locator('.lucide-volume2').waitFor()
  await button('关闭语音解说').click()
  assert.equal(await button('开启语音解说').getAttribute('aria-pressed'), 'false')
  console.log(
    'OK • no project opened automatically, previous work accessible, sound status and new-project shortcut',
  )
  const orig = (await state()).history[0].sha
  assert.equal(await page.locator('.build-open').count(), 0)
  await button('选择解说员').click()
  await button('阿尺 · 工程蓝图').click()
  await page.getByLabel('工程推理强度').selectOption('high')
  await page.getByLabel('工程模型').selectOption('quick')
  assert.equal(await page.getByLabel('工程推理强度').inputValue(), '')
  assert.equal(await page.getByLabel('工程推理强度').locator('option[value=high]').count(), 0)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.host-picker').innerText(), '小满')
  await button('选择解说员').click()
  await button('火花 · 像素街机').click()
  await button('仅保存设置').click()
  await page.locator('.host-picker').getByText('火花').waitFor()
  assert.equal((await state()).connected, false)
  assert.equal((await state()).preferences.presenter, 'arcade')
  const updates = []
  const captureChoice = (route) => {
    updates.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  }
  await page.route('**/api/action', captureChoice)
  await button('选择模型和推理强度').click()
  await page.locator('.model-list').getByText('Quick').waitFor()
  assert.equal(await button('解说 Codex').getAttribute('aria-pressed'), 'true')
  await button('推理强度').click()
  await page.locator('.model-list button').filter({ hasText: 'medium' }).click()
  await page.locator('.model-pop').waitFor({ state: 'hidden' })
  assert.equal(updates[0].preferences.host.effort, 'medium')
  await page.unroute('**/api/action', captureChoice)
  await button('转交工程').click()
  await button('选择模型和推理强度').click()
  assert.equal(await button('工程 Codex').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await button('直接发给工程').click()
  console.log('OK • presenter preview and save, role-specific models, supported efforts and shortcut menu')
  assert.equal(await page.locator('.curve,.thumb').count(), 0)
  await page.keyboard.press('Control+b')
  assert.equal(await page.locator('aside').isVisible(), false)
  await button('显示侧栏').click()
  await page.locator('aside').waitFor()
  await button('跳跃调节器').click()
  await page.locator('.curve').waitFor()
  assert.equal(await button('应用到工程').count(), 0)
  await button('收起调节工具').click()
  await ask('打开跳跃面板')
  await page.locator('.curve').waitFor()
  await page.locator('#message').blur()
  assert.equal(await play().evaluate(() => prefs.height), 3.2)
  await expectGame(() => t > 0.1)
  await page.keyboard.down('KeyD')
  await expectGame(() => player.x > 102)
  await page.keyboard.up('KeyD')
  await page.keyboard.press('Space')
  await expectGame(() => player.y < 165 && player.x > 102)
  await button('暂停').click()
  await expectGame(() => paused)
  await button('继续试玩').click()
  await page.getByLabel('跳跃高度').fill('4.4')
  await expectGame(() => prefs.height === 4.4 && !player.ground)
  assert.equal((await state()).tuning.height, 3.2)
  await button('应用到工程').click()
  await page.waitForSelector('.message-body:has-text("已应用到工程")')
  assert.equal(await page.locator('.build-open').count(), 0)
  await loaded()
  assert.equal((await state()).tuning.height, 4.4)
  console.log('OK • platform controls and preview before real commit')
  await page.locator('.file').last().click()
  await page.waitForSelector('.diff-view .add')
  assert.match(await page.locator('.diff-view').innerText(), /4\.4/)
  await button('工程日志').click()
  await page.waitForSelector('.logs')
  await button('关闭').click()
  await button('回看').click()
  await page.locator('.versions .thumb').nth(1).click()
  await loaded()
  assert.equal(await play().evaluate(() => prefs.height), 3.2)
  assert.ok(play().url().includes(orig))
  await button('回到最新').click()
  await loaded()
  await button('回看').click()
  assert.equal(await page.locator('dialog .thumb').count(), 6)
  await button('关闭').click()
  await page.getByLabel('选择调节工具').selectOption('look')
  await button('夜晚').click()
  await expectGame(() => prefs.sky === 'night')
  await button('重置预览').click()
  await expectGame(() => prefs.sky === 'day')
  console.log('OK • file changes, logs, snapshots, tool selection and reset')
  await ask('帮我开启二段跳')
  await page
    .waitForSelector('.message-body:has-text("已更新 tuning.js")', { timeout: 25000 })
    .catch(async (e) => {
      const { messages, busy } = await state()
      console.error(
        'Chat action timed out',
        busy,
        messages.slice(-3),
        await page.locator('.toast').allTextContents(),
      )
      throw e
    })
  await loaded()
  await expectGame(() => prefs.doubleJump)
  const invite = button('新版已就绪，前往试玩反馈')
  await invite.waitFor()
  assert.equal(await page.locator('.build-invite').count(), 1)
  await button('回看').click()
  await page.locator('.versions .thumb').nth(1).click()
  await loaded()
  await invite.click()
  await button('开始试玩并录音').waitFor()
  assert.equal(await page.locator('.record-status').count(), 0)
  await expectGame(() => prefs.doubleJump)
  await button('直播解说').click()
  assert.equal(await invite.count(), 0)
  await ask('帮我把跳跃高度调到 4.2 格')
  await invite.waitFor({ timeout: 15000 })
  await button('忽略这次试玩提醒').click()
  await invite.waitFor({ state: 'detached' })
  await ask('打开移动面板')
  await page.locator('.panel [aria-label="允许二段跳"]').waitFor()
  assert.equal(await invite.count(), 0)
  console.log('OK • new builds invite a fresh playtest on the latest game without starting the microphone')
  await button('工程').click()
  await page.getByLabel('查看版本变更').selectOption(orig)
  await page
    .locator('.diff-view')
    .getByText(/player.js/)
    .first()
    .waitFor()
  await button('工作树').click()
  await button('刷新工作树').click()
  await page.waitForSelector('.dialog-title .spin', { state: 'hidden' })
  await page.waitForSelector('.tree-info')
  assert.equal(await page.locator('.tree-info').count(), 2)
  await button('拉取到解说').click()
  await page.waitForSelector('.dialog-title .spin', { state: 'hidden' })
  await button('合并到工程').click()
  await page.waitForSelector('.dialog-title .spin', { state: 'hidden' })
  assert.equal(await page.locator('.dialog .error').count(), 0)
  await button('关闭').click()
  await button('连接 Codex').click()
  await page.waitForSelector('.settings')
  const authorize = []
  await page.route('**/api/login', async (route) => {
    const body = route.request().postDataJSON()
    authorize.push(body.type)
    await route.fulfill({
      json: body.type === 'start' ? { ticket: 'abc', url: 'about:blank' } : { ready: true },
    })
  })
  await button('登录 ChatGPT').click()
  await page.getByText('已授权，可以连接').waitFor()
  assert.deepEqual(authorize, ['start', 'check'])
  await button('API Key').click()
  const connect = page.locator('.settings').getByRole('button', { name: '连接 Codex', exact: true })
  assert.ok(await connect.isDisabled())
  const secret = page.locator('.key-fields input[type=password]')
  await secret.fill('mock-only')
  await page.getByLabel('服务地址（可选）').fill('https://example.com/v1')
  await page.getByLabel('默认模型 ID（可选）').fill('my-model')
  assert.ok(await connect.isEnabled())
  await button('本机账号').click()
  await button('API Key').click()
  assert.equal(await secret.inputValue(), '')
  await page.keyboard.press('Escape')
  console.log('OK • browser login, API key fallback and clearing key on switch')
  // Exercise the desktop handoff without launching the user's browser.
  await page.evaluate(() => {
    window.desktopMessages = []
    window.chrome.webview = { postMessage: (message) => window.desktopMessages.push(message) }
  })
  await button('连接 Codex').click()
  const desktopLogin = 'https://auth.openai.com/oauth/authorize?state=fixture'
  await page.route('**/api/login', (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON().type === 'start'
          ? { ticket: 'fixture', url: desktopLogin }
          : { ready: true },
    }),
  )
  const oldPages = page.context().pages().length
  await button('登录 ChatGPT').click()
  await page.getByText('已授权，可以连接').waitFor()
  assert.equal(page.context().pages().length, oldPages)
  assert.deepEqual(await page.evaluate(() => window.desktopMessages), [desktopLogin])
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    delete window.chrome.webview
  })
  console.log('OK • WebView2 passes the authorization link to the desktop host without a popup')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.ok(await page.locator('.entry').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  await button('回看').click()
  assert.ok(
    await page
      .locator('.grid-history .current')
      .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
  )
  await button('关闭').click()
  assert.equal(await page.locator('.thumb').count(), 0)
  await page.locator('#message').fill('多行文字和调节面板同时展开时，发送按钮也应该留在屏幕里。'.repeat(8))
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [375, 667],
    [820, 1180],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(await page.locator('.send').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
    assert.ok(await page.locator('.controls').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  }
  await page.locator('#message').fill('')
  await page.setViewportSize({ width: 1366, height: 808 })
  await button('新建项目').click()
  await page.getByLabel('项目名称').fill('新游戏 01')
  await page.getByLabel('保存位置').fill(f.dir)
  await button('创建并打开').click()
  await page.waitForSelector('.blank-preview')
  assert.equal((await state()).project.name, '新游戏 01')
  assert.equal(await page.locator('.curve').count(), 0)
  assert.equal(await page.locator('.thumb').count(), 0)
  await ask('保留开发需求')
  await page.locator('.settings').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#message').inputValue(), '保留开发需求')
  await page.locator('#message').fill('')
  const blank = (await state()).project
  await mkdir(path.join(blank.path, 'art'))
  await writeFile(
    path.join(blank.path, 'art', '风 景.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="teal"/></svg>',
  )
  // A static renderer may read its viewport once, before DOMContentLoaded.
  const entry =
    '<script>window.firstSize = [innerWidth, innerHeight]</script><style>body{background:#00e663}</style><h1>local</h1><input type="password">'
  await writeFile(path.join(blank.path, 'index.html'), entry)
  await page.frameLocator('.screen iframe').getByText('local').waitFor()
  const initialSize = await play().evaluate(() => window.firstSize)
  assert.ok(initialSize.every((n) => n > 0))
  assert.deepEqual(initialSize, await play().evaluate(() => [innerWidth, innerHeight]))
  await button('回看').click()
  await button('素材').click()
  await button('art/风 景.svg').click()
  await page.locator('.scene-asset').waitFor()
  await button('返回游戏').click()
  await page.frameLocator('.screen iframe').getByText('local').waitFor()
  await page.route('http://127.0.0.1:4318/**', (route) => route.fulfill({ json: { ready: false } }))
  await button('试玩反馈').click()
  assert.equal(await button('录制麦克风').getAttribute('aria-pressed'), 'true')
  await button('录制麦克风').click()
  await button('开始试玩').click()
  await page.locator('.vt-summary img').waitFor()
  assert.equal(await page.locator('.vt-shot').count(), 0)
  await button('查看采样画面').click()
  await page.locator('.vt-shot img').waitFor()
  assert.ok(
    await page.locator('.vt-shot img').evaluate(async (img) => {
      await img.decode()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, 100, 100)
      return ctx.getImageData(60, 60, 1, 1).data[1] > 210
    }),
  )
  await page.frameLocator('.screen iframe').locator('input').pressSequentially('xyz')
  await button('结束试玩').click()
  await button('导出反馈 ZIP').waitFor()
  assert.equal(await button('迭代修改').isDisabled(), true)
  assert.match(await page.locator('.vt-summary').innerText(), /0 次操作/)
  const offlineActions = []
  const mockAction = (route) => {
    offlineActions.push(route.request().postDataJSON().type)
    return route.fulfill({ json: { ok: true } })
  }
  await page.route('**/api/action', mockAction)
  await page.route('**/api/playtest', mockAction)
  await button('补充文字').click()
  await page.locator('.vt-note textarea:focus').fill('让标题更大')
  await button('迭代修改').click()
  await page.keyboard.press('Escape')
  assert.deepEqual(offlineActions, [])
  await button('迭代修改').click()
  await button('连接并迭代修改').click()
  await page.locator('.vt-delivered').waitFor()
  assert.deepEqual(offlineActions, ['connect', 'playtest'])
  await page.unroute('**/api/action', mockAction)
  await page.unroute('**/api/playtest', mockAction)
  await button('直播解说').click()
  assert.equal(await readFile(path.join(blank.path, 'index.html'), 'utf8'), entry)
  console.log('OK • HTML-only game capture, ignored form keys, unchanged project files')
  const realProject = await state()
  assert.deepEqual(realProject.assets, ['art/风 景.svg'])
  const reference = createReference(url)
  const paintCode = `
  const g = document.querySelector("canvas").getContext('2d')
  function canopy(){
    g.save()
    for(let i=0;i<40;i++){
      g.fillStyle = i<16 ? 'teal' : 'orange'
      g.fillRect(120+i*2,90,12,50)
    }
    g.restore()
  }
  const bg = document.createElement('canvas').getContext('2d')
  bg.fillRect(0,0,100,100)
  setTimeout(() => {
    g.fillStyle = 'navy'
    g.fillRect(0,0,480,270)
    canopy()
  }, 360)
  `
  const previewName = 'art/scene.preview.html'
  await writeFile(
    path.join(blank.path, 'art', 'scene.preview.html'),
    '<canvas width="480" height="270"></canvas><script>' + paintCode + '</script>',
  )
  const stages = await reference.paint({ info: blank }, 'working-1', previewName)
  assert.ok(stages.length >= 2)
  assert.ok(stages.some((shot) => shot.label.includes('canopy')))
  const guide = await reference.images(
    stages.map((shot) => shot.image),
    true,
  )
  assert.match(guide, /^data:image\/jpeg;base64,/)
  const shots = await reference.images([
    'data:image/svg+xml;base64,' +
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle r="4"/></svg>',
      ).toString('base64'),
  ])
  assert.match(shots[0], /^data:image\/jpeg;base64,/)
  console.log('OK • actual Canvas 2D capture from an independent preview, asset snapshots and contact sheet')
  await reference.close()
  const dir = path.join(f.dir, '已有 项目')
  await mkdir(dir)
  await mkdir(path.join(dir, 'js'))
  await writeFile(
    path.join(dir, 'index.html'),
    '<body><script type="module" src="./js/entry.js"></script></body>',
  )
  await writeFile(path.join(dir, 'js', 'entry.js'), 'document.body.textContent="module loaded"')
  // The native chooser has no browser DOM, simulate only its selected path.
  await page.route('**/api/projects', async (route) => {
    if (route.request().postDataJSON().type === 'pick') return route.fulfill({ json: { path: dir } })
    await route.continue()
  })
  await page.keyboard.press('Control+o')
  await page.waitForFunction(() => document.querySelector('.folder-field input')?.value.endsWith('已有 项目'))
  await page.keyboard.press('Escape')
  await page.locator('.project-btn').click()
  await button('打开文件夹').click()
  await page.waitForFunction(() => document.querySelector('.folder-field input')?.value.endsWith('已有 项目'))
  await button('打开项目').click()
  await page.frameLocator('.screen iframe').getByText('module loaded').waitFor()
  assert.equal((await state()).project.path, dir)
  const stale = await page.request.post(url + '/api/action', {
    data: { type: 'chat', text: 'stale message', projectId: blank.id },
  })
  assert.equal(stale.status(), 400)
  await page.reload()
  await page.frameLocator('.screen iframe').getByText('module loaded').waitFor()
  await page.setViewportSize({ width: 375, height: 800 })
  await button('切换项目 · 已有 项目').click()
  await page.locator('.recent-list').getByText('Skybound', { exact: true }).click()
  await button('调节工具').click()
  await page.locator('.panel [aria-label="允许二段跳"]').waitFor()
  assert.equal(await page.locator('.panel [aria-label="允许二段跳"]').getAttribute('aria-checked'), 'true')
  await loaded()
  await expectGame(() => prefs.doubleJump)
  assert.equal((await state()).project.id, 'default')
  console.log(
    'OK • blank project, live file creation, native path response, existing ES modules and recent projects',
  )
  // Drive a separate viewer with deterministically chunked SSE output. No paid model calls.
  const viewer = await browser.newPage({ viewport: { width: 1280, height: 768 } })
  await viewer.route('**/api/models?**', (r) => r.fulfill({ json: catalog }))
  const viewerButton = (name) => viewer.getByRole('button', { name, exact: true })
  viewer.setDefaultTimeout(6000)
  viewer.on('pageerror', (e) => errors.push(e.message))
  await viewer.addInitScript(() => {
    window.EventSource = class {
      constructor() {
        window.viewer = this
      }
      close() {}
    }
  })
  await viewer.goto(url)
  await viewer.waitForFunction(() => window.viewer?.onmessage !== undefined)
  const base = await state()
  const calls = []
  await viewer.route('**/api/action', async (route) => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  const draw = async (messages, extra = {}) =>
    viewer.evaluate(
      (snapshot) => {
        window.viewer.onmessage({ data: JSON.stringify(snapshot) })
      },
      { ...base, preview: false, connected: true, messages: [...base.messages, ...messages], ...extra },
    )
  await draw([], { connected: false })
  await viewer.locator('.mode').click()
  await viewerButton('阿尺 · 工程蓝图').click()
  await viewer.getByLabel('工程模型').selectOption('quick')
  await viewer.locator('.settings').getByRole('button', { name: '连接 Codex', exact: true }).click()
  await viewer.locator('.settings').waitFor({ state: 'hidden' })
  await draw([], { visualHost: { ...base.visualHost, phase: 'opening' }, busy: { host: true } })
  await viewer.locator('.draw-wait').getByText('解说正在准备开场画面').waitFor()
  assert.deepEqual(
    calls.map((c) => c.type),
    ['connect'],
  )
  assert.deepEqual(calls[0].preferences, { presenter: 'blueprint', engineer: { model: 'quick', effort: '' } })
  const frame = {
    id: 'test1',
    role: 'host',
    time: Date.now(),
    streaming: true,
    partial: '[[画面:跳跃示意|起跳>腾空>落地]]',
  }
  await draw([frame])
  await viewer.locator('.broadcast .flow-item').first().waitFor()
  const svg = '<svg viewBox="0 0 800 420"><circle cx="100" cy="50" r="10"/><text>测试</text></svg>'
  const first = { ...frame, partial: undefined, streaming: false, text: frame.partial + svg + '动作说明' }
  await draw([first])
  await viewer.waitForFunction(() => document.querySelector('.broadcast img')?.naturalWidth > 0)
  assert.doesNotMatch(await viewer.locator('.stream').innerText(), /svg|画面:/)
  await viewer.locator('.broadcast .follow').click()
  const second = { ...first, id: 'test2', text: '第二幅', frame: { title: '第二张', svg, steps: [] } }
  await draw([first, second])
  assert.equal(await viewer.locator('.frames .thumb').count(), 0)
  await viewerButton('回看').click()
  await viewer.locator('.frames .thumb').nth(1).waitFor()
  await viewerButton('关闭').click()
  assert.equal(await viewer.locator('.shot-title').textContent(), '跳跃示意')
  await viewer.locator('.broadcast .follow').click()
  assert.equal(await viewer.locator('.shot-title').textContent(), '第二张')
  await draw([first, second], { preview: true })
  await viewer.locator('.live-game iframe').waitFor()
  await viewer.getByRole('button', { name: '游戏预览' }).click()
  await viewer.waitForSelector('.screen iframe')
  await viewer.locator('.illustration').first().click()
  await viewer.waitForSelector('.broadcast')
  assert.equal(await viewer.locator('.shot-title').textContent(), '跳跃示意')
  console.log('OK • streamed storyboard, SVG playback, follow, pin, preview and chat navigation')
  await viewer.locator('.broadcast .follow').click()
  // Keep the real iframe alive as the host switches to local artwork and back.
  const media = { preview: true, assets: ['art/风 景.svg'] }
  const gamePage = viewer.frameLocator('.live-game iframe')
  await gamePage.locator('canvas').waitFor()
  assert.equal(await viewer.locator('.broadcast .loading').count(), 0)
  await gamePage.locator('canvas').evaluate((node) => (node.dataset.playing = '1'))
  const ink = '<svg viewBox="0 0 960 540"><circle cx="200" cy="220" r="50" stroke="red" fill="none"/></svg>'
  const gameMessage = { ...first, id: 'game-frame', text: '[[实机:实机测试]]' + ink + '游戏讲解' }
  const assetMessage = { ...first, id: 'asset-frame', text: '[[素材:art/风 景.svg|风景]]' + ink + '素材讲解' }
  await viewer.route('**/art/*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle r="40" fill="teal"/></svg>',
    }),
  )
  await draw([gameMessage], media)
  await viewer.locator('.annotation').waitFor()
  assert.equal(
    await viewer.locator('.annotation').evaluate((node) => getComputedStyle(node).pointerEvents),
    'none',
  )
  await gamePage.locator('canvas').click({ position: { x: 80, y: 45 } })
  await viewer.getByRole('button', { name: '隐藏标注' }).click()
  await viewer.locator('.annotation').waitFor({ state: 'hidden' })
  await viewer.getByRole('button', { name: '显示标注' }).click()
  await draw([gameMessage, assetMessage], media)
  await viewer.waitForFunction(() => document.querySelector('.scene-asset')?.naturalWidth > 0)
  assert.equal(await viewer.locator('.annotation').isVisible(), true)
  assert.equal(await viewer.locator('.live-game iframe').isVisible(), false)
  await viewerButton('回看').click()
  await viewerButton('素材').click()
  await viewerButton('art/风 景.svg').click()
  await draw([gameMessage], media)
  assert.equal(await viewer.locator('.scene-asset').isVisible(), true)
  await viewer.locator('.follow').click()
  await viewer.locator('.live-game iframe').waitFor()
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  await draw([first], { ...media, preview: false })
  await viewer.waitForFunction(() => document.querySelector('.scene-asset')?.naturalWidth > 0)
  await draw([first], media)
  await viewer.locator('.live-game iframe').waitFor()
  assert.equal(await viewer.locator('.annotation').count(), 0)
  console.log('OK • diagram to asset to game, transparent ink, manual pin, preserved game state')
  // The preceding mock removed the entry entirely. Mark the newly mounted game.
  await gamePage.locator('canvas').evaluate((node) => (node.dataset.playing = '1'))
  const reel = {
    id: 'stages',
    kind: 'paint',
    time: Date.now(),
    title: '绘制回放',
    labels: stages.map((shot) => shot.label),
  }
  await viewer.route('**/api/shot?*', (route) => {
    const i = Number(new URL(route.request().url()).searchParams.get('index'))
    return route.fulfill({
      contentType: 'image/jpeg',
      body: Buffer.from(stages[i].image.split(',')[1], 'base64'),
    })
  })
  const reelMedia = { ...media, reels: [reel] }
  await draw([gameMessage], reelMedia)
  await viewer.waitForFunction(() => document.querySelector('.reel-player img')?.naturalWidth === 960)
  const lateOpening = { ...gameMessage, id: 'late', camera: 'opening', time: Date.now() + 1 }
  await draw([gameMessage, lateOpening], reelMedia)
  const step = (n) => viewer.getByRole('button', { name: '查看第 ' + n + ' 帧', exact: true })
  await step(2).click()
  assert.equal(await step(2).getAttribute('aria-current'), 'step')
  const host = {
    ...lateOpening,
    id: 'host',
    time: Date.now() + 2,
    camera: 'process',
    frame: { source: 'reel', reel: reel.id, focus: 0, title: '树冠' },
  }
  await draw([lateOpening, host], reelMedia)
  await viewer.locator('.broadcast .controls').getByText('树冠').waitFor()
  assert.equal(await step(2).getAttribute('aria-current'), 'step')
  await viewerButton('回看').click()
  assert.equal(await viewer.locator('.frames .thumb').count(), 2)
  await viewerButton('关闭').click()
  await viewer.getByRole('button', { name: '播放过程' }).click()
  await viewer.getByRole('button', { name: '暂停过程' }).click()
  const secondSelection = {
    ...host,
    id: 'same-reel',
    camera: 'audience',
    time: host.time + 1,
    frame: { ...host.frame, focus: 1, title: '树冠细节' },
  }
  await draw([host, secondSelection], reelMedia)
  await viewer.locator('.illustration').filter({ hasText: '树冠细节' }).click()
  assert.equal(await step(2).getAttribute('aria-current'), 'step')
  await viewer.locator('.illustration').filter({ hasText: '树冠' }).first().click()
  assert.equal(await step(1).getAttribute('aria-current'), 'step')
  await viewerButton('游戏预览').click()
  await viewer.locator('.live-game iframe').waitFor()
  await draw([host], reelMedia)
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  await viewer.locator('.broadcast .follow').click()
  await viewer.locator('.reel-player img').waitFor()
  await viewer.locator('.live-game iframe').waitFor({ timeout: 16000 })
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  console.log('OK • new real footage, late narration, seeking, manual pin and return to interactive game')
  // The embedded game's session is the only source of samples. No microphone,
  // Whisper or real Codex instance is needed for this browser test.
  const feedback = []
  await viewer.route('http://127.0.0.1:4318/**', (route) => route.fulfill({ json: { ready: false } }))
  await viewer.route('**/api/playtest', (route) => {
    feedback.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  await viewerButton('试玩反馈').click()
  await viewerButton('录制麦克风').click()
  await viewerButton('开始试玩').click()
  await viewer.locator('.vt-summary img').waitFor()
  await viewer.locator('.record-status.game').waitFor()
  assert.equal(await viewer.locator('.record-status.mic').count(), 0)
  const stopButton = viewer.locator('.vt-footer .vt-stop')
  const animation = (locator) => locator.evaluate((el) => getComputedStyle(el).animationName)
  assert.equal(await animation(stopButton), 'none')
  assert.equal(await viewer.locator('.camera-mode').count(), 0)
  assert.equal(await viewer.locator('.vt-footer .vt-primary').innerText(), '结束试玩')
  assert.equal(await viewerButton('标记此刻').count(), 0)
  await viewerButton('收起侧栏').click()
  await viewerButton('查看录制中的试玩').click()
  await viewerButton('直播解说').click()
  await viewer.locator('.illustration').last().click()
  await viewer.locator('.gallery .detail .reel-player img').waitFor()
  await viewerButton('关闭').click()
  await viewerButton('试玩反馈').click()
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  await gamePage.locator('canvas').click({ position: { x: 112, y: 54 } })
  await viewer.keyboard.press('Space')
  await viewerButton('补充文字').click()
  await viewer.waitForSelector('.vt-note textarea:focus')
  await viewer.getByLabel('试玩意见', { exact: true }).fill('跳跃再高一点')
  await viewerButton('补充文字').click()
  await viewer.locator('.vt-note textarea').nth(1).waitFor()
  await viewer.waitForSelector('.vt-note textarea:focus')
  await viewer.locator('.vt-note textarea').first().fill('private note')
  assert.equal(await viewer.locator('.vt-note textarea').nth(1).inputValue(), '跳跃再高一点')
  await viewer.getByLabel('选中这条反馈').first().uncheck()
  assert.equal(feedback.length, 0)
  await viewerButton('提前交给工程').click()
  await viewer.locator('.vt-note').getByText('已发送').waitFor()
  assert.equal(feedback.length, 1)
  assert.equal(feedback[0].projectId, base.project.id)
  assert.equal(feedback[0].projectPath, base.trees[0].dir)
  assert.equal(feedback[0].notes.length, 1)
  assert.match(feedback[0].notes[0].screenshot, /^data:image\/jpeg;base64,\/9j\//)
  assert.match(feedback[0].notes[0].context, /Canvas/)
  assert.match(feedback[0].notes[0].context, /Space/)
  assert.equal(feedback[0].notes[0].text, '跳跃再高一点')
  assert.ok(!('audio' in feedback[0]) && !('transcript' in feedback[0]))
  const nextBuild = { ...media, history: [base.history[1], base.history[0], ...base.history.slice(2)] }
  await draw([gameMessage, assetMessage], nextBuild)
  await viewer.locator('.vt-latest').waitFor()
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  await viewer.locator('.vt-latest').click()
  await viewer.locator('iframe[data-head="' + nextBuild.history[0].sha + '"]').waitFor()
  await gamePage.locator('canvas').waitFor()
  await viewerButton('查看采样画面').click()
  await viewer.waitForFunction(
    () =>
      document.querySelector('.vt-actions code')?.textContent ===
      document.querySelector('iframe[data-head]')?.dataset.head.slice(0, 12),
  )
  await viewerButton('直播解说').click()
  await draw([gameMessage, assetMessage], nextBuild)
  await gamePage.locator('canvas').click({ position: { x: 84, y: 50 } })
  await viewer.keyboard.press('Control+Shift+y')
  await viewer.waitForSelector('.scene-asset')
  await viewerButton('迭代修改').waitFor()
  assert.equal(await viewerButton('迭代修改').isDisabled(), true)
  await viewerButton('导出反馈 ZIP').waitFor()
  const download = viewer.waitForEvent('download')
  await viewerButton('导出反馈 ZIP').click()
  const exported = await download
  assert.match(exported.suggestedFilename(), /^DevCast_试玩_/)
  const zip = unzipSync(await readFile(await exported.path()))
  const archive = JSON.parse(new TextDecoder().decode(zip['session.json']))
  assert.equal(archive.status, 'finished')
  assert.equal(archive.notes.length, 2)
  assert.ok(archive.frames.length >= 4)
  assert.equal(archive.frames.at(-1).version, nextBuild.history[0].sha)
  assert.ok(zip['report.md'] && zip['HANDOFF.json'] && zip['HANDOFF.md'])
  assert.ok(Object.keys(zip).some((key) => key.startsWith('screenshots/')))
  assert.ok(!zip['audio.webm'])
  await viewerButton('返回试玩历史').click()
  await viewer.locator('.vt-row').first().click()
  await viewerButton('查看采样画面').click()
  await viewer.locator('.vt-shot img').waitFor()
  await viewer.locator('.vt-note').getByText('已发送').waitFor()
  await viewerButton('删除本机记录').click()
  await viewerButton('确认删除').click()
  await viewerButton('开始试玩').waitFor()
  await viewer.locator('.vt-row').waitFor({ state: 'hidden' })
  await viewerButton('直播解说').click()
  console.log('OK • in-game text feedback, selected screenshot, shortcut, follow, local history and ZIP')
  await viewerButton('回看').click()
  await viewerButton('游戏版本').click()
  await viewerButton('下一页').click()
  assert.equal(await viewer.locator('.versions .thumb').count(), base.history.length - 6)
  await viewerButton('上一页').click()
  await viewer.locator('.versions .thumb').nth(1).click()
  await viewerButton('试玩反馈').click()
  await viewerButton('开始试玩').click()
  await viewer.locator('.vt-summary img').waitFor()
  assert.equal(await viewer.locator('iframe[data-playtest]').getAttribute('data-head'), base.history[0].sha)
  await viewer.locator('.vt-latest').click()
  await viewer.locator('iframe[data-head="' + nextBuild.history[0].sha + '"]').waitFor()
  await viewerButton('全屏').click()
  await viewer.locator('.quick-stop').click()
  await viewer.waitForFunction(() => !document.fullscreenElement)
  await viewerButton('导出反馈 ZIP').waitFor()
  assert.equal(
    await viewer.locator('iframe[data-playtest]').getAttribute('data-head'),
    nextBuild.history[0].sha,
  )
  await viewerButton('直播解说').click()
  console.log('OK • gallery pagination and deliberate switch from historical playtest to latest build')
  // The browser records its own synthetic microphone. Only the transcription
  // response and the submission endpoint are simulated.
  await viewerButton('试玩反馈').click()
  await viewerButton('返回试玩历史').click()
  let releaseTranscript
  const transcription = new Promise((resolve) => {
    releaseTranscript = resolve
  })
  let audioBytes = 0
  const voice = 'http://127.0.0.1:4318/**'
  await viewer.unroute(voice)
  await viewer.route(voice, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path === '/health') return route.fulfill({ json: { ready: true, service: 'vibe-iter-whisper' } })
    if (path.endsWith('/audio')) audioBytes = req.postDataBuffer().length
    if (path.endsWith('/transcription')) {
      await transcription
      return route.fulfill({
        json: { status: 'complete', segments: [{ start: 0, end: 1, text: '把角色跳跃高度调低一点' }] },
      })
    }
    return route.fulfill({ json: { status: 'running' } })
  })
  await viewer.evaluate(() => {
    const devices = navigator.mediaDevices
    const get = devices.getUserMedia.bind(devices)
    devices.getUserMedia = async (constraints) => {
      const stream = await get(constraints)
      window.track = stream.getAudioTracks()[0]
      return stream
    }
  })
  await viewerButton('录制麦克风').click()
  await viewerButton('开始试玩并录音').click()
  const badge = viewer.locator('.vt-toolbar .record-status.mic')
  await badge.waitFor()
  assert.equal(await badge.innerText(), '录音中')
  assert.equal(await animation(badge), 'record-pulse')
  assert.equal(await animation(stopButton), 'record-pulse')
  await viewer.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await stopButton.evaluate((el) => getComputedStyle(el).animationIterationCount), '1')
  await viewer.emulateMedia({ reducedMotion: 'no-preference' })
  await viewer.evaluate(() => {
    window.track.enabled = false
    window.track.dispatchEvent(new Event('mute'))
  })
  await viewer.locator('.record-status.muted').waitFor()
  assert.equal(await badge.count(), 0)
  assert.equal(await animation(stopButton), 'none')
  await viewer.evaluate(() => {
    window.track.enabled = true
    window.track.dispatchEvent(new Event('unmute'))
  })
  await badge.waitFor()
  await viewerButton('收起侧栏').click()
  await viewer.locator('.topbar .record-status.mic').waitFor()
  await viewerButton('查看录制中的试玩').click()
  await viewerButton('全屏').click()
  await viewer.locator('.controls .record-status.mic').waitFor()
  const quickStop = viewer.locator('.controls .quick-stop')
  assert.equal(await animation(quickStop), 'record-pulse')
  await viewerButton('退出全屏').click()
  await viewer.locator('.vt-summary img').waitFor()
  await viewer.waitForFunction(() => !document.fullscreenElement)
  await quickStop.waitFor({ state: 'detached' })
  await stopButton.click()
  await viewerButton('迭代修改').waitFor()
  assert.equal(await viewer.evaluate(() => window.track.readyState), 'ended')
  assert.equal(await viewer.locator('.record-status').count(), 0)
  assert.equal(await viewerButton('迭代修改').isDisabled(), true)
  releaseTranscript()
  await viewer.locator('.vt-note textarea:enabled').waitFor()
  assert.ok(audioBytes > 0)
  assert.equal(feedback.length, 1)
  assert.equal(await viewer.locator('.vt-footer .vt-primary').innerText(), '迭代修改')
  await viewerButton('迭代修改').click()
  await viewer.locator('.vt-delivered').waitFor()
  assert.equal(feedback.length, 2)
  assert.equal(feedback[1].notes[0].text, '把角色跳跃高度调低一点')
  assert.equal(feedback[1].notes.length, 1)
  assert.match(feedback[1].notes[0].screenshot, /^data:image\/jpeg/)
  assert.ok(!('audio' in feedback[1]) && !('transcript' in feedback[1]))
  assert.equal(await viewerButton('迭代修改').count(), 0)
  console.log('OK • mic pulse and mute status, automatic transcription, one-click iteration with screenshots')
  const completed = base.history[2]
  await draw([], {
    ...media,
    history: [completed, ...base.history.filter((h) => h !== completed)],
    playableBuild: completed.sha,
  })
  await viewerButton('试玩新版').click()
  await viewerButton('开始试玩并录音').waitFor()
  assert.equal(await viewer.locator('.record-status').count(), 0)
  await viewer.locator('.vt-row').first().waitFor()
  await draw([], nextBuild)
  await viewer.locator('iframe[data-head="' + nextBuild.history[0].sha + '"]').waitFor()
  await viewerButton('开始试玩并录音').click()
  await badge.waitFor()
  await viewerButton('转录到这里').click()
  await viewer.locator('.vt-footer').getByText('本机转录中').waitFor()
  await viewer.evaluate(() => {
    window.track.stop()
    window.track.dispatchEvent(new Event('ended'))
  })
  await viewer.locator('.record-status.lost').waitFor()
  assert.equal(await animation(stopButton), 'none')
  await stopButton.click()
  await viewerButton('迭代修改').waitFor()
  assert.equal(await viewer.locator('.record-status').count(), 0)
  await viewer.locator('.vt-note textarea:enabled').waitFor()
  assert.equal(await viewer.locator('.vt-note').count(), 1)
  assert.equal(feedback.length, 2)
  console.log(
    'OK • lost microphone stops the pulse and ending a partial transcription does not submit or duplicate feedback',
  )
  assert.equal(calls.length, 1)
  await draw([], { connected: false, visualHost: undefined })
  await viewer.locator('.mode:not(.online)').click()
  await viewer.locator('.settings').getByRole('button', { name: '连接 Codex', exact: true }).click()
  await viewer.locator('.settings').waitFor({ state: 'hidden' })
  await draw([], { visualHost: undefined })
  await draw([], { visualHost: undefined })
  assert.deepEqual(
    calls.map((c) => c.type),
    ['connect', 'connect', 'chat'],
  )
  assert.equal(calls[2].relay, false)
  assert.match(calls[2].text, /\[\[画面:/)
  console.log('OK • automatic opening, no duplicate viewer requests, legacy server fallback')
  assert.deepEqual(errors, [])
  console.log('OK • chat to engineering, worktree actions, mobile layout')
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  }
  await f.clean()
}
