import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { defaultPreferences, presenters, resolveChoice } from '../src/cast.mjs'

export function mergePreferences(previous, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('请检查会话设置')
  const next = { ...previous }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'presenter') {
      if (!presenters.some((p) => p.id === value)) throw Error('未知解说员')
      next.presenter = value
    } else if (key === 'engineer' || key === 'host') {
      if (
        !value ||
        typeof value.model !== 'string' ||
        typeof value.effort !== 'string' ||
        value.model.length > 200 ||
        value.effort.length > 50
      )
        throw Error('请检查模型和推理强度')
      next[key] = { model: value.model, effort: value.effort }
    } else throw Error('未知会话设置')
  }
  return next
}

export function validateModels(preferences, catalog, defaults) {
  for (const role of ['engineer', 'host']) {
    const choice = preferences[role]
    if (!choice?.model && !choice?.effort) continue
    const { model: id } = resolveChoice(choice, role, catalog, defaults?.[role])
    const model = catalog.models.find((m) => m.id === id)
    if (!model)
      throw Error((role === 'engineer' ? '工程' : '解说') + '模型不可用，请重新选择或使用本机默认。')
    if (choice.effort && !model.efforts.includes(choice.effort))
      throw Error('当前模型不支持该推理强度，请重新选择。')
  }
}

// Keep local choices outside the user's game repository and both worktrees.
export async function preferenceStore(base, id) {
  const folder = path.join(base, 'preferences')
  const file = path.join(folder, id + '.json')
  let value = defaultPreferences()
  try {
    value = mergePreferences(value, JSON.parse(await readFile(file, 'utf8')))
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('会话设置读取失败，使用本机默认设置。')
  }
  return {
    value,
    async save(next) {
      await mkdir(folder, { recursive: true })
      await writeFile(file + '.tmp', JSON.stringify(next, null, 2), 'utf8')
      await rename(file + '.tmp', file)
    },
  }
}
