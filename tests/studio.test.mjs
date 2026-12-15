import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, readFile, mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { Project, validate } from '../server/project.mjs'
import { Studio, parseLocal } from '../server/studio.mjs'
import { Codex } from '../server/codex.mjs'
import { preferenceStore } from '../server/preferences.mjs'
import { resolveChoice } from '../src/cast.mjs'
import { Library } from '../server/folders.mjs'
import { execFileSync } from 'node:child_process'
import { fixture } from './fixture.mjs'

test('catalog reads the local Codex models and efforts without exposing unrelated config', async () => {
  const c = new Codex(() => {})
  const pages = []
  c.request = async (method, params) => {
    if (method === 'config/read')
      return { config: { model: 'main', model_reasoning_effort: 'medium', other: 'private' } }
    assert.equal(method, 'model/list')
    pages.push(params.cursor)
    if (!params.cursor)
      return {
        data: [
          { id: 'hidden', hidden: true },
          {
            id: 'shortcut',
            model: 'main',
            displayName: 'Primary',
            supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'medium' }],
            defaultReasoningEffort: 'high',
          },
        ],
        nextCursor: 'more',
      }
    return {
      data: [
        { model: 'lite', inputModalities: ['text'], supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
      ],
    }
  }
  const catalog = await c.models()
  assert.deepEqual(pages, [undefined, 'more'])
  assert.deepEqual(
    catalog.models.map((m) => m.id),
    ['main', 'lite'],
  )
  assert.equal(catalog.models[1].images, false)
  assert.doesNotMatch(JSON.stringify(catalog), /private/)
  assert.deepEqual(resolveChoice({}, 'engineer', catalog), { model: 'main', effort: 'medium' })
  assert.deepEqual(resolveChoice({}, 'host', catalog), { model: 'main', effort: 'high' })
})

test('per-project settings control real turn parameters, never replace a running turn and restore CLI defaults', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const store = await preferenceStore(f.dir, 'game')
  const studio = new Studio({ state: () => ({}), history: [{ sha: 'one' }], diff: '' }, () => {}, null, store)
  const requests = []
  const c = new Codex(() => {})
  c.threads = { engineer: 'eng', host: 'talk' }
  c.defaults = { engineer: { model: 'main', effort: 'medium' }, host: { model: 'main', effort: 'medium' } }
  c.models = async () => ({
    models: [
      { id: 'main', effort: 'medium', efforts: ['low', 'medium', 'high'] },
      { id: 'lite', effort: 'low', efforts: ['low'] },
    ],
  })
  c.request = async (method, params) => {
    requests.push({ method, ...params })
    return { turn: { id: 't' + requests.length, status: 'inProgress' } }
  }
  studio.client = c
  studio.connected = true
  const settings = {
    presenter: 'blueprint',
    engineer: { model: 'main', effort: 'high' },
    host: { model: 'lite', effort: 'low' },
  }
  const configure = (preferences) => studio.action({ type: 'configure', preferences })
  await configure(settings)
  await assert.rejects(configure({ host: { model: 'lite', effort: 'high' } }), /强度/)
  await assert.rejects(configure({ engineer: { model: 'made-up', effort: '' } }), /不可用/)
  await assert.rejects(configure({ presenter: 'other' }), /解说员/)
  assert.deepEqual((await preferenceStore(f.dir, 'game')).value, settings)
  assert.notEqual((await preferenceStore(f.dir, 'other')).value.presenter, settings.presenter)
  await studio.submit('engineer', 'update', 'feedback', undefined, [])
  assert.equal(requests[0].input[0].text, 'update')
  assert.equal(requests[0].model, 'main')
  assert.equal(requests[0].effort, 'high')
  await studio.submit('host', '计划')
  assert.equal(requests[1].threadId, 'talk')
  assert.equal(requests[1].model, 'lite')
  assert.equal(requests[1].effort, 'low')
  assert.match(requests[1].input[0].text, /阿尺.*工程蓝图/)
  await configure({ presenter: 'arcade', engineer: { model: '', effort: '' } })
  await studio.submit('engineer', 'priority')
  assert.equal(requests[2].method, 'turn/steer')
  assert.ok(!('model' in requests[2]) && !('effort' in requests[2]))
  delete c.turns.engineer
  await studio.submit('engineer', 'new turn')
  assert.equal(requests[3].effort, 'medium')
  await studio.handle({ role: 'host', type: 'message', id: 'hint', text: '进度' })
  assert.equal(studio.messages.at(-1).presenter, 'blueprint')
  delete c.turns.host
  await studio.submit('host', '新进度')
  assert.match(requests[4].input[0].text, /火花.*像素街机/)
  await studio.handle({ role: 'host', type: 'message', id: 'next', text: '新进度' })
  assert.equal(studio.messages.at(-1).presenter, 'arcade')
})

