import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { PHOTO_TYPES, type PhotoType } from './db'
import { Icon } from './Icon'
import { typeColor } from './typeColor'
import { useObjectUrl } from './useObjectUrl'
import { orientShot, useCameraOrientation } from './cameraOrientation'

// Встроенная камера (Р-20, Р-61). Кадр из видео нужен только без поддержки фотосъёмки.

// ImageCapture есть в Chrome, но его нет в стандартных типах TypeScript
interface ImageCaptureApi {
  getPhotoCapabilities(): Promise<{ imageWidth: { max: number }; imageHeight: { max: number } }>
  takePhoto(settings?: { imageWidth?: number; imageHeight?: number }): Promise<Blob>
}
declare const ImageCapture: { new (track: MediaStreamTrack): ImageCaptureApi } | undefined

type CameraCaps = MediaTrackCapabilities & {
  zoom?: { min: number; max: number; step?: number }
  focusMode?: string[]
  exposureMode?: string[]
  whiteBalanceMode?: string[]
}

interface StillCamera {
  api: ImageCaptureApi
  size?: { imageWidth: number; imageHeight: number }
}

async function prepareCamera(track: MediaStreamTrack): Promise<StillCamera | null> {
  if (typeof ImageCapture === 'undefined') return null
  let api: ImageCaptureApi
  try {
    api = new ImageCapture(track)
    if (typeof api.takePhoto !== 'function') return null
  } catch {
    return null
  }
  // Некоторые камеры снимают фото, но не сообщают доступные размеры.
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const caps = await Promise.race([
      api.getPhotoCapabilities(),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 2500) }),
    ])
    if (!caps) return { api }
    const imageWidth = caps.imageWidth.max
    const imageHeight = caps.imageHeight.max
    if (imageWidth > 0 && imageHeight > 0) return { api, size: { imageWidth, imageHeight } }
  } catch {
    // Используем штатный размер фото.
  } finally {
    clearTimeout(timeout)
  }
  return { api }
}

async function takeStill(camera: StillCamera, onSizeRejected: () => void) {
  if (camera.size) {
    try {
      return await camera.api.takePhoto(camera.size)
    } catch (e) {
      // Максимумы по двум осям иногда не образуют допустимую пару.
      if (!(e instanceof Error) || !['NotSupportedError', 'OverconstrainedError', 'TypeError', 'UnknownError'].includes(e.name)) throw e
      onSizeRejected()
    }
  }
  return camera.api.takePhoto()
}

