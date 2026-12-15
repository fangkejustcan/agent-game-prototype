import { imagePath, previewPage } from '../src/broadcast.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, writeFile, readdir, lstat, cp, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const git = process.env.DEVCAST_GIT || 'git'
const run = promisify(execFile)
export const root = fileURLToPath(new URL('../', import.meta.url))
export const roles = ['engineer', 'host']
export const ranges = {
  height: [1, 5, 0.1],
  airtime: [0.4, 1.4, 0.05],
  speed: [90, 260, 5],
  size: [0.6, 1.6, 0.05],
}
const extensions = 'html css js mjs json webp png gif jpg jpeg wav mp3 ogg svg glb woff woff2 ico'.split(' ')
const asset = new RegExp('\\.(' + extensions.join('|') + ')$', 'i')
const ignored = ['node_modules', 'dist', 'build', 'vendor', 'coverage', 'target', '__pycache__']
function previewFile(file) {
  return (
    typeof file === 'string' &&
    asset.test(file) &&
    !/[\\:\x00-\x1f]/.test(file) &&
    file.split('/').every((p) => p && !p.startsWith('.') && !ignored.includes(p))
  )
}

export async function exists(target) {
  try {
    await lstat(target)
    return true
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return false
  }
}
const fileLimit = 6 * 1024 * 1024

