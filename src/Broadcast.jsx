import React, { useEffect, useMemo, useState } from 'react'
import {
  Gamepad2,
  Image as ImageIcon,
  Play,
  Pause,
  Layers,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  PenTool,
  GitBranch,
} from 'lucide-react'
import { IconButton, GameFrame, clock, Modal, Views } from './Controls'
import { imageSource, mediaVersion, mediaUrl, shotUrl } from './broadcast.mjs'
import './broadcast.css'

function Thumbnail({ frame, s, detail = false }) {
  const [failed, fail] = useState('')
  const ink = frame.source && imageSource(frame.svg, frame.presenter)
  if (!frame.source) return <Storyboard frame={frame} compact={!detail} />
  const url =
    frame.source === 'reel' && s.reels?.some((r) => r.id === frame.reel)
      ? shotUrl(s.project.id, frame.reel, frame.focus)
      : frame.source === 'asset'
        ? mediaUrl(s.project.id, frame.version || mediaVersion(s), frame.asset)
        : frame.still
          ? '/api/still?project=' + s.project.id + '&version=' + encodeURIComponent(frame.version)
          : ''
  if (url && failed !== url)
    return (
      <>
        <img className="drawn" loading="lazy" src={url} alt={frame.title} onError={() => fail(url)} />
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
      {detail ? '没有保存这帧的截图，结束试玩后可以切换游戏版本。' : '游戏实机'}
    </div>
  )
}

