import { randomUUID } from 'node:crypto'
import { Codex } from './codex.mjs'

// Only the tab starting a login gets the capability to poll or cancel it.
// OAuth state and account details never enter the shared event stream.
export class BrowserLogin {
  constructor(Client = Codex) {
    this.Client = Client
  }

  async start(cwd) {
    if (this.current) throw Error('已有登录窗口，请先完成或取消登录。')
    const session = { ticket: randomUUID(), status: 'pending' }
    const client = new this.Client((event) => {
      if (event.type === 'lost') session.status = 'failed'
      if (event.type === 'login' && event.loginId === session.id)
        session.status = event.success ? 'ready' : 'failed'
    })
    this.current = session
    session.client = client
    try {
      await client.initialize(cwd)
      const result = await client.request('account/login/start', { type: 'chatgpt' })
      session.id = result.loginId
      const url = new URL(result.authUrl)
      if (!session.id || url.origin !== 'https://auth.openai.com' || url.username || url.password)
        throw Error('无效的授权地址')
      session.timer = setTimeout(() => this.close(), 5 * 60 * 1000)
      session.timer.unref()
      return { ticket: session.ticket, url: url.href }
    } catch {
      this.close()
      throw Error('无法启动 ChatGPT 登录，请稍后重试或使用 API Key。')
    }
  }

  check(ticket, cancel = false) {
    const session = this.current
    if (!session || ticket !== session.ticket) throw Error('登录已过期，请重新登录。')
    if (cancel || session.status !== 'pending') this.close()
    if (!cancel && session.status === 'failed') throw Error('未完成授权，请重试或使用 API Key。')
    return { ready: !cancel && session.status === 'ready' }
  }

  close() {
    const session = this.current
    if (!session) return
    this.current = null
    clearTimeout(session.timer)
    const { client, id, status } = session
    if (status === 'pending' && id && !client.closed)
      client
        .request('account/login/cancel', { loginId: id })
        .catch(() => {})
        .finally(() => client.close())
    else client.close()
  }
}
