import React, { useState, useEffect, useRef } from 'react'
import {
  Square,
  Gamepad2,
  RefreshCw,
  VolumeX,
  Volume2,
  Pause,
  Play,
  RotateCcw,
  Maximize,
  Minimize,
  History,
  Radio,
  PenTool,
  LoaderCircle,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  ArrowLeft,
} from 'lucide-react'
import { IconButton, GameFrame, RecordingStatus, clock } from './Controls'
import { liveFrame, mediaVersion, mediaUrl, imageSource, onAir } from './broadcast.mjs'
import { Storyboard, ReelPlayer, reelType } from './Broadcast.jsx'

function Empty({ s, drawing, open, compose, history, back }) {
  const preparing =
    drawing === 'opening' ? '解说正在准备开场画面' : drawing === 'repair' ? '解说正在补画' : '解说正在绘制'
  return (
    <div className={'draw-wait ' + (!s.connected ? 'blank-preview' : '')} role="status">
      {drawing ? <PenTool size={26} /> : <Gamepad2 size={30} />}
      <h2>
        {history
          ? '这个版本没有游戏入口'
          : drawing
            ? preparing
            : s.connected
              ? '等待工程画面'
              : s.project.name}
      </h2>
      <p>
        {history
          ? '可在工程中查看代码变更。'
          : drawing
            ? '实机或素材就绪时会自动展示。'
            : s.connected
              ? '描述玩法，让工程开始制作。'
              : '连接 Codex 或在项目中添加 index.html。'}
      </p>
      {!drawing && (
        <button className="outline" onClick={history ? back : s.connected ? compose : () => open('settings')}>
          {history ? '返回最新版本' : s.connected ? '描述你的游戏' : '开始开发'}
        </button>
      )}
    </div>
  )
}

