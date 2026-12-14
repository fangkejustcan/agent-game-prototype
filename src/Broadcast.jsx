import React, { useEffect, useMemo, useState, useRef } from 'react'
import {
  Radio,
  Gamepad2,
  Image as ImageIcon,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  ArrowRight,
  PenTool,
  History,
  Pause,
  Play,
  RotateCcw,
  Layers,
} from 'lucide-react'
import { IconButton, clock } from './ui'
import { imageSource, liveFrame, mediaVersion, mediaUrl, shotUrl, onAir } from './broadcast.mjs'
import './broadcast.css'

function Thumbnail({ frame, s }) {
  const [failed, fail] = useState(false)
  const ink = frame.source && imageSource(frame.svg)
  if (!frame.source) return <Storyboard frame={frame} compact />
  const url =
    frame.source === 'reel' && s.reels?.some((r) => r.id === frame.reel)
      ? shotUrl(s.project.id, frame.reel, frame.focus)
      : frame.source === 'asset'
        ? mediaUrl(s.project.id, frame.version || mediaVersion(s), frame.asset)
        : frame.still
          ? '/api/still?project=' + s.project.id + '&version=' + encodeURIComponent(frame.version)
          : ''
  if (url && !failed)
    return (
      <>
        <img className="drawn" loading="lazy" src={url} alt={frame.title} onError={() => fail(true)} />
        {ink && <img className="thumb-ink" src={ink} alt="" />}
      </>
    )
  if (frame.source === 'reel')
    return (
      <div className="game-still">
        <Layers size={22} />
        过程已归档
      </div>
    )
  if (frame.source === 'asset')
    return (
      <div className="game-still">
        <ImageIcon size={22} />
        项目素材
      </div>
    )
  return (
    <div className="game-still">
      <Gamepad2 size={22} />
      游戏实机
    </div>
  )
}

