import React, { useEffect, useState, useRef } from 'react'
import {
  Gamepad2,
  FolderOpen,
  Cable,
  RefreshCw,
  Terminal,
  CodeXml,
  GitBranch,
  VolumeX,
  Volume2,
  Pause,
  Play,
  RotateCcw,
  Maximize,
  Minimize,
  History,
  ChevronRight,
  Radio,
  X,
  LoaderCircle,
  FileCode2,
  GitCommitHorizontal,
} from 'lucide-react'
import { IconButton, Thumbnail, clock, Avatar } from './ui'

import { broadcastFrames, mediaVersion } from './broadcast.mjs'
import { Broadcast, FrameStrip } from './Broadcast.jsx'
const tabs = [
  ['play', '游戏预览', Gamepad2],
  ['diff', '代码变更', CodeXml],
  ['logs', '工程日志', Terminal],
]
export function diffFiles(diff = '') {
  return diff
    .split(/^diff --git /m)
    .slice(1)
    .map((part) => {
      const file = part.split('\n')[0].split(' b/').pop()
      const lines = part
        .split('\n')
        .slice(1)
        .filter((l) => !/^(index |--- |\+\+\+ )/.test(l))
      return {
        file,
        lines,
        added: lines.filter((l) => l.startsWith('+')).length,
        deleted: lines.filter((l) => l.startsWith('-')).length,
      }
    })
}
export function Stats({ file }) {
  return (
    <span className="stats">
      <span>+{file.added}</span>
      <span>−{file.deleted}</span>
    </span>
  )
}
function Diff({ diff }) {
  const files = diffFiles(diff)
  return (
    <div className="diff-view">
      {files.length === 0 ? (
        <p>当前版本没有可显示的文本差异</p>
      ) : (
        files.map((f) => (
          <details key={f.file} open>
            <summary>
              <FileCode2 size={17} />
              {f.file}
              <Stats file={f} />
            </summary>
            <pre>
              {f.lines.map((l, i) => (
                <div
                  key={i}
                  className={
                    l[0] === '+' ? 'add' : l[0] === '-' ? 'remove' : l.startsWith('@@') ? 'hunk' : ''
                  }
                >
                  {l || ' '}
                </div>
              ))}
            </pre>
          </details>
        ))
      )}
    </div>
  )
}
function Game({ game, s, version, trial, playtestBuild, notify, embedded = false, hidden = false }) {
  const [muted, mute] = useState(true)
  const [paused, pause] = useState(false)
  const [full, expand] = useState(false)
  const [loadedKey, ready] = useState('')
  const [reload, refresh] = useState(0)
  const player = useRef(null)
  const gameFrame = useRef(null)
  const post = (type, props) => gameFrame.current?.contentWindow?.postMessage({ type, ...props }, '*')
  const current = version === s.history[0].sha
  const hold = current && playtestBuild
  const live = mediaVersion(s)
  const showing = current ? hold?.version || live : version
  const prefs = current && s.tuning ? (showing === live ? trial : hold.trial) : undefined
  const ref = showing.startsWith('working-') ? 'working' : showing
  const url =
    '/play/' +
    s.project.id +
    '/' +
    ref +
    '/index.html?devcast=playtest-v1' +
    (ref === 'working' ? '&v=' + showing.slice(8) : '')
  // A cached iframe can fire load before the first passive effect runs.
  // Track what actually finished loading instead of clearing it on mount.
  const frameKey = url + '-' + reload
  const loaded = loadedKey === frameKey
  const control = () => post('control', { muted, paused: paused || hidden, prefs })
  useEffect(() => {
    pause(false)
  }, [url])
  useEffect(() => {
    control()
  }, [muted, paused, prefs, loaded, hidden])
  useEffect(() => {
    game.current = {
      test(prefs) {
        pause(false)
        post('try', { prefs })
      },
      reset() {
        pause(false)
        post('restart')
      },
    }
    const keys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyD', 'KeyW', 'Space', 'KeyR'])
    function key(e) {
      if (!s.tuning || hidden) return
      if (
        !keys.has(e.code) ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target.closest?.('input,select,textarea,dialog,[contenteditable=true]') ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.code === 'Space' && e.target.matches?.('button:focus-visible') && !e.target.closest('.player'))
        return
      e.preventDefault()
      post('key', { code: e.code, down: e.type === 'keydown' })
      if (!e.repeat)
        window.dispatchEvent(new CustomEvent('devcast:gamekey', { detail: { type: e.type, key: e.code } }))
    }
    const blur = () => post('blur')
    function receive(e) {
      if (e.source !== gameFrame.current?.contentWindow) return
      if (e.data?.type === 'ready') ready(frameKey)
      if (e.data?.type === 'finish') notify('已抵达终点！按 R 再来一轮')
    }
    function fullscreen() {
      expand(!!document.fullscreenElement)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', blur)
    window.addEventListener('message', receive)
    document.addEventListener('fullscreenchange', fullscreen)
    return () => {
      game.current = null
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', blur)
      window.removeEventListener('message', receive)
      document.removeEventListener('fullscreenchange', fullscreen)
    }
  }, [hidden, frameKey])
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await player.current.requestFullscreen()
    } catch {
      notify('浏览器不支持全屏')
    }
  }
  const content = (
    <>
      <iframe
        key={frameKey}
        ref={gameFrame}
        data-playtest={showing}
        data-head={hold?.head || version}
        data-prefs={prefs ? JSON.stringify(prefs) : undefined}
        title={s.project.name + (embedded ? ' 直播实机' : ' 游戏')}
        sandbox="allow-scripts"
        src={url}
        onLoad={() => {
          ready(frameKey)
          control()
        }}
      />
      {!loaded && !embedded && (
        <div className="loading">
          <LoaderCircle className="spin" />
        </div>
      )}
      {paused && (
        <button className="resume" onClick={() => pause(false)} aria-label="继续试玩">
          <Play fill="currentColor" />
        </button>
      )}
    </>
  )
  if (embedded)
    return (
      <div className="live-game" hidden={hidden}>
        {content}
      </div>
    )
  return (
    <section className="player" ref={player}>
      <div className="screen">{content}</div>
      <div className="controls">
        {!s.tuning ? (
          <>
            <IconButton label="重新加载预览" onClick={() => refresh((n) => n + 1)}>
              <RefreshCw />
            </IconButton>
            <code>index.html</code>
          </>
        ) : (
          <>
            <IconButton label={paused ? '继续' : '暂停'} onClick={() => pause(!paused)}>
              {paused ? (
                <Play fill="currentColor" />
              ) : (
                <Pause size={17} fill="currentColor" strokeWidth={3} />
              )}
            </IconButton>
            <IconButton label="重新开始" onClick={() => game.current.reset()}>
              <RotateCcw />
            </IconButton>
            <IconButton label={muted ? '开启游戏声音' : '静音'} onClick={() => mute(!muted)}>
              {muted ? <VolumeX /> : <Volume2 />}
            </IconButton>
            <div className="hints">
              <kbd>A</kbd>
              <kbd>D</kbd> 移动 <kbd className="space-key">Space</kbd> 跳跃
            </div>
          </>
        )}
        <div className="spacer" />
        <IconButton label={full ? '退出全屏' : '全屏试玩'} onClick={fullscreen}>
          {full ? <Minimize /> : <Maximize />}
        </IconButton>
      </div>
    </section>
  )
}

