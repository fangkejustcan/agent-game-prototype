// height is measured in 20px tiles. Airtime is the interval between equal elevations.
function jumpPhysics({ height, airtime }) {
  const apex = height * 20
  return { launch: (4 * apex) / airtime, gravity: (8 * apex) / airtime ** 2 }
}

const cat = [
  '  ##       ##   ',
  '  #w##   ##w#   ',
  '  #www###www#   ',
  '  #wwwwwwwwww#  ',
  ' #swwwwwwwwwww# ',
  ' #swwww######## ',
  ' #swww#mmmmmmb# ',
  ' #swww#myymmyy# ',
  ' #ssww#myymmyy# ',
  '  #ssww#bbbbm#  ',
  '   #drrrrrrr#   ',
  '   #mbbbgmb#    ',
  '  #sw#bbbbb#w#  ',
  '  #ss#mbgmb#s#  ',
  '   ##mmmmmmm#   ',
  '    #bb###bb#   ',
  '    #### ####   ',
]
function drawHero(x, y, direction, t, moving, airborne, prefs) {
  const ink = '#152038',
    palette = {
      '#': ink,
      w: '#fffdf3',
      s: '#b5c7d3',
      m: '#10182f',
      b: '#27405b',
      y: '#ffec76',
      d: '#ae2332',
      r: prefs.scarf,
      g: '#ffbf32',
    }
  pen.save()
  pen.translate(round(x), round(y))
  pen.scale(direction * prefs.size, prefs.size)
  let bounce = airborne ? 1 : moving ? round(1 + sin(t * 24)) : round(sin(t * 4))
  for (let i = 0; i < 22; i++) {
    let offset = (sin(i * 0.34 - t * 7) * i) / 10 + (airborne ? i * 0.24 : -i * 0.16)
    box(-7 - i, -15 + offset - bounce, 1, i < 18 ? 6 : 3, ink)
    box(-7 - i, -14 + offset - bounce, 1, i < 18 ? 4 : 2, prefs.scarf)
    if (i < 14) box(-7 - i, -14 + offset - bounce, 1, 1, '#fff4a380')
  }
  cat.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = palette[row[i]]
      if (color) {
        let leg = j > 14 && (airborne ? i > 8 : moving && i < 8 === sin(t * 20) > 0)
        box(i * 2 - 16, j * 2 - 34 - (j < 13 ? bounce : leg ? 3 : 0), 2, j === 12 ? 3 : 2, color)
      }
    }
  })
  pen.restore()
}