export function CameraView({
  title,
  photoType,
  onPhotoTypeChange,
  onShot,
  onSystemCamera,
  onClose,
}: {
  /** Куда снимаем, например «Точка 3». */
  title: string
  photoType: PhotoType
  onPhotoTypeChange: (type: PhotoType) => void
  /** Вызывается, когда фото готово. Сохранение идёт в фоне, можно снимать дальше. */
  onShot: (photo: Blob, type: PhotoType) => void
  /** Перейти на обычную (системную) камеру: она лучше обрабатывает снимок (Р-20). */
  onSystemCamera: () => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const readTurn = useCameraOrientation()
  const trackRef = useRef<MediaStreamTrack | null>(null)
  // undefined — подготовка, null — доступен только видеопоток.
  const [camera, setCamera] = useState<StillCamera | null>()
  const [resolution, setResolution] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [flash, setFlash] = useState(false)
  const [shots, setShots] = useState(0)
  // последний снимок — маленькое превью слева от кнопки съёмки
  const [last, setLast] = useState<Blob | undefined>()
  const lastUrl = useObjectUrl(last)
  const [zoom, setZoom] = useState<{ min: number; max: number; step: number; value: number } | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } },
          audio: false,
        })
      } catch (e) {
        if (!cancelled) setError('Камера не открылась: ' + (e instanceof Error ? e.message : String(e)))
        return
      }
      if (cancelled) return stream.getTracks().forEach(t => t.stop())
      const track = stream.getVideoTracks()[0]
      trackRef.current = track
      const video = videoRef.current!
      video.srcObject = stream
      try {
        await video.play()
      } catch {
        if (!cancelled) setError('Не удалось запустить камеру. Откройте её заново.')
        return
      }
      if (cancelled) return
      const caps = (track.getCapabilities?.() ?? {}) as CameraCaps
      const auto: Record<string, string> = {}
      for (const key of ['focusMode', 'exposureMode', 'whiteBalanceMode'] as const) {
        if (caps[key]?.includes('continuous')) auto[key] = 'continuous'
      }
      if (Object.keys(auto).length) await track.applyConstraints({ advanced: [auto] }).catch(() => {})
      if (cancelled) return
      const still = await prepareCamera(track)
      if (cancelled) return
      setCamera(still)
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        setZoom({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step ?? 0.1, value: caps.zoom.min })
      }
    })()
    return () => {
      cancelled = true
      stream?.getTracks().forEach(t => t.stop())
      trackRef.current = null
    }
  }, [])

  async function shoot() {
    if (capturing || !trackRef.current || camera === undefined) return
    const turn = readTurn()
    setError(null)
    setCapturing(true)
    try {
      let blob: Blob
      if (camera) {
        blob = await takeStill(camera, () => setCamera({ api: camera.api }))
      } else {
        const video = videoRef.current!
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        canvas.getContext('2d')!.drawImage(video, 0, 0)
        blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(b => (b ? resolve(b) : reject(new Error('пустой кадр'))), 'image/jpeg', 0.95),
        )
      }
      // сигнал «готово» — только когда фото действительно снято
      setFlash(true)
      setTimeout(() => setFlash(false), 150)
      navigator.vibrate?.(40)
      try {
        blob = await orientShot(blob, turn)
      } catch {
        setError('Не удалось повернуть фото. Сохраняем исходный снимок.')
      }
      setShots(n => n + 1)
      setResolution('')
      setLast(blob)
      onShot(blob, photoType)
    } catch (e) {
      setError('Снимок не удался: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setCapturing(false)
    }
  }

  async function focusAt(e: MouseEvent<HTMLVideoElement>) {
    const video = e.currentTarget
    if (!video.videoWidth || !video.videoHeight) return
    // object-fit: contain оставляет поля. Координаты фокуса относятся только к изображению.
    const r = video.getBoundingClientRect()
    const scale = Math.min(r.width / video.videoWidth, r.height / video.videoHeight)
    const x = (e.clientX - r.left - r.width / 2) / (video.videoWidth * scale) + 0.5
    const y = (e.clientY - r.top - r.height / 2) / (video.videoHeight * scale) + 0.5
    if (x < 0 || y < 0 || x > 1 || y > 1) return
    const point = { x, y }
    // не все телефоны умеют фокус по нажатию — тогда просто ничего не делаем
    await trackRef.current
      ?.applyConstraints({ advanced: [{ pointsOfInterest: [point], focusMode: 'single-shot' } as MediaTrackConstraintSet] })
      .catch(() => {})
  }

  function changeZoom(value: number) {
    setZoom(z => (z ? { ...z, value } : z))
    trackRef.current?.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }).catch(() => {})
  }

  return (
    <div className="dark-screen" style={{ zIndex: 10, background: '#000' }}>
      <video
        ref={videoRef}
        playsInline
        muted
        onClick={focusAt}
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
      />
      <div style={{ position: 'absolute', inset: 0, background: '#fff', opacity: flash ? 0.6 : 0, pointerEvents: 'none', transition: 'opacity .15s' }} />

      <div className="dark-top">
        <button className="icon-btn" aria-label="Закрыть камеру" onClick={onClose}>
          <Icon name="close" />
        </button>
        <b style={{ flex: 1, fontWeight: 500 }}>{title}</b>
        <div style={{ fontSize: 13, textAlign: 'right', paddingRight: 8, textShadow: '0 1px 3px #000' }}>
          <div>Снято: {shots}</div>
          {camera === undefined ? !error && 'Настройка камеры…' : (
            <div>{camera ? 'Фото' : 'Кадр из видео'}{resolution && ' · ' + resolution}</div>
          )}
        </div>
      </div>

      {capturing && (
        <div style={{ position: 'absolute', top: '45%', left: 0, right: 0, textAlign: 'center', fontSize: 22, fontWeight: 600, textShadow: '0 1px 4px #000' }}>
          Держите…
        </div>
      )}
      {error && (
        <div style={{ position: 'absolute', zIndex: 2, top: 64, left: 12, right: 12, background: 'var(--danger)', padding: 12, borderRadius: 12, fontSize: 14 }}>
          {error}
        </div>
      )}

      <div className="dark-bottom">
        {zoom && (
          <input
            type="range"
            min={zoom.min}
            max={zoom.max}
            step={zoom.step}
            value={zoom.value}
            onChange={e => changeZoom(Number(e.target.value))}
            style={{ width: '100%', marginBottom: 12 }}
          />
        )}
        <div className="chips">
          {(Object.entries(PHOTO_TYPES) as [PhotoType, string][]).map(([type, label]) => (
            <button key={type} className={'chip on-dark' + (type === photoType ? ' on' : '')} onClick={() => onPhotoTypeChange(type)}>
              <i className="type-dot" style={{ background: typeColor(type) }} />
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 20 }}>
          <div style={{ width: 60, height: 56, borderRadius: 12, overflow: 'hidden', border: lastUrl ? '2px solid #fff' : 0 }}>
            {lastUrl && <img key={lastUrl} src={lastUrl} alt="Последний снимок"
              onLoad={({ currentTarget: img }) => setResolution(`${img.naturalWidth}×${img.naturalHeight}`)}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
          </div>
          <button className="shutter" aria-label="Снять" onClick={shoot} disabled={capturing || camera === undefined}>
            <span />
          </button>
          <button className="cam-alt" aria-label="Обычная камера, лучше качество" onClick={onSystemCamera}>
            <Icon name="cameraAlt" size={18} />
            Обычная
          </button>
        </div>
      </div>
    </div>
  )
}