export default function Preview({
  state: s,
  selected,
  choose,
  tab,
  setTab,
  open,
  game,
  trial,
  playtestBuild,
  notify,
  pin,
  select,
}) {
  const current = selected === s.history[0].sha
  const frames = broadcastFrames(s)
  const hasFrames = frames.length > 0
  const showVisual = s.connected || hasFrames
  const visual = showVisual && tab === 'visual'
  const drawing = s.busy.host && (s.visualHost?.phase || 'progress')
  const [data, diff] = useState({})
  const patch = current ? s.diff : data.sha === selected ? data.diff : ''
  const selectedVersion = s.history.find((v) => v.sha === selected)
  useEffect(() => {
    if (!current)
      fetch('/api/diff?ref=' + selected)
        .then((r) => r.json())
        .then((d) => diff({ ...d, sha: selected }))
        .catch(() => notify('读取版本失败'))
  }, [current, selected])
  const files = diffFiles(patch)
  let slice = s.history.slice(0, 5).reverse()
  if (!slice.includes(selectedVersion) && selectedVersion) slice = [selectedVersion, ...slice.slice(1)]
  return (
    <main>
      <nav>
        {showVisual && (
          <button
            className={visual ? 'active' : ''}
            onClick={() => {
              select(null)
              choose(s.history[0].sha, 'visual')
            }}
          >
            <Radio size={18} />
            画面直播
          </button>
        )}
        {tabs.map(([id, title, Icon]) => (
          <button
            key={id}
            aria-label={title}
            className={!visual && tab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            <Icon size={18} />
            {title}
            {id === 'diff' && !!files.length && <small>{files.length}</small>}
          </button>
        ))}
        <div className="spacer" />
        {current ? (
          <button className="branch" onClick={() => open('trees')}>
            <GitBranch size={15} />
            {s.trees[0].dirty ? 'engineer *' : 'engineer'}
          </button>
        ) : (
          <button className="back" onClick={() => choose(s.history[0].sha, tab)}>
            <Radio size={16} />
            返回直播
          </button>
        )}
      </nav>
      {s.warning && <p className="error">{s.warning}</p>}
      {visual ? (
        <Broadcast {...{ s, frames, pin, select, notify, drawing }}>
          {(hidden, version) => (
            <Game {...{ game, s, version, trial, playtestBuild, notify, hidden }} embedded />
          )}
        </Broadcast>
      ) : tab === 'play' || tab === 'visual' ? (
        (current ? !s.preview : selectedVersion?.preview === false) ? (
          <section className="player blank-player">
            <div className="screen blank-preview">
              <div className="empty-mark">
                <Gamepad2 />
              </div>
              <h2>{s.project.name}</h2>
              <p>
                项目已就绪。在根目录添加 <code>index.html</code> 后，这里会自动显示游戏。
              </p>
              {!s.connected ? (
                <button className="primary" onClick={() => open('settings')}>
                  <Cable />
                  连接 Codex
                </button>
              ) : (
                <button className="primary" onClick={() => document.querySelector('textarea')?.focus()}>
                  描述你的游戏
                </button>
              )}
            </div>
            <div className="controls">
              <FolderOpen size={16} />
              <code title={s.trees[0].dir}>{s.trees[0].dir}</code>
            </div>
          </section>
        ) : (
          <Game {...{ s, version: selected, game, trial, playtestBuild, notify }} />
        )
      ) : (
        <section className="viewer">
          <div className="viewer-head">
            <GitCommitHorizontal size={18} />
            <span>{tab === 'diff' ? selectedVersion?.title : '工作树活动'}</span>
            <code>
              {tab === 'diff'
                ? s.trees[0].dirty && current
                  ? '未提交'
                  : selected.slice(0, 8)
                : s.logs.length + ' 条记录'}
            </code>
            <div className="spacer" />
            <IconButton label="返回游戏" onClick={() => setTab('play')}>
              <X />
            </IconButton>
          </div>
          {tab === 'diff' ? (
            <Diff diff={patch} />
          ) : (
            <div className="logs">
              {s.logs.map((l) => (
                <div key={l.id}>
                  <time>{clock(l.time, true)}</time>
                  <Avatar role={l.role === 'system' ? 'host' : l.role} />
                  <span>{l.text}</span>
                  {l.sha && s.history.some((v) => v.sha === l.sha) && (
                    <button onClick={() => choose(l.sha, 'diff')}>
                      {l.sha.slice(0, 7)} <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {visual && hasFrames ? (
        <FrameStrip {...{ s, frames, pin, select }} onHistory={() => open('history')} />
      ) : (
        <div className="timeline">
          <div className="timeline-title">
            <History size={19} />
            <h2>开发时间线</h2>
            <span className="spacer" />
            <button onClick={() => open('history')}>
              全部版本 <ChevronRight size={15} />
            </button>
          </div>
          <div className="strip">
            {slice.map((v) => (
              <Thumbnail
                projectId={s.project.id}
                key={v.sha}
                v={v}
                current={v === s.history[0]}
                selected={v.sha === selected}
                choose={choose}
              />
            ))}
          </div>
        </div>
      )}
    </main>
  )
}
