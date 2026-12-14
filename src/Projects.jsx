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
  Info,
  LoaderCircle,
  Plus,
  X,
} from 'lucide-react'

export function Projects({ state: s, open }) {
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
      if (e.key === 'Escape') show(false)
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'o' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        launch('folder')
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  }, [])
  const select = async (p) => {
    if (s.project.id === p.id) {
      show(false)
      return
    }
    pendingId(p.id)
    report('')
    try {
      await manage(s.project.id, { type: 'open', path: p.path })
      show(false)
    } catch (e) {
      report(e.message)
    } finally {
      pendingId('')
    }
  }
  return (
    <div className="project-switch" ref={wrapper}>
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
        <Folder size={18} />
        <span>{s.project.name}</span>
        <ChevronDown size={15} />
      </button>
      {visible && (
        <section className="project-pop" aria-label="项目菜单">
          <button onClick={() => launch('folder')}>
            <FolderOpen />
            打开文件夹
            <span className="spacer" />
            <kbd>Ctrl O</kbd>
          </button>
          <button onClick={() => launch('create')}>
            <Plus />
            新建项目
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
                disabled={!!pending}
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
          {s.connected && <small className="switch-notice">切换后需要重新连接 Codex</small>}
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
          {s.tuning && (
            <button className="about" onClick={() => launch('project')}>
              <Info />
              游戏操作说明
            </button>
          )}
        </section>
      )}
    </div>
  )
}

export function ProjectActions({ open }) {
  return (
    <div className="project-actions">
      <button onClick={() => open('folder')}>
        <FolderOpen size={16} />
        打开文件夹
      </button>
      <button onClick={() => open('create')}>
        <Plus size={16} />
        新建项目
      </button>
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

export function ProjectDialog({ kind, close, state: s }) {
  const create = kind === 'create'
  const dialog = useRef(null)
  const [name, setName] = useState('')
  const [location, locate] = useState(create ? s.library.parent : '')
  const [template, select] = useState('blank')
  const [busy, work] = useState('')
  const [error, report] = useState('')
  const title = create ? '新建项目' : '打开文件夹'
  const pick = async () => {
    work('pick')
    report('')
    try {
      const { path } = await manage(s.project.id, {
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
    dialog.current.showModal()
    if (!create) pick()
  }, [])
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    work('save')
    report('')
    try {
      const data = create
        ? { type: 'create', name: name.trim(), parent: location, template }
        : { type: 'open', path: location }
      await manage(s.project.id, data)
      close()
    } catch (err) {
      report(err.message)
    } finally {
      work('')
    }
  }
  const valid = location.trim() && (!create || name.trim())
  const dismiss = () => {
    if (busy !== 'save') close()
  }
  return (
    <dialog
      ref={dialog}
      className="dialog project-dialog"
      aria-label={title}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss()
      }}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <form onSubmit={submit}>
        <div className="dialog-title">
          {create ? <FilePlus2 size={20} className="accent" /> : <FolderOpen size={20} className="accent" />}
          <h2>{title}</h2>
          <span className="spacer" />
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            disabled={busy === 'save'}
            onClick={dismiss}
          >
            <X />
          </button>
        </div>
        {create && (
          <label>
            项目名称
            <input
              autoFocus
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
                  ['blank', FilePlus2, '空白项目', '从自己的创意开始'],
                  ['skybound', Gamepad2, 'Skybound', '可试玩的平台跳跃游戏'],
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
          <button className="outline" type="button" onClick={dismiss} disabled={busy === 'save'}>
            取消
          </button>
          <button className="primary" disabled={!!busy || !valid}>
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
    </dialog>
  )
}
