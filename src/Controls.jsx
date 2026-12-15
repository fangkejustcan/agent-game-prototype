import React, { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, X } from 'lucide-react'

export function RecordingStatus({ status }) {
  const label = { mic: '录音中', muted: '麦克风静音', lost: '录音中断', game: '未开启录音' }[status]
  if (!label) return null
  return (
    <span className={'record-status ' + status} role="status">
      {status === 'mic' ? <Mic size={15} /> : <MicOff size={15} />}
      {label}
    </span>
  )
}

export const clock = (t, full = false) =>
  new Date(t).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    ...(full && { second: '2-digit' }),
  })

export function IconButton({ label, children, className = '', ...props }) {
  return (
    <button type="button" className={'icon-btn ' + className} title={label} aria-label={label} {...props}>
      {children}
    </button>
  )
}

// Some games size a WebGL renderer once, in the first script. Give the
// sandbox a real viewport before navigating, even if a reel is on air.
// Once started, keep the same document when the camera leaves and returns.
export function GameFrame({ frameRef, src, onLoad, ...props }) {
  const local = useRef(null)
  const ref = frameRef || local
  const [sized, start] = useState(false)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width || !entry.contentRect.height) return
      observer.disconnect()
      start(true)
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return (
    <iframe
      ref={ref}
      sandbox="allow-scripts"
      {...props}
      src={sized ? src : undefined}
      onLoad={sized ? onLoad : undefined}
    />
  )
}

// One set of mutually exclusive views. Arrow keys also work when space is tight.
export function Views({ label, items, value, change, className = '' }) {
  return (
    <div
      className={'views ' + className}
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const buttons = [...e.currentTarget.querySelectorAll('button:enabled')]
        const i = buttons.indexOf(e.target)
        const target =
          buttons[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? buttons.length - 1
                : (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
          ]
        target?.focus()
        target?.click()
      }}
    >
      {items.map(([id, name, Icon]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => change(id)}>
          {Icon && <Icon size={15} />} {name}
        </button>
      ))}
    </div>
  )
}

export function Modal({ title, kind, close, tools, children, busy = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    const from = document.activeElement
    dialog.showModal()
    dialog.querySelector('input[data-initial-focus]')?.focus()
    return () => {
      dialog.close()
      if (from?.isConnected && document.activeElement === document.body) from.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={'dialog ' + kind}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
    >
      <div className="modal-inner">
        <div className="dialog-title">
          <h2>{title}</h2>
          <span className="spacer" />
          {tools}
          <IconButton label="关闭" disabled={busy} onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
