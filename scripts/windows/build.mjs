// Windows x64. Only the explicitly staged application files enter the installer.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  cpSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { icon } from './icon.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Build on Windows x64')
const here = fileURLToPath(new URL('.', import.meta.url))
const root = path.resolve(here, '../..')
process.chdir(root)
const cache = path.join(root, '.local/windows')
mkdirSync(cache, { recursive: true })
const work = mkdtempSync(path.join(cache, 'build-'))
const app = path.join(work, 'app')
const runtime = path.join(app, 'runtime')
const py = path.join(runtime, 'python')
const wheels = path.join(cache, 'wheels')
const run = (file, args) =>
  execFileSync(file, args, {
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, TMP: cache, TEMP: cache },
  })
const cp = (src, dest) => cpSync(src, dest, { recursive: true })
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const fetchFile = (name, url, hash) => {
  const out = path.join(cache, name)
  mkdirSync(path.dirname(out), { recursive: true })
  if (!existsSync(out) || sha(out) !== hash)
    run('curl.exe', ['--fail', '--location', '--retry', '3', '--proto', '=https', '-o', out, url])
  if (sha(out) !== hash) throw Error('Checksum mismatch for ' + name)
  return out
}
const unpack = (file, dir, ...options) => {
  mkdirSync(dir, { recursive: true })
  run('tar.exe', ['-xf', file, '-C', dir, ...options])
}
const version = JSON.parse(readFileSync('package.json')).version
const destination = path.resolve('release')
const filename = 'DevCast-' + version + '-Setup-x64.exe'
mkdirSync(destination, { recursive: true })
console.log('Staging', work)
await build({ root, build: { outDir: path.join(app, 'dist') } })
for (const file of [
  'server',
  'game',
  'skills/devcast-visual-host/SKILL.md',
  'src/broadcast.mjs',
  'src/cast.mjs',
  'scripts/transcription_server.py',
  'package.json',
])
  cp(file, path.join(app, file))
for (const name of ['saxes', 'xmlchars', 'playwright', 'playwright-core'])
  cp('node_modules/' + name, path.join(app, 'node_modules', name))
for (const name of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'fflate',
  'js-tokens',
  'loose-envify',
]) {
  const file = readdirSync('node_modules/' + name).find((f) => /^licen[sc]e/i.test(f))
  if (file) cp('node_modules/' + name + '/' + file, path.join(app, 'licenses', name + '.txt'))
}
cp(path.join(here, 'ThirdParty.txt'), path.join(app, 'licenses', 'ThirdParty.txt'))
cp('src/vibe/LICENSE', path.join(app, 'licenses', 'playtest.txt'))

