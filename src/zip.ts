// Простой ZIP-архив без сжатия (фото JPEG всё равно не сжимаются).
// Файлы не копируются в память целиком: для контрольной суммы читаем их по одному,
// а в архив кладём ссылку на исходный файл. Так телефон не упрётся в память на сотнях фото.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

async function crc32(blob: Blob): Promise<number> {
  let c = 0xffffffff
  for await (const data of blob.stream()) {
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  /** Путь внутри архива, например photos/MAX_..jpg */
  name: string
  data: Blob
}

/** Время изменения в формате ZIP (MS-DOS). */
function dosDateTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { time, date }
}

// Даже у большого архива отдельные снимки всегда меньше 4 ГиБ.
// ZIP64 нужен только для смещений и количества файлов.
const MAX32 = 0xffffffff

export async function makeZip(entries: AsyncIterable<ZipEntry>): Promise<Blob> {
  const parts: BlobPart[] = []
  const central: ArrayBufferView<ArrayBuffer>[] = []
  const { time, date } = dosDateTime(new Date())
  let offset = 0
  let count = 0

  for await (const { name, data } of entries) {
    if (data.size >= MAX32) throw new Error('Слишком большой файл: ' + name)
    count++
    const nameBytes = new TextEncoder().encode(name)
    const crc = await crc32(data)
    const size = data.size

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // имена в UTF-8
    local.setUint16(10, time, true)
    local.setUint16(12, date, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, size, true)
    local.setUint32(22, size, true)
    local.setUint16(26, nameBytes.length, true)
    parts.push(local, nameBytes, data)

    const wide = offset >= MAX32
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true)
    cen.setUint16(4, 20, true)
    cen.setUint16(6, wide ? 45 : 20, true)
    cen.setUint16(8, 0x0800, true)
    cen.setUint16(12, time, true)
    cen.setUint16(14, date, true)
    cen.setUint32(16, crc, true)
    cen.setUint32(20, size, true)
    cen.setUint32(24, size, true)
    cen.setUint16(28, nameBytes.length, true)
    cen.setUint32(42, Math.min(offset, MAX32), true)
    central.push(cen, nameBytes)
    if (wide) {
      cen.setUint16(30, 12, true)
      const extra = new DataView(new ArrayBuffer(12))
      extra.setUint16(0, 1, true)
      extra.setUint16(2, 8, true)
      extra.setBigUint64(4, BigInt(offset), true)
      central.push(extra)
    }

    offset += 30 + nameBytes.length + size
  }

  const centralSize = central.reduce((s, p) => s + p.byteLength, 0)
  if (offset >= MAX32 || count >= 0xffff || centralSize >= MAX32) {
    const end64 = new DataView(new ArrayBuffer(56))
    end64.setUint32(0, 0x06064b50, true)
    end64.setBigUint64(4, 44n, true)
    end64.setUint16(12, 45, true)
    end64.setUint16(14, 45, true)
    end64.setBigUint64(24, BigInt(count), true)
    end64.setBigUint64(32, BigInt(count), true)
    end64.setBigUint64(40, BigInt(centralSize), true)
    end64.setBigUint64(48, BigInt(offset), true)
    const locator = new DataView(new ArrayBuffer(20))
    locator.setUint32(0, 0x07064b50, true)
    locator.setBigUint64(8, BigInt(offset + centralSize), true)
    locator.setUint32(16, 1, true)
    central.push(end64, locator)
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, Math.min(count, 0xffff), true)
  end.setUint16(10, Math.min(count, 0xffff), true)
  end.setUint32(12, Math.min(centralSize, MAX32), true)
  end.setUint32(16, Math.min(offset, MAX32), true)
  return new Blob([...parts, ...central, end], { type: 'application/zip' })
}
