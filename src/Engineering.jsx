import React, { useState, useEffect } from 'react'
import {
  GitBranch,
  Copy,
  RefreshCw,
  FileCode2,
  ChevronRight,
  GitMerge,
  ArrowDownToLine,
  LoaderCircle,
  ChevronDown,
} from 'lucide-react'
import { Modal, Views, IconButton, clock } from './Controls'
import './engineering.css'

export function diffFiles(diff = '') {
  return diff
    .split(/^diff --git /m)
    .slice(1)
    .map((part) => {
      const file = part.split('\n')[0].split(' b/').pop()
      const lines = part
        .split('\n')
        .slice(1)
        .filter((l) => !/^(index |--- |\+\+\+ )/.test(l))
      return {
        file,
        lines,
        added: lines.filter((l) => l.startsWith('+')).length,
        deleted: lines.filter((l) => l.startsWith('-')).length,
      }
    })
}
function Stats({ file }) {
  return (
    <span className="stats">
      <span>+{file.added}</span>
      <span>−{file.deleted}</span>
    </span>
  )
}
function Diff({ diff }) {
  const files = diffFiles(diff)
  return (
    <div className="diff-view">
      {files.length === 0 ? (
        <p>当前版本没有可显示的文本差异</p>
      ) : (
        files.map((f) => (
          <details key={f.file} open>
            <summary>
              <FileCode2 size={17} />
              {f.file}
              <Stats file={f} />
            </summary>
            <div className="diff-lines" tabIndex={0}>
              {f.lines.map((l, i) => (
                <div
                  key={i}
                  className={
                    l[0] === '+' ? 'add' : l[0] === '-' ? 'remove' : l.startsWith('@@') ? 'hunk' : ''
                  }
                >
                  {l || ' '}
                </div>
              ))}
            </div>
          </details>
        ))
      )}
    </div>
  )
}

function Worktree({ tree: t, action, busy, notify }) {
  return (
    <section className="tree-info">
      <div className="row">
        <GitBranch size={16} />
        <strong>{t.role === 'host' ? '解说' : '工程'}</strong>
        <span className="spacer" />
        <span className={t.dirty ? 'pending' : 'ok'}>
          {t.dirty ? '有未提交改动' : t.ahead ? '领先 ' + t.ahead + ' 次提交' : '已同步'}
        </span>
      </div>
      <div className="row mono">
        {t.role} <span className="soft">{t.sha.slice(0, 8)}</span>
      </div>
      <div className="row path">
        <code>{t.dir}</code>
        <IconButton
          label={t.role === 'host' ? '复制解说目录' : '复制工程目录'}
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
            className="outline commit"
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

function Changes({ s, revision, select }) {
  const [result, set] = useState(null)
  const ref = revision || (s.trees[0].dirty ? 'working' : s.history[0].sha)
  const isHead = ref === 'working' || (!s.trees[0].dirty && ref === s.history[0].sha)
  useEffect(() => {
    if (isHead) return
    const controller = new AbortController()
    fetch('/api/diff?ref=' + encodeURIComponent(ref), { signal: controller.signal })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw Error(data.error || '读取变更失败')
        return data
      })
      .then(({ diff }) => set({ ref, diff }))
      .catch((e) => {
        if (e.name !== 'AbortError') set({ ref, error: e.message })
      })
    return () => controller.abort()
  }, [ref, isHead])
  const shown = isHead ? { diff: s.diff } : result?.ref === ref ? result : null
  return (
    <>
      <div className="revision row">
        <select
          aria-label="查看版本变更"
          value={ref}
          onChange={(e) => select(e.target.value === 'working' ? null : e.target.value)}
        >
          {s.trees[0].dirty && <option value="working">当前未提交的改动</option>}
          {s.history.map((v, i) => (
            <option key={v.sha} value={v.sha}>
              {i === 0 ? '最新 · ' : ''}
              {v.title} · {v.sha.slice(0, 7)}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </div>
      {!shown ? (
        <div className="wait" role="status">
          <LoaderCircle className="spin" size={16} />
          读取变更…
        </div>
      ) : shown.error ? (
        <p className="error" role="alert">
          {shown.error}
        </p>
      ) : (
        <Diff key={ref} diff={shown.diff} />
      )}
    </>
  )
}
const pages = [
  ['diff', '代码变更'],
  ['logs', '工程日志'],
  ['trees', '工作树'],
]
export default function Engineering({ state: s, close, act, initial }) {
  const [tab, show] = useState(initial?.tab || 'diff')
  const [selected, select] = useState(initial?.sha || null)
  const [busy, working] = useState(false)
  const [error, report] = useState('')
  const [notice, showNotice] = useState('')
  const revision = s.history.some((v) => v.sha === selected) ? selected : null
  const action = async (data) => {
    if (busy) return
    working(true)
    report('')
    showNotice('')
    try {
      await act(data, true)
      showNotice(
        data.type === 'refresh'
          ? '已刷新工作树'
          : data.type === 'commit'
            ? '已保存改动'
            : data.role === 'host'
              ? '已拉取到解说'
              : '已合并到工程',
      )
    } catch (e) {
      report(e.message)
    } finally {
      working(false)
    }
  }
  const jump = (sha) => {
    select(sha)
    show('diff')
  }
  const canSync = !busy && !s.busy.engineer && !s.trees.some((t) => t.dirty)
  return (
    <Modal
      title="工程"
      kind="engineering"
      close={close}
      busy={busy}
      tools={busy && <LoaderCircle size={16} className="spin" />}
    >
      <div className="row eng-nav">
        <Views label="工程视图" value={tab} change={show} items={pages} />
        {tab === 'trees' && (
          <IconButton label="刷新工作树" disabled={busy} onClick={() => action({ type: 'refresh' })}>
            <RefreshCw />
          </IconButton>
        )}
      </div>
      <div className="eng-content" key={tab}>
        {tab === 'diff' ? (
          <Changes {...{ s, revision, select }} />
        ) : tab === 'logs' ? (
          <div className="logs">
            {s.logs.length === 0 && <p>暂时没有工程日志</p>}
            {s.logs.map((line) => (
              <div key={line.id}>
                <time>{clock(line.time, true)}</time>
                <span className="log-role">
                  {{ host: '解说', engineer: '工程', system: '系统' }[line.role]}
                </span>
                <span className="log-text">
                  {line.text}
                  {line.sha && s.history.some((v) => v.sha === line.sha) && (
                    <button onClick={() => jump(line.sha)}>
                      {line.sha.slice(0, 7)}
                      <ChevronRight size={14} />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="trees">
            {s.trees.map((t) => (
              <Worktree
                key={t.role}
                tree={t}
                action={action}
                busy={busy || s.busy.engineer}
                notify={showNotice}
              />
            ))}
            <p>
              {s.busy.engineer
                ? '工程正在编辑，结束后可提交或合并。'
                : s.trees.some((t) => t.dirty)
                  ? '提交工作树里的改动后即可同步。'
                  : '拉取会把工程进度带到解说。合并会把解说的改动带回工程。'}
            </p>
            {!!Object.keys(s.queued).length && (
              <p className="pending">有待合入的调参。工作树整理完成后将优先应用。</p>
            )}
            <div className="row two">
              <button
                className="outline"
                disabled={!canSync}
                onClick={() => action({ type: 'merge', role: 'host' })}
              >
                <ArrowDownToLine />
                拉取到解说
              </button>
              <button
                className="primary"
                disabled={!canSync}
                onClick={() => action({ type: 'merge', role: 'engineer' })}
              >
                <GitMerge />
                合并到工程
              </button>
            </div>
            {notice && (
              <p className="success" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