// Load the SDK from the staged application so an upgrade can replace the
// launcher and all its runtime dependencies as a unit.
const webview = path.join(runtime, 'webview2')
const sdk = path.join(work, 'sdk')
unpack(
  fetchFile(
    'webview2.nupkg',
    'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg',
    'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74',
  ),
  sdk,
)
for (const file of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'])
  cp(path.join(sdk, 'lib/net462', file), path.join(webview, file))
cp(path.join(sdk, 'runtimes/win-x64/native/WebView2Loader.dll'), path.join(webview, 'WebView2Loader.dll'))
for (const file of ['LICENSE.txt', 'NOTICE.txt']) cp(path.join(sdk, file), path.join(webview, file))
const bootstrap = 'MicrosoftEdgeWebview2Setup.exe'
cp(
  fetchFile(
    bootstrap,
    'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/6bc1cc9e-830a-4e02-b84e-12837808139d/' + bootstrap,
    'aa0d34bc63ae42c4f6164c2ee6ecfdf573004a2d073234ef23394a8d8ada2577',
  ),
  path.join(work, bootstrap),
)

const node = 'node-v22.24.0-win-x64'
unpack(
  fetchFile(
    'node.zip',
    'https://nodejs.org/dist/v22.24.0/' + node + '.zip',
    '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366',
  ),
  path.join(runtime, 'node'),
  '--strip-components',
  '1',
  node + '/node.exe',
  node + '/LICENSE',
  node + '/node_modules/npm',
  node + '/npm',
  node + '/npm.cmd',
  node + '/npx',
  node + '/npx.cmd',
)
const git = fetchFile(
  'git.zip',
  'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip',
  'e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28',
)
unpack(git, path.join(runtime, 'git'))
const codex = fetchFile(
  'codex.tgz',
  'https://registry.npmjs.org/@openai/codex/-/codex-0.177.4-win32-x64.tgz',
  '1974a4c0f4d21b92f01a957c4f98b638abf82c98232c66830743048e4dcbffb1',
)
unpack(codex, path.join(runtime, 'codex'), '--strip-components', '3', 'package/vendor/x86_64-pc-windows-msvc')
for (const [name, hash] of Object.entries({
  LICENSE: 'd17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc',
  NOTICE: '9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915',
}))
  cp(
    fetchFile(name + '-codex', 'https://raw.githubusercontent.com/openai/codex/rust-v0.177.4/' + name, hash),
    path.join(runtime, 'codex', name),
  )

unpack(
  fetchFile(
    'python.zip',
    'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip',
    '009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b',
  ),
  py,
)
const pip = fetchFile(
  'pip.whl',
  'https://files.pythonhosted.org/packages/44/3c/d717024885424591d5376220b5e836c2d5293ce2011523c9de23ff7bf068/pip-25.3-py3-none-any.whl',
  '9655943313a94722b7774661c21049070f6bbb0a1516bf02f7c8d5d9201514cd',
)
const pth = path.join(py, 'python311._pth')
const python = path.join(py, 'python.exe')
writeFileSync(pth, 'python311.zip\n.\n' + pip + '\n')
mkdirSync(wheels, { recursive: true })
run(python, [
  '-m',
  'pip',
  'install',
  '--no-cache-dir',
  '--disable-pip-version-check',
  '--only-binary=:all:',
  '--require-hashes',
  '--no-compile',
  '--find-links',
  wheels,
  '-r',
  path.join(here, 'voice.lock'),
  '--target',
  path.join(py, 'Lib'),
])
writeFileSync(pth, 'python311.zip\n.\nLib\n')
// pip-generated command wrappers embed the absolute build path and are never used.
const wrappers = path.join(py, 'Lib/bin')
if (existsSync(wrappers))
  for (const file of readdirSync(wrappers)) if (file.endsWith('.exe')) unlinkSync(path.join(wrappers, file))
for (const file of readdirSync(path.join(py, 'Lib/Scripts')).filter((f) => f.endsWith('.dll')))
  copyFileSync(path.join(py, 'Lib/Scripts', file), path.join(py, file))
const snapshot =
  'https://huggingface.co/Systran/faster-whisper-tiny/resolve/d90ca5fe260221311c53c58e660288d3deb8d356/'
for (const [file, hash] of Object.entries({
  'config.json': 'a73a28cdfe1c43ccc7202fa333d1f89c202477271407ae9a7f19afa52039cac8',
  'model.bin': 'dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1',
  'tokenizer.json': 'fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab',
  'vocabulary.txt': '34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913',
}))
  cp(fetchFile('model/' + file, snapshot + file, hash), path.join(runtime, 'whisper', file))
cp(
  fetchFile(
    'LICENSE-whisper',
    'https://raw.githubusercontent.com/openai/whisper/main/LICENSE',
    'b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d',
  ),
  path.join(runtime, 'whisper/LICENSE'),
)
run(path.join(runtime, 'node/node.exe'), ['--version'])
run(path.join(runtime, 'git/cmd/git.exe'), ['--version'])
run(path.join(runtime, 'codex/bin/codex.exe'), ['--version'])
run(python, [
  '-B',
  '-c',
  'from faster_whisper import WhisperModel; import fastapi,uvicorn; WhisperModel(' +
    JSON.stringify(path.join(runtime, 'whisper')) +
    ', device="cpu",compute_type="int8", local_files_only=True)',
])

const nsis = fetchFile(
  'nsis.7z',
  'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z',
  '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa',
)
unpack(
  fetchFile(
    '7zip.tgz',
    'https://registry.npmjs.org/7zip-bin/-/7zip-bin-5.2.0.tgz',
    '04f9738ee00be8be53f5d06254a9e6e4b5117b17f8b74058477d870e62764a7d',
  ),
  work,
  'package/win/x64/7za.exe',
)
run(path.join(work, 'package/win/x64/7za.exe'), ['x', nsis, '-o' + path.join(work, 'nsis'), '-y'])
const ico = path.join(work, 'DevCast.ico')
writeFileSync(ico, icon())
const csc = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
writeFileSync(
  path.join(work, 'Version.cs'),
  '[assembly: System.Reflection.AssemblyVersion("' + version + '.0")]',
)
run(csc, [
  '/nologo',
  '/codepage:65001',
  '/target:winexe',
  '/platform:x64',
  '/win32icon:' + ico,
  '/win32manifest:' + path.join(here, 'desktop.manifest'),
  '/reference:' + path.join(webview, 'Microsoft.Web.WebView2.WinForms.dll'),
  '/reference:' + path.join(webview, 'Microsoft.Web.WebView2.Core.dll'),
  '/out:' + path.join(work, 'DevCast.exe'),
  '/reference:System.Windows.Forms.dll',
  '/reference:System.Drawing.dll',
  '/resource:' + path.join(here, 'updates.pub') + ',updates.pub',
  path.join(work, 'Version.cs'),
  path.join(here, 'Updates.cs'),
  path.join(here, 'UpdatePackage.cs'),
  path.join(here, 'DesktopWindow.cs'),
  path.join(here, 'Launcher.cs'),
])
const deletes = []
function manifest(dir) {
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    const dest = path.join(dir, file.name)
    if (file.isDirectory()) manifest(dest)
    else deletes.push('Delete "${TREE}\\' + path.relative(work, dest).replaceAll('$', '$$$$') + '"')
  }
  deletes.push('RMDir "${TREE}\\' + path.relative(work, dir) + '"')
}
manifest(app)
writeFileSync(path.join(work, 'uninstall.nsh'), '\ufeff' + deletes.join('\r\n') + '\r\n')
const output = path.join(work, filename)
run(path.join(work, 'nsis/makensis.exe'), [
  '/INPUTCHARSET',
  'UTF8',
  '/V2',
  '/DVERSION=' + version,
  '/DWORK=' + work,
  '/DOUTPUT=' + output,
  path.join(here, 'setup.nsi'),
])
const checksum = sha(output)
copyFileSync(output, path.join(destination, filename))
writeFileSync(path.join(destination, filename + '.sha256'), checksum + '  ' + filename + '\n')
console.log('Installer', path.join(destination, filename), statSync(output).size, checksum)
