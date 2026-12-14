// Skybound • the cloud gardens. All artwork is drawn at the native pixel resolution.
const canvas = document.querySelector('canvas')
let pen = canvas.getContext('2d')
const W = 480,
  H = 270,
  { round, floor, sin, cos, max, min, abs, PI } = Math
let seed = 1
function rnd(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0
  return floor(((seed >>> 0) / 4294967296) * n)
}
function box(x, y, w, h, c) {
  pen.fillStyle = c
  pen.fillRect(round(x), round(y), round(w), round(h))
}
function line(x, y, xx, yy, c, thick = 1) {
  const d = max(abs(xx - x), abs(yy - y), 1)
  for (let i = 0; i <= d; i++) box(x + ((xx - x) * i) / d, y + ((yy - y) * i) / d, thick, thick, c)
}
function disc(x, y, rx, ry, c) {
  for (let i = -ry; i <= ry; i++) {
    let r = round(rx * Math.sqrt(1 - (i * i) / ry / ry))
    box(x - r, y + i, r * 2 + 1, 1, c)
  }
}
function layer(draw, w = W, h = H) {
  let surface = document.createElement('canvas'),
    old = pen
  surface.width = w
  surface.height = h
  pen = surface.getContext('2d')
  draw()
  pen = old
  return surface
}
function fade(top, bottom, y1 = 0, y2 = H) {
  const g = pen.createLinearGradient(0, y1, 0, y2)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  box(0, y1, W, y2 - y1, g)
}
function pine(x, y, s, c) {
  box(x - 1, y - s, 2, s, c)
  for (let i = 0; i < 5; i++) {
    let w = round(s * (0.06 + i * 0.027))
    for (let j = 0; j < w; j++) box(x - j, y - s + i * s * 0.14 + j * 2, j * 2 + 1, 2 + rnd(3), c)
  }
}
function cloud(x, y, s) {
  const puffs = []
  for (let i = -s; i < s; i += 5) {
    const rise = (1 - abs(i) / s) * s
    const w = round(6 + rise * 0.25 + rnd(7))
    puffs.push([x + i, y - round(0.25 * rise + sin(i * 0.17) * 4) - rnd(4), w, max(3, w - rnd(7))])
  }
  for (let [u, v, a, b] of puffs) disc(u, v + 5, a, b, '#ade6ef')
  for (let [u, v, a, b] of puffs) disc(u, v, a, b, '#fffdea')
  for (let [u, v, a, b] of puffs) disc(u - 2, v + 4, a, max(2, b - 3), '#fff3d4')
  for (let [u, v, a, b] of puffs) disc(u - 3, v + 9, a + 1, max(3, b - 4), '#dcf5f6')
  for (let i = 0; i < 24; i++) {
    let u = x - s + rnd(s * 2)
    box(u, y - rnd(6) + 9, 5 + rnd(29), 1, '#fffde1')
    box(u, y - rnd(4) + 11, rnd(20), 1, '#c2eef7')
  }
}
function ridge(x, y, w, h, colors, trees = true) {
  let y0 = 0
  for (let i = 0; i < w; i += 2) {
    let t = i / w,
      f = abs(2 * t - 1)
    let elevation = (1 - Math.pow(f, 2.7)) * (0.93 + sin(i * 0.24) * 0.04 + sin(i * 0.59) * 0.033)
    let b = y - round(elevation * h) + rnd(3)
    if (i % 12 === 0) y0 = rnd(3)
    box(x + i, b, 2, 300 - b, colors[y0])
    if (rnd(5) === 0) box(x + i, b + rnd(15), 1, h * 0.5, colors[0])
    if (trees && rnd(3) === 0) pine(x + i, b + 5, 6 + rnd(19), colors[2])
  }
}
function tower(x, y, w, h, roof = true) {
  let b = y - h
  box(x, b, w, h, '#749fba')
  box(x, b, round(w * 0.57), h, '#bbd7d3')
  box(x, b, 2, h, '#f5e5bb')
  box(x - 1, b - 2, w + 2, 4, '#83b4bf')
  box(x - 1, b - 2, w * 0.6, 3, '#e6e7c5')
  for (let j = b + 4; j < y - 4; j += 9) {
    box(x + 2, j, 2, 4, '#638dab')
    box(x + w - 3, j, 1, 4, '#567fa4')
    box(x, j + 6, w, 1, '#9bc6cb')
  }
  if (roof) {
    for (let i = 0; i < w + 6; i++) {
      let dx = round((i / (w + 6)) * (w * 0.5 + 2))
      box(x + floor(w / 2) - dx, b - w - 8 + i, dx * 2 + 1, 1, '#4968a0')
      box(x + floor(w / 2) - dx, b - w - 8 + i, dx, 1, '#6e9db2')
    }
    line(x + w / 2, b - w - 10, x + w / 2, b - w - 5, '#47588e')
  } else {
    for (let i = 0; i < w; i += 4) box(x + i, b - 4, 2, 3, '#d5e1c7')
  }
}
function skyLayer() {
  seed = 422
  fade('#2589dd', '#76dcf5', 0, 83)
  fade('#76dcf5', '#fff7c4', 83, 168)
  fade('#fff7c4', '#79cbd2', 168, 270)
  for (let i = 0; i < 75; i++) box(rnd(W), rnd(126), 2 + rnd(35), rnd(2) + 1, '#e0fffa33')
  cloud(103, 70, 51)
  cloud(7, 94, 67)
  cloud(443, 69, 87)
  cloud(253, 89, 39)
  cloud(169, 112, 80)
  cloud(384, 115, 75)
  for (let i = 0; i < 5; i++) {
    const x = [42, 125, 268, 350, 410][i]
    for (let j = 0; j < 200; j++) box(x - j * 0.72, j, [8, 22, 6, 40, 12][i], 1, '#fffde615')
  }
  for (let i = -80; i < W; i += 45)
    ridge(i, 190, 57 + rnd(70), 43 + rnd(38), ['#a4e0e5', '#b4e8eb', '#a7e2eb'], false)
  fade('#ffffdd00', '#fffbce90', 102, 164)
  // The aqueduct and the bell towers on the far cliff.
  for (let x = 331; x < 510; x += 26) {
    box(x, 106, 6, 80, '#7ab6c4')
    box(x, 106, 2, 80, '#acdbd5')
    box(x, 101, 26, 7, '#91c5c7')
    box(x, 101, 26, 2, '#daebc9')
    for (let i = 0; i < 7; i++) {
      box(x + 6, 108 + i, 6 - i, 1, '#78b2c2')
      box(x + 20 + i, 108 + i, 6 - i, 1, '#78b2c2')
    }
    for (let i = 0; i < 26; i += 5) box(x + i, 98, 2, 3, '#9ac6c5')
  }
  tower(310, 96, 11, 27)
  tower(330, 97, 11, 39)
  tower(318, 94, 14, 50)
  tower(304, 102, 28, 15, false)
  tower(302, 95, 9, 19)
  tower(336, 101, 9, 19)
  tower(319, 96, 10, 26)
  tower(346, 101, 7, 14, false)
  ridge(266, 184, 119, 88, ['#74bbc7', '#87cfd0', '#67acbc'])
  ridge(272, 180, 104, 75, ['#75bcca', '#81c3c8', '#579bae'])
  for (let i = 0; i < 50; i++) {
    let x = 276 + rnd(96),
      y = 92 + abs(x - 323) * 0.3 + rnd(6)
    disc(x, y, 3 + rnd(5), 3 + rnd(5), ['#65bac1', '#8ccac0', '#88c6af'][rnd(3)])
  }
  for (let [x, y] of [
    [286, 106],
    [291, 107],
    [295, 106],
    [363, 111],
    [370, 113],
    [374, 112],
  ]) {
    box(x, y, 5, 120, '#b7f2ed')
    box(x, y, 2, 120, '#e5ffef')
  }
  ridge(-40, 218, 169, 125, ['#78c4cd', '#88cdd5', '#6eb5c3'])
  ridge(109, 219, 78, 88, ['#84c9d1', '#98d5d4', '#64b7c4'])
  ridge(182, 200, 90, 60, ['#89cbd6', '#9fd7db', '#75bfcc'])
  ridge(390, 227, 178, 142, ['#649eb2', '#76b6be', '#578fa8'])
  fade('#d8f6db00', '#d8f6dbc9', 109, 190)
  for (let x = -25; x < 530; x += 3) {
    const y = 178 + 15 * sin(x * 0.032 + 1) - 10 * cos(x * 0.062) + rnd(7)
    box(x, y, 3, H - y, '#5cabb1')
    pine(x, y + 3, 5 + rnd(22), '#5cabb1')
  }
  fade('#87ced600', '#97ded9', 160, 239)
  for (let x = 0; x < 490; x += 3) {
    let y = 217 - 21 * cos(x * 0.031) - 12 * sin(x * 0.057) + rnd(8)
    box(x, y, 3, H - y, '#378a9a')
    pine(x, y + 9, 15 + rnd(39), '#388b9a')
  }
  fade('#449db000', '#72bdbd', 200, 270)
  for (let x = -10; x < 500; x += 7) pine(x, 300, 47 + round(17 * sin(x * 0.03)) + rnd(32), '#24677a')
}
const foliage = ['#123850', '#155056', '#196554', '#248348', '#43a440', '#7ccb3d', '#b3e849', '#e1f75b']
function cluster(x, y, w, h, palette = foliage, start = 0) {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < w * 1.6; j++) {
      const u = rnd(w * 2) - w,
        v = round((Math.sqrt(w * w - u * u) / w) * h)
      const top = y - v + rnd(6) + i
      let shade = min(palette.length - 1, start + i)
      box(x + u, top + i - 4, 2 + rnd(6), max(1, v * 1.4 + 5 - i * 4), palette[shade])
      if (i > 1 && rnd(2) === 1)
        box(x + u, top + i - 7, 1 + rnd(4), 2, palette[min(shade + 1, palette.length - 1)])
    }
  }
  // Sunlit tufts of leaves interrupt the larger masses.
  const previous = seed
  for (let i = 0; i < w * h * 0.19; i++) {
    const u = rnd(w * 2) - w
    const v = round((Math.sqrt(w * w - u * u) / w) * h)
    const dy = rnd(max(1, round(v * 1.42)))
    const tone = start + (dy < h * 0.3 ? 4 : dy < h * 0.7 ? 3 : 2) + rnd(2) - 1
    const color = palette[min(tone, palette.length - 1)]
    const xx = x + u,
      yy = y - v + dy + 1
    box(xx, yy, 2 + rnd(3), 2, color)
    box(xx + 2, yy - 1, 3, 2, color)
    if (!rnd(3)) box(xx - 1, yy - 2, 2, 2, palette[min(tone + 1, palette.length - 1)])
  }
  seed = previous
}
function vine(x, y, len) {
  for (let i = 0; i < len; i++) {
    if (!rnd(8)) x += rnd(3) - 1
    box(x, y + i, 1, 1, '#226143')
    if (rnd(4) === 1) {
      let side = rnd(2) ? 1 : -1
      box(x + side, y + i, 2, 3, '#1c7350')
      box(x + side * 2, y + i, 2, 2, '#65b434')
    }
  }
}
function tree(x, y, s) {
  let t = y - s
  for (let i = 0; i < s; i++) {
    let wiggle = round(sin(i * 0.056) * 5)
    let w = round(10 + abs(i / s - 0.55) * 24)
    for (let j = 0; j < w; j++) {
      const k = (j + floor(i * 0.035) + round(2 * sin(i * 0.2 + j * 0.4))) % 15
      box(
        x + wiggle + j - w / 2,
        y - i,
        1,
        1,
        j > w - 4 ? '#874b35' : k < 4 ? '#523648' : k < 10 ? '#342b41' : '#251f38',
      )
    }
  }
  for (let i = 0; i < 9; i++) {
    let dx = rnd(119) - 60,
      dy = rnd(45) - 26
    line(x - 2, t + 59, x + dx, t + dy, '#36273e', 6)
    line(x + 3, t + 59, x + dx + 5, t + dy, '#734039', 2)
    cluster(x + dx, t + dy, 24 + rnd(14), 22, foliage, rnd(3))
  }
  for (let i = 0; i < 8; i++) vine(x + rnd(108) - 54, t + 6, 15 + rnd(43))
}
const platforms = [
  [-46, 191, 212],
  [207, 161, 82],
  [345, 189, 195],
  [583, 161, 87],
  [698, 134, 75],
  [817, 173, 123],
  [978, 148, 156],
]
function grove() {
  seed = 498
  for (let [x, y, w] of [
    [-13, 188, 76],
    [406, 182, 100],
    [493, 182, 39],
    [714, 133, 39],
    [897, 177, 53],
    [1030, 148, 97],
  ]) {
    for (let i = 0; i < 8; i++) pine(x + rnd(w), y, 45 + rnd(63), ['#15586a', '#1a6863', '#247965'][rnd(3)])
    for (let i = 0; i < 13; i++) cluster(x + rnd(w), y - rnd(20), 12 + rnd(20), 14, foliage, rnd(3))
  }
  tree(-9, 190, 156)
  tree(492, 189, 117)
  tree(905, 176, 110)
  cluster(32, 21, 46, 33, foliage, 1)
  cluster(61, 5, 48, 33, foliage, 2)
  for (let i = 0; i < 11; i++) vine(rnd(89), 20, rnd(57))
  for (let i = 0; i < 55; i++) {
    const x = rnd(93),
      y = rnd(43) - 12
    box(x, y, 4, 3, foliage[rnd(6)])
  }
}
function flower(x, y, c) {
  box(x, y - 6, 1, 6, '#4e9429')
  box(x - 1, y - 7, 3, 3, c)
  box(x - 2, y - 6, 5, 1, c)
  box(x, y - 6, 1, 1, '#ffb132')
}
function island(x, y, w) {
  let loose = w < 110,
    bottom = loose ? 43 : 108
  // Basalt columns, tufts and trailing creepers.
  for (let j = 0; j < w; ) {
    let width = min(w - j, 5 + rnd(12))
    let len = round(bottom * (0.67 + 0.33 * sin((PI * j) / w))) + rnd(17)
    if (loose) len -= round(21 * abs((2 * j) / w - 1))
    box(x + j, y + 4, width, len, '#192035')
    for (let k = 0; k < len - 1; ) {
      let h = min(len - 1 - k, 7 + rnd(15))
      let color = ['#323047', '#212139', '#3e374c', '#2c2c44', '#493747'][rnd(5)]
      if (k > 20 && rnd(2)) color = '#24243d'
      box(x + j, y + 4 + k, width - 1, h - 1, color)
      box(x + j, y + 4 + k, width - 2, 2, k < 20 ? '#815045' : '#4a3b50')
      box(x + j, y + 5 + k, 2, h - 3, '#ffffff0c')
      box(x + j + width - 3, y + 6 + k, 2, h - 3, '#160f283e')
      k += h
    }
    j += width
  }
  for (let i = 0; i < w - 2; i += 2) {
    let u = x + i,
      b = y + rnd(4)
    box(u, b, 3, 8 + rnd(8), '#54313b')
    box(u, b, 3, 7 + rnd(4), '#925137')
    box(u, b, 2, rnd(8), '#ce7138')
    if (!rnd(3)) box(u, b + 14 + rnd(8), 2, 2, '#784742')
    if (!rnd(8)) vine(u, b, 17 + rnd(44))
    if (!rnd(4)) cluster(u, b + 6, 6, 6, foliage, 1)
  }
  for (let i = 0; i < w; i += 2) {
    let u = x + i,
      d = round(1.3 * sin(i * 0.28)) + rnd(4)
    box(u, y, 2, d + 7, '#235036')
    box(u, y, 2, d + 5, '#469226')
    box(u, y - 1, 2, d + 3, '#84c52c')
    box(u, y - 2, 2, d + 1, '#bcf343')
    box(u, y - 2, 2, 1, '#eeff77')
    if (!rnd(3)) line(u, y - 2, u + rnd(7) - 3, y - rnd(7) - 2, '#97da32')
    if (!rnd(11)) flower(u, y - rnd(4), ['#fff9c1', '#ff7861', '#ffd037'][rnd(3)])
  }
}
function sign(x, y) {
  box(x - 2, y - 21, 5, 21, '#482834')
  box(x - 1, y - 20, 2, 19, '#ab5f32')
  box(x - 11, y - 23, 23, 13, '#512e2a')
  box(x - 10, y - 22, 21, 10, '#ad592f')
  box(x - 10, y - 22, 21, 2, '#ef9d46')
  box(x - 10, y - 16, 21, 1, '#8e432b')
  line(x - 6, y - 17, x + 6, y - 17, '#fff0a4', 2)
  line(x + 2, y - 20, x + 6, y - 17, '#fff0a4', 2)
  line(x + 2, y - 14, x + 6, y - 17, '#fff0a4', 2)
}
function terrain() {
  seed = 19941
  for (let [x, y, w] of platforms) {
    if (w > 100)
      for (let i = 0; i < 7; i++)
        cluster(x + w - 20 - rnd(w - 70), y - 4, 10 + rnd(15), 7 + rnd(9), foliage, rnd(3) + 1)
    island(x, y, w)
  }
  sign(49, 189)
  sign(492, 188)
  for (let [x, y] of [
    [11, 187],
    [61, 191],
    [135, 189],
    [276, 160],
    [430, 188],
    [446, 189],
    [595, 162],
    [876, 173],
    [1038, 148],
  ]) {
    for (let j = 0; j < 3; j++) flower(x + rnd(13) - 6, y - 2 - rnd(8), j === 2 ? '#ff6f49' : '#fffad0')
  }
  for (let [x, y] of [
    [-10, 236],
    [20, 267],
    [47, 275],
    [431, 274],
    [468, 244],
    [733, 255],
    [932, 258],
  ]) {
    for (let i = 0; i < 9; i++) cluster(x + rnd(61) - 30, y + rnd(30), 19, 16, foliage.slice(0, 4))
  }
}
function pennant(x, y, w, t, c) {
  box(x, y, 1, w * 1.65, '#452c42')
  box(x - 1, y - 2, 3, 3, '#ffde51')
  for (let i = 1; i < w; i++) {
    let dy = sin(i * 0.37 - t * 4) * min(w / 13, 2)
    box(x + i, y + 1 + dy, 1, round(w * 0.6 - i * 0.24), c)
    box(x + i, y + 1 + dy, 1, 1, '#ff9260')
  }
}
function sparkle(x, y, c) {
  box(x - 1, y, 3, 1, c)
  box(x, y - 2, 1, 5, c)
}
const scenery = layer(skyLayer),
  forest = layer(grove, 1200),
  ground = layer(terrain, 1200)
