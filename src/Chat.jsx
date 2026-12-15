import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import {
  AudioLines,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  Check,
  RotateCcw,
  ArrowUp,
  X,
  LoaderCircle,
  CornerDownRight,
  ArrowDown,
  CodeXml,
  Volume2,
  VolumeX,
  GitCommitHorizontal,
  Gamepad2,
} from 'lucide-react'
import { IconButton, clock } from './Controls'
import { Portrait } from './Portrait'
import { ModelPicker } from './Cast.jsx'
import { presenterFor } from './cast.mjs'
import Playtest from './vibe/Playtest'
import { Illustration } from './Broadcast.jsx'
import './chat.css'

const panels = {
  jump: '跳跃调节器',
  look: '角色与场景',
  move: '移动与能力',
}
function speakMessage(message) {
  const voice = presenterFor(message?.presenter)
  const u = new SpeechSynthesisUtterance(message?.text || '语音已开启')
  u.lang = 'zh-CN'
  u.rate = voice.rate
  u.pitch = voice.pitch
  return u
}
const panelFields = {
  jump: ['height', 'airtime'],
  look: ['size', 'scarf', 'sky'],
  move: ['speed', 'doubleJump'],
}
const options = {
  height: ['跳跃高度', 1, 5, 0.1, 1, '格'],
  airtime: ['滞空时间', 0.4, 1.4, 0.05, 2, 's'],
  speed: ['移动速度', 90, 260, 5, 0, 'px/s'],
  size: ['角色大小', 0.6, 1.6, 0.05, 2, '×'],
}
function Slider({ field, value, update }) {
  const [label, min, max, step, digits, unit] = options[field]
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--value': ((value - min) / (max - min)) * 100 + '%' }}
        onChange={(e) => update({ [field]: Number(e.target.value) })}
      />
      <output>
        {value.toFixed(digits)} <em>{unit}</em>
      </output>
    </label>
  )
}
function Curve({ prefs: p, update }) {
  const x = 155,
    base = 82,
    h = p.height * 13.5
  const r = 62 + (p.airtime - 0.4) * 77
  const d = 'M' + (x - r) + ' ' + base + ' Q' + x + ' ' + (base - 2 * h) + ' ' + (x + r) + ' ' + base
  const drag = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    const height = (base - ((e.clientY - box.top) / box.height) * 96) / 13.5
    update({ height: Math.min(5, Math.max(1, +height.toFixed(1))) })
  }
  return (
    <svg
      className="curve"
      viewBox="0 0 310 96"
      preserveAspectRatio="none"
      aria-label="跳跃轨迹，拖动调整最高点"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e)
      }}
    >
      <defs>
        <pattern id="grid" width="25.83" height="16.4" patternUnits="userSpaceOnUse">
          <path d="M25.83 0H0V16.4" stroke="#3b4147" strokeWidth="1" fill="none" />
        </pattern>
        <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--green)" stopOpacity=".27" />
          <stop offset="1" stopColor="var(--green)" stopOpacity=".01" />
        </linearGradient>
      </defs>
      <rect width="310" height="96" fill="url(#grid)" />
      <path d="M8 82H302" stroke="#536056" strokeDasharray="3 4" />
      <path d={d + 'Z'} fill="url(#fade)" />
      <path d={d} fill="none" stroke="var(--green)" strokeWidth="2.25" />
      <path d={'M155 82V' + (base - h)} stroke="var(--green)" opacity=".55" strokeDasharray="3 3" />
      <circle cx={x} cy={base - h} r="9" fill="var(--green)" opacity=".14" />
      {[
        [x - r, base],
        [x, base - h],
        [x + r, base],
      ].map(([u, v], i) => (
        <circle
          key={i}
          cx={u}
          cy={v}
          r={i === 1 ? 4 : 3}
          fill={i === 1 ? '#efffd9' : 'var(--green)'}
          stroke="var(--green)"
          strokeWidth="1.6"
        />
      ))}
    </svg>
  )
}
function Panel({ s, trial, update, reset, apply, saving, act, close }) {
  const id = s.panel
  const custom = id === 'custom'
  const fields = custom ? s.custom.fields : panelFields[id]
  const optionsList = Object.entries(s.custom ? { ...panels, custom: s.custom.title } : panels)
  const changed = fields.some((k) => trial[k] !== (s.queued[k] ?? s.tuning[k]))
  const slider = (field) => <Slider {...{ field, value: trial[field], update }} />
  return (
    <section className="panel">
      <div className="panel-title">
        <label className="panel-select">
          <select
            aria-label="选择调节工具"
            value={id}
            onChange={(e) => act({ type: 'panel', panel: e.target.value })}
          >
            {optionsList.map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <div className="spacer" />
        {(changed || saving) && (
          <button className="primary apply" disabled={saving} onClick={() => apply(fields)}>
            {saving && <LoaderCircle className="spin" />}
            {saving ? '保存中' : '应用到工程'}
          </button>
        )}
        {changed && (
          <IconButton label="重置预览" onClick={() => reset(fields)}>
            <RotateCcw size={15} />
          </IconButton>
        )}
        <IconButton label="收起调节工具" onClick={close}>
          <X size={15} />
        </IconButton>
      </div>
      {fields.includes('height') && <Curve prefs={trial} update={update} />}
      {fields
        .filter((field) => options[field])
        .map((field) => (
          <React.Fragment key={field}>{slider(field)}</React.Fragment>
        ))}
      {fields.includes('scarf') && (
        <div className="choice">
          <span>围巾颜色</span>
          {['#ff4935', '#ffcb22', '#a3e635', '#4285ff', '#b276ff', '#ff73bb'].map((scarf, i) => (
            <button
              key={scarf}
              className="swatch"
              aria-pressed={trial.scarf === scarf}
              aria-label={['红色', '黄色', '绿色', '蓝色', '紫色', '粉色'][i]}
              style={{ background: scarf }}
              onClick={() => update({ scarf })}
            >
              {trial.scarf === scarf && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
      {fields.includes('sky') && (
        <div className="choice">
          <span>场景光线</span>
          {['day', 'sunset', 'night'].map((sky, i) => (
            <button
              key={sky}
              className={trial.sky === sky ? 'opt pick' : 'opt'}
              aria-pressed={trial.sky === sky}
              onClick={() => update({ sky })}
            >
              {['白昼', '黄昏', '夜晚'][i]}
            </button>
          ))}
        </div>
      )}
      {fields.includes('doubleJump') && (
        <>
          <div className="choice">
            <span>允许二段跳</span>
            <button
              role="switch"
              aria-checked={trial.doubleJump}
              aria-label="允许二段跳"
              className="switch"
              onClick={() => update({ doubleJump: !trial.doubleJump })}
            >
              <b />
            </button>
          </div>
          <p>同高度最远水平距离约 {((trial.speed * trial.airtime) / 20).toFixed(1)} 格</p>
        </>
      )}
    </section>
  )
}

function Message({ m, s, open, showFrame, grouped, showPanel }) {
  const [expanded, expand] = useState(false)
  const longReport =
    m.role === 'engineer' && !m.streaming && (m.text?.length > 175 || m.text?.split('\n').length > 6)
  const version = s.history.find((v) => v.sha === m.patch)
  const visibleFrame = m.frame && (m.frame.source !== 'reel' || s.reels?.some((r) => r.id === m.frame.reel))
  if (m.role === 'system') return <div className="system-msg">{m.text}</div>
  const Icon = m.role === 'engineer' ? CodeXml : AudioLines
  const presenter = m.role === 'host' && m.presenter && presenterFor(m.presenter)
  const user = m.role === 'user'
  return (
    <article className={'message ' + m.role + (grouped ? ' grouped' : '')}>
      <div className="message-body">
        {!user && !grouped && (
          <div className="who">
            {presenter ? <Portrait id={presenter.id} size={23} /> : <Icon size={15} />}
            <strong>{presenter ? presenter.name : m.role === 'engineer' ? '工程' : '解说'}</strong>
            <time title={clock(m.time, true)}>{clock(m.time)}</time>
          </div>
        )}
        {m.text && (
          <div className={longReport && !expanded ? 'copy excerpt' : 'copy'}>
            {m.text
              .split(/(\x60[^\x60]*\x60|\*\*[^*]*\*\*)/)
              .map((part, i) =>
                part.startsWith('`') ? (
                  <code key={i}>{part.slice(1, -1)}</code>
                ) : part.startsWith('**') ? (
                  <strong key={i}>{part.slice(2, -2)}</strong>
                ) : (
                  part
                ),
              )}
            {m.streaming && <span className="cursor" />}
          </div>
        )}
        {longReport && (
          <button className="report-toggle" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? '收起' : '展开工程说明'}
            <ChevronDown size={13} />
          </button>
        )}
        {user && (
          <div className="sent-by">
            {m.relay ? '已转交工程 · ' : ''}
            <time title={clock(m.time, true)}>{clock(m.time)}</time>
          </div>
        )}
        {visibleFrame && <Illustration s={s} message={m} choose={showFrame} />}
        {showPanel && (
          <button className="file" onClick={showPanel}>
            <SlidersHorizontal size={15} />
            <span>{panels[m.panel] || s.custom?.title}</span>
            <ChevronRight size={14} />
          </button>
        )}
        {version && (
          <button
            className="file"
            onClick={() => open('engineering', { tab: 'diff', sha: m.patch })}
            title={'查看变更 · ' + version.title}
          >
            <GitCommitHorizontal size={16} />
            <span>{version.title}</span>
            <ChevronRight size={14} />
          </button>
        )}
      </div>
    </article>
  )
}

export default function Chat({
  state: s,
  act,
  trial,
  update,
  reset,
  apply,
  saving,
  notify,
  showFrame,
  enterGame,
  tryLatest,
  open,
  section,
  show,
  collapsed,
  heldVersion,
  recording,
  onRecording,
  previewBuild,
}) {
  const testing = section === 'feedback'
  const [tools, expand] = useState(false)
  const [text, type] = useState('')
  const [relay, forward] = useState(false)
  const [speaking, speak] = useState(false)
  const [near, atEnd] = useState(true)
  const presenter = presenterFor(s.preferences?.presenter)
  const seenKey = 'devcast:playtest:' + s.project.id
  const [seen, acknowledge] = useState(() => {
    try {
      return localStorage.getItem(seenKey)
    } catch {
      return null
    }
  })
  const [launch, requestPlay] = useState(0)
  const head = s.history[0].sha
  // A running studio from before the upgrade already emits a version message.
  const completed =
    s.playableBuild === head ||
    (!s.preferences &&
      s.messages.some((m) => m.role === 'engineer' && m.patch === head && m.text === '已保存可试玩版本。'))
  const build = s.preview && completed && !s.busy.engineer && !s.trees[0].dirty ? head : null
  const dismissBuild = () => {
    if (!build) return
    acknowledge(build)
    try {
      localStorage.setItem(seenKey, build)
    } catch {
      /* Private windows may block site storage. */
    }
  }
  const openBuild = () => {
    if (recording) return
    dismissBuild()
    requestPlay((n) => n + 1)
    previewBuild()
  }
  const stream = useRef(null),
    editor = useRef(null),
    lastSeen = useRef(new Set(s.messages.map((m) => m.id)))
  const request = s.messages.findLast((m) => m.role === 'host' && m.panel)
  const panelKey = s.panel === 'custom' ? JSON.stringify(s.custom) : s.panel
  const oldPanel = useRef({ panelKey, requestId: request?.id })
  const messages = s.messages.filter(
    (m) => m.text || m.frame || (m === request && !tools && m.panel === s.panel),
  )
  const last = messages.at(-1)
  const latest = messages.findLast((m) => m.role === 'engineer' || m.role === 'host')
  const [read, markRead] = useState(latest?.id)
  useEffect(() => {
    if (!testing && !collapsed) markRead(latest?.id)
  }, [testing, collapsed, latest?.id])
  const bottom = () => {
    const box = stream.current
    if (box) {
      box.scrollTop = box.scrollHeight
      atEnd(true)
    }
  }
  useLayoutEffect(() => {
    if (!collapsed && !testing && (near || last?.role === 'user')) bottom()
  }, [
    testing,
    collapsed,
    tools,
    last?.id,
    last?.text,
    last?.frame?.title,
    s.panel,
    s.busy.engineer,
    s.busy.host,
  ])
  useLayoutEffect(() => {
    if (testing || collapsed || !near) return
    const observer = new ResizeObserver(bottom)
    observer.observe(stream.current)
    return () => observer.disconnect()
  }, [testing, collapsed, near])
  useEffect(() => {
    const previous = oldPanel.current
    if (s.tuning && (previous.panelKey !== panelKey || (request && previous.requestId !== request.id)))
      expand(true)
    oldPanel.current = { panelKey, requestId: request?.id }
  }, [panelKey, request?.id, !!s.tuning])
  useEffect(() => {
    if (!tools) return
    const key = (e) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) expand(false)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [tools])

  useEffect(() => {
    for (const m of s.messages) {
      if (m.role === 'host' && !m.streaming && !lastSeen.current.has(m.id)) {
        if (speaking && m.text && 'speechSynthesis' in window) {
          const utterance = speakMessage(m)
          window.speechSynthesis.speak(utterance)
        }
        lastSeen.current.add(m.id)
      }
    }
  }, [s.messages])
  const narration = () => {
    if (!window.speechSynthesis) {
      notify('此浏览器不支持语音合成')
      return
    }
    speak(!speaking)
    if (speaking) window.speechSynthesis.cancel()
    else {
      const u = speakMessage(s.messages.findLast((m) => m.role === 'host'))
      u.onerror = (e) => {
        if (!['interrupted', 'canceled'].includes(e.error)) {
          notify('系统语音不可用，请检查中文语音包')
          speak(false)
        }
      }
      window.speechSynthesis.speak(u)
    }
  }
  const send = async () => {
    const msg = text.trim()
    if (!msg) return
    if (!s.connected && !s.tuning) {
      open('settings')
      return
    }
    const askedForPanel = s.tuning && /调节器|调节工具|面板|调参/.test(msg)
    type('')
    forward(false)
    atEnd(true)
    if (editor.current) editor.current.style.height = ''
    try {
      await act({ type: 'chat', text: msg, relay }, true)
      if (askedForPanel) expand(true)
    } catch (e) {
      notify(e.message)
      type((t) => t || msg)
      if (relay) forward(true)
    }
  }

  return (
    <aside id="side" hidden={collapsed} className={testing ? 'testing' : ''} aria-label="互动侧栏">
      <div className="chat-head">
        <button
          className="aside-tab"
          aria-pressed={!testing}
          title={testing && latest?.id !== read ? '有新进展' : undefined}
          onClick={() => show('chat')}
        >
          直播解说{testing && latest?.id !== read && <i className="unread" aria-hidden="true" />}
        </button>
        <button className="aside-tab" aria-pressed={testing} onClick={() => show('feedback')}>
          试玩反馈
        </button>
        <span className="spacer" />
        {!testing && s.preferences && (
          <button
            className="host-picker"
            aria-label="选择解说员"
            title={presenter.name + ' · ' + presenter.style + ' · 切换解说员'}
            onClick={() => open('settings')}
          >
            <Portrait id={presenter.id} />
            <span>{presenter.name}</span>
            <ChevronDown size={12} />
          </button>
        )}
        {!testing && (
          <IconButton
            className="voice"
            label={speaking ? '关闭语音解说' : '开启语音解说'}
            aria-pressed={speaking}
            onClick={narration}
          >
            {speaking ? <Volume2 /> : <VolumeX />}
          </IconButton>
        )}
      </div>
      <Playtest
        {...{ s, enterGame, tryLatest, open, act, notify, recording, onRecording, launch }}
        onStart={dismissBuild}
        newBuild={build && build !== seen ? openBuild : null}
        visible={testing}
      />
      <div
        className="stream"
        ref={stream}
        hidden={testing}
        onScroll={(e) => {
          const el = e.currentTarget
          if (!testing && !collapsed) atEnd(el.scrollHeight - el.clientHeight - el.scrollTop < 38)
        }}
      >
        {messages.map((m, i) => (
          <Message
            key={m.id}
            {...{ m, s, open, showFrame }}
            showPanel={s.tuning && !tools && request === m && m.panel === s.panel ? () => expand(true) : null}
            grouped={
              m.role === messages[i - 1]?.role &&
              m.presenter === messages[i - 1]?.presenter &&
              m.time - messages[i - 1].time < 90000
            }
          />
        ))}
        {(s.busy.host || s.busy.engineer) && (
          <div className="thinking">
            <LoaderCircle size={13} className="spin" />
            {s.busy.engineer ? '工程正在开发…' : (s.preferences ? presenter.name : '解说') + '正在准备画面…'}
          </div>
        )}
        {!!Object.keys(s.queued).length && <div className="thinking">已记录调参，等待工程保存。</div>}
      </div>
      <div className="composer" hidden={testing}>
        {!near && (
          <button className="latest" onClick={bottom}>
            <ArrowDown size={14} />
            回到最新
          </button>
        )}
        {s.tuning &&
          tools &&
          (heldVersion ? (
            <div className="panel">
              <p>当前试玩的版本和工程不同。切换到新版或结束试玩后即可调参。</p>
            </div>
          ) : (
            <Panel {...{ s, trial, update, reset, apply, saving, act, close: () => expand(false) }} />
          ))}
        {build && build !== seen && !recording && (
          <div className="build-invite" key={build} role="status">
            <button
              className="build-open"
              aria-label="新版已就绪，前往试玩反馈"
              title={s.history[0].title}
              onClick={openBuild}
            >
              <Gamepad2 size={21} />
              <span>
                新版已就绪<small>{s.history[0].title}</small>
              </span>
              <strong>
                试玩反馈
                <ChevronRight size={15} />
              </strong>
            </button>
            <IconButton label="忽略这次试玩提醒" onClick={dismissBuild}>
              <X />
            </IconButton>
          </div>
        )}
        <div className={'entry' + (relay ? ' directing' : '')}>
          <textarea
            ref={editor}
            id="message"
            rows="1"
            maxLength={4000}
            aria-label="对话内容"
            placeholder={
              relay
                ? '告诉工程要修改什么…'
                : s.connected
                  ? '问解说，或描述想改的地方…'
                  : s.tuning
                    ? '询问玩法，或试试调参…'
                    : '写下想法，连接 Codex 后发送…'
            }
            value={text}
            onChange={(e) => {
              type(e.target.value)
              e.target.style.height = 'auto'
              e.target.style.height = e.target.scrollHeight + 'px'
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className="row input-tools">
            <button
              className="route"
              aria-pressed={relay}
              title={relay ? '取消直接转交' : '下一条消息优先发给工程 Codex'}
              onClick={() => {
                forward(!relay)
                editor.current.focus()
              }}
            >
              <CornerDownRight size={15} />
              {relay ? '直接发给工程' : '转交工程'}
              {relay && <Check size={13} />}
            </button>
            {s.tuning && (
              <button
                className="tune-toggle"
                aria-expanded={tools}
                aria-label="调节工具"
                onClick={() => expand(!tools)}
                title="调节游戏参数"
              >
                <SlidersHorizontal size={14} />
                <span>调参</span>
              </button>
            )}
            <span className="spacer" />
            {s.preferences && !testing && !collapsed && (
              <ModelPicker s={s} act={act} role={relay ? 'engineer' : 'host'} />
            )}
            <IconButton className="send" label="发送" disabled={!text.trim()} onClick={send}>
              <ArrowUp size={18} />
            </IconButton>
          </div>
        </div>
      </div>
    </aside>
  )
}
