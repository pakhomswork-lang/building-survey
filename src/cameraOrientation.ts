import { useEffect, useRef } from 'react'
import { rotateJpeg } from './jpegRotation'

// Сколько четверть-оборотов по часовой стрелке нужно портретному кадру.
type Turn = 0 | 1 | 3

function screenTurn(): Turn {
  const orientation = screen.orientation
  if (!orientation?.type.startsWith('landscape')) return 0
  return orientation.angle === 270 ? 1 : 3
}

export function useCameraOrientation() {
  const turn = useRef<Turn | null>(null)
  useEffect(() => {
    function update(event: DeviceOrientationEvent) {
      if (event.beta === null || event.gamma === null) return
      // Проекция вертикали на оси телефона (матрица ZXY стандарта Device Orientation).
      // Она доступна и при отключённом автоповороте экрана.
      const beta = event.beta * Math.PI / 180
      const gamma = event.gamma * Math.PI / 180
      const x = -Math.cos(beta) * Math.sin(gamma)
      const y = Math.sin(beta)
      // При съёмке пола/потолка и вблизи диагонали сохраняем последнее устойчивое положение.
      if (Math.hypot(x, y) < 0.35 || Math.abs(Math.abs(x) - Math.abs(y)) < 0.12) return
      if (Math.abs(y) > Math.abs(x)) turn.current = 0
      else turn.current = x > 0 ? 3 : 1
    }
    window.addEventListener('deviceorientation', update)
    return () => window.removeEventListener('deviceorientation', update)
  }, [])
  return () => turn.current ?? screenTurn()
}

export async function orientShot(blob: Blob, turn: Turn) {
  if (!turn) return blob
  // Браузер учитывает уже записанный EXIF. Не поворачиваем горизонтальное фото дважды.
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = reject
      image.src = url
    })
    if (image.naturalWidth >= image.naturalHeight) return blob
    return await rotateJpeg(blob, turn)
  } finally {
    URL.revokeObjectURL(url)
  }
}
