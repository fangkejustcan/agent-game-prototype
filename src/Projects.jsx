import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  FilePlus2,
  Folder,
  FolderOpen,
  Gamepad2,
  History,
  LoaderCircle,
} from 'lucide-react'
import { Modal } from './Controls'

export function Projects({ state: s, open, recording }) {
  const [visible, show] = useState(false)
  const wrapper = useRef(null)
  const [error, report] = useState('')
  const [pending, pendingId] = useState('')
  const launch = (kind) => {
    report('')
    show(false)
    open(kind)
  }
  useEffect(() => {
    const click = (e) => {
      if (!wrapper.current?.contains(e.target)) show(false)
    }
    const key = (e) => {
      if (e.key === 'Escape' && wrapper.current?.querySelector('.project-pop')) {
        show(false)
        wrapper.current.querySelector('.project-btn')?.focus()
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'o' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        if (recording) show(true)
        else launch('folder')
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  }, [recording])
  const select = async (p) => {
    if (s.project.id === p.id) {
      show(false)
      return
    }
    pendingId(p.id)
    report('')
    try {
      await manage(s.project?.id ?? null, { type: 'open', path: p.path })
      show(false)
    } catch (e) {
      report(e.message)
    } finally {
      pendingId('')
    }
  }
  return (
    <div
      className="project-switch"
      ref={wrapper}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) show(false)
      }}
    >
      <button
        className="project-btn"
        title={s.project.path}
        aria-label={'切换项目 · ' + s.project.name}
        aria-expanded={visible}
        onClick={() => {
          show(!visible)
          report('')
        }}
      >
        <span>{s.project.name}</span>
        <ChevronDown size={15} />
      </button>
      {visible && (
        <section className="project-pop" aria-label="项目菜单">
          <button
            aria-label="打开文件夹"
            aria-keyshortcuts="Control+o Meta+o"
            disabled={!!recording}
            onClick={() => launch('folder')}
          >
            <FolderOpen />
            打开文件夹
            <span className="spacer" />
            <kbd>Ctrl+O</kbd>
          </button>
          <div className="recent-heading">
            <History size={14} />
            最近项目
          </div>
          <div className="recent-list">
            {s.library.recent.map((p) => (
              <button
                key={p.id}
                className={p.id === s.project.id ? 'chosen' : ''}
                title={p.path}
                onClick={() => select(p)}
                disabled={!!pending || !!recording}
              >
                <Folder />
                <span>
                  <b>{p.name}</b>
                  <small>{p.path}</small>
                </span>
                {p.id === s.project.id ? (
                  <Check className="accent" />
                ) : p.id === pending ? (
                  <LoaderCircle className="spin" />
                ) : null}
              </button>
            ))}
          </div>
          {recording ? (
            <small className="switch-notice">结束试玩后可切换项目</small>
          ) : (
            s.connected && <small className="switch-notice">切换项目会断开当前 Codex 会话</small>
          )}
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

async function manage(projectId, data) {
  const response = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, ...data }),
  })
  const payload = await response.json()
  if (!response.ok) throw Error(payload.error || '操作失败')
  return payload
}

