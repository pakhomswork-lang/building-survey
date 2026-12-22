import type { Opening } from './db'
import { openingLabel } from './openings'

export function OpeningSymbols({ openings, sheetId, scale = 1 }: { openings: Opening[]; sheetId: string; scale?: number }) {
  return openings.map(o => o.places.filter(p => p.sheetId === sheetId).map(p => (
    <div key={p.id} data-opening-place={p.id} className={'op-symbol' + (p.x < 40 ? ' op-right' : '')}
      style={{ left: p.x + '%', top: p.y + '%', transform: `translate(-50%, -50%) scale(${1 / scale})` }}>
      <i /><span>{openingLabel(o)}</span>
    </div>
  )))
}
