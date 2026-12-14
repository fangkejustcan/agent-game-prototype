// Vibe Iter aligns a remark with the nearest frame and actions from -8s to +3s.
export const id = (prefix) => prefix + '-' + crypto.randomUUID()
export const duration = (ms) => {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
export function closestFrame(session, note) {
  const exact = session.frames.find((f) => f.id === note.frameId)
  if (exact) return exact
  const nearest = session.frames.reduce(
    (best, f) => (!best || Math.abs(f.at - note.at) < Math.abs(best.at - note.at) ? f : best),
    null,
  )
  return nearest && Math.abs(nearest.at - note.at) <= 5500 ? nearest : null
}
export function describeEvent(e) {
  if (e.key) return e.key + (e.type === 'keyup' ? '↑' : '↓')
  const point = e.canvas
    ? 'Canvas (' + e.canvas[0] + ',' + e.canvas[1] + ') / ' + e.canvas[2] + '×' + e.canvas[3]
    : Number.isFinite(e.x)
      ? '(' + e.x + ',' + e.y + ')'
      : ''
  return [e.type, e.target, point, e.dy].filter(Boolean).join(' ')
}
export function feedbackContext(session, note) {
  const nearby = session.events.filter(
    (e) => e.at >= note.at - 8000 && e.at <= (note.endAt || note.at) + 3000,
  )
  const target = nearby.filter((e) => e.at <= note.at && e.target).at(-1)
  const frame = closestFrame(session, note)
  const actions = nearby
    .filter((e) => e.type !== 'pointermove')
    .map((e) => ((e.at - note.at) / 1000).toFixed(1) + 's ' + describeEvent(e))
  return [
    frame && '版本 ' + frame.version + ' · 视口 ' + frame.width + '×' + frame.height,
    frame?.prefs && '试调参数 ' + JSON.stringify(frame.prefs),
    target && '最近指向 ' + describeEvent(target),
    actions.length && '附近操作 ' + actions.join(' → ').slice(-950),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1500)
}
export const selectedNotes = (session) =>
  session.notes.filter((n) => n.selected !== false && !n.sent && n.text.trim())
export function handoff(session) {
  let count = 0
  const notes = selectedNotes(session).map((n) => {
    const frame = closestFrame(session, n)
    const screenshot = frame?.screenshot && count < 8 ? frame.screenshot : undefined
    if (screenshot) count++
    return {
      id: n.id,
      at: n.at - session.startedAt,
      text: n.text.trim(),
      context: feedbackContext(session, n),
      screenshot,
    }
  })
  return {
    type: 'playtest',
    sessionId: session.id,
    head: session.head,
    projectPath: session.projectPath,
    notes,
  }
}
export function mergeTranscript(session, segments) {
  const old = session.notes.filter((n) => n.source === 'voice')
  const manual = session.notes.filter((n) => n.source !== 'voice')
  const notes = []
  const transcript = []
  for (const [i, segment] of segments.entries()) {
    if (!Number.isFinite(segment.start) || !segment.text?.trim()) continue
    const at = session.audio.startedAt + Math.round(segment.start * 1000)
    const endAt = session.audio.startedAt + Math.round((segment.end ?? segment.start) * 1000)
    const text = segment.text.trim()
    transcript.push({ at, endAt, text })
    const prev = old.find((n) => Math.abs(n.at - at) < 350 && !notes.includes(n))
    if (prev) {
      if (!prev.edited && !prev.sent) Object.assign(prev, { text, endAt })
      notes.push(prev)
    } else
      notes.push({
        id: 'voice-' + i + '-' + at,
        at,
        endAt,
        text,
        source: 'voice',
        frameId: closestFrame(session, { at })?.id,
      })
  }
  for (const n of old) if (!notes.includes(n) && (n.edited || n.sent)) notes.push(n)
  session.transcript = transcript
  session.notes = [...manual, ...notes].sort((a, b) => a.at - b.at)
}
export function report(session) {
  return [
    '# ' + session.projectName + ' · 试玩反馈',
    session.projectPath,
    session.head,
    session.url,
    new Date(session.startedAt).toLocaleString() +
      ' · ' +
      duration((session.endedAt || Date.now()) - session.startedAt),
    '## 反馈',
    ...session.notes.map((note) =>
      [
        '### ' + duration(note.at - session.startedAt) + ' ' + note.text,
        feedbackContext(session, note),
        closestFrame(session, note)?.screenshot &&
          '![试玩截图](screenshots/' + closestFrame(session, note).id + '.jpg)',
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
    '## 语音转录',
    ...session.transcript.map((t) => duration(t.at - session.startedAt) + ' ' + t.text),
    '## 操作时间线',
    session.events.map((e) => '- ' + duration(e.at - session.startedAt) + ' ' + describeEvent(e)).join('\n'),
  ].join('\n\n')
}
