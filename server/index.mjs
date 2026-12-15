import http from 'node:http'
import { watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { BrowserLogin } from './login.mjs'
import { root } from './project.mjs'
import { Library, pickDirectory } from './folders.mjs'
import { createReference } from './reference.mjs'
import { gameRecorder } from './playtest.mjs'
import { Studio } from './studio.mjs'
import { preferenceStore } from './preferences.mjs'

const dev = process.argv.includes('--dev')
const login = new BrowserLogin()
const port = Number(process.env.PORT || 5173)
const reference = createReference('http://127.0.0.1:' + port)
const clients = new Set()
const library = new Library(process.env.DEVCAST_HOME)
const sessions = new Map()
let project, studio
let watchers = [],
  timer
const changedFiles = new Set()
const currentState = () => ({ project: null, messages: [], ...studio?.state(), library: library.state() })
const update = (res) => res.write('data: ' + JSON.stringify(currentState()) + '\n\n')
function broadcast() {
  for (const res of clients) update(res)
}

async function activate(next) {
  const store = sessions.has(next.info.id) ? null : await preferenceStore(library.base, next.info.id)
  clearTimeout(timer)
  timer = null
  changedFiles.clear()
  for (const w of watchers) w.close()
  watchers = []
  if (studio?.connected) studio.disconnect('项目已切换，重新连接 Codex 即可继续')
  if (studio) {
    studio.inactive = true
    studio.project.cache.clear()
    studio.reels.clear()
  }
  project = next
  studio = sessions.get(next.info.id)
  if (studio) studio.project = next
  else {
    const instance = new Studio(
      next,
      () => {
        if (studio === instance) broadcast()
      },
      reference,
      store,
    )
    instance.init()
    sessions.set(next.info.id, instance)
    studio = instance
  }
  studio.inactive = false
  for (const role of ['host', 'engineer']) {
    const changed = (name) => {
      if (
        project !== next ||
        !name ||
        name.split(/[\\/]/).some((p) => p.startsWith('.') || ['node_modules', 'dist', 'build'].includes(p))
      )
        return
      if (role === 'engineer') changedFiles.add(name.replaceAll('\\', '/'))
      // Do not debounce indefinitely or lose earlier paths in a burst.
      if (timer) return
      const session = studio
      timer = setTimeout(() => {
        timer = null
        const files = [...changedFiles]
        changedFiles.clear()
        session
          .lock(async () => {
            if (project !== next) return
            const before = next.trees[0].sha
            const media = { preview: next.preview, assets: next.assets, artPages: next.artPages }
            await next.scan()
            if (files.length) session.mediaChanged(media, files)
            if (next.trees[0].dirty || before !== next.trees[0].sha)
              session.log('engineer', '预览已更新 · ' + (files.join('、') || name).slice(0, 300))
            session.emit()
          })
          .catch((e) => session.failure(e))
      }, 220)
    }
    if (role === 'engineer') studio.changed = changed
    try {
      const w = watch(
        project.dirs[role],
        { recursive: process.platform === 'win32' || process.platform === 'darwin' },
        (_, name) => changed(name),
      )
      w.on('error', () => studio.failure(Error('文件夹已移走或不可访问，可从项目菜单重新打开')))
      watchers.push(w)
    } catch {
      studio.failure(Error('无法监听该目录，请在工作树中手动刷新'))
    }
  }
  broadcast()
}

let opening = false
async function switchProject(body) {
  const origin = studio
  const change = async () => {
    if (studio !== origin) throw Error('当前项目已切换，请重试')
    if (origin && (Object.values(origin.busy).some(Boolean) || Object.keys(origin.queued).length))
      throw Error('请等待当前任务和参数保存完成，或先停止任务')
    const next = body.type === 'create' ? await library.create(body) : await library.open(body.path)
    if (origin && Object.values(origin.busy).some(Boolean)) throw Error('当前任务尚未结束，请稍后再打开')
    await library.remember(next)
    if (next.info.id !== project?.info.id) await activate(next)
    else {
      await project.scan()
      broadcast()
    }
    return next.info
  }
  if (origin) return origin.lock(change)
  // The first project has no Studio lock yet. Only one tab may create/open it.
  if (opening) throw Error('正在打开项目，请稍候')
  opening = true
  try {
    return await change()
  } finally {
    opening = false
  }
}
const server = http.createServer((req, res) =>
  handle(req, res).catch((error) => {
    if (res.headersSent) return res.end()
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: error.message.slice(0, 800) }))
  }),
)
const config = { root, logLevel: 'warn' }
const { build, createServer: viteServer } =
  dev || !process.argv.includes('--built') ? await import('vite') : {}
