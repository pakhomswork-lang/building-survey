import { useId } from 'react'
import { millimetres, type Hatch, type Layer } from './materials'

const patterns: Record<Hatch, string> = {
  concrete: 'M0 16L10 6M13 3L14 2M0 8L2 6M5 3L8 0M8 16L16 8',
  wood: 'M0 0Q6 8 0 16M8 0Q14 8 8 16',
  masonry: 'M0 16L16 0M0 11L11 0M11 16L16 11',
  stone: 'M1 15L7 9M9 7L15 1M1 7L7 1M9 15L15 9',
  steel: 'M0 16L16 0M0 8L8 0M8 16L16 8',
  cross: 'M0 16L16 0M0 0L16 16',
  soil: 'M0 16L16 0M0 11L11 0M0 6L6 0M11 16L16 11M6 16L16 6',
  sand: 'M2 3h1M9 10h1M13 2h1M3 13h1',
  rubble: 'M1 2L7 1L11 6L5 10L1 8ZM8 10L13 7L16 10L14 15L7 14ZM0 11L4 12L5 16M10 0L14 5L16 4',
  fill: 'M0 0H8V8H16M0 3H8M0 6H8M10 0V8M13 0V8M0 8V16M3 8V16M6 8V16M8 11H16M8 14H16',
  wool: 'M0 8Q4 -6 8 8T16 8',
  film: 'M0 2H16M0 6H16M0 10H16M0 14H16',
  mortar: 'M0 16L16 0M3 3h1M11 12h1',
  air: '',
}


export function OpeningDrawing({ layers, vertical }: { layers: Layer[]; vertical: boolean }) {
  const id = useId()
  const total = layers.reduce((s, l) => s + (l.mm ?? 0), 0)
  const ground = layers.at(-1)?.hatch === 'soil' && layers.at(-1)?.mm === null
  const lines = layers.flatMap(l => {
    const title = l.name + (l.mm ? ' — ' + millimetres(l.mm) + ' мм' : '')
    return title.match(/.{1,38}(?:\s+|$)|.{1,38}/gu) ?? [title]
  })
  const width = Math.max(480, 66 + Math.max(...lines.map(s => s.length)) * 11)
  const top = 36 + lines.length * 26
  // Тонкие прослойки делаем видимыми. На размерной цепи всегда фактические замеры.
  const sizes = layers.map((l, i) => {
    if (ground && i === layers.length - 1) return 20
    if (!l.mm) return 14
    return Math.max(7, l.mm / total * (vertical ? 310 : 184))
  })
  const depth = sizes.reduce((a, b) => a + b, 0)
  const span = vertical ? 178 : 320
  const positions: { y: number; size: number; label: number }[] = []
  let offset = 0
  let nextLabel = 0
  for (const [i, size] of sizes.entries()) {
    const mm = layers[i].mm
    const half = vertical && mm ? millimetres(mm).length * 5.2 + 4 : 12
    const label = Math.max(offset + size / 2, nextLabel + half)
    positions.push({ y: offset, size, label })
    if (mm) nextLabel = label + half
    offset += size
  }
  const extent = Math.max(depth, nextLabel)
  const w = Math.max(width, vertical ? extent + 100 : 492)
  const h = top + (vertical ? span + 92 : extent + 42)
  const breakAt = sizes.findIndex(s => s >= 90)
  const leader = vertical ? 32 : 24
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Разрез конструкции" style={{ width: '100%', minWidth: Math.round(w * 0.6), display: 'block', background: 'white' }}>
      <defs>
        {Object.entries(patterns).map(([key, path]) => (
          <pattern key={key} id={id + key} patternUnits="userSpaceOnUse" width="16" height="16" patternTransform={key === 'rubble' ? 'scale(2)' : undefined}>
            <path d={path} fill="none" stroke="#31363c" strokeWidth={key === 'sand' ? 1.8 : key === 'rubble' ? 0.45 : 0.8} />
          </pattern>
        ))}
      </defs>
      <g fill="#111" fontSize="18" fontFamily="Arial, sans-serif">
        {lines.map((text, i) => (
          <g key={i} transform={`translate(0 ${26 + i * 26})`}>
            <text x="54" textLength={text.length > 34 ? width - 80 : undefined} lengthAdjust="spacingAndGlyphs">{text}</text>
            <path d={`M48 5H${w - 18}`} stroke="currentColor" />
          </g>
        ))}
        <path d={`M48 31V${top + (vertical ? leader : 0)}H${vertical ? 58 : 48}`} fill="none" stroke="currentColor" />
        <g transform={vertical ? `matrix(0 1 1 0 58 ${top})` : `translate(24 ${top})`}>
          {layers.map((l, i) => {
            const { y, size, label } = positions[i]
            const base = ground && i === layers.length - 1
            const edge = span + 32
            const mid = y + size / 2
            // Зигзаг обрыва на противоположных гранях толстого слоя.
            const outline = i === breakAt
              ? `M0 ${y}H${span}V${mid - 18}l-15 12 30 12 -15 12V${y + size}H0V${mid + 18}l15 -12 -30 -12 15 -12Z`
              : `M0 ${y}h${span}v${base ? 14 : size}H0Z`
            return (
              <g key={i}>
                <path d={outline} fill={`url(#${id + l.hatch})`} stroke={base ? 'none' : '#111'} strokeWidth="1.5" />
                <path d={`M${leader} ${y}v${base ? 7 : size}`} stroke="#111" />
                <circle cx={leader} cy={y + (base ? 7 : size / 2)} r="2.4" />
                {l.mm && (
                  <g transform={`translate(${edge} ${y})`}>
                    <path d={`M-28 0H8M-28 ${size}H8M0 -5V${size + 5}M-4 -4l8 8M-4 ${size - 4}l8 8`} fill="none" stroke="#222" />
                    {label > y + size / 2 && <path d={`M0 ${size / 2}L12 ${label - y}`} stroke="#444" />}
                    <text transform={`translate(${vertical ? 23 : 15} ${label - y}) ${vertical ? 'matrix(0 1 1 0 0 0)' : ''}`} textAnchor={vertical ? 'middle' : 'start'} dominantBaseline="central">{millimetres(l.mm)}</text>
                  </g>
                )}
              </g>
            )
          })}
        </g>
      </g>
    </svg>
  )
}
