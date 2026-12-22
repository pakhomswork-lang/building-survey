// Поворот только экспортной копии JPEG. Сжатые пиксели камеры не меняем.
// Для отражённых снимков также сохраняем отражение.
const clockwise = [6, 6, 7, 8, 5, 2, 3, 4, 1]

export async function rotateJpeg(blob: Blob, turns: number): Promise<Blob> {
  if (!turns) return blob
  const head = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer())
  const invalid = new Error('Не удалось повернуть JPEG. Сбросьте поворот этого кадра.')
  if (head.byteLength < 4 || head.getUint16(0) !== 0xffd8) throw invalid
  function rotate(value: number) {
    for (let i = 0; i < turns; i++) value = clockwise[value] ?? 6
    return value
  }

  for (let pos = 2; pos + 4 <= head.byteLength;) {
    const marker = head.getUint16(pos)
    if (marker === 0xffda || marker === 0xffd9) break
    const length = head.getUint16(pos + 2)
    if (length < 2 || marker < 0xff00) throw invalid
    const end = pos + 2 + length
    if (end > head.byteLength) throw invalid
    if (marker === 0xffe1 && length >= 16 && head.getUint32(pos + 4) === 0x45786966) {
      const tiff = pos + 10
      const le = head.getUint16(tiff) === 0x4949
      const dir = tiff + head.getUint32(tiff + 4, le)
      if (dir < tiff + 8 || dir + 2 > end) throw invalid
      const count = head.getUint16(dir, le)
      for (let i = 0; i < count; i++) {
        const tag = dir + 2 + i * 12
        if (tag + 12 > end) throw invalid
        if (head.getUint16(tag, le) !== 0x0112) continue
        // Часть камер пишет нестандартный LONG со значением 0 вместо SHORT.
        const type = head.getUint16(tag + 2, le)
        if ((type !== 3 && type !== 4) || head.getUint32(tag + 4, le) !== 1) throw invalid
        const value = type === 4 ? head.getUint32(tag + 8, le) : head.getUint16(tag + 8, le)
        head.setUint16(tag + 2, 3, le)
        head.setUint16(tag + 8, rotate(value), le)
        head.setUint16(tag + 10, 0, le)
        return new Blob([new Uint8Array(head.buffer, 0, tag + 12), blob.slice(tag + 12)], { type: 'image/jpeg' })
      }
      // Не добавляем второй EXIF поверх уже существующего.
      throw invalid
    }
    pos = end
  }

  // Кадр из видео без EXIF. Добавляем только Orientation (IFD0, SHORT).
  const exif = new Uint8Array([
    0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0,
    73, 73, 42, 0, 8, 0, 0, 0, 1, 0,
    0x12, 1, 3, 0, 1, 0, 0, 0, rotate(1), 0, 0, 0, 0, 0, 0, 0,
  ])
  return new Blob([blob.slice(0, 2), exif, blob.slice(2)], { type: 'image/jpeg' })
}
