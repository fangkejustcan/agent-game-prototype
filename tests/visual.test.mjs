import test from 'node:test'
import assert from 'node:assert/strict'
import {
  imageSource,
  readFrame,
  forDisplay,
  visualCue,
  legacyOpening,
  liveFrame,
  mediaUrl,
  broadcastFrames,
  onAir,
  replayFrame,
  previewPage,
} from '../src/broadcast.mjs'
import { Codex, threadInstructions } from '../server/codex.mjs'
import { Reels } from '../server/reels.mjs'
import { Studio } from '../server/studio.mjs'
import {
  changedCode,
  mediaContext,
  resolveFrame,
  loadHostSkill,
  validDrawing,
  visualSkill,
} from '../server/director.mjs'

const header = '[[画面:示意|探测>开门>通过]]'
const marks = '<g><rect width="40" height="20"/><line x2="25" y2="5"/><circle r="12"/><path d="M0 0L5 5"/>'
const drawing = '<svg viewBox="0 0 800 420">' + marks + '<text>通过</text></g></svg>'

function mockHost() {
  const studio = new Studio({ state: () => ({}) }, () => {})
  studio.connected = true
  const calls = []
  studio.client = { turns: {}, input: async (role, text) => calls.push({ role, text }) }
  const send = (type, data) => studio.handle({ type, role: 'host', id: 'a', ...data })
  const done = () => send('done', { turn: { status: 'completed' } })
  return { studio, calls, send, done }
}

test('the narrator can draw from streamed plans and code before a game exists', async () => {
  const { studio, calls, send, done } = mockHost()
  const rpc = new Codex((e) => studio.handle(e))
  rpc.threads.engineer = 'e'
  rpc.receive({
    method: 'turn/plan/updated',
    params: { threadId: 'e', plan: [{ step: '模拟水位', status: 'inProgress' }] },
  })
  assert.equal(calls.length, 1)
  assert.match(calls[0].text, /正在做 · 模拟水位/)
  await send('delta', { text: header + '\n<svg>' })
  assert.deepEqual(studio.messages.at(-1).frame.steps, ['探测', '开门', '通过'])
  assert.equal(studio.messages.at(-1).text, '')
  await send('delta', { text: marks + '<text x="3' })
  assert.ok(validDrawing(studio.messages.at(-1).frame.svg))
  assert.equal(studio.messages.at(-1).text, '')
  await studio.handle({
    type: 'diff',
    role: 'engineer',
    text: 'diff --git a/water.js b/water.js\n+const threshold=55',
  })
  assert.equal(calls.length, 1)
  await send('message', { text: header + '\n' + drawing + '\n水位满足条件。[[move]]' })
  assert.equal(studio.messages.at(-1).frame.svg, drawing)
  assert.equal(studio.messages.at(-1).text, '水位满足条件。')
  assert.equal(studio.panel, 'move')
  await done()
  assert.equal(calls.length, 2)
  assert.match(calls[1].text, /threshold=55/)
  assert.ok(calls.every((c) => c.role === 'host'))
  await send('message', { text: drawing + '\n阈值已更新' })
  await done()
  assert.equal(calls.length, 2)
})

test('plain-text live streams and structured events both show narration without raw SVG', () => {
  const raw = header + '\n' + drawing + '\n说明'
  const old = forDisplay({ role: 'host', text: raw })
  assert.equal(old.text, '说明')
  assert.equal(old.frame.svg, drawing)
  assert.equal(forDisplay(old), old)
  assert.equal(forDisplay({ role: 'engineer', text: raw }).frame, undefined)
  assert.equal(readFrame('[[画面:未', true).caption, '')
  assert.equal(readFrame(header + '\n<svg><circle', true).caption, '')
  assert.match(imageSource(old.frame.svg), /^data:image\/svg\+xml/)
  assert.equal(validDrawing('<svg><g><path/></svg>'), false)
  for (const tag of [
    '<script>bad()</script>',
    '<image href="http://example.com"/>',
    '<g onclick="bad()"/>',
    '<foreignObject/>',
  ]) {
    const bad = drawing.replace('</svg>', tag + '</svg>')
    assert.equal(imageSource(bad), '')
    assert.equal(validDrawing(bad), false)
  }
})

