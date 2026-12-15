import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { mkdir, stat, readFile, writeFile, realpath, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { Project, exists, root } from './project.mjs'

const run = promisify(execFile)
const home = path.join(homedir(), 'DevCastProjects')
const normalize = (dir) =>
  process.platform === 'win32' ? path.normalize(dir).toLowerCase() : path.normalize(dir)
function idFor(dir) {
  return createHash('sha256').update(normalize(dir)).digest('hex').slice(0, 24)
}

function absolute(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir.trim()) || /[\0\r\n]/.test(dir))
    throw Error('请填写完整的本地文件夹路径')
  const resolved = path.resolve(dir.trim())
  if (process.platform === 'win32' && !/^[a-z]:/i.test(resolved)) throw Error('请选择本机磁盘上的文件夹')
  return resolved
}

async function folder(dir) {
  try {
    const resolved = await realpath(absolute(dir))
    if ((await stat(resolved)).isDirectory()) return resolved
  } catch (e) {
    if (!e.code) throw e
    if (e.code !== 'ENOENT') throw Error('无法访问这个位置，请检查文件夹权限')
  }
  throw Error('未找到这个文件夹，请检查路径')
}

function nameFor(name) {
  if (typeof name !== 'string' || !name.trim()) throw Error('请填写项目名称')
  const value = name.trim()
  if (
    value.length > 100 ||
    /[<>:"/\\|?*\x00-\x1f]|\.$/.test(value) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value)
  ) {
    throw Error('项目名称必须是有效的文件夹名称，不能包含路径分隔符')
  }
  return value
}

// The dialog runs on the computer hosting the loopback server. Paths are never shell code.
const windowsPicker = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$dialog.Description = $env:DEVCAST_PICK_LABEL
$dialog.SelectedPath = $env:DEVCAST_PICK_START
try {
  if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Write($dialog.SelectedPath)
  }
} finally { $dialog.Dispose(); $owner.Dispose() }
`
let picking = false
export async function pickDirectory(start, create) {
  if (picking) throw Error('请先完成已打开的文件夹选择')
  picking = true
  const initial = await folder(start).catch(() => homedir())
  try {
    const label = create ? '选择保存新项目的位置' : '打开本地项目文件夹'
    const opts = {
      windowsHide: true,
      encoding: 'utf8',
      env: { ...process.env, DEVCAST_PICK_LABEL: label, DEVCAST_PICK_START: initial },
    }
    const [program, args] =
      process.platform === 'win32'
        ? ['powershell.exe', ['-NoLogo', '-NoProfile', '-STA', '-Command', windowsPicker]]
        : process.platform === 'darwin'
          ? ['osascript', ['-e', 'POSIX path of (choose folder)']]
          : [
              'zenity',
              ['--file-selection', '--directory', '--title=' + label, '--filename=' + initial + path.sep],
            ]
    const { stdout } = await run(program, args, opts)
    return stdout.trim() || null
  } catch (e) {
    if (process.platform !== 'win32' && e.code === 1) return null
    throw Error('无法打开系统选择器，请在下方直接输入本地路径')
  } finally {
    picking = false
  }
}

export class Library {
  constructor(base = path.join(root, '.devcast')) {
    this.base = path.resolve(base)
    this.index = path.join(this.base, 'library.json')
    this.default = { id: 'default', path: this.base, name: 'Skybound', kind: 'legacy' }
    this.recent = []
    this.parent = home
  }

  async start({ resume = false } = {}) {
    await mkdir(this.base, { recursive: true })
    if (await exists(this.index)) {
      const data = JSON.parse(await readFile(this.index, 'utf8'))
      this.recent = data.recent.filter((rec) =>
        rec.id === 'default' ? normalize(rec.path) === normalize(this.base) : rec.id === idFor(rec.path),
      )
      this.parent = data.parent || home
    }
    // An existing sample may contain real work from an older install. Keep it
    // reachable without seeding a repository or opening a project on startup.
    const legacy = await exists(path.join(this.base, 'engineer', '.git'))
    if (!legacy) this.recent = this.recent.filter((p) => p.id !== 'default')
    else if (!this.recent.some((p) => p.id === 'default')) this.recent.push(this.default)
    if (!resume || !this.recent.length) return null
    return this.open(this.recent[0].path)
  }

  state() {
    return {
      recent: this.recent.slice(0, 12),
      parent: this.parent,
      separator: path.sep,
    }
  }

  async remember(project) {
    const { info } = project
    const recent = [info, ...this.recent.filter((p) => p.id !== info.id)]
    const parent = info.id === 'default' ? this.parent : path.dirname(info.path)
    const file = this.index + '.tmp'
    await writeFile(file, JSON.stringify({ recent, parent }, null, 2), 'utf8')
    await rename(file, this.index)
    this.recent = recent
    this.parent = parent
  }

  async create({ parent, name, template }) {
    const title = nameFor(name)
    if (!['blank', 'skybound'].includes(template)) throw Error('请选择项目模板')
    const dest = absolute(parent)
    if (normalize(dest) === normalize(home)) await mkdir(home, { recursive: true })
    const dir = path.join(await folder(dest), title)
    this.checkLocation(dir)
    try {
      await mkdir(dir)
    } catch (e) {
      if (e.code === 'EEXIST') throw Error('同名文件夹已存在，请换一个名称或直接打开已有文件夹')
      throw Error('无法创建文件夹，请检查保存位置的写入权限')
    }
    const info = { id: idFor(dir), name: title, path: dir, kind: template }
    const project = new Project(path.join(this.base, 'projects', info.id), info)
    await project.init(true)
    return project
  }

  checkLocation(dir) {
    if (path.parse(dir).root === dir) throw Error('请选择具体的项目文件夹')
    const contains = (a, b) => {
      const rel = path.relative(a, b)
      return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))
    }
    if (
      contains(dir, this.base) ||
      contains(path.join(this.base, 'projects'), dir) ||
      contains(path.join(this.base, 'host'), dir) ||
      contains(path.join(this.base, 'engineer'), dir) ||
      dir.split(path.sep).includes('.git')
    ) {
      throw Error('请选择独立的项目文件夹，不能使用 DevCast 的内部目录或其父目录')
    }
  }

  async open(input) {
    const dir = await folder(input)
    const known = this.recent.find(
      (r) =>
        normalize(r.path) === normalize(dir) ||
        (r.kind === 'legacy' && normalize(path.join(r.path, 'engineer')) === normalize(dir)),
    )
    if (known?.id === 'default') {
      const p = new Project(this.base, this.default)
      await p.init()
      return p
    }
    this.checkLocation(dir)
    const isLegacy =
      (await exists(path.join(dir, 'engineer', '.git'))) && (await exists(path.join(dir, 'host', '.git')))
    const info = known || {
      id: idFor(dir),
      path: dir,
      name: path.basename(dir),
      kind: isLegacy ? 'legacy' : 'folder',
    }
    const project = new Project(
      info.kind === 'legacy' ? dir : path.join(this.base, 'projects', info.id),
      info,
    )
    await project.init()
    return project
  }
}
