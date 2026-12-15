import React, { useState, useEffect, useRef, useReducer } from 'react'
import {
  Camera,
  Mic,
  MicOff,
  History,
  Download,
  Play,
  Square,
  WandSparkles,
  ChevronLeft,
  Trash2,
  Check,
  LoaderCircle,
  Flag,
  ChevronDown,
  Copy,
  Clock3,
  Plus,
} from 'lucide-react'
import { IconButton, RecordingStatus, clock } from '../Controls'
import { closestFrame, feedbackContext, report, duration, id, handoff, selectedNotes } from './context.mjs'
import { saveSession, getSession, listSessions, getAudioBlob, deleteSession } from './database.ts'
import { Recorder, transcribe, downloadZip, voiceReady } from './recorder.mjs'
import './playtest.css'

export default function Playtest({
  s,
  visible,
  enterGame,
  act,
  notify,
  open,
  tryLatest,
  recording,
  onRecording,
  launch,
  onStart,
  newBuild,
}) {
  const [session, choose] = useState(null)
  const [mic, toggleMic] = useState(true)
  const [busy, working] = useState('')
  const [issue, warn] = useState('')
  const [available, ready] = useState(null)
  const [history, setHistory] = useState([])
  const [url, audio] = useState('')
  const [inspect, setInspect] = useState(null)
  const [confirm, ask] = useState(false)
  const [review, showReview] = useState(false)
  const [, update] = useReducer((n) => n + 1, 0)
  const recorder = useRef(null),
    pending = useRef(null),
    job = useRef(null),
    release = useRef(null),
    content = useRef(null),
    audioPlayer = useRef(null)
  const active = session?.status === 'recording'
  // A version invitation opens a fresh setup. Existing recordings and notes
  // stay in history. Never replace an active session or an in-flight save.
  const opened = useRef(launch)
  useEffect(() => {
    if (opened.current === launch || busy || active) return
    opened.current = launch
    choose(null)
    ask(false)
    warn('')
    setInspect(null)
  }, [launch, busy, active])
  const refresh = async () =>
    setHistory(
      (await listSessions()).filter(
        (row) => row.projectId === s.project.id && row.projectPath === s.trees[0].dir,
      ),
    )
  const save = () => {
    update()
    if (active && recorder.current) recorder.current.persist(() => saveSession(session))
    else saveSession(session).catch((e) => warn(e.message))
  }
  const run = (label, fn) => {
    if (pending.current) return
    working(label)
    warn('')
    const operation = Promise.resolve()
      .then(fn)
      .catch((e) => {
        if (e.name !== 'AbortError')
          warn(
            e.name === 'NotAllowedError'
              ? '未获得麦克风许可，关闭语音反馈也能试玩。'
              : e.name === 'NotFoundError'
                ? '未找到麦克风，可以关闭语音反馈后试玩。'
                : e.message,
          )
      })
      .finally(() => {
        if (pending.current !== operation) return
        pending.current = null
        working('')
      })
    pending.current = operation
    return operation
  }
  useEffect(() => {
    if (!visible) return
    refresh().catch((e) => warn(e.message))
    voiceReady().then(ready)
  }, [visible, session?.id])
  useEffect(() => {
    const stop = () => {
      recorder.current?.stop().catch(() => {})
      job.current?.abort()
    }
    window.addEventListener('pagehide', stop)
    return () => {
      stop()
      window.removeEventListener('pagehide', stop)
    }
  }, [])
  useEffect(() => {
    audio('')
    if (!session || active || !session.audio) return
    let done = false,
      src
    getAudioBlob(session.id)
      .then((blob) => {
        if (!done && blob.size) {
          src = URL.createObjectURL(blob)
          audio(src)
        }
      })
      .catch((e) => warn(e.message))
    return () => {
      done = true
      if (src) URL.revokeObjectURL(src)
    }
  }, [session?.id, active, active ? 0 : session?.audio?.bytes])
  const start = () =>
    run('启动中', async () => {
      release.current = enterGame()
      const next = {
        id: id('session'),
        projectName: s.project.name,
        projectId: s.project.id,
        projectPath: s.trees[0].dir,
        status: 'recording',
        events: [],
        frames: [],
        notes: [],
        transcript: [],
      }
      const engine = new Recorder(next, update, warn)
      recorder.current = engine
      try {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        if (engine.abort.signal.aborted) return
        await engine.start(mic, onRecording)
        if (engine.abort.signal.aborted) return
        choose(next)
        onStart()
        showReview(false)
        engine.game?.focus()
      } catch (e) {
        release.current?.()
        await engine.stop()
        recorder.current = null
        throw e
      }
    })
  const recognize = async (record) => {
    job.current = new AbortController()
    const timeout = setTimeout(
      () => job.current?.abort(new Error('转录等待超时，录音已保留，可稍后重试')),
      300000,
    )
    working('本机转录中')
    try {
      await transcribe(record, job.current.signal)
      ready(true)
      if (!record.transcript.length) warn('没有识别到语音。可播放原音并补充文字。')
    } finally {
      clearTimeout(timeout)
      job.current = null
      update()
    }
  }
  const stop = () => {
    const engine = recorder.current
    if (!engine || !active) return
    // Stop the microphone immediately, even during a partial transcription.
    // Finish that request before uploading the complete audio for this session.
    const previous = pending.current
    pending.current = null
    recorder.current = null
    const saved = engine.stop()
    onRecording(false)
    setInspect(null)
    showReview(!session.audio && !session.notes.length)
    content.current?.scrollTo({ top: 0 })
    return run('正在保存', async () => {
      try {
        await saved
      } finally {
        release.current?.()
        update()
      }
      await previous
      if (session.audio?.bytes) {
        warn('')
        await recognize(session)
      } else if (session.audio) warn('没有录到声音。可以补充文字，或检查麦克风后再试。')
    })
  }
  const marker = () =>
    run('添加文字', async () => {
      let note
      if (active) note = await recorder.current.marker()
      else {
        const f = inspect || session.frames.at(-1)
        note = {
          id: id('note'),
          at: f?.at || session.endedAt || session.startedAt,
          frameId: f?.id,
          source: 'manual',
          text: '',
        }
        session.notes.push(note)
        save()
      }
      setInspect(null)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const field = document.getElementById(note?.id)
          field?.focus({ preventScroll: true })
          field?.scrollIntoView({ block: 'nearest' })
        }),
      )
    })
  const send = () =>
    run('正在提交反馈', async () => {
      if (active) await recorder.current?.writes
      const payload = handoff(session)
      if (payload.notes.length > 60) throw Error('每批最多发送 60 条，请取消部分勾选后分批发送')
      if (!payload.notes.length) throw Error('请先写下想改进的地方')
      await act(payload, true)
      const ids = new Set(payload.notes.map((n) => n.id))
      for (const n of session.notes) if (ids.has(n.id)) n.sent = true
      session.lastSentHead = s.history[0].sha
      await saveSession(session)
      notify('工程 Codex 已收到 ' + ids.size + ' 条反馈')
      update()
      if (active) recorder.current?.game?.focus()
    })
  const iterate = () => (s.connected ? send() : open('settings', { iterate: send }))
  const load = (row) =>
    run('打开中', async () => {
      const item = await getSession(row.id)
      if (!item || item.projectId !== s.project.id) throw Error('找不到这场记录')
      if (item.status === 'recording') {
        item.status = 'interrupted'
        item.endedAt = Math.max(item.startedAt, item.frames.at(-1)?.at || 0, item.events.at(-1)?.at || 0)
        if (item.audio) item.audio.bytes = (await getAudioBlob(item.id)).size
      }
      choose(item)
      showReview(!item.audio && !item.notes.length)
      setInspect(null)
      ask(false)
    })
  useEffect(() => {
    if (!active) return
    const shortcut = (e) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyY') {
        e.preventDefault()
        stop()
      }
    }
    window.addEventListener('keydown', shortcut)
    window.addEventListener('devcast:playtest-stop', stop)
    return () => {
      window.removeEventListener('keydown', shortcut)
      window.removeEventListener('devcast:playtest-stop', stop)
    }
  })
  // Keep the editor in view when the action bar or the mobile keyboard grows.
  useEffect(() => {
    const body = content.current
    if (!body || !visible) return
    const observer = new ResizeObserver(() => {
      const field = body.querySelector('textarea:focus')
      field?.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(body)
    return () => observer.disconnect()
  }, [visible, session?.id])
  if (!visible) return null
  const actions = session ? selectedNotes(session) : []
  const delivered = !!session?.notes.length && session.notes.every((n) => n.sent)
  const feedbackHint = actions.length
    ? '将发送 ' +
      actions.length +
      ' 条反馈、相关操作和最多 8 张图。' +
      (session.audio ? '原音留在本机。' : '')
    : session?.notes.some((n) => !n.sent && n.text.trim())
      ? '勾选要交给工程的反馈。'
      : ''
  const emptyHint = {
    mic: '直接说出想改的地方，结束试玩后会自动整理。',
    muted: '麦克风已静音，恢复后再说，也可以点「补充文字」。',
    lost: '录音已中断，可以点「补充文字」继续记录意见。',
    game: '麦克风已关闭，可以点「补充文字」记录意见。',
  }[recording]
  const frame = inspect || session?.frames.at(-1)
  const warning = issue && (
    <div className="vt-warning" role="status">
      {issue}
    </div>
  )
  return (
    <section className="vt">
      {!session ? (
        <div className="vt-body">
          <div className="vt-intro">
            <h2>记录试玩</h2>
            <p>
              {mic ? '边玩边说想改的地方，结束后自动转成文字。' : '试玩时可以随时补充文字。'}
              点「迭代修改」，工程 Codex 就会根据反馈修改游戏，解说会展示相关截图。
            </p>
            <button
              className={'vt-mic ' + (mic ? 'enabled' : '')}
              onClick={() => toggleMic(!mic)}
              aria-pressed={mic}
              aria-label="录制麦克风"
              disabled={!!busy}
            >
              {mic ? <Mic size={17} /> : <MicOff size={17} />}
              <span>
                语音反馈
                {mic && (
                  <small>
                    {available === false ? '本机转录未就绪，可回听录音' : '麦克风原音只保存在本机'}
                  </small>
                )}
              </span>
              <span className="spacer" />
              <i className="switch" aria-hidden="true" data-on={mic}>
                <b />
              </i>
            </button>
            <button className="vt-primary" onClick={start} disabled={!!busy || !s.preview}>
              <Play size={15} fill="currentColor" />
              {busy || (s.preview ? (mic ? '开始试玩并录音' : '开始试玩') : '等待游戏入口')}
            </button>
          </div>
          {warning}
          {!!history.length && (
            <div className="row vt-history">
              <History size={15} />
              试玩历史
            </div>
          )}
          {history.map((row) => (
            <button className="vt-row" key={row.id} disabled={!!busy} onClick={() => load(row)}>
              <Clock3 size={16} />
              <span>
                {new Date(row.startedAt).toLocaleDateString()}　{clock(row.startedAt)}
                <small>
                  {row.notes.length} 条意见{row.audio ? ' · 有录音' : ''}
                </small>
              </span>
              <span className="spacer" />
              <code>{row.endedAt ? duration(row.endedAt - row.startedAt) : '恢复记录'}</code>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="vt-toolbar row">
            {!active && (
              <IconButton
                label="返回试玩历史"
                disabled={!!busy}
                onClick={() => {
                  choose(null)
                  warn('')
                  ask(false)
                  setInspect(null)
                }}
              >
                <ChevronLeft />
              </IconButton>
            )}
            {active ? (
              <RecordingStatus status={recording} />
            ) : (
              <span>{session.status === 'interrupted' ? '已恢复' : '试玩回顾'}</span>
            )}
            <code>{duration((session.endedAt || Date.now()) - session.startedAt)}</code>
            <div className="spacer" />
            {active ? (
              session.audio && (
                <button
                  className="vt-link"
                  disabled={!!busy || !session.audio.bytes}
                  onClick={() =>
                    run('准备录音', async () => {
                      await recorder.current.writes
                      await recognize(session)
                    })
                  }
                >
                  转录到这里
                </button>
              )
            ) : (
              <>
                <IconButton
                  label="复制试玩报告"
                  onClick={() =>
                    run('复制中', async () => {
                      await navigator.clipboard.writeText(report(session))
                      notify('已复制试玩报告')
                    })
                  }
                >
                  <Copy />
                </IconButton>
                <IconButton label="导出反馈 ZIP" onClick={() => run('导出中', () => downloadZip(session))}>
                  <Download />
                </IconButton>
                <IconButton label="删除本机记录" disabled={!!busy} onClick={() => ask(!confirm)}>
                  <Trash2 />
                </IconButton>
              </>
            )}
          </div>
          <div className="vt-body" ref={content}>
            {confirm && (
              <div className="vt-warning row">
                <span>删除浏览器中的这场记录？{session.audio && '本机转录服务保存的副本会保留。'}</span>
                <button
                  onClick={() =>
                    run('删除中', async () => {
                      await deleteSession(session.id)
                      ask(false)
                      choose(null)
                    })
                  }
                >
                  确认删除
                </button>
                <button onClick={() => ask(false)}>取消</button>
              </div>
            )}
            {session.lastSentHead && !(active && tryLatest) && (
              <div className="vt-result" role="status">
                {s.busy.engineer
                  ? '工程 Codex 正在处理反馈'
                  : s.history[0].sha !== session.lastSentHead
                    ? '有新版本可试玩 · ' + s.history[0].sha.slice(0, 8)
                    : s.trees[0].dirty
                      ? '工程有未提交的修改，可在直播解说中查看进度'
                      : '反馈已送达，详情见直播解说'}
              </div>
            )}
            <button
              className="vt-summary"
              aria-label="查看采样画面"
              aria-expanded={review}
              onClick={() => {
                showReview(!review)
                setInspect(null)
              }}
            >
              {frame?.screenshot && !review ? (
                <img src={frame.screenshot} alt="最新采样" />
              ) : (
                <Camera size={15} />
              )}
              <span>
                {session.frames.filter((f) => f.screenshot).length} 张截图 · {session.events.length} 次操作
              </span>
              <span className="spacer" />
              <ChevronDown size={15} />
            </button>
            {review && (
              <div className="vt-review">
                {frame?.screenshot ? (
                  <div className="vt-shot">
                    <img alt="试玩画面" src={frame.screenshot} />
                    <code>{duration(frame.at - session.startedAt)}</code>
                  </div>
                ) : (
                  <div className="vt-preview">
                    {!frame ? '等待游戏画面' : '当前画面无法读取，已保留操作记录'}
                  </div>
                )}
                {session.frames.length > 1 && (
                  <input
                    className="vt-range"
                    aria-label="浏览采样画面"
                    type="range"
                    min={0}
                    max={session.frames.length - 1}
                    value={session.frames.indexOf(frame)}
                    onChange={(e) => setInspect(session.frames[+e.target.value])}
                  />
                )}
                <div className="vt-actions">
                  <code>{(frame?.version || session.head).slice(0, 12)}</code>
                  {inspect ? (
                    <button onClick={() => setInspect(null)}>返回最新画面</button>
                  ) : (
                    session.frames.length > 1 && '拖动查看采样画面'
                  )}
                </div>
              </div>
            )}
            {url && (
              <>
                <audio controls ref={audioPlayer} src={url} aria-label="试玩原音" />
                <button
                  className="vt-link"
                  disabled={!!busy}
                  onClick={() => run('转录中', () => recognize(session))}
                >
                  {session.transcription === 'complete' ? '重新转录' : '本机转录 / 重试'}
                </button>
              </>
            )}
            {warning}
            <div className="row vt-history">
              <Flag size={15} />
              试玩意见{!!session.notes.length && ' · ' + session.notes.length}
              <span className="spacer" />
              <button className="vt-link" disabled={!!busy} onClick={marker}>
                <Plus size={14} />
                补充文字
              </button>
            </div>
            {!session.notes.length && !busy && !issue && (
              <p className="vt-empty">
                {active ? emptyHint : '还没有反馈。可补充文字，也可以展开截图选择对应画面。'}
              </p>
            )}
            {session.notes
              .slice()
              .reverse()
              .map((n) => {
                const photo = closestFrame(session, n)
                return (
                  <div className="vt-note" key={n.id}>
                    <div className="row">
                      {n.sent ? (
                        <span className="accent row">
                          <Check size={14} />
                          已发送
                        </span>
                      ) : (
                        <input
                          type="checkbox"
                          aria-label="选中这条反馈"
                          disabled={!!busy}
                          checked={n.selected !== false}
                          onChange={(e) => {
                            n.selected = e.target.checked
                            save()
                          }}
                        />
                      )}
                      <button
                        onClick={() => {
                          setInspect(photo)
                          showReview(true)
                          if (audioPlayer.current)
                            audioPlayer.current.currentTime = Math.max(
                              0,
                              (n.at - session.audio.startedAt) / 1000,
                            )
                          content.current?.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                      >
                        <code>{duration(n.at - session.startedAt)}</code>
                        {n.source === 'voice' ? '语音' : '文字'}
                      </button>
                      <span className="spacer" />
                      {photo?.screenshot && (
                        <button
                          className="note-shot"
                          aria-label="查看关联画面"
                          onClick={() => {
                            setInspect(photo)
                            showReview(true)
                            content.current?.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                        >
                          <img src={photo.screenshot} alt="关联画面" />
                        </button>
                      )}
                    </div>
                    {n.sent ? (
                      <div className="sent-note">{n.text}</div>
                    ) : (
                      <textarea
                        id={n.id}
                        disabled={n.sent || !!busy}
                        aria-label="试玩意见"
                        maxLength={1600}
                        value={n.text}
                        placeholder="这里希望怎么改？"
                        onChange={(e) => {
                          n.text = e.target.value
                          n.edited = true
                          save()
                        }}
                      />
                    )}
                    <details>
                      <summary>附近操作</summary>
                      <p>{feedbackContext(session, n) || '没有附近的操作'}</p>
                    </details>
                  </div>
                )
              })}
          </div>
          <div className="vt-footer">
            {active && tryLatest && (
              <button
                className="vt-latest"
                disabled={!!busy}
                onClick={() => {
                  setInspect(null)
                  tryLatest()
                }}
              >
                {s.trees[0].dirty ? '加载最新改动' : '试玩新版'} <small>会重载游戏，继续记录</small>
              </button>
            )}
            {busy && (
              <div className="row">
                <LoaderCircle className="spin" size={14} />
                {busy}
                {job.current && (
                  <button className="vt-link" onClick={() => job.current?.abort()}>
                    停止等待
                  </button>
                )}
              </div>
            )}
            {!busy && feedbackHint && <p>{feedbackHint}</p>}
            {active ? (
              <>
                {!!actions.length && (
                  <button className="vt-early" disabled={!!busy} onClick={iterate}>
                    提前交给工程
                  </button>
                )}
                <button
                  className="vt-primary vt-stop"
                  data-mic={recording === 'mic'}
                  title="Ctrl+Shift+Y"
                  onClick={stop}
                >
                  <Square size={13} fill="currentColor" />
                  结束试玩
                </button>
              </>
            ) : newBuild && delivered ? (
              <button className="vt-primary" disabled={!!busy} onClick={newBuild}>
                <Play size={15} />
                试玩新版
              </button>
            ) : delivered ? (
              <div className="vt-delivered row" role="status">
                <Check size={16} />
                已交给工程 Codex
              </div>
            ) : (
              <button
                className="vt-primary vt-iterate"
                disabled={!!busy || !actions.length}
                onClick={iterate}
              >
                <WandSparkles size={17} />
                迭代修改
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
