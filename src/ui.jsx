import React, { useState, useEffect, useRef } from 'react'
import {
  X,
  Settings,
  GitFork,
  Copy,
  GitBranch,
  Cable,
  ArrowDownToLine,
  GitMerge,
  LoaderCircle,
  Play,
  RefreshCw,
} from 'lucide-react'
import { Projects, ProjectActions } from './Projects'

export const clock = (t, full = false) =>
  new Date(t).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    ...(full ? { second: '2-digit' } : {}),
  })
export function IconButton({ label, children, className = '', ...props }) {
  return (
    <button className={'icon-btn ' + className} title={label} aria-label={label} {...props}>
      {children}
    </button>
  )
}
export function Avatar({ role }) {
  if (role === 'user')
    return (
      <div className="avatar user">
        <svg viewBox="0 0 16 16" shapeRendering="crispEdges">
          <path fill="#ffde8c" d="M0 0h16v16H0z" />
          <path fill="#283148" d="M4 2h7v1h2v2h1v5h-2v2h-1v1h2v1h1v2H2v-2h2v-2H3v-2H2V5h1V3h1z" />
          <path fill="#faad72" d="M4 7h2V5h3v1h2v2h2v2h-2v2H5v-1H4z" />
          <path fill="#ffca88" d="M5 7h2V6h2v1h2v4H5z" />
          <path fill="#29314a" d="M6 8h1v2H6zm4 0h1v2h-1z" />
          <path fill="#556a98" d="M4 14h8v2H4zM4 4h4v1H4z" />
          <path fill="#fc6652" d="M5 12h6v2H5z" />
        </svg>
      </div>
    )
  const host = role === 'host'
  return (
    <div className={'avatar ' + role}>
      <svg viewBox="0 0 20 20" shapeRendering="crispEdges">
        {host ? (
          <>
            <path d="M5 3h10v2H5zm-2 2h2v3H3zm12 0h2v3h-2zM1 8h3v6H1zm15 0h3v6h-3zM14 14h3v2h-3zm-4 2h5v1h-5z" />
            <path d="M6 6h8v2h1v6H5V8h1z" />
            <path fill="#222c19" d="M6 9h8v4H6z" />
            <path d="M7 10h2v2H7zm4 0h2v2h-2z" />
          </>
        ) : (
          <>
            <path d="M8 2h4v3H8zm1 3h2v2H9zM4 6h12v2h1v8H3V8h1zM1 9h2v5H1zm16 0h2v5h-2zM6 16h3v2H6zm5 0h3v2h-3z" />
            <path fill="#29223f" d="M5 9h10v5H5z" />
            <path d="M6 10h2v3H6zm6 0h2v3h-2z" />
          </>
        )}
      </svg>
    </div>
  )
}
function Runtime({ since }) {
  const [now, tick] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  return (
    <time>
      {[seconds / 3600, (seconds / 60) % 60, seconds % 60]
        .map((x) => String(Math.floor(x)).padStart(2, '0'))
        .join(':')}
    </time>
  )
}
export function Header({ state: s, open, offline }) {
  return (
    <header>
      <div className="brand">
        <img src="/logo.svg" alt="" />
        DevCast
      </div>
      <span className="divider" />
      <Projects state={s} open={open} />
      <button
        title={s.connected ? '查看 Codex 会话' : '连接本机 Codex'}
        className={'mode ' + (s.connected ? 'online' : '')}
        onClick={() => open('settings')}
      >
        {s.connected ? '双 Codex' : '本地演示'}
      </button>
      <ProjectActions open={open} />
      <div className="spacer" />
      <div className={'live ' + (offline ? 'offline' : '')}>
        <b>
          <i />
          {offline ? '重连中' : 'LIVE'}
        </b>
        <Runtime since={s.started} />
      </div>
      <span className="divider" />
      <button aria-label="工作树" className="tree-btn" onClick={() => open('trees')}>
        <GitFork />
        <span>工作树</span>
        <b>2</b>
      </button>
      <IconButton label="设置" onClick={() => open('settings')}>
        <Settings size={20} />
      </IconButton>
      <button className="profile" aria-label="本地用户" onClick={() => open('user')}>
        <Avatar role="user" />
      </button>
    </header>
  )
}
const names = { host: '解说 Codex', engineer: '工程 Codex', user: '你' }
export function Thumbnail({ v, selected, choose, current, projectId }) {
  return (
    <button className={'thumb ' + (selected ? 'selected' : '')} onClick={() => choose(v.sha)} title={v.title}>
      <div className="still">
        {v.preview === false ? (
          <div className="empty-thumb">
            <GitBranch />
          </div>
        ) : (
          <iframe
            tabIndex="-1"
            title={'快照 · ' + v.title}
            sandbox="allow-scripts"
            src={'/play/' + projectId + '/' + v.sha + '/index.html?still'}
          />
        )}
        <span className="stamp">{clock(v.time, true)}</span>
        {current && <span className="current">最新</span>}
        <span className="hover-play">
          <Play size={18} fill="white" />
        </span>
      </div>
      <div className="thumb-label">{v.title}</div>
    </button>
  )
}
function Worktree({ tree: t, action, busy, notify }) {
  return (
    <section className="tree-info">
      <div className="row">
        <Avatar role={t.role} />
        <strong>{names[t.role]}</strong>
        <span className="spacer" />
        <span className={t.dirty ? 'pending' : 'ok'}>
          {t.dirty ? '有未提交改动' : t.ahead ? '领先 ' + t.ahead + ' 次提交' : '已同步'}
        </span>
      </div>
      <div className="row mono">
        <GitBranch size={15} />
        {t.role} <span className="soft">{t.sha.slice(0, 8)}</span>
      </div>
      <div className="row path">
        <code>{t.dir}</code>
        <IconButton
          label="复制目录"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(t.dir)
              notify('工作树路径已复制')
            } catch {
              notify('请手动复制路径')
            }
          }}
        >
          <Copy size={15} />
        </IconButton>
      </div>
      {t.dirty && (
        <>
          <pre>{t.status}</pre>
          <button
            className="outline"
            disabled={busy}
            onClick={() => action({ type: 'commit', role: t.role })}
          >
            提交当前改动
          </button>
        </>
      )}
    </section>
  )
}
export function Dialog({ kind, close, state: s, act, choose, selected, notify }) {
  const [busy, working] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef(null)
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  const action = async (data) => {
    if (busy) return
    working(true)
    setError('')
    try {
      await act(data, true)
      if (data.type === 'connect') close()
    } catch (e) {
      setError(e.message)
    } finally {
      working(false)
    }
  }
  const title = {
    trees: '工作树',
    settings: '直播设置',
    history: '全部版本',
    project: '游戏工程',
    user: '本地用户',
  }[kind]
  return (
    <dialog
      ref={dialog}
      className={'dialog ' + kind}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2>{title}</h2>
          {busy && <LoaderCircle className="spin" />}
          <span className="spacer" />
          {kind === 'trees' && (
            <IconButton label="刷新" onClick={() => action({ type: 'refresh' })}>
              <RefreshCw size={17} />
            </IconButton>
          )}
          <IconButton label="关闭" onClick={close}>
            <X />
          </IconButton>
        </div>
        {kind === 'trees' && (
          <>
            {s.trees.map((t) => (
              <Worktree key={t.role} tree={t} busy={busy} action={action} notify={notify} />
            ))}
            <p>
              拉取会把工程更新带到解说工作树。合并会把解说的提交带回工程。发生冲突时会取消合并，保留双方提交。
            </p>
            <div className="row two">
              <button
                className="outline"
                disabled={busy}
                onClick={() => action({ type: 'merge', role: 'host' })}
              >
                <ArrowDownToLine />
                拉取到解说
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => action({ type: 'merge', role: 'engineer' })}
              >
                <GitMerge />
                合并到工程
              </button>
            </div>
            {Object.keys(s.queued).length > 0 && (
              <p className="pending">用户参数待合入，整理工作树后重新提交或合并即可应用。</p>
            )}
          </>
        )}
        {kind === 'settings' && (
          <>
            <section className="tree-info">
              <div className="row">
                <Cable />
                <strong>{s.connected ? '已连接本机 Codex' : '本地演示模式'}</strong>
              </div>
              <p>
                {s.connected
                  ? s.visualHost
                    ? '自动导播已启用。解说优先展示游戏和项目素材，可在上面标注重点。只有工程会话能修改游戏文件。'
                    : '当前服务为旧版。任务结束后重启 DevCast 即可加载解说专用 skill 和自动补图功能。'
                  : '连接后解说会自动展示游戏或素材，缺少画面时绘制示意图。解说可收到本地预览和素材的参考截图。解说和开发会使用模型配额。'}
              </p>
              {s.connected &&
                s.trees.map((t) => (
                  <div key={t.role} className="row session">
                    <Avatar role={t.role} />
                    {names[t.role]}
                    <span className="spacer" />
                    <span className="ok">
                      {s.busy[t.role]
                        ? t.role === 'host'
                          ? '解说中'
                          : '开发中'
                        : s.responded[t.role]
                          ? '已响应'
                          : '等待任务'}
                    </span>
                  </div>
                ))}
              <button
                className={s.connected ? 'outline' : 'primary'}
                disabled={busy}
                onClick={() => action({ type: s.connected ? 'disconnect' : 'connect' })}
              >
                {busy ? '请稍候…' : s.connected ? '切换至本地演示' : '连接 Codex'}
              </button>
            </section>
            <p>
              在本机终端用 <code>codex login</code>{' '}
              完成需要的登录。连接后，工程改动会在任务完成时自动提交到本地 Git。
            </p>
            <p>
              用户消息优先。要开始开发，可关闭设置，在输入框下方选“转交工程”，再发送任务。例如“给第三个平台添加一个弹簧，落地时自动弹起”。
            </p>
          </>
        )}
        {kind === 'project' && (
          <>
            <div className="row">
              <img src="/logo.svg" width="34" alt="" />
              <h2>{s.project.name}</h2>
            </div>
            <p>在漂浮的森林遗迹间穿行，收集金币，抵达终点的红旗。途中经过第一面旗帜会保存复活点。</p>
            <section className="tree-info">
              <strong>操作说明</strong>
              <p>A / D 或 ← / → 移动，空格跳跃，R 重新开始。触屏左半区控制方向，点右半区跳跃。</p>
            </section>
            <p>最新版本 · {s.history[0].title}</p>
            <button
              className="primary"
              onClick={() => {
                choose(s.history[0].sha)
                close()
              }}
            >
              <Play />
              试玩最新版本
            </button>
          </>
        )}
        {kind === 'user' && (
          <>
            <div className="row">
              <Avatar role="user" />
              <strong>本地创作者</strong>
            </div>
            <p>
              你的消息会发送给解说 Codex。明确的修改指令会同时优先转交给工程
              Codex。拖动滑块只在当前浏览器试用，点击应用后才会保存到游戏工程。
            </p>
            <p>游戏的 Git 版本保存在这台设备上，直播消息仅在本次服务运行期间保留。</p>
          </>
        )}
        {kind === 'history' && (
          <div className="grid-history">
            {s.history.map((v, i) => (
              <Thumbnail
                projectId={s.project.id}
                key={v.sha}
                v={v}
                current={i === 0}
                selected={selected === v.sha}
                choose={(sha) => {
                  choose(sha)
                  close()
                }}
              />
            ))}
          </div>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </dialog>
  )
}
