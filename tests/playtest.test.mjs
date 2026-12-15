import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Codex } from '../server/codex.mjs'
import { Studio } from '../server/studio.mjs'
import { Project } from '../server/project.mjs'
import { Reels } from '../server/reels.mjs'
import { playtestRequest } from '../server/playtest.mjs'
import { closestFrame, handoff, mergeTranscript, report } from '../src/vibe/context.mjs'
import { fixture } from './fixture.mjs'

const photo = 'data:image/jpeg;base64,/9j/AAAA/9k='
const project = {
  info: { id: 'demo' },
  dirs: { engineer: '/game' },
  history: [{ sha: 'sha2' }, { sha: 'sha1' }],
}
const testSession = () => ({
  id: 'session-1',
  projectId: 'demo',
  projectPath: '/game',
  projectName: 'Skybound',
  head: 'sha1',
  startedAt: 10000,
  endedAt: 50000,
  audio: { startedAt: 10200, bytes: 456, blob: 'local-only' },
  transcript: [],
  events: [
    { at: 10001, type: 'click', target: 'outside-window' },
    { at: 19500, type: 'keydown', key: 'Space' },
    { at: 19700, type: 'pointermove', target: 'hero', canvas: [12, 7, 480, 270] },
    { at: 22000, type: 'click', target: 'jump' },
    { at: 23001, type: 'click', target: 'too-late' },
  ],
  frames: [
    { id: 'first', at: 10000, version: 'sha1', width: 960, height: 540 },
    {
      id: 'jump',
      at: 20300,
      version: 'working-1',
      width: 960,
      height: 540,
      prefs: { height: 3.2 },
      screenshot: photo,
    },
  ],
  notes: [
    { at: 20000, id: 'n1', source: 'manual', text: '提高跳跃高度' },
    { at: 22000, id: 'n2', text: 'unselected', selected: false },
    { at: 24000, id: 'n3', text: 'already-sent', sent: true },
    { at: 30000, id: 'n4', text: '   ' },
  ],
})
const batch = (p = project) => ({
  ...handoff(testSession()),
  projectId: p.info.id,
  projectPath: p.dirs.engineer,
  head: p.history.at(-1).sha,
})

test('only selected notes, nearby game actions and limited screenshots enter a request', () => {
  const s = testSession()
  assert.equal(closestFrame(s, { at: 45000 }), null)
  assert.equal(closestFrame(s, { at: 16000, frameId: 'first' }).id, 'first')
  const payload = handoff(s)
  assert.equal(payload.notes.length, 1)
  assert.equal(payload.notes[0].at, 10000)
  assert.equal(payload.notes[0].screenshot, photo)
  const context = payload.notes[0].context
  for (const value of ['Space', 'Canvas (12,7) / 480×270', 'jump', 'working-1', '3.2'])
    assert.ok(context.includes(value))
  assert.doesNotMatch(
    JSON.stringify(payload),
    /unselected|already-sent|outside-window|too-late|local-only|audio|transcript/,
  )
  assert.match(report(s), /screenshots\/jump.jpg/)
  s.notes = Array.from({ length: 11 }, (_, i) => ({ ...s.notes[0], id: 'n' + i }))
  assert.equal(handoff(s).notes.filter((n) => n.screenshot).length, 8)
  assert.equal(handoff(s).notes.length, 11)
})

test('speech maps to the audio start and repeated recognition preserves edits and sent notes', () => {
  const s = testSession()
  mergeTranscript(s, [
    { start: 9.8, end: 11, text: '角色太小' },
    { start: 12, end: 13, text: '延长滞空' },
  ])
  const voice = s.notes.filter((n) => n.source === 'voice')
  assert.equal(voice[0].at, 20000)
  assert.equal(voice[0].frameId, 'jump')
  Object.assign(voice[0], { text: '主角大一点', edited: true, selected: false })
  voice[1].sent = true
  mergeTranscript(s, [
    { start: 9.9, end: 11, text: '角色太小' },
    { start: 12, end: 14, text: '滞空时间' },
  ])
  assert.deepEqual(
    s.notes.filter((n) => n.source === 'voice').map((n) => n.text),
    ['主角大一点', '延长滞空'],
  )
  assert.equal(handoff(s).notes.length, 1)
})