// A single iframe is shared by live direction and interactive play. Browsing
// images, inspecting changes and switching side panels keep the running game.
export default function Preview({
  state: s,
  pin,
  select,
  notify,
  open,
  game,
  trial,
  playtestBuild,
  frames,
  compose,
  review,
  feedbackVisible,
  recording,
}) {
  const player = useRef(null)
  const [finished, finish] = useState(null)
  const [marks, showMarks] = useState(true)
  const [bad, setBad] = useState([])
  const liveVersion = mediaVersion(s)
  const head = s.history[0].sha
  const assets = (s.assets || []).filter((path) => !bad.includes(liveVersion + path))
  const available = s.connected
  const latest = onAir(frames, finished)
  const pinned = pin && (frames.find((m) => m.id === pin) || frames.findLast((m) => m.frame.reel === pin))
  const picked = pin?.startsWith('asset:') && assets.find((f) => 'asset:' + f === pin)
  const historical = pin?.startsWith('version:') && s.history.find((v) => 'version:' + v.sha === pin)
  const manualGame = pin === 'game' && !!(s.preview || playtestBuild)
  const following = !pinned && !picked && !historical && !manualGame
  const fallback = following && s.preview && latest?.frame.reel && finished === latest.id
  const frame = playtestBuild
    ? { source: 'game', title: s.project.name }
    : historical
      ? historical.preview
        ? { source: 'game', title: historical.title, version: historical.sha }
        : null
      : picked
        ? { source: 'asset', asset: picked, title: picked.split('/').pop() }
        : manualGame || fallback
          ? { source: 'game', title: s.project.name }
          : pinned?.frame || liveFrame(s, available ? latest?.frame : null, assets)
  const isGame = frame?.source === 'game'
  const reel = frame?.reel && s.reels?.find((r) => r.id === frame.reel)
  const refVersion = frame?.version || liveVersion
  const saved = s.history.find((v) => v.sha === refVersion)
  const stale = !reel && frame?.source && refVersion !== liveVersion && !saved
  const hidden = !isGame || !!stale
  const version = isGame && saved ? saved.sha : head
  const current = version === head && !historical && !(pinned && saved && s.trees[0].dirty)
  const overlay = !stale && frame?.source && imageSource(frame.svg, frame.presenter)
  const drawing = s.busy.host && (s.visualHost?.phase || 'progress')
  const back = () => select(null)
  const selected = pinned || (latest?.frame === frame ? latest : null)
  const focusGame = () => select('game')
  const pinCurrent = () =>
    select(reel?.id || selected?.id || (isGame ? 'game' : frame?.asset ? 'asset:' + frame.asset : null))
  const index = frames.indexOf(pinned)
  const isPast = !!(historical || (pinned && isGame && !current))
  const canReview = !!(
    frames.length ||
    assets.length ||
    (!playtestBuild && (s.preview || s.history.length > 1))
  )
  const held = !!(pinned || picked)
  const title = stale
    ? '画面已更新'
    : reel && frame.title === reel.title
      ? reelType[reel.kind] || frame.title
      : frame?.title
  const [muted, mute] = useState(true)
  const [paused, pause] = useState(false)
  const [full, expand] = useState(false)
  const [loadedKey, ready] = useState('')
  const [reload, refresh] = useState(0)
  const gameFrame = useRef(null)
  const post = (type, props) => gameFrame.current?.contentWindow?.postMessage({ type, ...props }, '*')
  const showing = playtestBuild?.version || (current ? liveVersion : version)
  const prefs = playtestBuild ? playtestBuild.trial : current && s.tuning ? trial : undefined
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
  }, [frameKey])
  useEffect(() => {
    control()
  }, [muted, paused, JSON.stringify(prefs), loaded, hidden, frameKey])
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
      if (!s.tuning || hidden || !gameFrame.current || e.defaultPrevented) return
      if (
        !keys.has(e.code) ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target.closest?.('input,select,textarea,dialog,[contenteditable=true]') ||
        document.querySelector('dialog[open], .project-pop')
      )
        return
      if (e.code === 'Space' && e.target.matches?.('button:focus-visible')) return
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
  }, [hidden, frameKey, !!s.tuning])

  const fullscreen = async () => {
    try {
      if (full) await document.exitFullscreen()
      else await player.current.requestFullscreen()
    } catch {
      notify('浏览器暂不支持全屏')
    }
  }
  const showGallery = async () => {
    if (full) await document.exitFullscreen().catch(() => {})
    review(
      historical
        ? 'versions'
        : picked
          ? 'assets'
          : frames.length
            ? 'frames'
            : assets.length && (!s.preview || playtestBuild)
              ? 'assets'
              : 'versions',
    )
  }
  const instructions = async () => {
    if (full) await document.exitFullscreen().catch(() => {})
    open('project')
  }
  return (
    <main>
      {s.warning && (
        <div className="error game-warning" role="alert">
          {s.warning}
        </div>
      )}
      <section className={'player ' + (available ? 'broadcast' : '')} ref={player}>
        <div className="screen live-board">
          {(s.preview || playtestBuild || (isGame && saved?.preview)) && (
            <div className="live-game" hidden={hidden}>
              <GameFrame
                key={frameKey}
                frameRef={gameFrame}
                data-playtest={showing}
                data-head={playtestBuild?.head || version}
                data-prefs={prefs ? JSON.stringify(prefs) : undefined}
                title={s.project.name + ' 游戏'}
                src={url}
                onLoad={() => {
                  ready(frameKey)
                  control()
                }}
              />
              {!loaded && (
                <div className="loading">
                  <LoaderCircle className="spin" />
                </div>
              )}
              {paused && (
                <button className="resume" onClick={() => pause(false)} aria-label="继续试玩">
                  <Play fill="currentColor" />
                </button>
              )}
            </div>
          )}
          {!frame ? (
            <Empty {...{ s, drawing, open, compose, history: historical, back }} />
          ) : reel ? (
            <ReelPlayer
              key={
                pinned && pin !== reel.id
                  ? pinned.id
                  : latest?.camera === 'audience' && following
                    ? latest.id
                    : reel.id
              }
              project={s.project.id}
              reel={reel}
              focus={frame.focus}
              following={following}
              spotlight={selected?.camera === 'audience'}
              hold={() => {
                if (!pinned) select(reel.id)
              }}
              finish={() => finish(latest?.id)}
            />
          ) : stale ? (
            <div className="draw-wait">
              <p>这次预览已经更新。</p>
              <button className="outline" onClick={back}>
                返回最新画面
              </button>
            </div>
          ) : frame.source === 'asset' ? (
            <img
              className="drawn scene-asset"
              src={mediaUrl(s.project.id, refVersion, frame.asset)}
              alt={frame.asset}
              onError={() => {
                setBad((list) => [...list, liveVersion + frame.asset])
                back()
                notify('素材加载失败，已切回可用画面')
              }}
            />
          ) : (
            !isGame && <Storyboard frame={frame} />
          )}
          {overlay && marks && <img className="annotation" src={overlay} alt="解说标注" draggable={false} />}
          {frame && !frame.source && (selected?.streaming || (following && drawing)) && (
            <div className="inking">
              <PenTool size={13} />
              绘制中
            </div>
          )}
        </div>
        {(frame || canReview || isPast) && (
          <div className="controls">
            {available && !playtestBuild && frame && (
              <div className="camera-mode" role="group" aria-label="画面模式">
                <button
                  className="follow"
                  title={following ? '固定当前画面' : '恢复自动导播'}
                  aria-label={following ? '固定当前画面' : '跟随直播'}
                  aria-pressed={following}
                  disabled={following && !frame}
                  onClick={following ? pinCurrent : back}
                >
                  <Radio size={15} />
                  {held || isPast ? '回到直播' : '直播'}
                </button>
                {s.preview && !isPast && (
                  <button
                    aria-label="游戏预览"
                    title="固定游戏画面"
                    aria-pressed={manualGame}
                    onClick={focusGame}
                  >
                    <Gamepad2 size={16} />
                    游戏
                  </button>
                )}
              </div>
            )}
            {!playtestBuild && (isPast || (!available && held)) && (
              <button className="back" onClick={isPast && s.preview ? focusGame : back}>
                <ArrowLeft size={15} />
                {isPast || !s.preview ? '回到最新' : '返回游戏'}
              </button>
            )}
            {full && recording && <RecordingStatus status={recording} />}
            {recording && (full || !feedbackVisible) && (
              <button
                className="quick-stop"
                data-mic={recording === 'mic'}
                title="Ctrl+Shift+Y"
                onClick={() => window.dispatchEvent(new Event('devcast:playtest-stop'))}
              >
                <Square size={12} fill="currentColor" />
                结束试玩
              </button>
            )}
            {(available || held || isPast) && !playtestBuild && !manualGame && (
              <strong
                className="shot-title"
                title={selected ? clock(selected.time, true) + ' · ' + title : title}
              >
                {title}
              </strong>
            )}
            {index >= 0 && frames.length > 1 && !playtestBuild && (
              <div className="step-actions">
                <IconButton
                  label="上一个画面"
                  disabled={index === 0}
                  onClick={() => select(frames[index - 1].id)}
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  label="下一个画面"
                  disabled={index === frames.length - 1}
                  onClick={() => select(frames[index + 1].id)}
                >
                  <ChevronRight />
                </IconButton>
              </div>
            )}
            {isGame && !stale && (
              <div className="game-actions">
                {s.tuning ? (
                  <>
                    <IconButton label={paused ? '继续' : '暂停'} onClick={() => pause((v) => !v)}>
                      {paused ? <Play /> : <Pause />}
                    </IconButton>
                    <IconButton label="重新开始" onClick={() => game.current.reset()}>
                      <RotateCcw />
                    </IconButton>
                    <IconButton label={muted ? '开启游戏声音' : '静音'} onClick={() => mute((v) => !v)}>
                      {muted ? <VolumeX /> : <Volume2 />}
                    </IconButton>
                    <IconButton label="游戏操作" onClick={instructions}>
                      <Keyboard />
                    </IconButton>
                  </>
                ) : (
                  !(playtestBuild && showing !== liveVersion && ref === 'working') && (
                    <IconButton label="重新加载预览" onClick={() => refresh((n) => n + 1)}>
                      <RefreshCw />
                    </IconButton>
                  )
                )}
              </div>
            )}
            <span className="spacer" />
            {overlay && (
              <IconButton label={marks ? '隐藏标注' : '显示标注'} onClick={() => showMarks(!marks)}>
                {marks ? <Eye /> : <EyeOff />}
              </IconButton>
            )}
            {canReview && (
              <button
                className="review-btn"
                aria-label="回看"
                onClick={showGallery}
                title="直播回放、素材与游戏版本"
              >
                <History size={16} />
                <span>回看</span>
              </button>
            )}
            <IconButton label={full ? '退出全屏' : '全屏'} onClick={fullscreen}>
              {full ? <Minimize /> : <Maximize />}
            </IconButton>
          </div>
        )}
      </section>
    </main>
  )
}
