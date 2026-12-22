import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getMyIds } from './db'
import { changeOpening, openingLabel, useOpenings } from './openings'
import { OpeningDialog, SectionPreview } from './OpeningsPanel'

export function useOpeningPlan(projectId: string | undefined, sheetId: string) {
  const openings = useOpenings(projectId) ?? []
  const mine = useLiveQuery(() => getMyIds(), [])
  const [selected, setSelected] = useState('')
  const [picked, setPicked] = useState('')
  const own = openings.filter(o => mine?.has(o.authorId))
  const active = own.find(o => o.id === selected) ?? own[0]
  const opened = openings.find(o => o.places.some(p => p.sheetId === sheetId && p.id === picked))
  function inspect(target: EventTarget | null) {
    const id = (target as Element | null)?.closest('[data-opening-place]')?.getAttribute('data-opening-place')
    if (id) setPicked(id)
    return !!id
  }
  async function place(x: number, y: number) {
    if (!active || x < 0 || y < 0 || x > 100 || y > 100) return
    const location = { id: crypto.randomUUID(), sheetId, x, y }
    try {
      await changeOpening(active, { places: [...active.places, location] })
    } catch (e) { alert((e as Error).message) }
  }
  const controls = (
    <div className="op-controls" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
      {active ? <select className="field" aria-label="Выбрать вскрытие" value={active.id} onChange={e => setSelected(e.target.value)}>
        {own.map(o => <option key={o.id} value={o.id}>Вскрытие {openingLabel(o)} · {o.layers[0].name}</option>)}
      </select> : <span>{openings.length ? 'Просмотр вскрытий' : 'Создайте вскрытие во вкладке «Вскрытия»'}</span>}
      {opened && <OpeningDialog title={'Вскрытие ' + openingLabel(opened)} close={() => setPicked('')}>
        <SectionPreview value={opened} />
        {mine?.has(opened.authorId) && <button className="btn btn-outline" onClick={async () => {
          try {
            await changeOpening(opened, { places: opened.places.filter(p => p.id !== picked) })
            setPicked('')
          } catch (e) { alert((e as Error).message) }
        }}>Снять отметку с плана</button>}
      </OpeningDialog>}
    </div>
  )
  return { openings, active, inspect, place, controls }
}