test('reject cross-project, stale, malformed and oversized playtest requests', () => {
  const request = batch()
  assert.match(playtestRequest(project, request).prompt, /sha1.*sha2/)
  for (const update of [
    { projectId: 'other' },
    { projectPath: '/another' },
    { sessionId: ['session-1'] },
    { head: 'other' },
    { notes: [] },
    { notes: [...request.notes, ...request.notes] },
    { notes: Array(61).fill(request.notes[0]) },
  ])
    assert.throws(() => playtestRequest(project, { ...request, ...update }))
  for (const patch of [
    { id: ['n'] },
    { text: '' },
    { at: -1 },
    { context: 42 },
    { screenshot: 'http://example.test/file.jpg' },
    { screenshot: photo + 'x'.repeat(800000) },
  ]) {
    assert.throws(() => playtestRequest(project, { ...request, notes: [{ ...request.notes[0], ...patch }] }))
  }
  assert.throws(() =>
    playtestRequest(project, {
      ...request,
      notes: Array.from({ length: 9 }, (_, i) => ({ ...request.notes[0], id: 'a' + i })),
    }),
  )
})

test('feedback steers an active engineer with attached images, preserving ordinary turn settings', async () => {
  const c = new Codex(() => {})
  c.threads.engineer = 'e'
  const calls = []
  c.request = async (method, params) => {
    calls.push({ method, params })
    return { turn: { id: 't', status: 'inProgress' } }
  }
  await c.input('engineer', 'normal', photo)
  await c.input('engineer', 'feedback', null, [photo, photo])
  assert.equal(calls[0].params.input.length, 1)
  assert.equal(calls[0].params.effort, undefined)
  assert.equal(calls[1].method, 'turn/steer')
  assert.equal(calls[1].params.expectedTurnId, 't')
  assert.deepEqual(calls[1].params.input.slice(1), [
    { type: 'image', url: photo },
    { type: 'image', url: photo },
  ])
  delete c.turns.engineer
  await c.input('engineer', 'new feedback', undefined, [])
  assert.equal(calls[2].method, 'turn/start')
  assert.equal(calls[2].params.effort, 'low')
})

test('confirmed feedback reaches both roles once and only completed edits sync worktrees', async (t) => {
  const f = await fixture()
  t.after(() => f.clean())
  const p = new Project(f.dir)
  await p.init()
  const s = new Studio(p, () => {})
  t.after(() => s.disconnect())
  const request = batch(p)
  await assert.rejects(s.action(request), /请先连接/)
  const calls = []
  s.client = { turns: {}, input: async (...args) => calls.push(args), close() {} }
  s.connected = true
  await s.action(request)
  await s.action(request)
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['engineer', 'host'],
  )
  assert.deepEqual(calls[0][3], [photo])
  assert.match(calls[0][1], /Space/)
  assert.equal(calls[1][2], photo)
  assert.doesNotMatch(JSON.stringify(s.state()), /data:image/)
  const reel = s.reels.list()[0]
  assert.equal(reel.kind, 'feedback')
  await s.handle({
    role: 'host',
    type: 'message',
    id: 'test',
    text: '[[过程:1|起跳]]已转交[[jump]][[relay:old]]',
  })
  assert.equal(s.messages.at(-1).frame.reel, reel.id)
  assert.doesNotMatch(s.messages.at(-1).text, /relay|jump/)
  const file = path.join(p.dirs.engineer, 'tuning.js')
  const old = p.history[0].sha
  await writeFile(file, (await readFile(file, 'utf8')).replace('"height": 3.2', '"height": 3.6'))
  await s.handle({
    role: 'engineer',
    type: 'done',
    turn: { status: 'failed', error: { message: 'model disconnected' } },
  })
  assert.equal(p.history[0].sha, old)
  assert.equal(s.state().playableBuild, undefined)
  assert.equal(p.trees[0].dirty, true)
  request.notes[0].id = 'next'
  await s.action(request)
  assert.equal(s.reels.list().length, 2)
  await s.handle({ role: 'engineer', type: 'done', turn: { status: 'completed' } })
  assert.notEqual(p.history[0].sha, old)
  assert.equal(s.state().playableBuild, p.history[0].sha)
  assert.equal(p.trees[0].sha, p.trees[1].sha)
  assert.equal((await p.readSettings('host')).height, 3.6)
  assert.match(p.history[0].title, /试玩改进/)
})

test('disconnect during handoff leaves feedback eligible for retry', async () => {
  const s = new Studio({ ...project, state: () => ({}) }, () => {})
  s.connected = true
  s.client = {
    input: async () => {
      s.client = null
      throw Error('lost')
    },
  }
  await assert.rejects(s.action(batch()), /lost/)
  assert.equal(s.sentFeedback.size, 0)
  assert.equal(s.messages.at(-1).relay, false)
})

test('restoring a maintenance snapshot preserves reel IDs and ignores missing images', () => {
  const r = new Reels()
  const before = r.add('feedback', [], 'sha1', [{ image: photo, label: '试跳' }]).info
  r.clear()
  r.restore([before], {})
  assert.equal(r.list().length, 0)
  r.restore([before], { [before.id]: [photo] })
  assert.deepEqual(r.list(), [before])
  assert.equal(r.get(before.id).frames[0].image, photo)
})
