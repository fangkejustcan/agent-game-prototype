import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
const signer = path.resolve('.local/windows/Sign.exe')
const options = { stdio: 'inherit', windowsHide: true }
mkdirSync(path.dirname(signer), { recursive: true })
execFileSync(
  compiler,
  [
    '/nologo',
    '/reference:System.Security.dll',
    '/out:' + signer,
    path.resolve('scripts/windows/Sign.cs'),
    path.resolve('scripts/windows/UpdatePackage.cs'),
  ],
  options,
)
const version = JSON.parse(readFileSync('package.json')).version
execFileSync(signer, [process.argv.includes('--init') ? '--init' : version], options)