test('only supported settings and in-range values can be written', () => {
  for (const bad of [
    { height: 100 },
    { airtime: NaN },
    { speed: 'fast' },
    { scarf: 'red' },
    { doubleJump: 1 },
    { other: true },
    {},
    null,
  ]) {
    assert.throws(() => validate(bad))
  }
  assert.deepEqual(parseLocal('开启二段跳，把移速调到 185', { speed: 140 }), { doubleJump: true, speed: 185 })
  assert.deepEqual(parseLocal('把主角围巾改成蓝色，切换到夜晚', {}), { scarf: '#4285ff', sky: 'night' })
})

test('an active Codex turn is steered, and notifications omit private reasoning', async () => {
  const events = [],
    requests = []
  const c = new Codex((e) => events.push(e))
  c.threads.host = 'h'
  c.request = async (method, params) => {
    requests.push({ method, params })
    return { turn: { id: 't1', status: 'inProgress' } }
  }
  await Promise.all([c.input('host', 'explain'), c.input('host', 'priority')])
  assert.deepEqual(
    requests.map((r) => r.method),
    ['turn/start', 'turn/steer'],
  )
  assert.equal(requests[1].params.expectedTurnId, 't1')
  for (const method of [
    'item/reasoning/textDelta',
    'item/reasoning/summaryTextDelta',
    'item/agentMessage/delta',
  ]) {
    c.receive({ method, params: { threadId: 'h', itemId: 'word', delta: 'message' } })
  }
  assert.equal(events.length, 1)
  assert.equal(events[0].type, 'delta')
})

test('host can compose a panel and relay only the most recent user text once', async () => {
  const s = new Studio({ state: () => ({}) }, () => {})
  const routed = []
  s.submit = async (role, text) => routed.push([role, text])
  s.awaitingRelay = { id: 'new', text: '把速度改成 220' }
  s.hostCommands('[[relay:old]] [[panel:测试|unknown]]')
  assert.equal(routed.length, 0)
  assert.equal(s.panel, 'jump')
  assert.equal(s.hostCommands('已转交。[[relay:new]][[panel:跑跳手感|height,speed,doubleJump]]'), '已转交。')
  s.hostCommands('[[relay:new]]')
  assert.equal(routed.length, 1)
  assert.match(routed[0][1], /220/)
  assert.deepEqual(s.custom.fields, ['height', 'speed', 'doubleJump'])
  await s.handle({ type: 'delta', id: 'old', role: 'host', text: '片段' })
  await s.handle({ type: 'message', id: 'actual', role: 'host', text: '完整消息' })
  assert.deepEqual(
    s.messages.map((m) => m.text),
    ['完整消息'],
  )
})

test('a repeated narrator tool request has its own message, even when it contains only the command', async () => {
  const s = new Studio({ state: () => ({}) }, () => {})
  const send = (id, text) => s.handle({ role: 'host', type: 'message', id, text })
  await send('one', '拖动曲线就能试跳。[[jump]]')
  await send('two', '[[jump]]')
  await send('three', '[[panel:跑跳手感|height,speed]]')
  await send('four', '[[panel:非法|unknown]]')
  const { messages, custom } = s.state()
  assert.deepEqual(
    messages.map((m) => m.panel),
    ['jump', 'jump', 'custom'],
  )
  assert.notEqual(messages[0].id, messages[1].id)
  assert.deepEqual(custom.fields, ['height', 'speed'])
  assert.equal(messages[0].text, '拖动曲线就能试跳。')
})

test('playable commits, local requests, user priority, and merge conflict recovery', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const p = new Project(f.dir)
  await p.init()
  const s = new Studio(p, () => {})
  s.init()
  const first = p.history[0].sha
  assert.equal(p.history.length, 5)
  assert.match(await p.git('engineer', 'worktree', 'list'), /\[host\]/)
  assert.match((await p.content(first, 'tuning.js')).toString(), /"height": 3.2/)
  await assert.rejects(p.content(first, '../secret.js'))
  await assert.rejects(p.content('HEAD', 'index.html'))
  await s.action({ type: 'chat', text: '跳跃代码是怎么写的？' })
  assert.equal(p.history[0].sha, first)
  await s.action({ type: 'chat', text: '让工程开启二段跳' })
  assert.equal(p.tuning.doubleJump, true)
  assert.equal(p.trees[0].sha, p.trees[1].sha)
  s.busy.engineer = true
  const file = path.join(p.dirs.engineer, 'tuning.js')
  await writeFile(
    file,
    (await readFile(file, 'utf8'))
      .replace('"speed": 160', '"speed": 195')
      .replace('"height": 3.2', '"height": 2'),
  )
  await s.action({ type: 'tune', changes: { height: 4 } })
  await s.action({ type: 'tune', changes: { height: 4.3 } })
  assert.equal(s.queued.height, 4.3)
  assert.equal((await p.readSettings('engineer')).height, 2)
  await s.handle({ role: 'engineer', type: 'done', turn: { status: 'completed' } })
  clearTimeout(s.narrateTimer)
  assert.deepEqual(s.queued, {})
  assert.equal(p.tuning.height, 4.3)
  assert.equal(p.tuning.speed, 195)
  assert.equal(p.trees[0].sha, p.trees[1].sha)
  assert.match((await p.content(first, 'tuning.js')).toString(), /"height": 3.2/)
  const hostPath = path.join(p.dirs.host, 'tuning.js')
  await writeFile(hostPath, (await readFile(hostPath, 'utf8')).replace('"height": 4.3', '"height": 2.1'))
  await assert.rejects(p.merge('engineer'), /未提交/)
  await p.commit('host', 'independent edit')
  await writeFile(file, (await readFile(file, 'utf8')).replace('"height": 4.3', '"height": 3.7'))
  await p.commit('engineer', 'independent edit')
  await assert.rejects(p.merge('engineer'), /冲突/)
  await p.scan()
  assert.equal(p.tuning.height, 3.7)
  assert.equal((await p.readSettings('host')).height, 2.1)
  assert.ok(p.trees.every((tree) => !tree.dirty && tree.ahead === 1))
})

