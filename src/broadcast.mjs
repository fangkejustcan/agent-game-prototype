export const visualCue =
  '先切镜头，再用一句中文解说。有绘制过程用 [[过程:帧号|短标题]]，刚更新的素材用 [[素材:相对路径|短标题]]，玩法用 [[实机:短标题]]。可在下一行用透明 SVG 圈注，无需重画。两者都没有才用 [[画面:短标题|要点一>要点二]] 和完整 SVG。'

export const legacyOpening =
  visualCue +
  ' 此规则适用于每一轮。立即开播，实机可用时优先显示游戏。没有画面时用 <svg viewBox="0 0 800 420">…</svg> 画示意。不要转交任务或调参。'

function safePath(file) {
  return (
    typeof file === 'string' &&
    file.length <= 256 &&
    !/[\\:\x00-\x1f|\[\]?#]/.test(file) &&
    file.split('/').every((part) => part && !part.startsWith('.'))
  )
}

export function imagePath(file) {
  return safePath(file) && /\.(png|jpe?g|webp|gif|svg)$/i.test(file)
}

// An engineer can expose work that is not wired into the main game yet.
export function previewPage(file) {
  return safePath(file) && /\.preview\.html$/i.test(file)
}

export function mediaVersion(s) {
  return s.trees?.[0]?.dirty ? 'working-' + s.liveVersion : s.history?.[0]?.sha
}

export function mediaUrl(projectId, version, file) {
  if (!(file === 'index.html' || imagePath(file) || previewPage(file))) return ''
  const working = version.startsWith('working-')
  return (
    '/play/' +
    projectId +
    '/' +
    (working ? 'working' : version) +
    '/' +
    file.split('/').map(encodeURIComponent).join('/') +
    (working ? '?v=' + encodeURIComponent(version.slice(8)) : '')
  )
}

export function shotUrl(project, reel, index) {
  return '/api/shot?' + new URLSearchParams({ project, reel, index })
}

export function replayFrame(info, focus, title) {
  const index =
    Number.isInteger(focus) && focus >= 0 && focus < info.labels.length ? focus : info.labels.length - 1
  return { source: 'reel', reel: info.id, title: title || info.title, focus: index, steps: [], svg: '' }
}

// Include a new capture immediately, even during an earlier host turn.
// A subsequent commentary message on that capture replaces the placeholder.
export function broadcastFrames(state) {
  const frames = state.messages.filter(
    (m) => m.frame && (m.frame.source !== 'reel' || state.reels?.some((r) => r.id === m.frame.reel)),
  )
  for (const r of state.reels || []) {
    if (!frames.some((m) => m.frame.reel === r.id))
      frames.push({ id: r.id, time: r.time, frame: replayFrame(r) })
  }
  const times = new Map((state.reels || []).map((r) => [r.id, r.time]))
  const order = (m) =>
    m.camera === 'process'
      ? (times.get(m.frame.reel) ?? m.time)
      : m.camera === 'audience'
        ? m.time
        : (m.requested ?? m.time)
  return frames.sort((a, b) => order(a) - order(b))
}

// An opening or progress reply may arrive after a newer visual. Let it finish
// playing unless the audience directs the camera or a new capture arrives.
export function onAir(frames, finished, now = Date.now()) {
  const latest = frames.at(-1)
  if (!latest || latest.frame.reel || latest.camera === 'audience') return latest
  for (let i = frames.length - 2; i >= 0; i--) {
    const m = frames[i]
    if (m.camera === 'audience' || m.time < now - 25000) break
    if (m.frame.reel) return m.id === finished ? latest : m
  }
  return latest
}

// The browser and the host use the same source selection. A diagram from
// before the first playable build must not cover a newly available game.
export function liveFrame(state, frame, assets = state.assets || []) {
  const version = mediaVersion(state)
  if (frame?.source === 'reel' && state.reels?.some((r) => r.id === frame.reel)) return frame
  const fresh = !frame?.version || frame.version === version
  if (fresh && frame?.source === 'asset' && assets.includes(frame.asset)) return frame
  if (state.preview) {
    if (fresh && frame?.source === 'game') return frame
    return { source: 'game', title: state.project?.name || state.info?.name || '游戏实机', version }
  }
  if (assets.length) return { source: 'asset', asset: assets[0], title: assets[0].split('/').pop(), version }
  return frame?.source ? null : frame
}

// Keep the narrator's own composition. Show completed shapes as soon as they
// arrive, leaving open groups balanced until the next batch of marks is ready.
export function partialDrawing(text) {
  const start = text.search(/<svg\b/i)
  if (start < 0 || text.length - start > 64000) return ''
  const part = text.slice(start)
  const stack = []
  let count = 0,
    end = 0,
    closing = '',
    nodes = 0
  for (const token of part.matchAll(/<(\/?)([\w:-]+)\b[^<>]*?>/g)) {
    if (++nodes > 600) return ''
    const [tag, close, name] = token
    const single = tag.endsWith('/>')
    if (close) {
      if (stack.pop() !== name) return ''
    } else if (!single) stack.push(name)
    if (!stack.length || stack.length > 32) break
    if (!close && !single) continue
    if (stack.some((n) => !['svg', 'g'].includes(n))) continue
    if (!/^(rect|path|circle|ellipse|polygon|polyline|line|text|g)$/.test(name)) continue
    if (++count < 2) continue
    end = token.index + tag.length
    closing = stack
      .slice()
      .reverse()
      .map((n) => '</' + n + '>')
      .join('')
  }
  return end ? part.slice(0, end) + closing : ''
}

// Also read the plain text format for live sessions that predate the server-side parser.
export function readFrame(raw = '', partial = false) {
  const text = String(raw)
  const camera = text.match(
    /\[\[(?:实机[:：]([^\]\n]{1,80})|素材[:：]([^|｜\]\n]{1,256})[|｜]([^\]\n]{1,80}))\]\]/,
  )
  const process = text.match(/\[\[过程[:：](\d{1,2})[|｜]([^\]\n]{1,80})\]\]/)
  const marker = text.match(/\[\[(?:画面|visual|图解)[:：]([^\]\n]{1,240})\]\]/i)
  const [label, ...chain] = (marker?.[1] || '').split(/[|｜]/)
  const steps = chain
    .join('→')
    .split(/\s*(?:→|->|>|、|⇒)\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
  const svg = text.match(/<svg\b[\s\S]*?<\/svg\s*>/i)?.[0] || (partial ? partialDrawing(text) : '')
  let caption = text
    .replace(camera?.[0] || '', '')
    .replace(process?.[0] || '', '')
    .replace(marker?.[0] || '', '')
    .replace(/\x60\x60\x60(?:xml|svg|html)?\s*(?=<svg\b)/gi, '')
  caption = caption.replace(/<svg\b[\s\S]*?(?:<\/svg\s*>\s*(?:\x60\x60\x60)?|$)/gi, '')
  if (partial) caption = caption.split('[[')[0].replace(/(?:<s?v?g?|\x60{1,3}(?:svg|xml)?\s*)$/i, '')
  const title = (label.trim() || '工程图解').slice(0, 45)
  let frame = svg || steps.length >= 2 ? { title, steps, svg } : null
  if (camera) {
    const asset = camera[2]?.trim()
    frame =
      asset && !imagePath(asset)
        ? null
        : {
            source: asset ? 'asset' : 'game',
            ...(asset ? { asset } : {}),
            title: (camera[1] || camera[3]).trim().slice(0, 45),
            steps: [],
            svg,
          }
  }
  if (process)
    frame = {
      source: 'reel',
      focus: Number(process[1]) - 1,
      title: process[2].trim().slice(0, 45),
      svg: '',
      steps: [],
    }
  return { caption: caption.trim(), frame }
}

