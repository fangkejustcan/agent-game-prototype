import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, LoaderCircle } from 'lucide-react'

async function login(body) {
  const r = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: body.type === 'cancel',
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error || '登录失败，请重试。')
  return data
}

export function Connection({ projectId, catalog, credentials, change, busy, waiting, wait, report }) {
  const attempt = useRef(null)
  const [link, show] = useState('')
  const [authorized, confirm] = useState(false)
  const cancel = () => {
    const current = attempt.current
    attempt.current = null
    if (current?.ticket) login({ type: 'cancel', ticket: current.ticket }).catch(() => {})
    if (current && !current.ticket) current.popup?.close()
    wait(false)
    show('')
  }
  useEffect(() => cancel, [projectId])
  const authorize = async () => {
    report('')
    wait(true)
    const desktop = window.chrome?.webview
    const popup = desktop ? null : window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    const current = { popup }
    attempt.current = current
    try {
      const { ticket, url } = await login({ type: 'start', projectId })
      current.ticket = ticket
      if (current !== attempt.current) return login({ type: 'cancel', ticket }).catch(() => {})
      show(url)
      if (desktop) desktop.postMessage(url)
      else if (popup && !popup.closed) popup.location.replace(url)
      while (current === attempt.current) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        if (current !== attempt.current) return
        const status = await login({ type: 'check', ticket })
        if (current !== attempt.current || !status.ready) continue
        confirm(true)
        catalog.refresh()
        attempt.current = null
        wait(false)
        show('')
      }
    } catch (error) {
      if (current !== attempt.current) return
      cancel()
      report(error.message)
    }
  }
  const switchMode = (key) => {
    cancel()
    change(key ? { apiKey: '', baseUrl: '', model: '' } : null)
    report('')
  }
  return (
    <section className="connection" aria-label="连接方式">
      <div className="auth-modes">
        <button disabled={busy} aria-pressed={!credentials} onClick={() => switchMode(false)}>
          本机账号
        </button>
        <button disabled={busy} aria-pressed={!!credentials} onClick={() => switchMode(true)}>
          API Key
        </button>
      </div>
      {credentials ? (
        <div className="key-fields">
          <label>
            API Key
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              placeholder="仅本次连接使用"
              value={credentials.apiKey}
              onChange={(e) => change({ ...credentials, apiKey: e.target.value })}
            />
          </label>
          <label>
            服务地址（可选）
            <input
              type="url"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              placeholder="https://api.openai.com/v1"
              value={credentials.baseUrl}
              onChange={(e) => change({ ...credentials, baseUrl: e.target.value })}
            />
          </label>
          {credentials.baseUrl.trim() && (
            <label>
              默认模型 ID（可选）
              <input
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                placeholder="两位 Codex 选择默认模型时使用"
                value={credentials.model}
                onChange={(e) => change({ ...credentials, model: e.target.value })}
              />
            </label>
          )}
          <small>
            {credentials.baseUrl.trim()
              ? '仅填写可信的 Responses API 地址。密钥、代码和参考图会发给该服务。'
              : '默认连接 OpenAI，API 单独计费。断开后需要重新输入密钥。'}
          </small>
        </div>
      ) : waiting ? (
        <div className="auth-status" role="status">
          <LoaderCircle className="spin" size={14} /> 等待授权
          {link && (
            <a href={link} target="_blank" rel="noreferrer">
              打开登录页
            </a>
          )}
          <button onClick={cancel}>取消</button>
        </div>
      ) : (
        <div className="auth-status">
          <span>
            {authorized
              ? '已授权，可以连接'
              : catalog.value?.signedIn === false
                ? '请先登录或使用 API Key'
                : '沿用本机 Codex 登录'}
          </span>
          {!authorized && (
            <button onClick={authorize} disabled={busy}>
              登录 ChatGPT <ExternalLink size={13} />
            </button>
          )}
        </div>
      )}
    </section>
  )
}
