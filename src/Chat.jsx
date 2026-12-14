import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import {
  Radio,
  AudioLines,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  Check,
  RotateCcw,
  ArrowUp,
  GitMerge,
  Wrench,
  LoaderCircle,
  Square,
  CornerDownRight,
  ArrowDown,
  CodeXml,
  Shirt,
  MoveHorizontal,
  Activity,
  Headphones,
} from 'lucide-react'
import { Avatar, IconButton, clock } from './ui'
import Playtest from './vibe/Playtest'
import { Illustration } from './Broadcast.jsx'
import { diffFiles, Stats } from './Preview'

const panels = {
  jump: ['跳跃调节器', Activity],
  look: ['角色与场景', Shirt],
  move: ['移动与能力', MoveHorizontal],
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
function Panel({ s, trial, update, reset, apply, saving, openMenu }) {
  const id = s.panel
  const custom = id === 'custom'
  const fields = custom ? s.custom.fields : panelFields[id]
  const name = custom ? s.custom.title : panels[id][0]
  const slider = (field) => <Slider {...{ field, value: trial[field], update }} />
  return (
    <section className="panel">
      <div className="panel-title">
        <SlidersHorizontal size={17} />
        <button onClick={openMenu}>
          {name}
          <ChevronDown size={14} />
        </button>
        <div className="spacer" />
        <IconButton label="重置预览" onClick={() => reset(fields)}>
          <RotateCcw size={15} />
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
      <button className="primary apply" disabled={saving} onClick={() => apply(fields)}>
        {saving ? <LoaderCircle className="spin" /> : <GitMerge />}
        {saving ? '正在合并…' : '应用到工程'}
      </button>
    </section>
  )
}

function Message({ m, s, choose, showFrame }) {
  const version = s.history.find((v) => v.sha === m.patch)
  const [detail, load] = useState(null)
  useEffect(() => {
    if (!m.patch) return
    if (m.patch === s.history[0].sha && !s.trees[0].dirty) {
      load(s.diff)
      return
    }
    if (version)
      fetch('/api/diff?ref=' + m.patch)
        .then((r) => r.json())
        .then((d) => load(d.diff))
        .catch(() => {})
  }, [m.patch])
  if (m.role === 'system') return <div className="system-msg">{m.text}</div>
  const file = diffFiles(detail || '')[0]
  return (
    <article className={'message ' + m.role}>
      <Avatar role={m.role} />
      <div className="message-body">
        <div className="who">
          <strong>{{ user: '你', host: '解说 Codex', engineer: '工程 Codex' }[m.role]}</strong>
          {m.role === 'host' && <AudioLines className="waves" size={16} />}
          {m.relay && <small>优先转交</small>}
          <time>{clock(m.time, true)}</time>
        </div>
        <div className="copy">
          {m.text
            .split(/(`[^`]*`|\*\*[^*]*\*\*)/)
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
        {m.frame && (m.frame.source !== 'reel' || s.reels?.some((r) => r.id === m.frame.reel)) && (
          <Illustration s={s} message={m} choose={showFrame} />
        )}
        {version && (
          <button className="file" onClick={() => choose(m.patch, 'diff')}>
            {file?.file.endsWith('.js') ? <b className="js">JS</b> : <CodeXml size={16} />}
            <span>{file?.file || '查看代码变更'}</span>
            <div className="spacer" />
            {file && <Stats file={file} />}
            <ChevronRight size={15} />
          </button>
        )}
      </div>
    </article>
  )
}

export default function Chat({
  state: s,
  choose,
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
}) {
  const [testing, toggleTest] = useState(false)
  const [recording, onRecording] = useState(false)
  const [text, type] = useState('')
  const [relay, forward] = useState(false)
  const [speaking, speak] = useState(false)
  const [menu, toggle] = useState(false)
  const [near, atEnd] = useState(true)
  const stream = useRef(null),
    editor = useRef(null),
    lastSeen = useRef(new Set(s.messages.map((m) => m.id)))
  const last = s.messages.at(-1)
  const bottom = () => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (near || last.role === 'user') bottom()
  }, [testing, last.id, last.text, last.frame?.title, s.panel, s.busy.engineer, s.busy.host])
  useEffect(() => {
    for (const m of s.messages) {
      if (m.role === 'host' && !m.streaming && !lastSeen.current.has(m.id)) {
        if (speaking && m.text && 'speechSynthesis' in window) {
          const utterance = new SpeechSynthesisUtterance(m.text)
          utterance.lang = 'zh-CN'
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
      const u = new SpeechSynthesisUtterance(
        s.messages.filter((m) => m.role === 'host').at(-1)?.text || '语音已开启',
      )
      u.lang = 'zh-CN'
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
    type('')
    forward(false)
    atEnd(true)
    if (editor.current) editor.current.style.height = ''
    try {
      await act({ type: 'chat', text: msg, relay }, true)
    } catch (e) {
      notify(e.message)
      type((t) => t || msg)
    }
  }
  return (
    <aside className={testing ? 'testing' : ''}>
      <div className="chat-head">
        <button className="aside-tab" aria-pressed={!testing} onClick={() => toggleTest(false)}>
          <Radio size={18} />
          直播解说
        </button>
        <button
          className={'aside-tab ' + (recording ? 'vt-live' : '')}
          aria-pressed={testing}
          onClick={() => toggleTest(true)}
        >
          试玩反馈
        </button>
        <div className="spacer" />
        <button
          className={'voice ' + (speaking ? 'enabled' : '')}
          aria-label="语音解说"
          aria-pressed={speaking}
          onClick={narration}
        >
          <Headphones size={17} />
          语音
          <span className="switch" aria-checked={speaking}>
            <b />
          </span>
        </button>
      </div>
      <Playtest {...{ s, enterGame, tryLatest, open, act, notify, onRecording }} visible={testing} />
      <div
        className="stream"
        ref={stream}
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd(el.scrollHeight - el.clientHeight - el.scrollTop < 36)
        }}
      >
        {s.messages.map((m) => (
          <Message key={m.id} {...{ m, s, choose, showFrame }} />
        ))}
        {(s.busy.host || s.busy.engineer) && (
          <div className="thinking">
            <LoaderCircle size={13} className="spin" />
            {s.busy.host ? '解说 Codex 正在准备画面' : '工程 Codex 正在开发'}…
          </div>
        )}
        {s.tuning && <Panel {...{ s, trial, update, reset, apply, saving }} openMenu={() => toggle(true)} />}
        {!!Object.keys(s.queued).length && (
          <div className="thinking">用户参数待合并 · 可在工作树查看状态</div>
        )}
      </div>
      <div className="composer">
        {!near && (
          <button className="latest" onClick={bottom}>
            <ArrowDown size={14} />
            回到最新
          </button>
        )}
        {menu && (
          <>
            <div className="catch" onClick={() => toggle(false)} />
            <div className="menu">
              {Object.entries(
                s.custom ? { ...panels, custom: [s.custom.title, SlidersHorizontal] } : panels,
              ).map(([id, [name, Icon]]) => (
                <button
                  key={id}
                  onClick={() => {
                    toggle(false)
                    atEnd(true)
                    act({ type: 'panel', panel: id })
                    requestAnimationFrame(bottom)
                  }}
                >
                  <Icon size={17} />
                  {name}
                  <div className="spacer" />
                  {id === s.panel && <Check size={15} />}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="entry">
          <textarea
            ref={editor}
            rows="1"
            maxLength={4000}
            aria-label="对话内容"
            placeholder={relay ? '输入要优先转交的修改需求…' : '和解说 Codex 聊聊…'}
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
            {s.tuning && (
              <>
                <button onClick={() => toggle(!menu)} aria-expanded={menu}>
                  <Wrench size={16} />
                  调节工具
                </button>
                <span className="divider" />
              </>
            )}
            <button
              className={relay ? 'on' : ''}
              aria-pressed={relay}
              onClick={() => {
                forward(!relay)
                editor.current.focus()
              }}
            >
              <CornerDownRight size={16} />
              转交工程
            </button>
            <div className="spacer" />
            {s.connected && (s.busy.engineer || s.busy.host) && (
              <IconButton label="停止任务" onClick={() => act({ type: 'stop' })}>
                <Square size={14} fill="currentColor" />
              </IconButton>
            )}
            <IconButton
              className="send"
              label="发送"
              onClick={() => (text.trim() ? send() : editor.current.focus())}
            >
              <ArrowUp size={19} strokeWidth={2.5} />
            </IconButton>
          </div>
        </div>
      </div>
    </aside>
  )
}
