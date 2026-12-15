import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import './style.css'
import { Header, Settings, Instructions } from './ui'
import { ProjectDialog, ProjectStart } from './Projects'
import Preview from './Preview'
import Engineering from './Engineering'
import { Gallery } from './Broadcast.jsx'
import Chat from './Chat'
import { forDisplay, legacyOpening, mediaVersion, broadcastFrames } from './broadcast.mjs'
import './projects.css'

function App() {
  const [s, set] = useState(null)
  const [offline, disconnected] = useState(false)
  useEffect(() => {
    const events = new EventSource('/api/events')
    let paint, latest
    events.onmessage = ({ data }) => {
      latest = data
      if (paint) return
      paint = requestAnimationFrame(() => {
        paint = null
        disconnected(false)
        const state = JSON.parse(latest)
        state.messages = state.messages.map(forDisplay)
        set(state)
      })
    }
    events.onerror = () => disconnected(true)
    return () => {
      events.close()
      cancelAnimationFrame(paint)
    }
  }, [])
  useEffect(() => {
    if (!s?.project) window.chrome?.webview?.postMessage('idle')
  }, [s?.project?.id])
  if (!s)
    return (
      <div className="splash">
        <img width="42" src="/logo.svg" alt="" />
        DevCast<small>{offline ? '正在重新连接本地服务…' : '正在打开工作台…'}</small>
      </div>
    )
  if (!s.project) return <ProjectStart state={s} offline={offline} />
  return <Workspace key={s.project.id} s={s} offline={offline} />
}