test('starting with no projects creates no sample files or worktrees', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const library = new Library(f.dir)
  assert.equal(await library.start(), null)
  assert.deepEqual(await readdir(f.dir), [])
  assert.deepEqual(library.state().recent, [])
})

test('new local projects use their own paths, reject collisions and restore after restarting', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const store = path.join(f.dir, 'cache')
  const library = new Library(store)
  const input = { name: '飞行 01', template: 'blank', parent: f.dir }
  const blank = await library.create(input)
  await library.remember(blank)
  assert.equal(blank.info.name, input.name)
  assert.equal(blank.dirs.engineer, path.join(f.dir, input.name))
  assert.equal(blank.preview, false)
  assert.equal(blank.tuning, null)
  assert.equal(blank.history.length, 1)
  await assert.rejects(library.create(input), /同名/)
  for (const name of ['', '../jump', 'a\\b', 'com1', 'a.', '..'])
    await assert.rejects(library.create({ ...input, name }), /名称/)
  await assert.rejects(library.open(path.join(f.dir, 'missing')), /未找到/)
  const other = await library.create({ ...input, name: '风谷', template: 'skybound' })
  assert.equal(other.preview, true)
  assert.equal(other.history.length, 1)
  await other.tune({ speed: 200 }, '测试')
  await library.remember(other)
  const reopened = new Library(store)
  assert.equal(await reopened.start(), null)
  assert.equal(reopened.state().recent[0].id, other.info.id)
  assert.ok(!reopened.state().recent.some((p) => p.id === 'default'))
  const resumed = await new Library(store).start({ resume: true })
  assert.equal(resumed.tuning.speed, 200)
  assert.equal(resumed.info.id, other.info.id)
  assert.equal((await library.open(blank.info.path)).preview, false)
  assert.deepEqual(await readdir(blank.info.path), ['.git'])
})

test('existing folders keep their source Git and pending changes, including nested assets', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const dir = path.join(f.dir, '已有工程 test')
  await mkdir(dir)
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@devcast.local', ...args], {
      cwd: dir,
      windowsHide: true,
      encoding: 'utf8',
    })
  git('init', '-b', 'main')
  await writeFile(path.join(dir, 'index.html'), '<p>before</p>')
  git('add', '.')
  git('commit', '-m', 'initial')
  const original = git('rev-parse', 'HEAD')
  await writeFile(path.join(dir, 'index.html'), '<p>staged</p>')
  git('add', 'index.html')
  await writeFile(path.join(dir, 'index.html'), '<p>local edits</p>')
  await mkdir(path.join(dir, 'images'))
  await writeFile(path.join(dir, 'images', '云朵.svg'), '<svg/>')
  await mkdir(path.join(dir, 'node_modules'))
  await writeFile(path.join(dir, 'node_modules', 'dummy.js'), 'ignore')
  const before = git('status', '--porcelain')
  const library = new Library(path.join(f.dir, 'app'))
  const p = await library.open(dir)
  await library.remember(p)
  assert.equal(p.preview, true)
  assert.equal(p.history[0].preview, true)
  assert.equal(p.dirs.engineer, dir)
  assert.equal((await p.content(p.history[0].sha, 'images/云朵.svg')).toString(), '<svg/>')
  assert.equal((await p.readFile('host', 'index.html')).toString(), '<p>local edits</p>')
  assert.doesNotMatch(await p.git('engineer', 'ls-files'), /node_modules/)
  assert.equal(git('status', '--porcelain'), before)
  await writeFile(path.join(dir, 'index.html'), '<p>after</p>')
  await p.commit('engineer', 'DevCast only')
  await p.merge('host')
  assert.equal(git('rev-parse', 'HEAD'), original)
  assert.equal(git('show', ':index.html'), '<p>staged</p>')
  assert.equal(git('branch', '--show-current').trim(), 'main')
  assert.equal((await p.readFile('host', 'index.html')).toString(), '<p>after</p>')
})