test('a missing drawing gets one bounded repair without replaying user actions', async () => {
  const { studio, calls, send, done } = mockHost()
  studio.narrate('新计划', true)
  await send('message', { text: '只有说明' })
  await done()
  assert.equal(calls.length, 2)
  assert.match(calls[1].text, /补画/)
  await send('message', { text: '[[move]]' })
  await done()
  assert.equal(calls.length, 2)
  assert.equal(studio.panel, 'jump')
  assert.equal(studio.busy.host, false)
})

test('only the latest changes from cumulative patches are narrated', () => {
  const previous = new Map()
  const a = 'diff --git a/a.js b/a.js\n+const was=1\n'
  const b = 'diff --git a/b.js b/b.js\n+const unrelated=1\n'
  assert.match(changedCode(a + b, previous), /unrelated/)
  assert.equal(changedCode(a + b, previous), '')
  const next = changedCode(a + '+const now=2\n' + b, previous)
  assert.match(next, /now=2/)
  assert.doesNotMatch(next, /unrelated|was=1/)
})
test('the local visual skill is always installed in the host thread only', async () => {
  const skill = await loadHostSkill()
  assert.match(skill, /\[\[画面:/)
  assert.match(skill, /<svg viewBox=/)
  for (const template of [true, false]) {
    const host = await threadInstructions('host', template)
    const engineer = await threadInstructions('engineer', template)
    assert.ok(host.includes(skill))
    assert.doesNotMatch(engineer, /\[\[画面|<svg viewBox=/)
  }
  assert.doesNotMatch(legacyOpening, /转交工程|让工程|发给工程/)
  assert.equal(forDisplay({ role: 'user', text: legacyOpening }).role, 'system')
})

function openingStudio() {
  const calls = []
  const project = {
    state: () => ({}),
    info: { kind: 'blank', name: '白纸' },
    trees: [{ dirty: false }],
    history: [{ title: '新建空白项目' }],
    diff: '',
  }
  class Client {
    turns = {}
    async connect() {}
    async input(role, text, image) {
      calls.push({ role, text, image })
    }
    async interrupt() {}
    close() {}
  }
  const studio = new Studio(project, () => {})
  const connect = () => studio.connect(Client)
  const send = (type, text, id = 'a') => studio.handle({ role: 'host', type, text, id })
  const done = () => studio.handle({ role: 'host', type: 'done', turn: { status: 'completed' } })
  return { studio, calls, project, connect, send, done }
}

test('connect draws once with no chat or engineer task and reconnect uses fresh project state', async () => {
  const { studio, calls, project, connect, send, done } = openingStudio()
  await connect()
  assert.deepEqual(studio.state().visualHost, { skill: visualSkill, phase: 'opening' })
  assert.equal(studio.busy.host, true)
  assert.ok(!studio.busy.engineer)
  assert.match(calls[0].text, /白纸/)
  assert.match(calls[0].text, /空白项目/)
  await assert.rejects(connect(), /连接/)
  studio.emit()
  assert.equal(calls.length, 1)
  await send('message', header + drawing + '[[move]]')
  await done()
  assert.equal(studio.panel, 'jump')
  assert.equal(studio.state().visualHost.phase, 'idle')
  assert.equal(studio.messages.filter((m) => m.frame).length, 1)
  await studio.action({ type: 'disconnect' })
  assert.equal(studio.state().visualHost.phase, 'offline')
  project.preview = true
  project.tuning = { height: 4 }
  project.diff = 'diff --git a/test.js b/test.js\n+const height=4'
  await connect()
  assert.equal(calls.length, 2)
  assert.match(calls[1].text, /index.html/)
  assert.match(calls[1].text, /height=4/)
  assert.doesNotMatch(calls[1].text, /空白项目，画/)
  assert.ok(calls.every((c) => c.role === 'host' && c.text.startsWith(visualCue)))
  assert.ok(!studio.messages.some((m) => m.role === 'user'))
  studio.disconnect()
})

test('opening drains the latest engineering events, stop cancels repair and pending narration', async () => {
  const { studio, calls, connect, send, done } = openingStudio()
  await connect()
  for (const text of ['旧计划', '最新计划']) await studio.handle({ type: 'plan', role: 'engineer', text })
  await studio.handle({
    type: 'edit',
    role: 'engineer',
    files: ['level.js'],
    changes: [{ path: 'level.js', diff: '+spawn()' }],
  })
  assert.equal(calls.length, 1)
  await send('message', drawing)
  await done()
  assert.equal(calls.length, 2)
  assert.match(calls[1].text, /最新计划/)
  assert.match(calls[1].text, /spawn\(\)/)
  assert.doesNotMatch(calls[1].text, /旧计划/)
  await studio.handle({ type: 'plan', role: 'engineer', text: '待取消的计划' })
  await studio.action({ type: 'stop' })
  await done()
  assert.equal(calls.length, 2)
  assert.equal(studio.evidence.size, 0)
  assert.equal(studio.state().visualHost.phase, 'idle')
})

test('steering an unfinished opening needs a fresh visual for the viewer', async () => {
  const { studio, calls, connect, send, done } = openingStudio()
  await connect()
  await send('delta', header + '<svg><rect width="80" height="50"/><circle r="4"/>')
  assert.ok(studio.messages.at(-1).frame.svg)
  await studio.action({ type: 'chat', text: '接下来的工作是什么？' })
  assert.equal(studio.state().visualHost.phase, 'audience')
  assert.equal(calls.length, 2)
  await send('message', header + drawing + '[[look]]')
  assert.equal(studio.panel, 'jump')
  await send('message', '<svg><text>只有</text><text>文字</text></svg>', 'b')
  await done()
  assert.equal(studio.state().visualHost.phase, 'repair')
  assert.match(calls[2].text, /接下来的工作/)
  assert.ok(calls.every((c) => c.role === 'host' && c.text.startsWith(visualCue)))
  await send('message', drawing, 'c')
  await done()
  assert.equal(calls.length, 3)
  assert.equal(studio.messages.filter((m) => m.frame).length, 2)
})
test('a game or real image wins over the sketch, with only matching transparent marks', async () => {
  const { studio, project, connect, calls, send, done } = openingStudio()
  project.preview = true
  project.history[0].sha = 'aaaa'
  project.assets = ['art/card.webp', 'art/横幅.jpg']
  await connect()
  assert.match(calls[0].text, /art\/横幅.jpg/)
  assert.match(calls[0].text, /实机入口可用/)
  assert.equal(mediaContext(project, '展示 art/横幅.jpg').asset, 'art/横幅.jpg')
  await send('message', '[[实机:最新画面]]主界面。')
  await done()
  assert.equal(calls.length, 1)
  assert.equal(studio.messages.at(-1).frame.source, 'game')
  assert.equal(studio.messages.at(-1).text, '主界面。')
  await studio.chat('看看 art/card.webp')
  const circle =
    '<svg viewBox="0 0 960 540"><circle cx="400" cy="140" r="34" fill="none" stroke="red"/></svg>'
  await send('delta', '[[素材:art/card.webp|卡面]]')
  assert.equal(studio.messages.at(-1).frame.asset, 'art/card.webp')
  await send('message', '[[素材:art/card.webp|卡面]]' + circle + '原图。')
  await done()
  const frame = studio.messages.at(-1).frame
  assert.equal(frame.svg, circle)
  assert.equal(frame.version, 'aaaa')
  assert.equal(calls.length, 2)
  const old = readFrame(header + drawing).frame
  assert.equal(liveFrame(project, old).source, 'game')
  assert.equal(resolveFrame(project, old).svg, '')
  assert.equal(liveFrame(project, frame).source, 'asset')
  project.history[0].sha = 'bbbb'
  assert.equal(liveFrame(project, frame).source, 'game')
  project.preview = false
  assert.equal(liveFrame(project, old).asset, 'art/card.webp')
  project.assets = []
  assert.equal(liveFrame(project, old), old)
  studio.disconnect()
})

test('only known local images are selectable and missing images fall back without replaying actions', () => {
  const project = { preview: true, assets: ['art/s.png'], history: [{ sha: 'a' }] }
  for (const bad of [
    '../x.png',
    'https://example.org/y.png',
    '/x.svg',
    'p.js',
    'foo/.env.png',
    'a\\b.png',
    'a%2fb.svg',
  ]) {
    const msg = readFrame('[[素材:' + bad + '|图]]内容')
    assert.equal(resolveFrame(project, msg.frame).source, 'game')
    assert.equal(msg.caption, '内容')
  }
  assert.equal(resolveFrame(project, readFrame('[[素材:other.jpg|不存在]]').frame).source, 'game')
  assert.equal(
    resolveFrame(project, readFrame('[[实机:测试]]<svg viewBox="0 0 960 540"><script/></svg>').frame).svg,
    '',
  )
  assert.equal(mediaUrl('p', 'working-4', 'art/two words.svg'), '/play/p/working/art/two%20words.svg?v=4')
  assert.equal(mediaUrl('p', 'ref', '../test.png'), '')
  assert.equal(mediaUrl('p', 'ref', 'file.js'), '')
})

test('host receives only its own game reference, engineer stays text-only', async () => {
  const { studio, project, calls, connect, send, done } = openingStudio()
  project.preview = true
  const ref = 'data:image/jpeg;base64,AAAA'
  studio.reference = async () => ref
  await connect()
  await new Promise((resolve) => setImmediate(resolve))
  assert.match(calls[0].text, /参考/)
  await send('message', '已就绪')
  await done()
  assert.equal(calls.length, 1)
  assert.equal(studio.messages.at(-1).frame.source, 'game')
  const requests = []
  const c = new Codex(() => {})
  c.request = async (_, p) => {
    requests.push(p)
    return { turn: { status: 'completed' } }
  }
  await c.input('host', 'a', ref)
  await c.input('engineer', 'b', ref)
  assert.deepEqual(requests[0].input[1], { type: 'image', url: ref })
  assert.equal(requests[1].input.length, 1)
})
test('restoring broadcast history only restores public messages for the correct project version', () => {
  const { studio, project } = openingStudio()
  project.info.id = 'one'
  project.history[0].sha = 'sha1'
  const state = {
    project: project.info,
    history: project.history,
    started: 124,
    logs: [],
    messages: [
      { role: 'engineer', text: '主菜单已完成' },
      { role: 'host', text: '未完成', streaming: true },
    ],
    busy: { engineer: true },
    queued: { speed: 160 },
  }
  studio.restoreBroadcast(state)
  assert.equal(studio.lastProgress, '主菜单已完成')
  assert.equal(studio.messages.length, 2)
  assert.equal(studio.messages.at(-1).role, 'system')
  assert.equal(studio.connected, false)
  assert.deepEqual(studio.queued, {})
  assert.throws(() => studio.restoreBroadcast({ ...state, project: { id: 'two' } }))
  assert.throws(() => studio.restoreBroadcast({ ...state, history: [{ sha: 'sha2' }] }))
})
const jpeg = (n) => 'data:image/jpeg;base64,/9j/' + Buffer.from(String(n)).toString('base64')
const stages = [1, 2, 3].map((n) => ({ label: 'step ' + n, image: jpeg(n) }))
function setupCapture() {
  const helpers = openingStudio()
  const { studio, project } = helpers
  project.history[0].sha = 'first'
  project.preview = true
  project.assets = []
  const reference = async () => jpeg(0)
  reference.paint = async () => stages
  reference.images = async (images, sheet) => (sheet ? jpeg('sheet') : images.map((image) => jpeg(image)))
  studio.reference = reference
  return { ...helpers, reference }
}

test('the narrator selects a concrete frame, while invalid selections stay inside their capture', () => {
  const info = { id: 'x', labels: ['tree', 'cloud', 'star'], time: 10 }
  const task = { kind: 'process', reel: { info } }
  const project = { preview: true, history: [{ sha: 'new' }] }
  const { frame, caption } = readFrame('[[过程：2｜云层]]实际绘制过程。')
  assert.equal(caption, '实际绘制过程。')
  assert.deepEqual(resolveFrame(project, frame, task), replayFrame(info, 1, '云层'))
  for (const focus of [-1, 3, '1', NaN, 1.5, 80]) {
    assert.equal(resolveFrame(project, { ...frame, focus }, task).focus, 2)
  }
  assert.equal(resolveFrame(project, { source: 'game' }, task).source, 'reel')
  assert.equal(resolveFrame(project, frame).source, 'game')
  assert.equal(previewPage('art/天空.preview.html'), true)
  assert.equal(previewPage('../天空.preview.html'), false)
  assert.equal(previewPage('draft.html'), false)
  const frames = broadcastFrames({ messages: [{ id: 'old', frame: replayFrame(info) }], reels: [] })
  assert.equal(frames.length, 0)
})

test('a new capture appears instantly and survives a late opening, but viewer direction overrides it', () => {
  const info = { id: 'x', labels: ['tree', 'cloud', 'star'], time: 100 }
  const opening = { id: 'opening', camera: 'opening', requested: 85, time: 130, frame: { source: 'game' } }
  const newer = { id: 'y', labels: ['portrait'], time: 120 }
  const host = { id: 'host', camera: 'process', time: 140, frame: replayFrame(info, 1) }
  const live = { reels: [info], messages: [opening] }
  assert.equal(onAir(broadcastFrames(live), null, 135).id, 'x')
  live.messages.push(host)
  assert.equal(broadcastFrames(live).length, 2)
  assert.equal(broadcastFrames(live).at(-1).frame.focus, 1)
  live.reels.push(newer)
  const next = { ...opening, id: 'next', camera: 'progress', requested: 130, time: 180 }
  live.messages.push(next)
  assert.equal(onAir(broadcastFrames(live), null, 190).id, 'y')
  assert.equal(onAir(broadcastFrames(live), 'y', 190).id, 'next')
  live.messages.push({ ...next, id: 'viewer', camera: 'audience', time: 200 })
  assert.equal(onAir(broadcastFrames(live), null, 201).id, 'viewer')
})

test('capture queues behind a busy host, gives it the sheet and blocks automatic panel or relay actions', async () => {
  const { studio, project, connect, calls, send, done } = setupCapture()
  await connect()
  await studio.captureQueue
  const state = studio.state()
  assert.equal(calls.length, 1)
  assert.equal(state.reels[0].labels.length, 3)
  assert.doesNotMatch(JSON.stringify(state.reels), /base64/)
  await send('message', '[[实机:开场]]游戏已就绪。')
  await done()
  assert.equal(calls.length, 2)
  assert.equal(calls[1].image, jpeg('sheet'))
  assert.match(calls[1].text, /绘制顺序回放/)
  await send('message', '[[过程:2|树冠]]树冠出现了。[[move]][[relay:bad]]')
  await done()
  assert.equal(studio.messages.at(-1).frame.focus, 1)
  assert.equal(studio.messages.at(-1).text, '树冠出现了。')
  assert.equal(studio.panel, 'jump')
  assert.equal(studio.busy.engineer, undefined)
  await studio.capture('paint', ['tree.js'])
  assert.equal(calls.length, 2)
  await studio.chat('看看树冠的特写')
  assert.equal(calls.at(-1).image, jpeg('sheet'))
  await send('message', '[[过程:1|树干]]')
  await done()
  await studio.chat('切回实机')
  assert.equal(calls.at(-1).image, jpeg(0))
  project.preview = false
  studio.disconnect()
})

test('saved images include every path, keep old bytes, deduplicate repeats and expire oldest captures', async () => {
  const { studio, project, connect } = setupCapture()
  project.preview = false
  let color = 'blue'
  project.readFile = async () => Buffer.from(color)
  await connect()
  project.assets = ['art/a.png', 'art/b.png']
  studio.mediaChanged({ assets: [] }, ['art/a.png', 'art/b.png'])
  await studio.captureQueue
  const first = studio.state().reels[0]
  assert.deepEqual(first.labels, project.assets)
  const firstShot = studio.reels.get(first.id).frames[0].image
  await studio.capture('save', project.assets)
  assert.equal(studio.state().reels.length, 1)
  color = 'green'
  await studio.capture('save', ['art/a.png'])
  assert.notEqual(studio.reels.get(studio.state().reels.at(-1).id).frames[0].image, firstShot)
  assert.equal(studio.reels.get(first.id).frames[0].image, firstShot)
  assert.equal(studio.pendingReels.length, 2)
  studio.disconnect()
  const records = new Reels()
  for (let i = 0; i < 25; i++) records.add('generated', [], 'v', [{ image: jpeg(i) }])
  assert.equal(records.list().length, 20)
  assert.equal(records.add('paint', [], 'v', [stages[0], stages[0]]), undefined)
  assert.equal(records.add('save', [], 'v', [{ image: 'file:local' }]), undefined)
})

test('interruption cancels pending render, and disconnect cannot reinsert a delayed contact sheet', async () => {
  const { studio, connect, reference, calls } = setupCapture()
  let release
  reference.paint = () =>
    new Promise((resolve) => {
      release = resolve
    })
  await connect()
  await studio.action({ type: 'stop' })
  release(stages)
  await studio.captureQueue
  assert.equal(studio.reels.list().length, 0)
  reference.paint = async () => stages
  reference.images = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const work = studio.capture('paint', [])
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(studio.reels.list().length, 1)
  studio.disconnect()
  studio.reels.clear()
  release(jpeg('sheet'))
  await work
  assert.equal(studio.reels.list().length, 0)
  assert.equal(studio.pendingReels.length, 0)
  assert.equal(calls.length, 1)
})

test('an asset preview page runs without a main game and a concurrent commit refreshes the capture', async () => {
  const { studio, project, connect, reference } = setupCapture()
  project.preview = false
  project.artPages = ['art/unit.preview.html']
  const runs = []
  reference.paint = async (p, v, file) => {
    runs.push([file, v])
    p.history[0].sha = 'final'
    return [stages[0]]
  }
  await connect()
  await studio.captureQueue
  assert.deepEqual(runs, [
    ['art/unit.preview.html', 'first'],
    ['art/unit.preview.html', 'final'],
  ])
  assert.equal(studio.state().reels[0].kind, 'preview')
  assert.equal(studio.state().reels[0].version, 'final')
  studio.disconnect()
})

test('generated artwork reaches the broadcast without a game, ignoring failures, file IDs and non-engineer results', async () => {
  const { studio, project, connect } = setupCapture()
  project.preview = false
  await connect()
  const rpc = new Codex((e) => studio.handle(e))
  rpc.threads = { engineer: 'e', host: 'h' }
  const completed = (threadId, result, status = 'completed') =>
    rpc.receive({
      method: 'item/completed',
      params: { threadId, item: { type: 'imageGeneration', status, result } },
    })
  completed('h', jpeg(1))
  completed('e', jpeg(2), 'failed')
  completed('e', 'file-123')
  completed('e', jpeg(3))
  await studio.captureQueue
  assert.deepEqual(
    studio.reels.list().map((r) => r.kind),
    ['generated'],
  )
  studio.disconnect()
})

test('engineer image inspection only shows a picture in the scanned project catalog', async () => {
  const { studio, project, connect } = setupCapture()
  project.preview = false
  project.dirs = { engineer: process.cwd() }
  await connect()
  project.assets = ['art/level.png']
  const reads = []
  project.readFile = async (_, file) => {
    reads.push(file)
    return Buffer.from('level')
  }
  const rpc = new Codex((e) => studio.handle(e))
  rpc.threads = { engineer: 'e', host: 'h' }
  for (const path of ['../level.png', 'art/other.png', 'art/level.png']) {
    rpc.receive({ method: 'item/completed', params: { threadId: 'e', item: { type: 'imageView', path } } })
  }
  await studio.captureQueue
  assert.deepEqual(reads, ['art/level.png'])
  assert.equal(studio.reels.list()[0].kind, 'view')
  studio.disconnect()
})
