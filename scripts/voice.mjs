import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
const local =
  process.platform === 'win32' ? '.local/voice-env/Scripts/python.exe' : '.local/voice-env/bin/python'
const child = spawn(
  existsSync(local) ? local : 'python',
  ['scripts/transcription_server.py', ...process.argv.slice(2)],
  { stdio: 'inherit', windowsHide: true },
)
child.on('error', () => {
  console.error('请先安装 Python 和语音转录依赖，详见 README.md')
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
