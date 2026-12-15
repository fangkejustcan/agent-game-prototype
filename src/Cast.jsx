import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, ChevronLeft, Cpu, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { effortLabel, presenterFor, presenters, resolveChoice } from './cast.mjs'
import { Portrait, StyleSample } from './Portrait'
import { IconButton } from './Controls'
import './cast.css'

const names = { engineer: '工程', host: '解说' }

export function useCatalog(s, enabled = true) {
  const [value, set] = useState(null)
  const [loading, load] = useState(false)
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!s.preferences || !enabled) return
    const controller = new AbortController()
    report('')
    load(true)
    const query = new URLSearchParams({ project: s.project.id, refresh: attempt ? '1' : '0' })
    fetch('/api/models?' + query, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok || !data.models?.length) throw Error(data.error)
        set(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) report('暂时无法读取模型，可以使用本机默认设置。')
      })
      .finally(() => {
        if (!controller.signal.aborted) load(false)
      })
    return () => controller.abort()
  }, [enabled, s.project.id, !!s.preferences, attempt])
  return { value, loading, error, refresh: () => retry((n) => n + 1) }
}

export function Presenters({ value, change, disabled }) {
  const selected = presenterFor(value)
  return (
    <section className="cast-picker" aria-label="解说员">
      <div className="cast-heading">选择解说员</div>
      <div className="cast-cards">
        {presenters.map((p) => (
          <button
            key={p.id}
            aria-pressed={value === p.id}
            aria-label={p.name + ' · ' + p.style}
            disabled={disabled}
            onClick={() => change(p.id)}
            style={{ '--identity': p.color }}
          >
            <StyleSample id={p.id} />
            <Portrait id={p.id} size={54} />
            {value === p.id && (
              <span className="cast-check">
                <Check size={12} strokeWidth={3} />
              </span>
            )}
            <strong>{p.name}</strong>
            <small>{p.style}</small>
          </button>
        ))}
      </div>
      <div className="cast-example" aria-live="polite" style={{ '--identity': selected.color }}>
        <strong>{selected.tone}</strong>
        <div>“{selected.sample}”</div>
      </div>
    </section>
  )
}

export function CatalogStatus({ catalog }) {
  return (
    <div className="cast-heading row">
      模型与推理强度
      <div className="spacer" />
      {catalog.loading ? (
        <LoaderCircle size={14} className="spin" />
      ) : (
        <IconButton label="刷新模型列表" onClick={catalog.refresh}>
          <RefreshCw />
        </IconButton>
      )}
    </div>
  )
}

function optionsFor(s, role, choice, catalog) {
  const { model: id } = resolveChoice(choice, role, catalog.value, s.defaults?.[role])
  const base = resolveChoice({}, role, catalog.value, s.defaults?.[role])
  const models = catalog.value?.models || []
  const model = models.find((m) => m.id === id)
  const auto = resolveChoice({ ...choice, effort: '' }, role, catalog.value, s.defaults?.[role])
  const switchModel = (model) => {
    const next = models.find((m) => m.id === (model || base.model))
    return { model, effort: next?.efforts.includes(choice.effort) ? choice.effort : '' }
  }
  return { models, model, base, auto, switchModel }
}
export function RoleOptions({ s, role, choice, catalog, change, disabled }) {
  const { models, model, base, auto, switchModel } = optionsFor(s, role, choice, catalog)
  return (
    <div className="role-options">
      <label>
        <select
          aria-label={names[role] + '模型'}
          disabled={disabled || (!choice.model && !models.length)}
          value={choice.model}
          onChange={(e) => change(switchModel(e.target.value))}
        >
          <option value="">{base.model ? '默认 · ' + base.model : '本机默认'}</option>
          {choice.model && !model && <option value={choice.model}>{choice.model}</option>}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.images === false ? ' · 仅文字' : ''}
            </option>
          ))}
        </select>
        <ChevronDown size={14} />
      </label>
      <label>
        <select
          aria-label={names[role] + '推理强度'}
          disabled={disabled || (!model?.efforts.length && !choice.effort)}
          value={choice.effort}
          onChange={(e) => change({ ...choice, effort: e.target.value })}
        >
          <option value="">{auto.effort ? '自动 · ' + effortLabel(auto.effort) : '自动'}</option>
          {choice.effort && !model?.efforts.includes(choice.effort) && (
            <option value={choice.effort}>{effortLabel(choice.effort)}</option>
          )}
          {model?.efforts.map((v) => (
            <option value={v} key={v}>
              {effortLabel(v)} · {v}
            </option>
          ))}
        </select>
        <ChevronDown size={14} />
      </label>
    </div>
  )
}