export function Storyboard({ frame, compact = false }) {
  const src = useMemo(() => imageSource(frame.svg, frame.presenter), [frame.svg, frame.presenter])
  const [bad, fail] = useState('')
  if (src && bad !== src)
    return <img className="drawn" alt={frame.title} src={src} onError={() => fail(src)} />
  return (
    <div className={'flowboard ' + (compact ? 'mini' : '')} data-presenter={frame.presenter}>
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

export const reelType = {
  feedback: '试玩现场',
  catalog: '现有素材',
  view: '工程查看',
  paint: '绘制回放',
  preview: '独立预览',
  save: '保存快照',
  generated: '生成图像',
}

export function ReelPlayer({ project, reel, focus, following, hold, finish, spotlight }) {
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
      {length > 1 && (
        <div className="reel-title">
          <span>{reel.labels[index]}</span>
        </div>
      )}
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

export function Illustration({ message: m, choose, s }) {
  const frame = m.frame
  const Icon =
    frame.source === 'game'
      ? Gamepad2
      : frame.source === 'asset'
        ? ImageIcon
        : frame.source === 'reel'
          ? Layers
          : PenTool
  const preview = (frame.source && frame.source !== 'game') || frame.still || (frame.svg && !frame.source)
  return (
    <button className="illustration" onClick={() => choose(m.id)} title={'查看画面 · ' + frame.title}>
      {preview ? (
        <div className="mini-shot">
          <Thumbnail s={s} frame={frame} />
        </div>
      ) : (
        <Icon size={15} />
      )}
      <span>{frame.title}</span>
      <ChevronRight size={14} />
    </button>
  )
}

function VersionThumb({ v, projectId, still }) {
  const [failed, fail] = useState(false)
  if (!v.preview)
    return (
      <div className="game-still">
        <GitBranch size={17} />
        仅代码
      </div>
    )
  if (still && !failed)
    return (
      <img
        className="drawn"
        loading="lazy"
        src={'/api/still?project=' + projectId + '&version=' + v.sha}
        onError={() => fail(true)}
        alt=""
      />
    )
  return (
    <GameFrame
      loading="lazy"
      tabIndex="-1"
      title={'快照 · ' + v.title}
      src={'/play/' + projectId + '/' + v.sha + '/index.html?still'}
    />
  )
}

// The gallery exists only while requested. In particular, no game instances for
// historical versions are left running underneath the current play session.
export function Gallery({ state: s, frames, pin, select, close, initial, recording }) {
  const items = [
    ...(frames.length ? [['frames', '直播画面']] : []),
    ...(s.assets?.length ? [['assets', '素材']] : []),
    ...(!recording ? [['versions', '游戏版本']] : []),
  ]
  const [chosen, show] = useState(initial?.frame ? 'frames' : initial)
  const [focus, inspect] = useState(initial?.frame)
  const tab = items.some(([id]) => id === chosen) ? chosen : items[0]?.[0]
  const latest = s.history[0].sha
  const [page, go] = useState(0)
  const size = tab === 'versions' ? 6 : 12
  const rows =
    tab === 'frames'
      ? [...frames].reverse().map((m) => ({
          id: m.id,
          title: m.frame.title,
          frame: m.frame,
          time: m.time,
          label: m.frame.reel ? reelType[s.reels?.find((r) => r.id === m.frame.reel)?.kind] : null,
        }))
      : tab === 'assets'
        ? s.assets.map((asset) => ({
            id: 'asset:' + asset,
            title: asset,
            frame: { source: 'asset', asset, title: asset },
          }))
        : tab === 'versions'
          ? s.history.map((v) => ({
              id: v.sha === latest && !s.trees[0].dirty ? 'game' : 'version:' + v.sha,
              title: v.title,
              version: v,
              time: v.time,
              label: v.sha.slice(0, 7),
            }))
          : []
  const last = Math.max(0, Math.ceil(rows.length / size) - 1)
  const current = Math.min(page, last)
  const start = current * size
  const detail = recording && rows.find((row) => row.id === focus)
  const reel = detail?.frame?.reel && s.reels?.find((r) => r.id === detail.frame.reel)
  const pick = (row) => {
    if (recording) {
      inspect(row.id)
      return
    }
    select(row.id)
    close()
  }
  return (
    <Modal kind="gallery" title={detail ? detail.title : '回看'} close={close}>
      {detail ? (
        <div className="gallery-body">
          <div className="still detail">
            {reel ? (
              <ReelPlayer
                project={s.project.id}
                reel={reel}
                focus={detail.frame.focus}
                following={false}
                hold={() => {}}
              />
            ) : (
              <Thumbnail s={s} frame={detail.frame} detail />
            )}
          </div>
          <button className="all-frames" onClick={() => inspect(null)}>
            <ChevronLeft size={15} />
            全部画面
          </button>
        </div>
      ) : (
        <>
          {items.length > 1 && (
            <Views
              label="回看内容"
              items={items}
              value={tab}
              change={(id) => {
                show(id)
                go(0)
              }}
            />
          )}
          <div className="gallery-body" key={tab + current}>
            {recording && <p>试玩仍在记录，查看画面不会切换游戏。</p>}
            {!rows.length && <p>暂时没有可回看的画面。</p>}
            <div className={'grid-history ' + tab}>
              {rows.slice(start, start + size).map((row, i) => {
                const first = start + i === 0
                const selected =
                  pin === row.id ||
                  (!!pin && pin === row.frame?.reel) ||
                  (!pin && first && (tab === 'frames' || (tab === 'versions' && !s.trees[0].dirty)))
                return (
                  <button
                    className={'thumb ' + (selected ? 'selected' : '')}
                    key={row.version?.sha || row.id}
                    title={row.title}
                    aria-label={row.title}
                    aria-pressed={selected}
                    onClick={() => pick(row)}
                  >
                    <div className="still">
                      {row.version ? (
                        <VersionThumb
                          projectId={s.project.id}
                          v={row.version}
                          still={frames.some((m) => m.frame.still && m.frame.version === row.version.sha)}
                        />
                      ) : (
                        <Thumbnail s={s} frame={row.frame} />
                      )}
                      {first && tab !== 'assets' && (
                        <span className="current">
                          {tab === 'versions' && s.trees[0].dirty ? '最近提交' : '最新'}
                        </span>
                      )}
                    </div>
                    <div className="thumb-label">{row.title}</div>
                    {row.time && (
                      <div className="thumb-info">
                        <time>{clock(row.time, true)}</time>
                        {row.label && <span>{row.label}</span>}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          {last > 0 && (
            <div className="row gallery-pages">
              <IconButton label="上一页" disabled={!current} onClick={() => go(current - 1)}>
                <ChevronLeft />
              </IconButton>
              <span>
                {current + 1} / {last + 1}
              </span>
              <IconButton label="下一页" disabled={current === last} onClick={() => go(current + 1)}>
                <ChevronRight />
              </IconButton>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
