import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export function keyOptions(value) {
  if (value === undefined) return
  const { apiKey, baseUrl = '', model = '' } = value || {}
  if (typeof apiKey !== 'string' || !/^[!-~]{1,4096}$/.test(apiKey.trim()))
    throw Error('请输入有效的 API Key。')
  if (typeof model !== 'string' || !/^[\w./:+-]{0,160}$/.test(model.trim())) throw Error('请检查模型 ID。')
  let url
  try {
    if (typeof baseUrl !== 'string' || baseUrl.length > 1024 || /[?#\\\s]/.test(baseUrl.trim())) throw Error()
    url = new URL(baseUrl.trim() || 'https://api.openai.com/v1')
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:')))
      throw Error()
  } catch {
    throw Error('请填写 HTTPS 服务根地址，去掉账号、查询参数和锚点。本机可用 HTTP。')
  }
  // Some providers document the complete endpoint rather than the API root.
  const base = url.href.replace(/\/+$/, '').replace(/\/responses$/, '')
  return { key: apiKey.trim(), base, model: model.trim() }
}

// No secret in config, process arguments, or the environment inherited by tools.
// A separate home also isolates API sessions from the user's CLI auth and MCP config.
export async function keyHome(base) {
  const dir = path.join(process.env.DEVCAST_HOME || path.join(homedir(), '.devcast'), 'providers')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const home = await mkdtemp(path.join(dir, 'session-'))
  const cleanup = () => rm(home, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  try {
    await writeFile(
      path.join(home, 'config.toml'),
      [
        'cli_auth_credentials_store = "ephemeral"',
        'model_provider = "devcast"',
        '[model_providers.devcast]',
        'name = "DevCast"',
        'base_url = ' + JSON.stringify(base),
        'requires_openai_auth = true',
        'supports_websockets = false',
        'wire_api = "responses"',
        'stream_max_retries = 0',
      ].join('\n'),
      { mode: 0o600 },
    )
    return { home, cleanup }
  } catch (e) {
    await cleanup()
    throw e
  }
}
