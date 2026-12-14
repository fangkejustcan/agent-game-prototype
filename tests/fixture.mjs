import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), 'devcast-spec-'))
  return {
    dir,
    async clean() {
      if (path.dirname(dir) !== path.resolve(tmpdir()) || !path.basename(dir).startsWith('devcast-spec-'))
        throw Error('Unexpected test path')
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 160 })
    },
  }
}
