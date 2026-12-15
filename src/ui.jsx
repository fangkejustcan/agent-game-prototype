import React, { useState, useEffect } from 'react'
import {
  GitBranch,
  Plus,
  PanelRightClose,
  PanelRightOpen,
  LoaderCircle,
  Square,
  FileCode2,
  AudioLines,
} from 'lucide-react'
import { Connection } from './Connection'
import { Projects } from './Projects'
import { IconButton, Modal, RecordingStatus } from './Controls'
import { CatalogStatus, RoleOptions, Presenters, useCatalog } from './Cast.jsx'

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

export function Header({
  state: s,
  open,
  offline,
  collapsed,
  toggleSidebar,
  recording,
  feedback,
  stop,
  stopping,
  section,
}) {
  const pending = s.trees.some((t) => t.dirty || t.ahead) || Object.keys(s.queued).length > 0
  const busy = s.connected && (s.busy.host || s.busy.engineer)
  return (
    <header className="topbar">
      <div className="brand">
        <img src="/logo.svg" alt="" />
        <span>DevCast</span>
      </div>
      <span className="slash" aria-hidden="true">
        /
      </span>
      <Projects state={s} open={open} recording={recording} />
      <button
        className="new-project"
        aria-label="新建项目"
        title={recording ? '结束试玩后可新建项目' : '新建项目'}
        disabled={!!recording || offline}
        onClick={() => open('create')}
      >
        <Plus size={16} />
        <span>新建项目</span>
      </button>
      <div className="spacer" />
      {recording && (collapsed || section !== 'feedback') && (
        <button
          className="record-indicator"
          onClick={feedback}
          title="返回试玩反馈"
          aria-label="查看录制中的试玩"
        >
          <RecordingStatus status={recording} />
        </button>
      )}
      {busy && (
        <button
          disabled={stopping}
          className="stop-task"
          aria-label="停止任务"
          title="停止当前 Codex 任务"
          onClick={stop}
        >
          {stopping ? <LoaderCircle size={14} className="spin" /> : <Square size={12} fill="currentColor" />}
          <span>停止</span>
        </button>
      )}
      <button
        title="代码变更、工程日志和工作树"
        aria-label="工程"
        className="engineering-btn"
        onClick={() => open('engineering')}
      >
        <GitBranch size={16} />
        <span>工程</span>
        {pending && <i className="pending-dot" aria-label="有待同步的改动" />}
      </button>
      <button
        aria-label={offline ? '正在重新连接' : s.connected ? 'Codex 会话' : '连接 Codex'}
        disabled={offline}
        title={offline ? '本地服务正在重连' : s.connected ? '查看或断开双 Codex 会话' : '连接本机 Codex'}
        className={'mode ' + (offline ? 'offline' : s.connected ? 'online' : 'local')}
        onClick={() => open('settings')}
      >
        {busy && !offline ? <LoaderCircle size={13} className="spin" /> : <i />}
        {offline ? (
          '重连中'
        ) : s.connected ? (
          <>
            {s.busy.engineer ? (
              '开发中'
            ) : s.busy.host ? (
              '解说中'
            ) : (
              <>
                Codex<span className="wide-label"> 已连接</span>
              </>
            )}
          </>
        ) : (
          '连接 Codex'
        )}
      </button>
      <span className="divider" />
      <IconButton
        label={collapsed ? '显示侧栏' : '收起侧栏'}
        aria-expanded={!collapsed}
        aria-controls="side"
        aria-keyshortcuts="Control+b Meta+b"
        onClick={toggleSidebar}
        title={(collapsed ? '显示' : '收起') + '侧栏 (Ctrl+B)'}
      >
        {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
      </IconButton>
    </header>
  )
}

export function Settings({ state: s, close, act, iterate }) {
  const [busy, work] = useState(false)
  const [error, report] = useState('')
  const [credentials, change] = useState(null)
  const [waiting, wait] = useState(false)
  const [patch, edit] = useState({})
  const preferences = { ...s.preferences, ...patch }
  const changed = Object.keys(patch).length > 0
  const catalog = useCatalog(s)
  const active = s.busy.host || s.busy.engineer
  const action = async (saveOnly = false) => {
    work(true)
    report('')
    try {
      if (saveOnly || (s.connected && changed)) await act({ type: 'configure', preferences: patch }, true)
      else if (!s.connected)
        await act(
          {
            type: 'connect',
            ...(changed && { preferences: patch }),
            ...(credentials && {
              credentials: { ...credentials, model: credentials.baseUrl.trim() ? credentials.model : '' },
            }),
          },
          true,
        )
      else if (!iterate) await act({ type: 'disconnect' }, true)
      close()
      if (iterate && !saveOnly) await iterate()
    } catch (e) {
      report(e.message)
    } finally {
      work(false)
    }
  }
  return (
    <Modal kind="settings" title={s.connected ? 'Codex 会话' : '连接 Codex'} close={close} busy={busy}>
      <div className="dialog-body">
        {!s.connected && (
          <Connection
            {...{ projectId: s.project.id, catalog, credentials, change, busy, waiting, wait, report }}
          />
        )}
        {s.preferences && (
          <>
            <Presenters
              value={preferences.presenter}
              change={(presenter) => edit({ ...patch, presenter })}
              disabled={busy}
            />
            <CatalogStatus catalog={catalog} />
          </>
        )}
        <div className="roles">
          {s.trees.map((t) => {
            const host = t.role === 'host'
            return (
              <div className="row role-detail" key={t.role}>
                {host ? <AudioLines size={18} /> : <FileCode2 size={18} />}
                <span>
                  <strong>{host ? '解说 Codex' : '工程 Codex'}</strong>
                  {!s.preferences && (
                    <small>{host ? '讲解进度，展示画面和素材' : '修改游戏并保存到本地 Git'}</small>
                  )}
                </span>
                {s.preferences && (
                  <RoleOptions
                    s={s}
                    role={t.role}
                    choice={preferences[t.role]}
                    catalog={catalog}
                    disabled={busy}
                    change={(value) => edit({ ...patch, [t.role]: value })}
                  />
                )}
                {s.connected && (
                  <small className={s.busy[t.role] ? 'accent' : ''}>
                    {s.busy[t.role] ? (host ? '解说中' : '开发中') : '就绪'}
                  </small>
                )}
              </div>
            )
          })}
        </div>
        {catalog.error && <p>{catalog.error}</p>}
        {s.connected ? (
          <div className="row session-duration">
            {s.keyMode && 'API Key · '}工作台已运行 <Runtime since={s.started} />
          </div>
        ) : (
          <p>连接后将发送相关代码和游戏参考图，解说会自动开播并使用模型额度。</p>
        )}
        {iterate ? (
          <p>确认后，工程 Codex 将按已选的试玩反馈修改当前项目。</p>
        ) : (
          s.connected &&
          active && <p>{changed ? '当前任务保持原设置，下一轮生效。' : '任务结束或停止后可以断开连接。'}</p>
        )}
        {error && (
          <p ref={(el) => el?.scrollIntoView({ block: 'nearest' })} className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="settings-actions row">
        {!s.connected && changed && !iterate && (
          <button className="outline" disabled={busy} onClick={() => action(true)}>
            仅保存设置
          </button>
        )}
        <button
          className={s.connected && !iterate && !changed ? 'outline' : 'primary'}
          disabled={
            busy ||
            waiting ||
            (!s.connected && !!credentials && !credentials.apiKey.trim()) ||
            !!(!iterate && s.connected && active && !changed)
          }
          onClick={() => action()}
        >
          {busy
            ? '请稍候…'
            : iterate
              ? s.connected
                ? '迭代修改'
                : '连接并迭代修改'
              : s.connected
                ? changed
                  ? '保存设置'
                  : '断开连接'
                : '连接 Codex'}
        </button>
      </div>
    </Modal>
  )
}

export function Instructions({ close }) {
  return (
    <Modal title="游戏操作" kind="instructions" close={close}>
      <div className="dialog-body">
        <p>收集金币，穿过平台，抵达终点红旗。碰到第一面旗帜后可以从那里继续。</p>
        <dl className="key-list">
          <div>
            <dt>移动</dt>
            <dd>
              <kbd>A</kbd> <kbd>D</kbd> 或 <kbd>←</kbd> <kbd>→</kbd>
            </dd>
          </div>
          <div>
            <dt>跳跃</dt>
            <dd>
              <kbd>空格</kbd>
            </dd>
          </div>
          <div>
            <dt>重来</dt>
            <dd>
              <kbd>R</kbd>
            </dd>
          </div>
        </dl>
        <p>触屏时，左半边控制方向，点右半边跳跃。</p>
      </div>
    </Modal>
  )
}
