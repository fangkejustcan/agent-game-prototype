// Runs only in the isolated reference browser, before the game's scripts.
// Snapshot real canvas pixels at paint boundaries. Do not invoke game
// functions, invent inputs, change the animation clock or edit game files.
export function observePaint() {
  if (window.parent === window) return
  const proto = CanvasRenderingContext2D.prototype
  const draw = proto.drawImage
  const original = new Map()
  const batches = new Map()
  let active = true
  const max = 960
  function copy(canvas) {
    const bitmap = document.createElement('canvas')
    const ratio = Math.min(1, max / canvas.width, 540 / canvas.height)
    bitmap.width = Math.max(1, Math.round(canvas.width * ratio))
    bitmap.height = Math.max(1, Math.round(canvas.height * ratio))
    draw.call(bitmap.getContext('2d'), canvas, 0, 0, bitmap.width, bitmap.height)
    return bitmap
  }
  function batch(ctx) {
    const canvas = ctx.canvas
    if (!active || !canvas || canvas.width < 24 || canvas.height < 24) return
    if (!batches.has(canvas)) {
      if (batches.size >= 5) return
      batches.set(canvas, { canvas, count: 0, stack: [], cuts: [], groups: [] })
    }
    return batches.get(canvas)
  }
  function origin() {
    const stack = new Error().stack.split('\n')
    const callers = stack.filter((line) => line.includes('/play/'))
    const file = callers[0]?.match(/\/play\/[^/]+\/[^/]+\/([^?:)]+)/)?.[1]
    const names = callers.map((line) => line.match(/at (?:[\w$]+\.)?([\w$]+) \(/)?.[1]).filter(Boolean)
    const name = names.find(
      (n) => !/^(group|save|paint|path|box|oval|shape|ctx|circle|rect|forEach|drawImage)$/i.test(n),
    )
    return [file?.slice(-46), name?.slice(0, 36)].filter(Boolean).join(' · ') || 'Canvas 2D'
  }
  let copies = 0
  function record(b, name) {
    if (copies >= 52 || b.cuts.at(-1)?.count === b.count) return
    const bitmap = copy(b.canvas)
    copies++
    b.cuts.push({ bitmap, count: b.count, name })
  }
  function observe(name, after) {
    const fn = proto[name]
    if (!fn) return
    original.set(name, fn)
    proto[name] = function (...args) {
      const result = fn.apply(this, args)
      if (active)
        try {
          const b = batch(this)
          if (b) after(b)
        } catch {}
      return result
    }
  }
  observe('save', (b) => {
    // Top level groups often bracket an entire prop, actor or panel.
    const start = b.count
    if (b.stack.length < 2 && b.count && b.cuts.length < 19) record(b, origin())
    b.stack.push({ start, index: b.cuts.length - 1 })
  })
  observe('restore', (b) => {
    const group = b.stack.pop()
    if (!group || b.stack.length >= 2 || b.count - group.start < 6 || group.index < 0) return
    const name = origin()
    record(b, name)
    const first = b.cuts[group.index],
      last = b.cuts.at(-1)
    if (first && first.count === group.start && last.count === b.count)
      b.groups.push({ first, last, name, depth: b.stack.length, span: last.count - first.count })
  })
  for (const name of [
    'fill',
    'stroke',
    'fillRect',
    'strokeRect',
    'fillText',
    'strokeText',
    'drawImage',
    'putImageData',
  ]) {
    observe(name, (b) => {
      b.count++
      if (b.count <= 1200 && b.cuts.length < 16 && (b.count === 1 || b.count === 6 || b.count % 22 === 0))
        record(b, origin())
    })
  }
  let complete
  const painted = new Promise((resolve) => {
    complete = resolve
  })
  function stop() {
    if (!active) return
    active = false
    for (const [name, fn] of original) proto[name] = fn
    for (const b of batches.values())
      try {
        if (b.count && b.cuts.at(-1)?.count !== b.count)
          b.cuts.push({ bitmap: copy(b.canvas), count: b.count, name: b.cuts.at(-1)?.name || 'Canvas 2D' })
      } catch {}
    complete()
  }
  // A scene may pre-render to a detached canvas while the display is still
  // blank. Wait for an actual visible-canvas paint, not just iframe load.
  const check = () => {
    if (!active) return
    if ([...batches.values()].some((b) => b.canvas.isConnected && b.count)) stop()
    else requestAnimationFrame(() => setTimeout(check, 0))
  }
  addEventListener(
    'load',
    () => {
      requestAnimationFrame(() => setTimeout(check, 0))
      setTimeout(stop, 2200)
    },
    { once: true },
  )
  function emit(bitmap, region) {
    const { x = 0, y = 0, width = bitmap.width, height = bitmap.height } = region || {}
    const frame = document.createElement('canvas')
    frame.width = 960
    frame.height = 540
    const ctx = frame.getContext('2d')
    ctx.fillStyle = '#101826'
    ctx.fillRect(0, 0, 960, 540)
    const ratio = Math.min(960 / width, 540 / height)
    draw.call(
      ctx,
      bitmap,
      x,
      y,
      width,
      height,
      (960 - width * ratio) / 2,
      (540 - height * ratio) / 2,
      width * ratio,
      height * ratio,
    )
    return frame.toDataURL('image/jpeg', 0.88)
  }
  // Locate a completed component by diffing its real before/after pixels.
  function region({ first, last }) {
    const { width: w, height: h } = first.bitmap
    if (last.bitmap.width !== w || last.bitmap.height !== h) return
    const pixels = (shot) => shot.bitmap.getContext('2d').getImageData(0, 0, w, h).data
    const a = pixels(first),
      b = pixels(last)
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0,
      n = 0
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4
        if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2] && a[i + 3] === b[i + 3]) continue
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
        n++
      }
    if (
      n < Math.max(40, w * h * 0.001) ||
      x1 - x0 < 12 ||
      y1 - y0 < 12 ||
      (x1 - x0) * (y1 - y0) > w * h * 0.72
    )
      return
    const width = Math.min(w, Math.max((x1 - x0) * 1.24, ((y1 - y0) * 1.24 * w) / h))
    const height = Math.min(h, (width * h) / w)
    return {
      x: Math.min(w - width, Math.max(0, (x1 + x0 - width) / 2)),
      y: Math.min(h - height, Math.max(0, (y1 + y0 - height) / 2)),
      width,
      height,
    }
  }
  window.__devcastPaint = async () => {
    await painted
    const result = []
    const sources = [...batches.values()].filter((b) => b.count > 0 && b.cuts.length)
    const main =
      sources.filter((b) => b.canvas.isConnected).sort((a, b) => b.count - a.count)[0] || sources.at(-1)
    for (const b of sources
      .filter((b) => b !== main)
      .slice(0, 2)
      .concat(main || [])) {
      try {
        const { cuts, groups } = b
        const add = (cut, label, box) => result.push({ label, image: emit(cut.bitmap, box) })
        if (b !== main) {
          if (cuts.length > 4) add(cuts[Math.floor(cuts.length * 0.35)], '离屏绘制 · ' + cuts[0].name)
          add(cuts.at(-1), '离屏画布 · ' + cuts[0].name)
          continue
        }
        const selected = groups
          .filter(
            (g) =>
              !groups.some(
                (other) =>
                  other.depth < g.depth &&
                  other.first.count <= g.first.count &&
                  other.last.count >= g.last.count &&
                  other.span < g.span * 1.6,
              ),
          )
          .sort((a, b) => b.span - a.span)
          .slice(0, 7)
          .sort((a, b) => a.first.count - b.first.count)
        for (const group of selected) {
          if (result.length >= 10) break
          const crop = region(group)
          if (!crop) continue
          const mid = cuts.find(
            (c) => c.count > group.first.count + group.span * 0.25 && c.count < group.last.count - 3,
          )
          if (mid && group.span >= 24 && result.length < 8) add(mid, '绘制中 · ' + group.name, crop)
          add(group.last, '局部 · ' + group.name, crop)
        }
        if (result.length < 3 && cuts.length > 2) {
          for (const cut of cuts.slice(0, -1).filter((_, i) => i % Math.ceil((cuts.length - 1) / 4) === 0))
            add(cut, '绘制中 · ' + cut.name)
        }
        add(cuts.at(-1), '画布合成 · ' + cuts.at(-1).name)
      } catch {}
    }
    return result.slice(0, 12)
  }
}