export function ModelPicker({ s, act, role }) {
  const [open, toggle] = useState(false)
  const [busy, working] = useState(false)
  const [target, select] = useState(role)
  const [level, levels] = useState(false)
  const ref = useRef(null)
  const trigger = useRef(null)
  const catalog = useCatalog(s, open)
  useEffect(() => {
    if (!open) return
    const outside = (e) => {
      if (!ref.current.contains(e.target)) toggle(false)
    }
    const key = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        toggle(false)
        trigger.current.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  const choice = resolveChoice(s.preferences[role], role, catalog.value, s.defaults?.[role])
  const title = catalog.value?.models.find((m) => m.id === choice.model)?.name || choice.model || '模型'
  const label = title + (choice.effort ? ' · ' + effortLabel(choice.effort) : '')
  const selected = s.preferences[target]
  const { models, model, base, auto, switchModel } = optionsFor(s, target, selected, catalog)
  const change = async (next) => {
    working(true)
    try {
      if (await act({ type: 'configure', preferences: { [target]: next } })) {
        toggle(false)
        trigger.current?.focus()
      }
    } finally {
      working(false)
    }
  }
  return (
    <div
      ref={ref}
      className="model-picker"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) toggle(false)
      }}
    >
      <button
        aria-expanded={open}
        aria-label="选择模型和推理强度"
        title={names[role] + ' Codex · ' + label}
        ref={trigger}
        onClick={() => {
          select(role)
          levels(false)
          toggle(!open)
        }}
      >
        <Cpu size={14} />
        <span>{title}</span>
        {choice.effort && <small>{effortLabel(choice.effort)}</small>}
        <ChevronDown size={12} />
      </button>
      {open && (
        <section className="model-pop" aria-label="模型设置">
          <div className="row role-tabs">
            {Object.entries(names).map(([id, name]) => (
              <button
                key={id}
                aria-pressed={id === target}
                disabled={busy}
                onClick={() => {
                  select(id)
                  levels(false)
                }}
              >
                {name} Codex
              </button>
            ))}
            <span className="spacer" />
            {busy || catalog.loading ? (
              <LoaderCircle size={14} className="spin" />
            ) : (
              <IconButton label="刷新模型列表" onClick={catalog.refresh}>
                <RefreshCw />
              </IconButton>
            )}
            <IconButton label="关闭模型设置" onClick={() => toggle(false)}>
              <X />
            </IconButton>
          </div>
          <button
            className="effort-entry"
            aria-label={level ? '返回模型列表' : '推理强度'}
            onClick={() => levels(!level)}
            disabled={busy || (!level && !model?.efforts.length && !selected.effort)}
          >
            {level && <ChevronLeft size={14} />}推理强度
            <span className="spacer" />
            <strong>
              {selected.effort
                ? effortLabel(selected.effort)
                : '自动' + (auto.effort ? ' · ' + effortLabel(auto.effort) : '')}
            </strong>
            {!level && <ChevronRight size={14} />}
          </button>
          <div className="model-list" key={target + level}>
            {level
              ? ['', ...(model?.efforts || [])].map((v) => (
                  <button
                    key={v}
                    disabled={busy}
                    aria-pressed={selected.effort === v}
                    onClick={() => change({ ...selected, effort: v })}
                  >
                    {effortLabel(v)}
                    <small>{v || effortLabel(auto.effort)}</small>
                    <span className="spacer" />
                    {selected.effort === v && <Check size={14} />}
                  </button>
                ))
              : [{ id: '', name: '本机默认' }, ...models].map((m) => (
                  <button
                    key={m.id}
                    disabled={busy}
                    aria-pressed={m.id === selected.model}
                    onClick={() => change(switchModel(m.id))}
                  >
                    {m.name}
                    {!m.id && <small>{base.model}</small>}
                    {m.images === false && <small>仅文字</small>}
                    <span className="spacer" />
                    {m.id === selected.model && <Check size={14} />}
                  </button>
                ))}
          </div>
          {(catalog.error || s.busy[target]) && <p>{catalog.error || '当前任务保持原设置，下一轮生效。'}</p>}
        </section>
      )}
    </div>
  )
}
