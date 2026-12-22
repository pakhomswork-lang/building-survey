import { useCallback, useEffect, useRef, useState } from 'react'
import { getFolder, hasFolderPermission } from './photoFolder'

const PAUSE_MS = 60_000

interface Session {
  pointId: string
  source: Promise<MediaStream>
}

// Один сеанс на лист. Запрашиваем камеру только по нажатию пользователя.
export function useSheetCamera(pointId?: string) {
  const [active, setActive] = useState<Session | null>(null)
  const [paused, setPaused] = useState(false)
  const current = useRef<Promise<MediaStream> | null>(null)
  const video = useRef<MediaStreamTrack | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const folderChecked = useRef(false)

  const stop = useCallback(() => {
    clearTimeout(timer.current)
    current.current = null
    video.current?.stop()
    video.current = null
    setActive(null)
    setPaused(false)
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [stop])

  // Между точками переносим только поставленную на паузу камеру.
  // Если текущая точка исчезла при синхронизации, закрываем и ожидающий запрос.
  useEffect(() => () => {
    if (video.current?.enabled !== false) stop()
  }, [pointId, stop])

  function open() {
    if (!pointId || active) return
    clearTimeout(timer.current)
    setPaused(false)
    if (video.current?.readyState === 'live' && current.current) {
      video.current.enabled = true
      setActive({ pointId, source: current.current })
      return
    }

    const source = navigator.mediaDevices?.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } },
      audio: false,
    }) ?? Promise.reject(new Error('Камера недоступна в этом браузере'))
    current.current = source
    setActive({ pointId, source })
    source.then(stream => {
      // Пользователь мог уйти с листа, пока отвечал на запрос Chrome.
      if (current.current !== source) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const track = stream.getVideoTracks()[0]
      video.current = track
      track.addEventListener('ended', () => {
        if (current.current === source) stop()
      }, { once: true })
    }, () => {
      // Сообщение об ошибке показывает CameraView.
      if (current.current === source) current.current = null
    })

    if (!folderChecked.current) {
      folderChecked.current = true
      getFolder().then(folder => folder && current.current === source && hasFolderPermission(folder, true)).catch(() => {})
    }
  }

  function pause() {
    if (video.current?.readyState !== 'live') return stop()
    video.current.enabled = false
    setActive(null)
    setPaused(true)
    timer.current = setTimeout(stop, PAUSE_MS)
  }

  return { open, pause, stop, paused, source: active?.pointId === pointId ? active?.source : undefined }
}

export type SheetCamera = ReturnType<typeof useSheetCamera>
