// The parent owns microphone and storage. Only the visible game may supply
// samples, and the frame never receives browser storage or microphone access.
import { saveSession, saveEvent, saveFrame, saveAudioChunk, getAudioBlob } from './database.ts'
import { id, mergeTranscript, report } from './context.mjs'
import { strToU8, zipSync } from 'fflate'

const visibleGame = () =>
  [...document.querySelectorAll('iframe[data-playtest]')].find((node) => node.getClientRects().length)
const voicePort = globalThis.document?.querySelector('meta[name="devcast-voice"]')?.content || '4318'
const voiceUrl = 'http://127.0.0.1:' + voicePort
export async function voiceReady() {
  try {
    const result = await fetch(voiceUrl + '/health', { signal: AbortSignal.timeout(2200), redirect: 'error' })
    const data = await result.json()
    return data.service === 'vibe-iter-whisper' && data.ready
  } catch {
    return false
  }
}
export async function transcribe(session, signal) {
  signal.throwIfAborted()
  if (!(await voiceReady())) throw Error('本机转录未就绪。启动 Whisper 后可重试，或听原音补充文字。')
  const audio = await getAudioBlob(session.id)
  if (!audio.size) throw Error('本次没有录到声音')
  const request = async (route, options = {}) => {
    const r = await fetch(voiceUrl + '/sessions/' + session.id + '/' + route, {
      ...options,
      signal,
      redirect: 'error',
    })
    if (!r.ok) throw Error('本机转录失败，状态码 ' + r.status)
    return r.json()
  }
  await request('audio', { method: 'POST', body: audio, headers: { 'Content-Type': 'audio/webm' } })
  await request('transcribe', { method: 'POST' })
  while (true) {
    signal.throwIfAborted()
    await new Promise((resolve) => setTimeout(resolve, 950))
    const job = await request('transcription')
    if (job.status === 'error') throw Error(job.error || '本机转录失败')
    if (job.status === 'complete') {
      signal.throwIfAborted()
      mergeTranscript(session, job.segments)
      session.transcription = 'complete'
      await saveSession(session)
      return
    }
  }
}
export async function downloadZip(session) {
  const audio = await getAudioBlob(session.id)
  const { projectName, projectId, projectPath, head, startedAt, endedAt, url, transcription } = session
  const handoff = {
    projectName,
    projectId,
    projectPath,
    head,
    startedAt,
    endedAt,
    url,
    transcription,
    sessionId: session.id,
    exportedAt: Date.now(),
    audioAvailable: !!audio.size,
  }
  const data = {
    'session.json': strToU8(JSON.stringify(session, null, 2)),
    'report.md': strToU8(report(session)),
    'HANDOFF.json': strToU8(JSON.stringify(handoff, null, 2)),
    'HANDOFF.md': strToU8(
      '请先核对试玩记录对应的项目、工作树和版本，再综合处理反馈并验证。截图和操作记录仅供定位。\n\n' +
        projectPath +
        '\n\n' +
        head +
        '\n\n' +
        url,
    ),
  }
  if (audio.size) data['audio.webm'] = new Uint8Array(await audio.arrayBuffer())
  for (const frame of session.frames) {
    if (frame.screenshot)
      data['screenshots/' + frame.id + '.jpg'] = Uint8Array.from(atob(frame.screenshot.split(',')[1]), (ch) =>
        ch.charCodeAt(0),
      )
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([zipSync(data, { level: 0 })], { type: 'application/zip' }))
  link.download =
    'DevCast_试玩_' +
    projectName.replace(/[^\w\u4e00-\u9fff-]/g, '_') +
    '_' +
    head.slice(0, 8) +
    '_' +
    Date.now() +
    '.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

export class Recorder {
  constructor(session, update, warn) {
    this.session = session
    this.update = update
    this.warn = warn
    this.pending = new Map()
    this.writes = Promise.resolve()
    this.abort = new AbortController()
  }
  persist(fn) {
    this.writes = this.writes.then(fn).catch(() => {
      this.warn('无法保存到浏览器，请检查剩余空间并尽快导出。')
    })
  }
  post(action, request) {
    this.game?.contentWindow?.postMessage(
      { type: 'devcast:record', id: this.session.id, action, request },
      '*',
    )
  }
  attach(force = false) {
    const node = visibleGame()
    if (node === this.game && !force) return
    this.post('stop')
    this.game = node
    if (node) this.post('start')
  }
  async start(mic, onRecording) {
    const s = this.session
    if (mic) {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
        throw Error('浏览器不支持录音，请使用文字模式')
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, channelCount: 1 },
        video: false,
      })
      if (this.abort.signal.aborted) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stream = stream
      this.recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64000, mimeType: 'audio/webm' })
      let sequence = 0
      this.recorder.ondataavailable = ({ data }) => {
        if (!data.size) return
        const index = sequence++,
          at = Date.now()
        this.persist(async () => {
          await saveAudioChunk({ id: s.id + '-' + index, sessionId: s.id, sequence: index, at, blob: data })
          s.audio.bytes += data.size
          await saveSession(s)
        })
      }
    }
    const game = visibleGame()
    if (!game) throw Error('请先打开可操作的游戏画面')
    s.startedAt = Date.now()
    s.url = game.src
    s.head = game.dataset.head
    if (mic) s.audio = { startedAt: s.startedAt, bytes: 0 }
    await saveSession(s)
    if (this.abort.signal.aborted) return
    const { signal } = this.abort
    if (this.recorder) {
      const track = this.stream.getAudioTracks()[0]
      const reportMic = () => {
        if (track.readyState !== 'live' || this.recorder.state === 'inactive') {
          onRecording('lost')
          this.warn('录音已中断，已录的部分仍可回听。')
        } else onRecording(track.muted || !track.enabled ? 'muted' : 'mic')
      }
      for (const type of ['mute', 'unmute', 'ended']) track.addEventListener(type, reportMic, { signal })
      this.recorder.addEventListener('stop', reportMic, { signal })
      this.recorder.addEventListener(
        'error',
        () => {
          onRecording('lost')
          this.warn('录音设备出错，请结束试玩并检查原音')
        },
        { signal },
      )
      s.audio.startedAt = Date.now()
      this.recorder.start(1000)
      reportMic()
    } else onRecording('game')
    const event = (data) => {
      const e = { ...data, id: id('event'), at: Date.now(), sequence: s.events.length }
      s.events.push(e)
      this.persist(() => saveEvent(s.id, e))
    }
    window.addEventListener(
      'message',
      ({ source, data }) => {
        if (
          !this.game ||
          source !== this.game.contentWindow ||
          data?.session !== s.id ||
          data.type !== 'devcast:playtest' ||
          document.hidden ||
          !this.game.getClientRects().length
        )
          return
        if (data.shortcut === 'stop') window.dispatchEvent(new Event('devcast:playtest-stop'))
        if (data.event) {
          const { type, key, x, y, canvas, target, dy } = data.event
          if (
            !['pointermove', 'pointerdown', 'pointerup', 'click', 'wheel', 'keydown', 'keyup'].includes(type)
          )
            return
          event({
            type,
            key: typeof key === 'string' ? key.slice(0, 20) : undefined,
            x: Number.isFinite(x) ? x : undefined,
            y: Number.isFinite(y) ? y : undefined,
            canvas:
              Array.isArray(canvas) && canvas.length === 4 && canvas.every(Number.isFinite)
                ? canvas
                : undefined,
            target: typeof target === 'string' ? target.slice(0, 70) : undefined,
            dy: Number.isFinite(dy) ? dy : undefined,
          })
        }
        if (data.frame) {
          const { width, height, screenshot, reason } = data.frame
          if (!Number.isFinite(width) || !Number.isFinite(height)) return
          const frame = {
            id: id('frame'),
            at: Date.now(),
            width,
            height,
            reason: String(reason).slice(0, 12),
            version: this.game.dataset.playtest,
            prefs: this.game.dataset.prefs ? JSON.parse(this.game.dataset.prefs) : null,
          }
          if (
            typeof screenshot === 'string' &&
            screenshot.length < 800000 &&
            /^data:image\/jpeg;base64,\/9j\/[\w+/=]+$/.test(screenshot)
          )
            frame.screenshot = screenshot
          s.frames.push(frame)
          this.persist(async () => {
            await saveFrame(s.id, frame)
            await saveSession(s)
          })
          this.pending.get(data.request)?.(frame)
          this.update()
        }
      },
      { signal },
    )
    window.addEventListener(
      'devcast:gamekey',
      (e) => {
        if (!this.game?.getClientRects().length || document.hidden) return
        event(e.detail)
        if (e.detail.type === 'keydown' && (s.frames.at(-1)?.at || 0) < Date.now() - 1100)
          this.post('capture')
      },
      { signal },
    )
    document.addEventListener(
      'load',
      (e) => {
        if (e.target === visibleGame()) this.attach(true)
      },
      { capture: true, signal },
    )
    this.attach()
    this.timer = setInterval(() => {
      this.attach()
      this.update()
    }, 500)
  }
  async marker() {
    const s = this.session
    const at = Date.now()
    this.attach()
    const request = id('capture')
    const frame = await new Promise((resolve) => {
      if (!this.game) return resolve()
      this.pending.set(request, resolve)
      this.post('capture', request)
      setTimeout(resolve, 750)
    })
    this.pending.delete(request)
    if (this.abort.signal.aborted) return
    const note = { id: id('note'), text: '', source: 'manual', at, frameId: frame?.id }
    s.notes.push(note)
    this.persist(() => saveSession(s))
    this.update()
    return note
  }
  async stop() {
    const s = this.session
    if (this.abort.signal.aborted) return
    this.abort.abort()
    clearInterval(this.timer)
    this.post('stop')
    s.endedAt = Date.now()
    s.status = 'finished'
    const recorder = this.recorder
    const stopped =
      recorder &&
      recorder.state !== 'inactive' &&
      new Promise((resolve) => {
        recorder.addEventListener('stop', resolve, { once: true })
        recorder.stop()
      })
    this.stream?.getTracks().forEach((track) => track.stop())
    if (stopped) await stopped
    await this.writes
    if (s.url) await saveSession(s)
  }
}
