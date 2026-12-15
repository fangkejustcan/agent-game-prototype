import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import path from 'node:path'

if (process.platform !== 'win32') {
  console.log('Windows update tests require .NET Framework')
} else {
  mkdirSync('.local/windows', { recursive: true })
  const dir = mkdtempSync(path.resolve('.local/windows/updater-test-'))
  const exe = path.join(dir, 'test.exe')
  const options = { stdio: 'inherit', windowsHide: true }
  execFileSync(
    path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    [
      '/nologo',
      '/codepage:65001',
      '/out:' + exe,
      '/reference:System.Windows.Forms.dll',
      path.resolve('scripts/windows/Updates.cs'),
      path.resolve('scripts/windows/UpdatePackage.cs'),
      path.resolve('tests/UpdatesTest.cs'),
    ],
    options,
  )
  execFileSync(exe, [dir], options)
}