export function forDisplay(message) {
  if (message.role === 'user' && message.text === legacyOpening)
    return { ...message, role: 'system', text: '已向旧版解说会话发送自动绘图要求' }
  if (message.role !== 'host') return message
  if (!message.frame) {
    const { caption, frame } = readFrame(message.partial || message.text, message.streaming)
    message = { ...message, text: caption, frame }
  }
  if (!message.presenter || !message.frame || message.frame.source === 'reel') return message
  return { ...message, frame: { ...message.frame, presenter: message.presenter } }
}

export function allowedImage(svg) {
  return (
    typeof svg === 'string' &&
    svg.length <= 64000 &&
    /^<svg\b/i.test(svg) &&
    /<\/svg\s*>$/i.test(svg) &&
    !/<(?:script|foreignObject|image|iframe|embed|object|style|audio|video|a)\b|<!|<\?|\bon\w+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*[^#]/i.test(
      svg,
    )
  )
}

export function imageSource(svg, presenter) {
  if (!allowedImage(svg)) return ''
  // Respect the host's explicit ink. Only supply missing type/pen defaults.
  const font =
    presenter === 'sketch'
      ? 'KaiTi, STKaiti, cursive'
      : presenter === 'blueprint'
        ? 'Consolas, Microsoft YaHei, monospace'
        : presenter === 'arcade'
          ? 'Consolas, SimHei, monospace'
          : 'Microsoft YaHei, sans-serif'
  const source = svg.replace(
    /^<svg\b([^>]*)>/i,
    (_, attrs) =>
      '<svg ' +
      (/\bxmlns\s*=/.test(attrs) ? '' : 'xmlns="http://www.w3.org/2000/svg" ') +
      (/viewBox\s*=/i.test(attrs) ? '' : 'viewBox="0 0 800 420" ') +
      (/\bfill\s*=/.test(attrs) ? '' : 'fill="#e9f2fe" ') +
      (/font-family\s*=/.test(attrs) ? '' : 'font-family="' + font + '" ') +
      (presenter === 'sketch' && !/stroke-linecap\s*=/.test(attrs) ? 'stroke-linecap="round" ' : '') +
      (presenter === 'arcade' && !/shape-rendering\s*=/.test(attrs) ? 'shape-rendering="crispEdges" ' : '') +
      attrs +
      '>',
  )
  try {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source)
  } catch {
    return ''
  }
}
