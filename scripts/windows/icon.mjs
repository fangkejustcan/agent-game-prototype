// 32-bit DIB icon for the Windows shell and notification area.
export function icon() {
  const pixels = [
    '..................',
    '...##........##...',
    '...##........##...',
    '.....##....##.....',
    '.....########.....',
    '...############...',
    '...############...',
    '.####..####..####.',
    '.####..####..####.',
    '.####..####..####.',
    '.##.##########.##.',
    '.##.###....###.##.',
    '.##.###....###.##.',
    '...###......###...',
    '...###......###...',
    '..................',
  ]
  const n = 72
  const data = Buffer.alloc(22 + 40 + n * n * 4 + n * 12)
  data.writeUInt16LE(1, 2)
  data.writeUInt16LE(1, 4)
  data[6] = data[7] = n
  data.writeUInt16LE(1, 10)
  data.writeUInt16LE(32, 12)
  data.writeUInt32LE(data.length - 22, 14)
  data.writeUInt32LE(22, 18)
  data.writeUInt32LE(40, 22)
  data.writeUInt32LE(n, 26)
  data.writeUInt32LE(2 * n, 30)
  data.writeUInt16LE(1, 34)
  data.writeUInt16LE(32, 36)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = Math.max(0, Math.abs(x - 35.5) - 23)
      const dy = Math.max(0, Math.abs(y - 35.5) - 23)
      const alien = pixels[Math.floor((y - 4) / 4)]?.[Math.floor(x / 4)] === '#'
      if (dx * dx + dy * dy <= 156)
        data.writeUInt32LE(alien ? 0xffbcfa58 : 0xff101113, 62 + ((n - 1 - y) * n + x) * 4)
    }
  return data
}