export function validate(changes) {
  if (!changes || typeof changes !== 'object' || !Object.keys(changes).length)
    throw Error('请先选择要修改的参数')
  for (const [name, v] of Object.entries(changes)) {
    const range = Object.hasOwn(ranges, name) && ranges[name]
    if (range && Number.isFinite(v) && v >= range[0] && v <= range[1]) continue
    if (name === 'sky' && ['day', 'sunset', 'night'].includes(v)) continue
    if (name === 'scarf' && /^#[\da-f]{6}$/i.test(v)) continue
    if (name === 'doubleJump' && typeof v === 'boolean') continue
    throw Error('不支持的参数或数值超出范围 · ' + name)
  }
  return changes
}

function settings(text) {
  const m = text.match(/window\.tuning\s*=\s*(\{[^]*?\})\s*;?\s*$/)
  if (!m) throw Error('无法解析 tuning.js，请保留 window.tuning 的 JSON 格式')
  return JSON.parse(m[1])
}

export class Project {
  constructor(base = path.join(root, '.devcast'), info) {
    base = path.resolve(base)
    this.base = base
    this.dirs = Object.fromEntries(roles.map((role) => [role, path.join(base, role)]))
    this.info = info || { id: 'default', name: 'Skybound', path: base, kind: 'legacy' }
    if (this.info.kind !== 'legacy') this.dirs.engineer = this.info.path
    if (this.info.kind === 'folder') this.store = path.join(base, 'history.git')
    this.cache = new Map()
    this.history = []
    this.liveVersion = 0
  }

  gitLocation(role) {
    return role === 'engineer' && this.store
      ? ['--git-dir=' + this.store, '--work-tree=' + this.dirs.engineer]
      : []
  }

  async git(role, ...args) {
    if (!roles.includes(role)) throw Error('未知工作树')
    const options = {
      cwd: this.dirs[role],
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' },
    }
    const { stdout } = await run(
      git,
      [
        ...this.gitLocation(role),
        '-c',
        'user.name=DevCast',
        '-c',
        'user.email=studio@devcast.local',
        '-c',
        'core.quotepath=false',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      options,
    )
    return stdout.trimEnd()
  }

  async init(create = false) {
    const { kind } = this.info
    if (kind === 'legacy') await mkdir(this.dirs.engineer, { recursive: true })
    const files = await readdir(this.dirs.engineer)
    if (kind === 'folder' || create) {
      await mkdir(this.base, { recursive: true })
      if (create || !(await exists(path.join(this.store, 'HEAD')))) await this.initializeFolder(create)
    } else if (kind !== 'legacy') {
      if (!files.includes('.git')) throw Error('项目的 Git 目录已移走，请检查项目路径')
    } else if (!files.includes('.git')) {
      if (files.length) throw Error('工程目录已经有文件，无法初始化')
      await this.git('engineer', 'init', '-b', 'engineer')
      await this.git('engineer', 'config', 'core.autocrlf', 'false')
      await cp(path.join(root, 'game'), this.dirs.engineer, { recursive: true })
      const file = (name) => path.join(this.dirs.engineer, name)
      const player = await readFile(file('player.js'), 'utf8')
      const tuning = await readFile(file('tuning.js'), 'utf8')
      const stages = [
        ['搭建关卡原型', 1358],
        ['远景与城堡', 1011],
        ['绘制森林地形', 684],
        ['金币与检查点', 326],
        ['优化跳跃手感', 0],
      ]
      // Seed playable commits. The last step replaces the fixed jump with tunable physics.
      await writeFile(
        file('player.js'),
        'function jumpPhysics() {\n  return { launch: 245, gravity: 630 }\n}\n\n' +
          player.slice(player.indexOf('const cat')),
      )
      for (let i = 0; i < stages.length; i++) {
        const [title, seconds] = stages[i]
        const content = i === 4 ? tuning : 'window.stage = ' + (i + 1) + '\n' + tuning
        await writeFile(file('tuning.js'), i === 2 ? content.replace('"day"', '"sunset"') : content)
        if (i === 4) await writeFile(file('player.js'), player)
        await this.git('engineer', 'add', '--', '.')
        await this.git(
          'engineer',
          'commit',
          '--date=' + new Date(Date.now() - seconds * 1000).toISOString(),
          '-m',
          title,
        )
      }
    }
    if (!(await exists(this.dirs.host))) {
      const existing = await this.git('engineer', 'branch', '--list', 'host')
      await this.git(
        'engineer',
        'worktree',
        'add',
        ...(existing ? [this.dirs.host, 'host'] : ['-b', 'host', this.dirs.host, 'engineer']),
      )
    }
    return this.scan()
  }

  async initializeFolder(create) {
    const dir = this.dirs.engineer
    if (create) {
      await this.git('engineer', 'init', '-b', 'engineer')
      if (this.info.kind === 'skybound') {
        // Git already owns the destination directory. Copy only its new children
        // so Node versions that reject an existing cp target still protect files.
        const template = path.join(root, 'game')
        for (const name of await readdir(template))
          await cp(path.join(template, name), path.join(dir, name), {
            recursive: true,
            errorOnExist: true,
            force: false,
          })
      }
    } else {
      // Keep snapshots outside the selected folder. Its own index and branch stay untouched.
      await run(git, ['init', '--bare', '-b', 'engineer', this.store], { windowsHide: true })
      await this.git('engineer', 'config', 'core.bare', 'false')
      await this.git('engineer', 'config', 'extensions.worktreeConfig', 'true')
      await this.git('engineer', 'config', '--worktree', 'core.worktree', dir)
    }
    await this.git('engineer', 'config', 'core.autocrlf', 'false')
    const data = this.store || path.join(dir, '.git')
    const include = [
      ...extensions,
      'ts',
      'tsx',
      'jsx',
      'md',
      'glsl',
      'frag',
      'vert',
      'shader',
      'gd',
      'cs',
      'lua',
      'py',
    ]
    const ignore = [
      '*',
      '!*/',
      ...include.map((ext) => '!*.' + ext),
      '.*',
      ...ignored.map((name) => name + '/'),
    ]
    await mkdir(path.join(data, 'info'), { recursive: true })
    await writeFile(path.join(data, 'info', 'exclude'), ignore.join('\n') + '\n')
    await this.git('engineer', 'add', '-A', '--', '.')
    const title = create
      ? this.info.kind === 'skybound'
        ? '初始化平台跳跃游戏'
        : '新建空白项目'
      : '打开本地项目'
    await this.git('engineer', 'commit', '--allow-empty', '-m', title)
  }

  async scanAssets() {
    // Include newly created art before it is staged. The same restrictions
    // and size limit apply here as in the working-tree preview.
    const listing = await this.git('engineer', 'ls-files', '-co', '--exclude-standard', '-z')
    const paths = listing
      .split('\0')
      .filter((file) => (imagePath(file) || previewPage(file)) && previewFile(file))
    const images = []
    for (let i = 0; i < paths.length; i += 32) {
      await Promise.all(
        paths.slice(i, i + 32).map(async (file) => {
          const stat = await lstat(path.join(this.dirs.engineer, file)).catch(() => null)
          if (stat?.isFile() && stat.size > 0 && stat.size <= fileLimit)
            images.push({ file, time: stat.mtimeMs, size: stat.size })
        }),
      )
    }
    images.sort((a, b) => b.time - a.time || b.size - a.size || a.file.localeCompare(b.file))
    this.artPages = images
      .filter((item) => previewPage(item.file))
      .slice(0, 8)
      .map((item) => item.file)
    this.assets = images
      .filter((item) => imagePath(item.file))
      .slice(0, 64)
      .map((item) => item.file)
  }

  async scan() {
    const [log, counts, entries, ...trees] = await Promise.all([
      this.git('engineer', 'log', '--first-parent', '-60', '--format=%H%x09%at%x09%s'),
      this.git('engineer', 'rev-list', '--left-right', '--count', 'engineer...host'),
      this.git(
        'engineer',
        'log',
        '--first-parent',
        '--no-renames',
        '--format=%H',
        '--name-status',
        '-61',
        '--',
        'index.html',
      ),
      ...roles.map(async (role) => {
        const [status, sha, branch] = await Promise.all([
          this.git(role, 'status', '--porcelain', '--untracked-files=all'),
          this.git(role, 'rev-parse', 'HEAD'),
          this.git(role, 'branch', '--show-current'),
        ])
        if (branch !== role) throw Error('请将 ' + role + ' 工作树切回同名分支')
        return { role, sha, dir: this.dirs[role], dirty: !!status, status: status.slice(0, 1600) }
      }),
    ])
    this.history = log.split('\n').map((line) => {
      const [sha, time, ...rest] = line.split('\t')
      return { sha, time: +time * 1000, title: rest.join(' ').slice(0, 160) }
    })
    const changes = new Map(
      [...entries.matchAll(/([a-f0-9]{40,64})\s+([AMD])\tindex\.html/g)].map(([, sha, op]) => [sha, op]),
    )
    let hasEntry =
      (await this.git('engineer', 'ls-tree', '--name-only', 'HEAD', '--', 'index.html')) === 'index.html'
    for (const entry of this.history) {
      entry.preview = hasEntry
      const op = changes.get(entry.sha)
      if (op === 'D' || op === 'A') hasEntry = op === 'D'
    }
    this.trees = trees.map((tree, i) => ({ ...tree, ahead: Number(counts.split(/\s+/)[i]) }))
    this.liveVersion++
    this.preview = await lstat(path.join(this.dirs.engineer, 'index.html'))
      .then((stat) => stat.isFile())
      .catch(() => false)
    this.warning = ''
    this.tuning = null
    if (await exists(path.join(this.dirs.engineer, 'tuning.js'))) {
      try {
        const prefs = await this.readSettings('engineer')
        const fields = [...Object.keys(ranges), 'sky', 'scarf', 'doubleJump']
        this.tuning = validate(Object.fromEntries(fields.map((k) => [k, prefs[k]])))
      } catch (e) {
        if (['skybound', 'legacy'].includes(this.info.kind)) this.warning = e.message
      }
    }
    await this.scanAssets()
    this.diff = await this.patch(this.trees[0].dirty ? 'working' : this.history[0].sha)
    return this.state()
  }

  state() {
    return {
      project: this.info,
      preview: this.preview,
      assets: this.assets,
      trees: this.trees,
      history: this.history,
      tuning: this.tuning,
      warning: this.warning,
      diff: this.diff,
      liveVersion: this.liveVersion,
    }
  }

  checkRef(ref) {
    if (ref !== 'working' && !this.history.some((h) => h.sha === ref)) throw Error('找不到版本')
  }

  async patch(ref) {
    this.checkRef(ref)
    const args = ref === 'working' ? ['diff', 'HEAD'] : ['show', '--format=', '--first-parent', ref]
    const diff = await this.git(
      'engineer',
      ...args,
      '--no-ext-diff',
      '--',
      '*.js',
      '*.json',
      '*.html',
      '*.css',
      '*.mjs',
      '*.ts',
      '*.tsx',
      '*.jsx',
    ).catch((e) => {
      if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return String(e.stdout || '')
      throw e
    })
    return diff.slice(0, 50000)
  }

  async readFile(role, file) {
    if (!previewFile(file)) throw Error('文件格式不支持')
    const dest = path.join(this.dirs[role], file)
    if (
      path.relative(await realpath(this.dirs[role]), await realpath(dest)) !== file.split('/').join(path.sep)
    )
      throw Error('资源不在项目目录内')
    const stat = await lstat(dest)
    if (!stat.isFile() || stat.size > fileLimit) throw Error('无法读取该文件')
    return readFile(dest)
  }

  async content(ref, file) {
    this.checkRef(ref)
    if (!previewFile(file)) throw Error('未知资源')
    if (ref === 'working') return this.readFile('engineer', file)
    const key = ref + ':' + file
    if (!this.cache.has(key)) {
      const { stdout } = await run(git, [...this.gitLocation('engineer'), 'show', key], {
        cwd: this.dirs.engineer,
        windowsHide: true,
        encoding: 'buffer',
        maxBuffer: fileLimit,
      })
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value)
      this.cache.set(key, stdout)
    }
    return this.cache.get(key)
  }

  async readSettings(role) {
    return settings((await this.readFile(role, 'tuning.js')).toString())
  }

  async commit(role, title) {
    if (this.info.kind !== 'legacy') {
      await this.git(role, 'add', '-A', '--', '.')
    } else {
      const files = (await readdir(this.dirs[role])).filter((f) => previewFile(f))
      for (const file of files) await this.readFile(role, file)
      await this.git(role, 'add', '-u', '--', '.')
      if (files.length) await this.git(role, 'add', '--', ...files)
    }
    if (!(await this.git(role, 'diff', '--cached', '--name-only'))) return false
    await this.git(role, 'commit', '-m', title.replace(/\s+/g, ' ').slice(0, 100))
    return true
  }

  async merge(to) {
    const from = to === 'engineer' ? 'host' : 'engineer'
    for (const role of [to, from]) {
      if (await this.git(role, 'status', '--porcelain'))
        throw Error('请先在工作树面板保存 ' + role + ' 的未提交改动')
      if ((await this.git(role, 'branch', '--show-current')) !== role)
        throw Error('工作树已切换分支，已停止合并')
    }
    try {
      await this.git(to, 'merge', '--no-edit', '--no-stat', from)
    } catch (e) {
      if (await this.git(to, 'diff', '--name-only', '--diff-filter=U')) {
        await this.git(to, 'merge', '--abort')
        throw Error('两个工作树有冲突，已取消合并并保留双方提交。请在工作树目录中解决冲突。')
      }
      throw e
    }
  }

  async tune(changes, title, role = 'host') {
    if (!this.tuning) throw Error('当前项目未接入调参功能')
    validate(changes)
    if (role === 'host') await this.merge('host')
    else if (await this.git(role, 'status', '--porcelain')) throw Error('请先在工作树面板保存工程改动')
    const file = path.join(this.dirs[role], 'tuning.js')
    const prev = await this.readSettings(role)
    const next = { ...prev, ...changes }
    const source = await readFile(file, 'utf8')
    await writeFile(
      file,
      source.replace(
        /window\.tuning\s*=\s*\{[^]*?\}\s*;?\s*$/,
        'window.tuning = ' + JSON.stringify(next, null, 2) + '\n',
      ),
    )
    const changed = await this.commit(role, title)
    await this.merge(role === 'host' ? 'engineer' : 'host')
    return changed
  }
}
