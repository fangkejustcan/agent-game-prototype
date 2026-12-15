import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import path from 'node:path'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { keyOptions } from '../server/credentials.mjs'
import { BrowserLogin } from '../server/login.mjs'
import { Studio } from '../server/studio.mjs'
import { Codex } from '../server/codex.mjs'
import { fixture } from './fixture.mjs'

test('API Key needs a trusted transport and optional Responses API root', () => {
  assert.equal(keyOptions(), undefined)
  assert.equal(keyOptions({ apiKey: ' demo ' }).base, 'https://api.openai.com/v1')
  assert.equal(
    keyOptions({ apiKey: 'abc', baseUrl: 'https://example.org/v1/responses/' }).base,
    'https://example.org/v1',
  )
  assert.equal(
    keyOptions({ apiKey: 'abc', baseUrl: 'http://localhost:8080/v1/' }).base,
    'http://localhost:8080/v1',
  )
  for (const baseUrl of [
    'http://example.org/v1',
    'file:///test',
    'https://a:b@host/',
    'http://localhost.org',
    'https://x/y?secret=1',
    'https://x/z#hash',
  ])
    assert.throws(() => keyOptions({ apiKey: 'demo', baseUrl }), /HTTPS/)
  for (const apiKey of ['', 0, null, 'abc\ndef', 'a b'])
    assert.throws(() => keyOptions({ apiKey }), /API Key/)
  assert.throws(() => keyOptions({ apiKey: 'abc', model: 'bad\nmodel' }), /模型/)
})

test('login is explicit, private to the initiating tab and cancellable', async () => {
  let cli
  let url = 'https://auth.openai.com/oauth/authorize'
  class Fake extends Codex {
    async initialize() {
      cli = this
    }
    async request(method, params) {
      if (method === 'account/login/cancel') {
        this.cancelled = params.loginId
        return {}
      }
      assert.equal(method, 'account/login/start')
      assert.deepEqual(params, { type: 'chatgpt' })
      return { loginId: 'abc', authUrl: url }
    }
  }
  const auth = new BrowserLogin(Fake)
  const { ticket } = await auth.start('studio')
  assert.throws(() => auth.check('unrelated'), /过期/)
  await assert.rejects(auth.start('studio'), /已有/)
  const finish = (loginId, success) =>
    cli.receive({ method: 'account/login/completed', params: { loginId, success } })
  finish('other', true)
  assert.deepEqual(auth.check(ticket), { ready: false })
  finish('abc', true)
  assert.deepEqual(auth.check(ticket), { ready: true })
  assert.equal(cli.closed, true)
  assert.throws(() => auth.check(ticket), /过期/)
  const retry = await auth.start()
  finish('abc', false)
  assert.throws(() => auth.check(retry.ticket), /授权/)
  auth.check((await auth.start()).ticket, true)
  assert.equal(cli.cancelled, 'abc')
  url = 'https://auth.openai.com.bad.example/'
  await assert.rejects(auth.start(), /无法启动/)
  assert.equal(cli.closed, true)
})

test('a rejected API key returns to the connection picker without publishing the secret', async () => {
  const events = []
  const cli = new Codex((e) => events.push(e))
  cli.keyMode = true
  cli.threads.host = 't'
  cli.receive({
    method: 'turn/completed',
    params: {
      threadId: 't',
      turn: {
        id: '1',
        status: 'failed',
        error: {
          message: 'Bearer dummy-api-key',
          codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } },
        },
      },
    },
  })
  assert.equal(events.length, 1)
  assert.match(events[0].turn.error.message, /无效/)
  assert.doesNotMatch(JSON.stringify(events), /dummy-api-key/)
  const studio = new Studio({ history: [], state: () => ({}) }, () => {})
  studio.client = cli
  studio.connected = true
  studio.busy.host = true
  await studio.handle(events[0])
  assert.equal(studio.connected, false)
  assert.equal(cli.closed, true)
  assert.match(studio.messages.at(-1).text, /连接 Codex/)
})

// Optional integration test: only sends a dummy key to a loopback Responses fixture.
test(
  'native Codex uses the configured model, sends a temporary key and creates both roles',
  { skip: !process.env.DEVCAST_CODEX, timeout: 60000 },
  async (t) => {
    const f = await fixture()
    const original = process.env.DEVCAST_HOME
    process.env.DEVCAST_HOME = f.dir
    const calls = []
    const server = http.createServer(async (req, res) => {
      let raw = ''
      for await (const chunk of req) raw += chunk
      calls.push({ path: req.url, auth: req.headers.authorization, model: JSON.parse(raw).model })
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      const event = (e) => res.write('event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n')
      const response = { id: 'resp_abc', object: 'response', status: 'in_progress', output: [] }
      const item = {
        id: 'msg_abc',
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: 'OK', annotations: [] }],
      }
      event({ type: 'response.created', response })
      event({
        type: 'response.output_item.added',
        output_index: 0,
        item: { ...item, status: 'in_progress', content: [] },
      })
      event({ type: 'response.output_item.done', output_index: 0, item })
      event({ type: 'response.completed', response: { ...response, status: 'completed', output: [item] } })
      res.end()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    let complete
    const done = new Promise((resolve) => {
      complete = resolve
    })
    const cli = new Codex((e) => {
      if (e.type === 'done') complete(e.turn)
    })
    t.after(async () => {
      cli.close()
      server.close()
      if (original === undefined) delete process.env.DEVCAST_HOME
      else process.env.DEVCAST_HOME = original
      await f.clean()
    })
    const dirs = { engineer: path.join(f.dir, 'engineer'), host: path.join(f.dir, 'host') }
    for (const dir of Object.values(dirs)) await mkdir(dir)
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1'
    await cli.connect(dirs, false, { apiKey: 'mock-secret', baseUrl, model: 'test-model' })
    assert.ok(cli.threads.host && cli.threads.engineer && cli.threads.host !== cli.threads.engineer)
    const home = path.join(f.dir, 'providers', (await readdir(path.join(f.dir, 'providers')))[0])
    assert.doesNotMatch(await readFile(path.join(home, 'config.toml'), 'utf8'), /mock-secret/)
    assert.ok(!(await readdir(home)).includes('auth.json'))
    assert.equal((await cli.models()).defaults.model, 'test-model')
    await cli.input('host', 'ping')
    assert.equal((await done).status, 'completed')
    assert.deepEqual(calls, [{ path: '/v1/responses', auth: 'Bearer mock-secret', model: 'test-model' }])
  },
)
