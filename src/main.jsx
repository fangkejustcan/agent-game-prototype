import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { Header, Dialog } from './ui'
import { ProjectDialog } from './Projects'
import Preview from './Preview'
import Chat from './Chat'
import { forDisplay, legacyOpening, mediaVersion } from './broadcast.mjs'
import './style.css'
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
  if (!s)
    return (
      <div className="splash">
        <img width="42" src="/logo.svg" alt="" />
        DevCast<small>{offline ? '正在重新连接本地服务…' : '正在载入工作树…'}</small>
      </div>
    )
  return <Workspace key={s.project.id} s={s} offline={offline} />
}

function Workspace({ s, offline }) {
  const [modal, open] = useState('')
  const [past, see] = useState(null)
  const [chosenTab, setTab] = useState(null)
  const tab = chosenTab || (location.hash === '#visual' || s.connected ? 'visual' : 'play')
  const [pin, select] = useState(null)
  const showFrame = (id) => {
    see(null)
    setTab('visual')
    select(id)
  }
  const [playtestBuild, holdBuild] = useState(null)
  const [draft, edit] = useState({})
  const [saving, save] = useState(false)
  const [toast, note] = useState('')
  const timer = useRef(null),
    game = useRef(null),
    jump = useRef(null),
    playtesting = useRef(false)
  const notify = (text) => {
    note(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => note(''), 4400)
  }
  useEffect(() => {
    document.title = s.project.name + ' · DevCast'
    return () => {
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
        if (!playtesting.current) showFrame(null)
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
  const head = s.history[0].sha,
    selected = s.history.some((v) => v.sha === past) ? past : head
  const choose = (sha, newTab = 'play') => {
    see(sha === head ? null : sha)
    setTab(newTab)
  }
  const trial = { ...s.tuning, ...s.queued, ...draft }
  const update = (patch) => {
    edit((d) => ({ ...d, ...patch }))
    if (selected !== head || tab !== 'play') {
      choose(head)
      notify('已回到最新版本试调')
    }
    if ('height' in patch || 'airtime' in patch) {
      clearTimeout(jump.current)
      jump.current = setTimeout(() => game.current?.test({ ...trial, ...patch }), 160)
    }
  }
  const reset = (fields) => {
    const patch = Object.fromEntries(fields.map((k) => [k, s.queued[k] ?? s.tuning[k]]))
    update(patch)
    edit((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !fields.includes(k))))
    notify('已恢复工程中的参数')
  }
  const apply = async (fields) => {
    if (saving) return
    const changes = Object.fromEntries(
      fields.filter((k) => trial[k] !== s.tuning[k] || k in s.queued).map((k) => [k, trial[k]]),
    )
    if (!Object.keys(changes).length) {
      choose(head)
      if (s.panel === 'jump') game.current?.test(trial)
      notify('当前参数已与工程同步，拖动滑块可试调')
      return
    }
    save(true)
    if (await act({ type: 'tune', changes })) {
      edit((d) =>
        Object.fromEntries(Object.entries(d).filter(([key, v]) => !fields.includes(key) || v !== trial[key])),
      )
      choose(head)
      notify(s.busy.engineer ? '已优先记录用户设置' : '已应用到游戏工程')
    }
    save(false)
  }
  // Hold the running iframe while another worktree changes. The game can be
  // switched to the new build on demand without ending the recording.
  const build = { head, version: mediaVersion(s), trial: s.tuning ? trial : null }
  const tryLatest = () => {
    holdBuild(build)
    if (tab === 'visual' && document.querySelector('.live-game iframe')) select('game')
    else choose(head)
  }
  const enterGame = () => {
    playtesting.current = true
    const live = tab === 'visual' && s.preview && document.querySelector('.live-game iframe')
    holdBuild(build)
    if (live) {
      select('game')
      setTab('visual')
    } else if (tab !== 'play') choose(head)
    else setTab('play')
    return () => {
      playtesting.current = false
      holdBuild(null)
      if (live) select((value) => (value === 'game' ? pin : value))
    }
  }
  const canTryLatest =
    s.preview &&
    playtestBuild &&
    (build.version !== playtestBuild.version || (tab === 'play' && selected !== head))
  const shared = {
    enterGame,
    playtestBuild,
    tryLatest: canTryLatest ? tryLatest : null,
    open,
    state: s,
    act,
    choose,
    notify,
    trial,
    pin,
    select,
    showFrame,
  }
  return (
    <>
      <Header state={s} open={open} offline={offline} />
      <div className="workspace">
        <Preview {...shared} {...{ selected, open, game, tab, setTab }} />
        <Chat {...shared} {...{ update, reset, apply, saving }} />
      </div>
      {modal === 'create' || modal === 'folder' ? (
        <ProjectDialog kind={modal} state={s} close={() => open('')} />
      ) : (
        modal && <Dialog kind={modal} selected={selected} {...shared} close={() => open('')} />
      )}
      {toast && (
        <button className="toast" role="status" onClick={() => note('')}>
          {toast}
          <X size={15} />
        </button>
      )}
    </>
  )
}

createRoot(document.getElementById('root')).render(<App />)
