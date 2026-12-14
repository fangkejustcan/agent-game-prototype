import { observePaint } from './canvas.mjs'
import { mediaUrl, mediaVersion } from '../src/broadcast.mjs'

// Isolated, read-only view of the same sandboxed entry or artwork as the
// player. Nothing is installed in the game or recorded from a viewer's tab.
export function createReference(base) {
  const cache = new Map()
  let launching, idle
  async function getBrowser() {
    clearTimeout(idle)
    if (!launching) {
      launching = import('playwright')
        .then(({ chromium }) =>
          chromium.launch({
            channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
            headless: true,
            timeout: 5000,
          }),
        )
        .catch((e) => {
          launching = null
          throw e
        })
    }
    const browser = await launching
    clearTimeout(idle)
    idle = setTimeout(() => {
      launching = null
      browser.close().catch(() => {})
    }, 30000)
    idle.unref()
    return browser
  }
  function reference(project, task) {
    const url = mediaUrl(project.info.id, task.version, task.asset || 'index.html')
    if (!cache.has(url)) {
      if (cache.size >= 20) cache.delete(cache.keys().next().value)
      cache.set(
        url,
        getBrowser()
          .then((browser) => render(browser, base, url, task.source))
          .catch(() => {
            cache.delete(url)
            return null
          }),
      )
    }
    return cache.get(url)
  }
  reference.paint = async (project, version = mediaVersion(project), file = 'index.html') =>
    render(await getBrowser(), base, mediaUrl(project.info.id, version, file), 'paint', file)

  // Use the saved bytes, even if another revision has already replaced the file.
  reference.images = async (images, sheet = false) => {
    const browser = await getBrowser()
    const page = await browser.newPage({ serviceWorkers: 'block' })
    try {
      await page.route('**/*', (route) => route.abort())
      return await page.evaluate(
        async ({ images, sheet }) => {
          const width = sheet ? 320 : 960
          const height = (width * 9) / 16
          const columns = sheet ? Math.min(3, images.length) : 1
          const canvas = document.createElement('canvas')
          canvas.width = width * columns
          canvas.height = height * (sheet ? Math.ceil(images.length / columns) : 1)
          const ctx = canvas.getContext('2d')
          const results = []
          for (let i = 0; i < images.length; i++) {
            const image = new Image()
            image.src = images[i]
            const x = sheet ? (i % columns) * width : 0,
              y = sheet ? Math.floor(i / columns) * height : 0
            ctx.fillStyle = '#101826'
            ctx.fillRect(x, y, width, height)
            try {
              await image.decode()
            } catch {
              if (!sheet) results.push(null)
              continue
            }
            const scale = Math.min(width / image.width, height / image.height)
            const w = scale * image.width,
              h = scale * image.height
            ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h)
            if (sheet) {
              ctx.fillStyle = '#0a1422'
              ctx.fillRect(x, y, 32, 25)
              ctx.font = 'bold 17px sans-serif'
              ctx.fillStyle = 'white'
              ctx.fillText(String(i + 1), x + 6, y + 19)
            } else results.push(canvas.toDataURL('image/jpeg', 0.91))
          }
          return sheet ? canvas.toDataURL('image/jpeg', 0.85) : results
        },
        { images, sheet },
      )
    } finally {
      await page.close()
    }
  }
  reference.close = async () => {
    clearTimeout(idle)
    const browser = await launching
    launching = null
    await browser?.close()
  }
  // Only cached captures can be requested by a viewer.
  reference.still = (project, version) => cache.get(mediaUrl(project.info.id, version, 'index.html'))
  return reference
}

async function render(browser, base, url, source, file) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block' })
  try {
    if (source === 'paint') await page.addInitScript(observePaint)
    const target = base + url
    const folder = base + url.split('/').slice(0, 4).join('/') + '/'
    await page.route('**/*', (route) => {
      const request = route.request()
      if (request.url() === base + '/reference') {
        const tag = source !== 'asset' ? '<iframe sandbox="allow-scripts"></iframe>' : '<img>'
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<style>body{margin:0;background:#101826}img,iframe{border:0;width:100%;height:100%;object-fit:contain}</style>' +
            tag,
        })
      }
      return request.method() === 'GET' && request.url().startsWith(folder) ? route.continue() : route.abort()
    })
    page.setDefaultTimeout(8000)
    await page.goto(base + '/reference')
    await page.locator('iframe,img').evaluate(
      (node, src) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Preview timeout')), 7200)
          node.onload = () => {
            clearTimeout(timer)
            resolve(true)
          }
          node.onerror = () => reject(Error('No preview'))
          node.src = src
        }),
      target,
      { timeout: 8000 },
    )
    if (source === 'paint') {
      const frame = page.frames().find((f) => f.url() === target)
      if (!frame || !(await frame.locator('body').count())) return []
      const stages = await frame.evaluate(() => window.__devcastPaint?.() || [])
      if (file === 'index.html' || stages.length > 1) return stages
      // An independent preview might use SVG, CSS, WebGL or a single draw.
      const data = await page.screenshot({ type: 'jpeg', quality: 88, timeout: 3000 })
      return [{ label: file, image: 'data:image/jpeg;base64,' + data.toString('base64') }]
    }
    if (source === 'game') await page.waitForTimeout(420)
    const data = await page.screenshot({ type: 'jpeg', quality: 78, timeout: 6000 })
    return 'data:image/jpeg;base64,' + data.toString('base64')
  } finally {
    await page.close()
  }
}
