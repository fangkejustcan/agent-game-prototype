const prefs = { ...window.tuning }
const stage = window.stage || 5
const still = new URLSearchParams(location.search).has('still')
let keys = {},
  muted = true,
  paused = false,
  t = 0,
  camera = 0,
  lives = 3,
  particles = []
let player, coins, won, checkpoint, audio
const send = (type, data = {}) => parent.postMessage({ type, ...data }, '*')
function respawn() {
  player = { x: checkpoint, y: checkpoint === 101 ? 191 : 189, vy: 0, face: 1, ground: true, jumps: 0 }
  camera = max(0, checkpoint - 151)
}
function restart() {
  lives = 3
  won = false
  checkpoint = 101
  particles = []
  coins =
    stage < 4
      ? []
      : [
          [164, 132],
          [191, 113],
          [218, 106],
          [245, 113],
          [272, 132],
          [376, 163],
          [452, 139],
          [480, 129],
          [508, 139],
          [621, 128],
          [731, 98],
          [866, 124],
          [1011, 105],
          [1042, 105],
        ].map(([x, y]) => ({ x, y, taken: false }))
  respawn()
}
function beep(hz, duration = 0.12) {
  if (muted || still) return
  try {
    audio ||= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
    const osc = audio.createOscillator(),
      level = audio.createGain()
    osc.type = 'square'
    osc.frequency.value = hz
    osc.frequency.exponentialRampToValueAtTime(hz * 1.45, audio.currentTime + duration)
    level.gain.value = 0.035
    level.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration)
    osc.connect(level).connect(audio.destination)
    osc.start()
    osc.stop(audio.currentTime + duration)
  } catch {}
}
function burst(x, y, c) {
  for (let i = 0; i < 8; i++) particles.push({ x, y, dx: rnd(90) - 45, dy: -rnd(76), life: 0.26, c })
}
function jump(force = false) {
  if (!paused && !won && (force || player.ground || (prefs.doubleJump && player.jumps < 2))) {
    player.vy = -jumpPhysics(prefs).launch
    player.ground = false
    player.jumps++
    beep(320)
    burst(player.x, player.y, '#fffbe6')
  }
}
function update(dt) {
  t += dt
  if (won) return
  let d = Number(!!(keys.ArrowRight || keys.KeyD)) - Number(!!(keys.ArrowLeft || keys.KeyA))
  if (d) player.face = d
  player.moving = !!d
  player.x = max(12, min(1120, player.x + dt * d * prefs.speed))
  const g = jumpPhysics(prefs).gravity
  const oldY = player.y
  player.y += player.vy * dt + (g * dt * dt) / 2
  player.vy += g * dt
  player.ground = false
  for (const [x, y, w] of platforms) {
    if (player.x > x - 6 && player.x < x + w + 6 && player.vy >= 0 && oldY <= y && player.y >= y) {
      player.y = y
      player.vy = 0
      player.ground = true
      player.jumps = 0
      if (x === 345 && stage >= 4 && player.x >= 393) checkpoint = 401
      if (player.x > 1084) {
        won = true
        beep(880, 0.5)
        send('finish')
      }
    }
  }
  if (player.y > H + 45) {
    if (--lives === 0) restart()
    else respawn()
    beep(90)
  }
  camera = round(min(665, max(0, min(player.x - 75, max(camera, player.x - 206)))))
  for (const coin of coins) {
    if (
      !coin.taken &&
      abs(coin.x - player.x) < 17 &&
      coin.y > player.y - 39 * prefs.size &&
      coin.y < player.y + 5
    ) {
      coin.taken = true
      burst(coin.x, coin.y, '#fff784')
      beep(710)
    }
  }
  for (const p of particles) {
    p.life -= dt
    p.dy += dt * 205
    p.x += p.dx * dt
    p.y += p.dy * dt
  }
  particles = particles.filter((p) => p.life > 0)
}
function coinIcon(x, y, spin = 0) {
  let w = round(5 - 1.4 * (1 - cos(spin)))
  disc(x, y, w + 1, 7, '#713025')
  disc(x, y, w, 6, '#ff9810')
  disc(x, y - 1, w, 5, '#ffda18')
  disc(x, y, max(1, w - 2), 4, '#db680a')
  disc(x + 1, y, max(1, w - 3), 4, '#ffbe08')
  box(x - 2, y - 5, 3, 2, '#fffbb0')
  box(x - w, y - 3, 1, 4, '#fff193')
}
function heart(x, y, active) {
  const sprite = ['01100110', '12211221', '12322221', '12222221', '01222210', '00122100', '00011000']
  sprite.forEach((row, j) =>
    Array.from(row, (v, i) => {
      if (+v)
        box(
          x + i * 2,
          y + j * 2,
          2,
          2,
          +v === 1 ? '#352339' : !active ? '#694751' : +v === 3 ? '#fff6ce' : j < 4 ? '#ff4448' : '#de243a',
        )
    }),
  )
}
const numbers = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717']
function digit(x, y, n) {
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 3; i++) if (numbers[n][j] & (4 >> i)) box(x + i * 2, y + j * 2, 2, 2, pen.strokeStyle)
}
function hud() {
  for (let i = 0; i < 3; i++) heart(13 + 18 * i, 13, i < lives)
  let score = coins.filter((coin) => coin.taken).length
  coinIcon(81, 19)
  for (let [dx, dy, c] of [
    [-1, 0, '#2b2736'],
    [1, 0, '#2b2736'],
    [0, -1, '#2b2736'],
    [0, 2, '#2b2736'],
    [0, 1, '#2b2736'],
    [0, 0, '#fffdef'],
  ]) {
    pen.strokeStyle = c
    line(92 + dx, 17 + dy, 96 + dx, 21 + dy, c, 2)
    line(96 + dx, 17 + dy, 92 + dx, 21 + dy, c, 2)
    digit(102 + dx, 14 + dy, floor(score / 10))
    digit(110 + dx, 14 + dy, score % 10)
  }
}
function draw() {
  if (stage === 1) {
    box(0, 0, W, H, '#314462')
    for (let i = 0; i < W; i += 20) {
      box(i, 0, 1, H, '#405373')
      box(0, i, W, 1, '#405373')
    }
    for (let [x, y, w] of platforms) {
      box(x - camera, y, w, 41, '#7792aa')
      box(x - camera, y, w, 2, '#bad4ee')
    }
  } else {
    paintScene(camera, t, stage)
    if (prefs.sky === 'sunset') {
      pen.globalCompositeOperation = 'hard-light'
      fade('#af638b', '#ffb653', 0, 130)
      fade('#ffb653', '#913f7c', 130, 270)
      pen.globalCompositeOperation = 'source-over'
    }
    if (prefs.sky === 'night') {
      box(0, 0, W, H, '#25155699')
      disc(181, 43, 20, 20, '#fffcca')
      for (let i = 0; i < 33; i++) sparkle((i * 137) % W, (i * 23) % 114, '#fffdc5')
    }
  }
  for (let c of coins)
    if (!c.taken) {
      let x = c.x - camera,
        y = c.y + round(2 * sin(t * 3 + c.x))
      coinIcon(x, y, t * 3 + c.x * 0.04)
      if (sin(t * 4 + c.x) > 0.6) sparkle(x + 6, y - 5, '#fffde0')
    }
  if (player.ground) disc(player.x - camera, player.y - 2, 16, 2, '#13261f80')
  drawHero(player.x - camera, player.y, player.face, t, player.moving, !player.ground, prefs)
  for (let p of particles) box(p.x - camera, p.y, 2, 2, p.c)
  if (!still) hud()
  if (won) {
    box(130, 106, 220, 58, '#172436e6')
    pen.textAlign = 'center'
    pen.fillStyle = '#dbff62'
    pen.font = 'bold 16px sans-serif'
    pen.fillText('到达终点！', 240, 130)
    pen.fillStyle = 'white'
    pen.font = '11px sans-serif'
    pen.fillText('按 R 再来一次', 240, 150)
  }
}
function key(code, pressed) {
  if (pressed && !keys[code]) {
    if (['Space', 'KeyW', 'ArrowUp'].includes(code)) jump()
    if (code === 'KeyR') restart()
  }
  keys[code] = pressed
}
window.onkeydown = (e) => {
  key(e.code, true)
  if (e.code === 'Space') e.preventDefault()
}
window.onkeyup = (e) => key(e.code, false)
window.onblur = () => (keys = {})
window.onmessage = ({ source, data: m }) => {
  if (source !== parent || !m) return
  if (m.type === 'control') {
    paused = m.paused
    muted = m.muted
    if (m.prefs) Object.assign(prefs, m.prefs)
  }
  if (m.type === 'restart') restart()
  if (m.type === 'try') {
    Object.assign(prefs, m.prefs)
    respawn()
    won = false
    paused = false
    jump(true)
  }
  if (m.type === 'key') key(m.code, m.down)
  if (m.type === 'blur') keys = {}
  draw()
}
canvas.onpointerdown = (e) => {
  const x = e.clientX / innerWidth
  canvas.setPointerCapture(e.pointerId)
  if (e.pointerType === 'touch' && x < 0.5) key(x < 0.25 ? 'KeyA' : 'KeyD', true)
  else jump()
}
canvas.onlostpointercapture = () => {
  key('KeyA', false)
  key('KeyD', false)
}
restart()
if (still) {
  if (stage === 3) camera = 236
  if (stage === 4) camera = 505
  player.x = camera + [0, 143, 98, 162, 120, 101][stage]
  if (stage === 1) player.y = 158
  if (stage === 4) player.y = 161
}
draw()
if (!still) {
  send('ready')
  let last = performance.now()
  function frame(now) {
    let dt = min(0.06, (now - last) * 0.001)
    last = now
    if (!paused) {
      while (dt > 0) {
        update(min(dt, 1 / 100))
        dt -= 0.01
      }
      draw()
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
