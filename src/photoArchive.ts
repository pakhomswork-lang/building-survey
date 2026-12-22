import { db, type Photo, type PhotoType, type Point } from './db'
import { TYPE_KEYS } from './format'
import { rotateJpeg } from './jpegRotation'
import { makeZip, type ZipEntry } from './zip'

const folders: Record<PhotoType, string> = {
  general: 'Общие виды', defect: 'Дефекты', measure: 'Замеры', node: 'Узлы', opening: 'Вскрытия и шурфы',
}

function safe(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim().slice(0, 80).replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? '_' + clean : clean
}

export function archiveName(project: string) {
  return (safe(project) || 'Фото объекта') + '.zip'
}

interface Series {
  point: Point
  number: number
  type: PhotoType
  photos: Photo[]
}

export async function prepareArchive(projectId: string) {
  const [sheets, points, photos, keys] = await db.transaction(
    'r', [db.sheets, db.points, db.photos, db.photoFiles], () => Promise.all([
      db.sheets.where('projectId').equals(projectId).sortBy('order'),
      db.points.where('projectId').equals(projectId).sortBy('createdAt'),
      db.photos.where('projectId').equals(projectId).sortBy('takenAt'),
      db.photoFiles.toCollection().primaryKeys(),
    ]),
  )
  const files = new Set(keys)
  const byPoint = new Map<string, Photo[]>()
  const live = photos.filter(p => !p.deleted)
  for (const p of live) {
    if (!files.has(p.fileName)) continue
    const list = byPoint.get(p.pointId) ?? []
    list.push(p)
    byPoint.set(p.pointId, list)
  }
  let count = 0
  const names = new Set<string>()
  const pages = sheets.filter(s => !s.deleted).map(sheet => {
    const base = safe(sheet.name) || 'Лист'
    let name = base
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${base} (${i})`
    names.add(name.toLowerCase())
    const series: Series[] = []
    points.filter(p => !p.deleted && p.sheetId === sheet.id).forEach((point, index) => {
      const group = byPoint.get(point.id) ?? []
      for (const type of TYPE_KEYS) {
        const batch = group.filter(p => p.type === type && p.sheetId === sheet.id)
        if (!batch.length) continue
        count += batch.length
        series.push({ point, number: index + 1, type, photos: batch })
      }
    })
    return { id: sheet.id, name, series }
  }).filter(s => s.series.length)
  return { pages, count, total: live.length }
}

export type Archive = Awaited<ReturnType<typeof prepareArchive>>

// Один декодированный лист на все его точки. Поля оставляют место метке даже в углу.
async function plan(bitmap: ImageBitmap, name: string, { point, number }: Series) {
  const scale = 2400 / Math.max(bitmap.width, bitmap.height)
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1000, w + 160)
  canvas.height = h + 280
  const left = (canvas.width - w) / 2
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, left, 200, w, h)
  ctx.fillStyle = '#192435'
  ctx.fillRect(0, 0, canvas.width, 120)
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 52px sans-serif'
  ctx.fillText('Точка ' + number, 54, 62, 340)
  ctx.font = '42px sans-serif'
  ctx.fillText(name, 430, 62, canvas.width - 480)

  // Центр кольца — точное место съёмки. Номер выносим в сторону от точки.
  const x = left + w * point.x / 100
  const y = 200 + h * point.y / 100
  const dx = point.x > 50 ? -102 : 102
  const dy = point.y > 50 ? -82 : 82
  const red = '#d31a23'
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.arc(0, 0, 38, 0, Math.PI * 2)
  ctx.moveTo(dx * .29, dy * .29)
  ctx.lineTo(dx, dy)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 19
  ctx.stroke()
  ctx.strokeStyle = red
  ctx.lineWidth = 10
  ctx.stroke()
  for (const [cx, cy, r] of [[0, 0, 10], [dx, dy, 48]]) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = red
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 5
    ctx.stroke()
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 52px sans-serif'
  ctx.fillText(String(number), dx, dy + 3, 80)
  try {
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('Не удалось создать план')), 'image/jpeg', 0.9),
    )
  } finally {
    canvas.width = canvas.height = 0
  }
}

const pad = (n: number) => String(n).padStart(4, '0')

export async function exportPhotos(
  archive: Archive, turns: Record<string, number>, signal: AbortSignal, progress: (done: number) => void,
) {
  let done = 0
  const missingPlans: string[] = []
  async function* entries(): AsyncGenerator<ZipEntry> {
    for (const page of archive.pages) {
      signal.throwIfAborted()
      const image = await db.sheetImages.get(page.id)
      const bitmap = image && await createImageBitmap(image.blob).catch(() => null)
      if (!bitmap) missingPlans.push(page.name)
      try {
        let lastPoint = ''
        let cover: Blob | undefined
        for (const series of page.series) {
          signal.throwIfAborted()
          const prefix = `${page.name}/${folders[series.type]}/Т${pad(series.number)}_`
          if (bitmap) {
            if (lastPoint !== series.point.id || !cover) cover = await plan(bitmap, page.name, series)
            lastPoint = series.point.id
            yield { name: prefix + '0000_План.jpg', data: cover }
          }
          for (const [index, photo] of series.photos.entries()) {
            signal.throwIfAborted()
            const file = await db.photoFiles.get(photo.fileName)
            if (!file?.blob.size) throw new Error('Недоступно фото ' + photo.fileName + '. Откройте выгрузку заново.')
            const name = prefix + pad(index + 1) + '_' + safe(photo.fileName)
            const rotation = turns[photo.id] || 0
            try {
              const data = rotation ? await rotateJpeg(file.blob, rotation) : file.blob
              yield { name, data }
            } catch (error) {
              throw new Error(photo.fileName + ' · ' + (error instanceof Error ? error.message : 'Ошибка чтения'))
            }
            progress(++done)
          }
        }
      } finally {
        bitmap?.close()
      }
    }
  }
  const blob = await makeZip(entries())
  signal.throwIfAborted()
  return { blob, missingPlans }
}