function paintScene(cam, t, stage) {
  pen.drawImage(scenery, 0, 0)
  pennant(325, 17, 13, t, '#ef4c38')
  for (let j = 0; j < 6; j++) {
    let x = round((184 + j * 17 + t * 5) % 550) - 40
    let y = round(47 - 9 * sin(j * 0.87 + t * 0.4)),
      k = round(2 * sin(j + t * 5))
    line(x - 3, y - k, x, y, '#446e95')
    line(x, y, x + 3, y - k, '#446e95')
  }
  for (let i = 0; i < 18; i++)
    box(286 + ((i * 19) % 13), 108 + ((i * 23 + t * 42) % 58), 1, 3 + (i % 5), '#ecffffa0')
  if (stage >= 3) pen.drawImage(forest, -cam, 0)
  else box(0, 0, W, H, '#2a478850')
  if (stage >= 3) pen.drawImage(ground, -cam, 0)
  else
    for (let [x, y, w] of platforms) {
      box(x - cam, y, w, 30, '#26426a')
      box(x - cam, y, w, 3, '#75d2c4')
    }
  if (stage >= 4) {
    pennant(401 - cam, 145, 24, t, '#fa3c39')
    pennant(1086 - cam, 106, 24, t, '#fa3c39')
  }
  for (let j = 0; j < 40; j++) {
    let x = (j * 73 + sin(j + t) * 5 - cam * 0.33 + 480) % W,
      y = 104 + ((j * 41) % 155) + sin(t + j) * 7
    box(x, y, 1 + (j % 2), 1 + (j % 2), '#faff9bcc')
    if (sin(j * 3 + t * 3) > 0.94) sparkle(x, y, '#fffebe')
  }
}