export function Storyboard({ frame, compact = false }) {
  const src = useMemo(() => imageSource(frame.svg), [frame.svg])
  const [bad, fail] = useState('')
  if (src && bad !== src)
    return <img className="drawn" alt={frame.title} src={src} onError={() => fail(src)} />
  return (
    <div className={'flowboard ' + (compact ? 'mini' : '')}>
      {!compact && <h2>{frame.title}</h2>}
      <div className="flow">
        <div className="runner" />
        {frame.steps.map((step, i) => (
          <div className="flow-item" key={i}>
            <b>{String(i + 1).padStart(2, '0')}</b>
            <span>{step}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const reelType = {
  feedback: '试玩现场',
  catalog: '现有素材',
  view: '工程查看',
  paint: '绘制回放',
  preview: '独立预览',
  save: '保存快照',
  generated: '生成图像',
}

function ReelPlayer({ project, reel, focus, following, hold, finish, spotlight }) {
  const length = reel.labels.length
  const [position, jump] = useState(following ? (spotlight ? length : 0) : focus)
  const [playing, play] = useState(following)
  const index = position === length ? focus : position
  const [loaded, ready] = useState(-1)
  useEffect(() => {
    play(following)
  }, [following])
  useEffect(() => {
    if (!playing || index !== loaded) return
    const last = position === length
    const timer = setTimeout(
      () => {
        if (last) {
          play(false)
          if (following) finish()
        } else jump(position + 1)
      },
      last ? 4700 : length === 1 ? 1800 : 1250,
    )
    return () => clearTimeout(timer)
  }, [playing, position, loaded, index, following])
  const seek = (n) => {
    hold()
    play(false)
    jump(n)
  }
  return (
    <div className="reel-player">
      <img
        src={shotUrl(project, reel.id, index)}
        alt={reel.labels[index]}
        onLoad={() => ready(index)}
        onError={() => ready(index)}
      />
      <div className="reel-title">
        <Layers size={14} />
        <strong>{reelType[reel.kind]}</strong>
        <span>{reel.labels[index]}</span>
      </div>
      {length > 1 && (
        <div className="reel-controls">
          <IconButton
            label={playing ? '暂停过程' : '播放过程'}
            onClick={() => {
              hold()
              if (!playing && position >= length - 1) jump(0)
              play(!playing)
            }}
          >
            {playing ? (
              <Pause size={16} />
            ) : position >= length - 1 ? (
              <RotateCcw size={16} />
            ) : (
              <Play size={16} />
            )}
          </IconButton>
          <div className="reel-seek">
            {reel.labels.map((label, i) => (
              <button
                key={i}
                aria-label={'查看第 ' + (i + 1) + ' 帧'}
                title={label}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => seek(i)}
                className={i <= index ? 'seen' : ''}
              />
            ))}
          </div>
          <code>
            {index + 1} / {length}
          </code>
        </div>
      )}
    </div>
  )
}

export function Broadcast({ s, frames, pin, select, notify, drawing, children }) {
  const version = mediaVersion(s)
  const [bad, setBad] = useState([])
  const assets = (s.assets || []).filter((file) => !bad.includes(version + file))
  const pinned = frames.find((m) => m.id === pin || (pin && m.frame.reel === pin))
  const [finished, finish] = useState(null)
  const latest = onAir(frames, finished)
  const manualAsset = pin?.startsWith('asset:') && assets.find((file) => 'asset:' + file === pin)
  const manualGame = pin === 'game' && s.preview
  const manual = manualGame || manualAsset
  const following = !pinned && !manual
  const returnToGame = following && s.preview && latest?.frame.reel && finished === latest.id
  const frame = manualAsset
    ? { source: 'asset', asset: manualAsset, title: manualAsset.split('/').pop() }
    : manualGame || returnToGame
      ? { source: 'game', title: s.project.name }
      : pinned?.frame || liveFrame(s, latest?.frame, assets)
  const index = frames.indexOf(pinned || latest)
  const current = frame === latest?.frame ? latest : pinned
  const game = frame?.source === 'game'
  const asset = frame?.source === 'asset'
  const reel = s.reels?.find((r) => r.id === frame?.reel)
  const [marks, showMarks] = useState(true)
  const overlay = frame?.source && imageSource(frame.svg)
  const ref = frame?.version || version
  const committed = s.history.find((v) => v.sha === ref)
  const stale = !reel && frame?.source && ref !== version && !committed
  const source = reel ? reelType[reel.kind] : game ? '游戏实机' : asset ? '项目素材' : '解说示意'
  const back = () => select(null)
  const area = useRef(null)
  const [full, expand] = useState(false)
  useEffect(() => {
    const onFull = () => expand(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFull)
    return () => document.removeEventListener('fullscreenchange', onFull)
  }, [])
  const status =
    drawing === 'opening' ? '解说正在准备开场画面' : drawing === 'repair' ? '解说正在补画' : '解说正在绘制'
  if (!frame)
    return (
      <section className="player broadcast">
        <div className="screen live-board" role="status">
          <div className="draw-wait">
            <PenTool size={32} className="accent" />
            <h2>{drawing ? status : '等待新的工程动态'}</h2>
            <p>实机或素材就绪时会自动展示。</p>
          </div>
        </div>
        <div className="controls">
          <Radio size={16} className="accent" />
          <strong>解说 Codex</strong>
          <small>自动导播已开启</small>
        </div>
      </section>
    )
  return (
    <section className="player broadcast" ref={area}>
      <div className="screen live-board">
        {(s.preview || (game && committed?.preview)) &&
          children(!game || !!stale, game && committed ? ref : s.history[0].sha)}
        {reel ? (
          <ReelPlayer
            key={
              pinned && pin !== reel.id
                ? pinned.id
                : latest?.camera === 'audience' && following
                  ? latest.id
                  : reel.id
            }
            spotlight={current?.camera === 'audience'}
            project={s.project.id}
            reel={reel}
            focus={frame.focus}
            following={following}
            hold={() => {
              if (!pinned) select(reel.id)
            }}
            finish={() => finish(latest.id)}
          />
        ) : stale ? (
          <div className="draw-wait">
            <p>这次未提交的预览已经更新。</p>
            <button className="follow" onClick={back}>
              跟随直播
            </button>
          </div>
        ) : asset ? (
          <img
            className="drawn scene-asset"
            src={mediaUrl(s.project.id, ref, frame.asset)}
            alt={frame.asset}
            onError={() => {
              setBad((list) => [...list, version + frame.asset])
              back()
              notify('素材加载失败，已切回可用画面')
            }}
          />
        ) : (
          !game && <Storyboard frame={frame} />
        )}
        {!stale && overlay && marks && (
          <img className="annotation" src={overlay} alt="解说标注" draggable={false} />
        )}
        {!frame.source && (current?.streaming || (following && drawing)) && (
          <div className="inking">
            <PenTool size={13} />
            {status}
          </div>
        )}
      </div>
      <div className="controls">
        <Radio size={16} className="accent" />
        <strong title={frame.title}>{frame.title}</strong>
        <small>
          {source}　{current && clock(current.time, true)}
        </small>
        <div className="spacer" />
        {overlay && !stale && (
          <IconButton label={marks ? '隐藏标注' : '显示标注'} onClick={() => showMarks(!marks)}>
            {marks ? <Eye /> : <EyeOff />}
          </IconButton>
        )}
        {(s.preview || assets.length > 0 || !!s.reels?.length) && (
          <label className="source-picker" title="选择直播画面">
            {reel ? <Layers size={16} /> : asset ? <ImageIcon size={15} /> : <Gamepad2 size={16} />}
            <span>{reel ? '过程' : asset ? '素材' : game ? '实机' : '镜头'}</span>
            <select
              aria-label="选择直播画面"
              value={manual ? pin : reel && pinned ? reel.id : ''}
              onChange={(e) => select(e.target.value || null)}
            >
              <option value="">自动跟随</option>
              {s.preview && <option value="game">游戏实机</option>}
              {[...(s.reels || [])].reverse().map((r) => (
                <option key={r.id} value={r.id}>
                  {reelType[r.kind]} · {clock(r.time, true)} · {r.labels.length} 帧
                </option>
              ))}
              {assets.map((file) => (
                <option key={file} value={'asset:' + file}>
                  {file}
                </option>
              ))}
            </select>
          </label>
        )}
        {frames.length > 0 && (
          <>
            <IconButton label="上一个画面" disabled={index <= 0} onClick={() => select(frames[index - 1].id)}>
              <ChevronLeft />
            </IconButton>
            <code>
              {index + 1} / {frames.length}
            </code>
            <IconButton
              label="下一个画面"
              disabled={index >= frames.length - 1}
              onClick={() => select(frames[index + 1].id)}
            >
              <ChevronRight />
            </IconButton>
          </>
        )}
        <button
          className={'follow ' + (following ? 'accent' : '')}
          title={following ? '停留在当前画面' : '回到最新画面'}
          disabled={following && !current && !frame.source}
          onClick={() =>
            select(following ? reel?.id || current?.id || (game ? 'game' : 'asset:' + frame.asset) : null)
          }
        >
          {!following ? (
            '跟随直播'
          ) : (
            <>
              <Pause size={12} />
              直播中
            </>
          )}
        </button>
        <IconButton
          label={full ? '退出直播全屏' : '直播全屏'}
          onClick={async () => {
            try {
              if (full) await document.exitFullscreen()
              else await area.current.requestFullscreen()
            } catch {
              notify('浏览器暂不支持全屏')
            }
          }}
        >
          {full ? <Minimize /> : <Maximize />}
        </IconButton>
      </div>
    </section>
  )
}

export function Illustration({ message, choose, s }) {
  return (
    <button className="illustration" onClick={() => choose(message.id)} title="在左侧查看画面">
      <div>
        <Thumbnail s={s} frame={message.frame} />
      </div>
      <footer>
        <PenTool size={13} />
        <span>{message.frame.title}</span>
        <ArrowRight size={14} />
      </footer>
    </button>
  )
}

export function FrameStrip({ s, frames, pin, select, onHistory }) {
  const idx = frames.findIndex((m) => m.id === pin || (pin && m.frame.reel === pin))
  const active = idx === -1 ? frames.length - 1 : idx
  const start = Math.max(0, Math.min(active - 2, frames.length - 5))
  return (
    <section className="timeline frames">
      <div className="timeline-title">
        <History size={19} />
        <h2>画面回放</h2>
        <span className="spacer" />
        <button onClick={onHistory}>
          游戏版本
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="strip">
        {frames.slice(start, start + 5).map((m, i) => (
          <button
            key={m.id}
            className={'thumb ' + (i + start === active ? 'selected' : '')}
            onClick={() => select(m.id)}
            title={m.frame.title}
          >
            <div className="still">
              <Thumbnail s={s} frame={m.frame} />
              {m.frame.source === 'reel' && (
                <span className="reel-stamp">
                  <Layers size={12} />
                  {s.reels.find((r) => r.id === m.frame.reel)?.labels.length} 帧
                </span>
              )}
              <span className="stamp">{clock(m.time, true)}</span>
              {m === frames.at(-1) && <span className="current">{m.streaming ? '绘制中' : '最新'}</span>}
            </div>
            <div className="thumb-label">{m.frame.title}</div>
          </button>
        ))}
      </div>
    </section>
  )
}