function Workspace({ s, offline }) {
  const [modal, setModal] = useState(null)
  const [collapsed, fold] = useState(false)
  const [section, show] = useState('chat')
  const [recording, setRecording] = useState(false)
  const [pin, select] = useState(null)
  const [playtestBuild, holdBuild] = useState(null)
  const [draft, edit] = useState({})
  const [saving, save] = useState(false)
  const [stopping, stoppingTask] = useState(false)
  const [toast, note] = useState('')
  const game = useRef(null),
    jump = useRef(null),
    timer = useRef(null),
    returnTo = useRef(null)
  const desktopStatus = recording
    ? 'recording'
    : saving || s.busy.engineer || s.busy.host || Object.keys(s.queued).length
      ? 'working'
      : 'idle'
  useEffect(() => {
    window.chrome?.webview?.postMessage(desktopStatus)
  }, [desktopStatus])
  const head = s.history[0].sha
  const frames = broadcastFrames(s)
  const open = (kind, initial) => setModal({ kind, initial })
  const close = () => setModal(null)
  const toggleSidebar = () => fold((v) => !v)
  const feedback = () => {
    fold(false)
    show('feedback')
  }
  const previewBuild = () => {
    if (!returnTo.current) select('game')
    feedback()
  }
  const onRecording = (status) => {
    setRecording(status)
    if (!status) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      feedback()
    }
  }
  const compose = () => {
    fold(false)
    show('chat')
    requestAnimationFrame(() => document.getElementById('message')?.focus())
  }
  const notify = (text) => {
    note(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => note(''), 4200)
  }
  useEffect(() => {
    document.title = s.project.name + ' · DevCast'
    const toggle = (e) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.code === 'KeyB' &&
        !e.altKey &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        toggleSidebar()
      }
    }
    document.addEventListener('keydown', toggle)
    return () => {
      document.removeEventListener('keydown', toggle)
      clearTimeout(jump.current)
      clearTimeout(timer.current)
      window.speechSynthesis?.cancel()
    }
  }, [])
  const act = async (body, rethrow = false) => {
    try {
      const r = await fetch(body.type === 'playtest' ? '/api/playtest' : '/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, projectId: s.project.id }),
      })
      const data = await r.json()
      if (!r.ok) throw Error(data.error || '请求失败')
      if (body.type === 'connect') {
        if (!returnTo.current) select(null)
        // Pre-upgrade processes have no on-connect hook. Only the tab whose
        // connection succeeded can request an opening, never a passive viewer.
        if (!s.visualHost && !data.visualHost) {
          await act({ type: 'chat', relay: false, text: legacyOpening })
        }
      }
      return true
    } catch (e) {
      if (rethrow) throw e
      notify(e.message)
      return false
    }
  }

  const stop = async () => {
    stoppingTask(true)
    await act({ type: 'stop' })
    stoppingTask(false)
  }
  const trial = { ...s.tuning, ...s.queued, ...draft }
  const build = { head, version: mediaVersion(s), trial: s.tuning ? trial : null }
  const heldVersion = !!playtestBuild && playtestBuild.version !== build.version
  const update = (patch) => {
    if (heldVersion) return
    edit((d) => {
      const next = { ...d, ...patch }
      for (const k of Object.keys(patch)) if (next[k] === (s.queued[k] ?? s.tuning[k])) delete next[k]
      return next
    })
    if (!returnTo.current) select('game')
    else holdBuild({ ...build, trial: { ...trial, ...patch } })
    if ('height' in patch || 'airtime' in patch) {
      clearTimeout(jump.current)
      jump.current = setTimeout(() => game.current?.test({ ...trial, ...patch }), 160)
    }
  }
  const reset = (fields) => {
    const patch = Object.fromEntries(fields.map((k) => [k, s.queued[k] ?? s.tuning[k]]))
    update(patch)
    notify('已恢复工程中的参数')
  }
  const apply = async (fields) => {
    if (saving || heldVersion) return
    const changes = Object.fromEntries(
      fields.filter((k) => trial[k] !== (s.queued[k] ?? s.tuning[k])).map((k) => [k, trial[k]]),
    )
    if (!Object.keys(changes).length) return
    save(true)
    if (await act({ type: 'tune', changes })) {
      edit((d) =>
        Object.fromEntries(Object.entries(d).filter(([key, v]) => !fields.includes(key) || v !== trial[key])),
      )
      if (!returnTo.current) select('game')
      notify(s.busy.engineer ? '已优先记录用户设置' : '已应用到游戏工程')
    }
    save(false)
  }

  // Keep the game running across engineering saves. A deliberate upgrade
  // should not send someone playing a historical version back to the old build.
  const tryLatest = () => {
    if (returnTo.current?.historical) returnTo.current.pin = 'game'
    holdBuild(build)
    select('game')
    requestAnimationFrame(() => document.querySelector('iframe[data-playtest]')?.focus())
  }
  const enterGame = () => {
    const previous = document.querySelector('.live-game:not([hidden]) iframe[data-playtest]')
    const recordedVersion = previous?.dataset.playtest
    const old =
      recordedVersion && recordedVersion !== build.version && s.history.find((v) => v.sha === recordedVersion)
    returnTo.current = { pin, historical: !!old }
    holdBuild(old ? { head: old.sha, version: old.sha, trial: null } : build)
    select('game')
    return () => {
      select(returnTo.current?.pin ?? null)
      returnTo.current = null
      holdBuild(null)
    }
  }
  const showFrame = (id) => {
    if (returnTo.current) {
      open('review', { frame: id })
      return
    }
    select(id)
  }
  const shared = { state: s, act, open, notify }
  return (
    <>
      <Header
        {...{
          state: s,
          open,
          offline,
          collapsed,
          toggleSidebar,
          recording,
          feedback,
          stop,
          stopping,
          section,
        }}
      />
      <div className={'workspace' + (collapsed ? ' compact' : '')}>
        <Preview
          {...shared}
          {...{
            pin,
            select,
            game,
            trial,
            playtestBuild,
            frames,
            compose,
            recording,
            feedbackVisible: section === 'feedback' && !collapsed,
            review: (which) => open('review', which),
          }}
        />
        <Chat
          {...shared}
          {...{
            trial,
            update,
            reset,
            apply,
            saving,
            showFrame,
            enterGame,
            section,
            show,
            collapsed,
            heldVersion,
            recording,
            onRecording,
            previewBuild,
            tryLatest: heldVersion && s.preview ? tryLatest : null,
          }}
        />
      </div>
      {modal &&
        (modal.kind === 'create' || modal.kind === 'folder' ? (
          <ProjectDialog kind={modal.kind} state={s} close={close} />
        ) : modal.kind === 'engineering' ? (
          <Engineering {...shared} initial={modal.initial} close={close} />
        ) : modal.kind === 'review' ? (
          <Gallery
            {...{ state: s, frames, pin, select, close, recording: !!playtestBuild, initial: modal.initial }}
          />
        ) : modal.kind === 'project' ? (
          <Instructions close={close} />
        ) : (
          <Settings {...shared} close={close} iterate={modal.initial?.iterate} />
        ))}
      {toast && (
        <button className="toast" role="status" onClick={() => note('')}>
          {toast}
          <X size={14} />
        </button>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
