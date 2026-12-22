import { useEffect, useRef, useState } from 'react'
import { PHOTO_TYPES, type Project } from './db'
import { Icon } from './Icon'
import { archiveName, exportPhotos, prepareArchive, type Archive } from './photoArchive'
import { PhotoThumb } from './PhotoThumb'
import './archive.css'

export function ArchiveButton({ project }: { project: Project }) {
  const [open, setOpen] = useState(false)
  return <>
    <button className="item" onClick={() => setOpen(true)}>
      <Icon name="archive" />
      <div className="grow">
        <b>Выгрузить фото в ZIP</b>
        <small>По листам и типам, с планом каждой точки</small>
      </div>
      <Icon name="right" />
    </button>
    {open && <ArchiveDialog project={project} close={() => setOpen(false)} />}
  </>
}

function ArchiveDialog({ project, close }: { project: Project; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [archive, setArchive] = useState<Archive>()
  const [review, setReview] = useState(false)
  const [turns, setTurns] = useState<Record<string, number>>({})
  const [done, setDone] = useState<number | null>(null)
  const [result, setResult] = useState<Awaited<ReturnType<typeof exportPhotos>>>()
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const rotated = Object.values(turns).filter(Boolean).length

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    let active = true
    prepareArchive(project.id).then(data => {
      if (active) setArchive(data)
    }).catch(() => { if (active) setError('Не удалось прочитать данные объекта.') })
    return () => {
      active = false
      controller.current?.abort()
      modal.close()
    }
  }, [project.id])

  async function build() {
    if (!archive || controller.current) return
    const task = new AbortController()
    controller.current = task
    setError('')
    setDone(0)
    let wake: WakeLockSentinel | undefined
    try {
      wake = await navigator.wakeLock?.request('screen').catch(() => undefined)
      const zip = await exportPhotos(archive, turns, task.signal, setDone)
      setResult(zip)
    } catch (e) {
      if (!task.signal.aborted) setError(e instanceof Error ? e.message : 'Не удалось создать архив.')
    } finally {
      void wake?.release()
      controller.current = null
      setDone(null)
    }
  }

  function download() {
    if (!result) return
    const url = URL.createObjectURL(result.blob)
    const a = document.createElement('a')
    a.download = archiveName(project.name)
    a.href = url
    a.click()
    // Дать браузеру подхватить большой файл даже при закрытии диалога.
    setTimeout(() => URL.revokeObjectURL(url), 120_000)
    setSent(true)
  }

  function turn(id: string, delta: number) {
    setTurns(prev => ({ ...prev, [id]: ((prev[id] || 0) + delta + 4) % 4 }))
  }

  return (
    <dialog className="archive-dialog" ref={dialog} aria-labelledby="archive-title"
      onCancel={e => { e.preventDefault(); if (review) setReview(false); else close() }}>
      <div className="archive-body">
        <h2 id="archive-title">{review ? 'Поворот фото' : result ? 'Архив готов' : 'Фото объекта в ZIP'}</h2>
        {!archive && !error && <p>Проверяем фото…</p>}
        {archive && !review && <>
          <strong>{archive.count} из {archive.total} фото</strong>
          {archive.count < archive.total && <p className="archive-warning">
            Пропущено фото — {archive.total - archive.count}. На этом устройстве нет оригиналов или привязки к точке.
          </p>}
          {done !== null ? <div role="status">
            <progress value={done} max={archive.count} />
            <p>Собираем архив · {done} из {archive.count}. Оставьте приложение открытым.</p>
          </div> : result ? <>
            <p>{archiveName(project.name)} · {(result.blob.size / 1e6).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ</p>
            {result.missingPlans.length > 0 && <p className="archive-warning">Фото без плана для листов «{result.missingPlans.join('», «')}». Изображения листов недоступны.</p>}
            <p>{sent ? 'Проверьте загрузки браузера. Дождитесь окончания скачивания.' : 'После распаковки отсортируйте файлы по имени. План с красной точкой открывает серию снимков.'}</p>
          </> : archive.count > 0 && <>
            <p>У каждого листа своя папка. Внутри фото разделены по типам. Перед каждой серией — план с выделенной точкой.</p>
            <button className="secondary-btn" onClick={() => setReview(true)}>
              {rotated ? `Повернуто фото · ${rotated}` : 'Проверить и повернуть фото'}
            </button>
            <small>Поворот действует только в архиве. Оригиналы останутся на телефоне.</small>
          </>}
        </>}
        {error && !review && <p className="archive-warning" role="alert">{error}</p>}
        {review && <p>Стрелки поворачивают JPEG на 90°. Проверьте снимки, которые лежат на боку.</p>}
      </div>
      {review && archive && <div className="archive-review">
        {archive.pages.map(page => page.series.map(series =>
          <section key={series.point.id + series.type}>
            <b>{page.name} · Точка {series.number} · {PHOTO_TYPES[series.type]}</b>
            <div className="archive-grid">
              {series.photos.map(photo => {
                const rotation = turns[photo.id] || 0
                return <div key={photo.id} className={rotation ? 'turned' : ''}>
                  <div style={{ transform: `rotate(${rotation * 90}deg)` }}>
                    <PhotoThumb fileName={photo.fileName} size="100%" fit="contain" />
                  </div>
                  {/\.jpe?g$/i.test(photo.fileName) && <div className="archive-arrows">
                    <button aria-label={'Влево ' + photo.fileName} onClick={() => turn(photo.id, -1)}>↶</button>
                    <button aria-label={'Вправо ' + photo.fileName} onClick={() => turn(photo.id, 1)}>↷</button>
                  </div>}
                </div>
              })}
            </div>
          </section>,
        ))}
      </div>}
      <div className="archive-actions">
        {review ? <button className="primary-btn" onClick={() => setReview(false)}>Готово · повернуто {rotated}</button> : <>
          {result ? <button className="primary-btn" onClick={download}>{sent ? 'Скачать ещё раз' : 'Скачать ZIP'}</button>
            : archive && archive.count > 0 && done === null && <button className="primary-btn" onClick={build}>Создать ZIP</button>}
          <button className="secondary-btn" onClick={close}>{done !== null ? 'Отменить сборку' : 'Закрыть'}</button>
        </>}
      </div>
    </dialog>
  )
}
