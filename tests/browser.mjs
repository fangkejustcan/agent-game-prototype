import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createReference } from '../server/reference.mjs'
import { fixture } from './fixture.mjs'

const f = await fixture()
const port = 19000 + Math.floor(Math.random() * 9000)
const url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server/index.mjs', '--dev'], {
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
  browser = await chromium.launch({ channel, headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  const button = (name) => page.getByRole('button', { name, exact: true })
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
  await loaded()
  const orig = (await state()).history[0].sha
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
  await loaded()
  assert.equal((await state()).tuning.height, 4.4)
  console.log('OK • platform controls and preview before real commit')
  await page.locator('.file').last().click()
  await page.waitForSelector('.diff-view .add')
  assert.match(await page.locator('.diff-view').innerText(), /4\.4/)
  await button('工程日志').click()
  await page.waitForSelector('.logs')
  await page.locator('.strip .thumb').nth(3).click()
  await loaded()
  assert.equal(await play().evaluate(() => prefs.height), 3.2)
  assert.ok(play().url().includes(orig))
  await button('返回直播').click()
  await loaded()
  await button('全部版本').click()
  assert.equal(await page.locator('dialog .thumb').count(), 6)
  await button('关闭').click()
  await button('调节工具').click()
  await page.locator('.menu').getByText('角色与场景').click()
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
  await page.locator('.tree-btn').click()
  await page.waitForSelector('.tree-info')
  assert.equal(await page.locator('.tree-info').count(), 2)
  await button('拉取到解说').click()
  await page.waitForSelector('.dialog-title .spin', { state: 'hidden' })
  await button('合并到工程').click()
  await page.waitForSelector('.dialog-title .spin', { state: 'hidden' })
  assert.equal(await page.locator('.dialog .error').count(), 0)
  await button('关闭').click()
  await button('设置').click()
  await page.waitForSelector('.settings')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.ok(
    await page.locator('.strip .current').evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
  )
  await page.setViewportSize({ width: 1366, height: 808 })
  await button('新建项目').click()
  await page.getByLabel('项目名称').fill('新游戏 01')
  await page.getByLabel('保存位置').fill(f.dir)
  await button('创建并打开').click()
  await page.waitForSelector('.blank-preview')
  assert.equal((await state()).project.name, '新游戏 01')
  assert.equal(await page.locator('.curve').count(), 0)
  assert.equal(await page.locator('.thumb').count(), 1)
  const blank = (await state()).project
  await mkdir(path.join(blank.path, 'art'))
  await writeFile(
    path.join(blank.path, 'art', '风 景.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="teal"/></svg>',
  )
  await writeFile(path.join(blank.path, 'index.html'), '<h1>local</h1>')
  await page.frameLocator('.screen iframe').getByText('local').waitFor()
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
  await viewer.locator('.settings').getByRole('button', { name: '连接 Codex', exact: true }).click()
  await viewer.locator('.settings').waitFor({ state: 'hidden' })
  await draw([], { visualHost: { ...base.visualHost, phase: 'opening' }, busy: { host: true } })
  await viewer.locator('.draw-wait').getByText('解说正在准备开场画面').waitFor()
  assert.deepEqual(
    calls.map((c) => c.type),
    ['connect'],
  )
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
  await viewer.locator('.frames .thumb').nth(1).waitFor()
  assert.equal(await viewer.locator('.broadcast strong').textContent(), '跳跃示意')
  await viewer.locator('.broadcast .follow').click()
  assert.equal(await viewer.locator('.broadcast strong').textContent(), '第二张')
  await draw([first, second], { preview: true })
  await viewer.locator('.live-game iframe').waitFor()
  await viewer.getByRole('button', { name: '游戏预览' }).click()
  await viewer.waitForSelector('.screen iframe')
  await viewer.locator('.illustration').first().click()
  await viewer.waitForSelector('.broadcast')
  assert.equal(await viewer.locator('.broadcast strong').textContent(), '跳跃示意')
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
  await viewer.getByLabel('选择直播画面').selectOption('asset:art/风 景.svg')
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
  assert.equal(await viewer.locator('.frames .thumb').count(), 2)
  await viewer.getByRole('button', { name: '播放过程' }).click()
  await viewer.getByRole('button', { name: '暂停过程' }).click()
  await viewer.getByLabel('选择直播画面').selectOption('game')
  await viewer.locator('.live-game iframe').waitFor()
  await draw([host], reelMedia)
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  await viewer.locator('.broadcast .follow').click()
  await viewer.locator('.reel-player img').waitFor()
  await viewer.locator('.live-game iframe').waitFor({ timeout: 16000 })
  assert.equal(await gamePage.locator('canvas').getAttribute('data-playing'), '1')
  console.log('OK • new real footage, late narration, seeking, manual pin and return to interactive game')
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