export function ProjectStart({ state: s, offline }) {
  const [opening, setOpening] = useState(false)
  const [pending, pendingId] = useState('')
  const [error, report] = useState('')
  useEffect(() => {
    document.title = '新建项目 · DevCast'
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        if (!offline && !pending) setOpening(true)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [offline, pending])
  const recent = async (p) => {
    pendingId(p.id)
    report('')
    try {
      await manage(null, { type: 'open', path: p.path })
    } catch (e) {
      report(e.message)
    } finally {
      pendingId('')
    }
  }
  return (
    <div className="project-start" role="main">
      <header className="topbar">
        <div className="brand">
          <img src="/logo.svg" alt="" />
          DevCast
        </div>
        <div className="spacer" />
        <button
          className="outline"
          disabled={offline || !!pending}
          onClick={() => setOpening(true)}
          aria-keyshortcuts="Control+o Meta+o"
        >
          <FolderOpen size={16} />
          打开文件夹
        </button>
      </header>
      <div className="start-scroll">
        <div className="start-panel">
          <h1>新建项目</h1>
          <ProjectForm kind="create" state={s} disabled={offline || !!pending} />
          {offline && <p role="status">正在重新连接本地服务…</p>}
          {s.library.recent.length > 0 && (
            <section className="start-recent" aria-label="最近项目">
              <h2>最近项目</h2>
              {s.library.recent.map((p) => (
                <button key={p.id} disabled={offline || !!pending} onClick={() => recent(p)} title={p.path}>
                  <Folder size={17} />
                  <strong>{p.name}</strong>
                  <small>{p.path}</small>
                  {p.id === pending ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={15} />}
                </button>
              ))}
              {error && (
                <div className="error" role="alert">
                  {error}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
      {opening && <ProjectDialog kind="folder" state={s} close={() => setOpening(false)} />}
    </div>
  )
}

export function ProjectDialog({ kind, close, state }) {
  const [saving, save] = useState(false)
  return (
    <Modal
      kind="project-dialog"
      title={kind === 'create' ? '新建项目' : '打开文件夹'}
      close={close}
      busy={saving}
    >
      <ProjectForm {...{ kind, close, state, save }} />
    </Modal>
  )
}

function ProjectForm({ kind, close, state: s, save, disabled }) {
  const create = kind === 'create'
  const [name, setName] = useState('')
  const [location, locate] = useState(create ? s.library.parent : '')
  const [template, select] = useState('blank')
  const [busy, work] = useState('')
  const [error, report] = useState('')
  const pick = async () => {
    work('pick')
    report('')
    try {
      const { path } = await manage(s.project?.id ?? null, {
        type: 'pick',
        start: location || s.library.parent,
        create,
      })
      if (path) locate(path)
    } catch (e) {
      report(e.message)
    } finally {
      work('')
    }
  }
  useEffect(() => {
    if (!create) pick()
  }, [])
  const submit = async (e) => {
    e.preventDefault()
    if (busy || disabled) return
    work('save')
    save?.(true)
    report('')
    try {
      const data = create
        ? { type: 'create', name: name.trim(), parent: location, template }
        : { type: 'open', path: location }
      await manage(s.project?.id ?? null, data)
      close?.()
    } catch (err) {
      report(err.message)
    } finally {
      save?.(false)
      work('')
    }
  }
  const valid = location.trim() && (!create || name.trim())

  return (
    <form className={close ? 'dialog-body' : 'project-dialog'} onSubmit={submit}>
      {create && (
        <label>
          项目名称
          <input
            autoFocus={!close}
            data-initial-focus
            maxLength={100}
            value={name}
            placeholder="例如，星际漫游"
            onChange={(e) => setName(e.target.value)}
            disabled={!!busy}
          />
        </label>
      )}
      <label>
        {create ? '保存位置' : '本地文件夹'}
        <div className="folder-field">
          <input
            aria-label={create ? '保存位置' : '本地文件夹'}
            value={location}
            placeholder="选择或粘贴完整文件夹路径"
            onChange={(e) => locate(e.target.value)}
            disabled={!!busy}
          />
          <button type="button" className="outline" disabled={!!busy} onClick={pick}>
            {busy === 'pick' ? <LoaderCircle className="spin" /> : <FolderOpen />}浏览
          </button>
        </div>
      </label>
      {create ? (
        <>
          <div className="dest">
            {name.trim() ? (
              <>
                将创建{' '}
                <code>{location.trim().replace(/[\\/]$/, '') + s.library.separator + name.trim()}</code>
              </>
            ) : (
              '将在此位置创建同名子文件夹'
            )}
          </div>
          <fieldset>
            <legend>起始模板</legend>
            <div className="template-choice">
              {[
                ['blank', FilePlus2, '空白项目', '从零开始'],
                ['skybound', Gamepad2, 'Skybound', '平台跳跃示例'],
              ].map(([id, Icon, title, desc]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={template === id}
                  onClick={() => select(id)}
                  disabled={!!busy}
                >
                  <Icon size={22} />
                  {template === id && <Check size={15} />}
                  <strong>{title}</strong>
                  <small>{desc}</small>
                </button>
              ))}
            </div>
          </fieldset>
        </>
      ) : (
        <p>
          {busy === 'pick'
            ? '请在系统窗口中选择文件夹。取消后也可以直接粘贴路径。'
            : '工程 Codex 会在原文件夹中编辑。已有项目的回放单独保存，不改动原 Git 分支。'}
        </p>
      )}
      {s.connected && <p>切换项目会关闭当前 Codex 会话，已保存的文件会保留。</p>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <footer>
        {close && (
          <button className="outline" type="button" onClick={close} disabled={busy === 'save'}>
            取消
          </button>
        )}
        <button className="primary" disabled={disabled || !!busy || !valid}>
          {busy === 'save' ? (
            <>
              <LoaderCircle className="spin" />
              正在打开…
            </>
          ) : (
            <>
              {create ? '创建并打开' : '打开项目'}
              <ArrowRight />
            </>
          )}
        </button>
      </footer>
    </form>
  )
}