const vite = dev
  ? await viteServer({
      ...config,
      server: {
        middlewareMode: true,
        hmr: { server },
        watch: { ignored: ['**/.devcast/**', '**/.local/**'] },
        fs: { deny: ['.env*', '**/.git/**', '**/.devcast/**', '**/.local/**'] },
      },
    })
  : null
if (!dev && !process.argv.includes('--built')) await build(config)
const restore = process.argv.includes('--restore-broadcast')
const initial = await library.start({ resume: restore })
if (initial) await activate(initial)
if (restore && studio) {
  const snapshot = JSON.parse(await readFile(path.join(library.base, 'broadcast.json'), 'utf8'))
  studio.restoreBroadcast(snapshot)
}

const mime = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  mjs: 'text/javascript',
  jpeg: 'image/jpeg',
  ogg: 'audio/ogg',
  woff: 'font/woff',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
  ico: 'image/x-icon',
  wav: 'audio/wav',
  json: 'application/json',
}
async function handle(req, res) {
  const host = req.headers.host
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) return res.writeHead(403).end()
  const url = new URL(req.url, 'http://' + host)
  const send = (data) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(data))
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  if (url.pathname.startsWith('/api/')) {
    if (req.headers.origin && req.headers.origin !== 'http://' + host) return res.writeHead(403).end()
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.writeHead(403).end()
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      clients.add(res)
      update(res)
      res.on('close', () => clients.delete(res))
      return
    }
    if (url.pathname === '/api/state') return send(currentState())
    if (!project && url.pathname !== '/api/projects') throw Error('请先新建或打开项目')
    if (url.pathname === '/api/models' && req.method === 'GET') {
      if (url.searchParams.get('project') !== project.info.id) throw Error('项目已切换，请重试')
      return send(await studio.models(url.searchParams.get('refresh') === '1'))
    }
    if (url.pathname === '/api/shot') {
      if (url.searchParams.get('project') !== project.info.id) return res.writeHead(404).end()
      const index = url.searchParams.get('index')
      if (!/^(0|[1-9]\d?)$/.test(index)) return res.writeHead(404).end()
      const frame = studio.reels.get(url.searchParams.get('reel'))?.frames[Number(index)]
      if (!frame) return res.writeHead(404).end()
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Cache-Control', 'private, max-age=3600, immutable')
      return res.end(Buffer.from(frame.image.split(',')[1], 'base64'))
    }
    if (url.pathname === '/api/still') {
      if (url.searchParams.get('project') !== project.info.id) return res.writeHead(404).end()
      const image = await reference.still(project, url.searchParams.get('version') || '')
      if (!image) return res.writeHead(204).end()
      res.setHeader('Content-Type', 'image/jpeg')
      return res.end(Buffer.from(image.split(',')[1], 'base64'))
    }
    if (url.pathname === '/api/diff') return send({ diff: await project.patch(url.searchParams.get('ref')) })
    if (
      ['/api/action', '/api/projects', '/api/playtest', '/api/login'].includes(url.pathname) &&
      req.method === 'POST' &&
      req.headers['content-type'] === 'application/json'
    ) {
      const feedback = url.pathname === '/api/playtest'
      const limit = feedback ? 6800000 : 20000
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > limit) throw Error('请求过长')
      }
      let body
      try {
        body = JSON.parse(raw)
      } catch {
        throw Error('请求格式有误')
      }
      if (url.pathname === '/api/login') {
        if (body.type === 'cancel') return send(login.check(body.ticket, true))
        if (body.type === 'check') return send(login.check(body.ticket))
        if (body.type !== 'start' || body.projectId !== project.info.id || studio.client)
          throw Error('请先断开当前会话，再登录。')
        return send(await login.start(root))
      }
      if (body.projectId !== (project?.info.id ?? null)) throw Error('项目已切换，请刷新后重试')
      if (feedback !== (body.type === 'playtest')) throw Error('请求类型不匹配')
      if (url.pathname === '/api/projects') {
        if (body.type === 'pick') return send({ path: await pickDirectory(body.start, body.create) })
        if (!['create', 'open'].includes(body.type)) throw Error('未知项目操作')
        return send({ project: await switchProject(body) })
      }
      await studio.action(body)
      return send(body.type === 'connect' ? { ok: true, visualHost: true } : { ok: true })
    }
    return res.writeHead(404).end()
  }
  if (url.pathname.startsWith('/play/')) {
    const [, , id, ref, ...parts] = url.pathname.split('/')
    if (!project || id !== project.info.id) return res.writeHead(404).end()
    const file = decodeURIComponent(parts.join('/'))
    try {
      const content = await project.content(ref, file)
      const type = mime[file.split('.').pop()]
      res.setHeader('Content-Type', type || 'application/octet-stream')
      const assets = 'http://' + host + '/play/' + id + '/' + ref + '/'
      res.setHeader('Access-Control-Allow-Origin', 'null')
      res.setHeader(
        'Content-Security-Policy',
        [
          'sandbox allow-scripts',
          "default-src 'none'",
          "script-src 'unsafe-inline' " + assets,
          "style-src 'unsafe-inline' " + assets,
          'img-src data: blob: ' + assets,
          'media-src blob: ' + assets,
          'connect-src ' + assets,
          'font-src data: ' + assets,
          "frame-ancestors 'self'",
        ].join('; '),
      )
      if (file === 'index.html' && url.searchParams.get('devcast') === 'playtest-v1') {
        // Instrument only the interactive page, never reference renders or game files.
        const html = content.toString('utf8')
        const insert = html.search(/<script[\s>]/i)
        const helper = '<script>;(' + gameRecorder.toString() + ')()</script>'
        return res.end(insert < 0 ? html + helper : html.slice(0, insert) + helper + html.slice(insert))
      }
      if (ref !== 'working') res.setHeader('Cache-Control', 'private, max-age=86400, immutable')
      res.end(content)
    } catch {
      res.writeHead(404).end()
    }
    return
  }
  if (dev) return vite.middlewares(req, res)
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
  if (!/^(?:index\.html|logo\.svg|assets\/[\w.-]+)$/.test(file)) return res.writeHead(404).end()
  try {
    const content = await readFile(path.join(root, 'dist', file))
    res.setHeader('Content-Type', mime[file.split('.').pop()] || 'application/octet-stream')
    const voice = Number(process.env.DEVCAST_VOICE_PORT)
    if (file === 'index.html' && Number.isInteger(voice) && voice > 0 && voice <= 65535)
      return res.end(
        content.toString().replace('<head>', '<head><meta name="devcast-voice" content="' + voice + '">'),
      )
    res.end(content)
  } catch {
    res.writeHead(404).end()
  }
}

setInterval(() => {
  for (const res of clients) res.write(': keep-alive\n\n')
}, 20000).unref()
server.listen(port, '127.0.0.1', () => console.log('DevCast   http://127.0.0.1:' + port))
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    login.close()
    studio?.client?.close()
    process.exit(0)
  })
