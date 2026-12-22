import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getMyIds, type Opening } from './db'
import { millimetres, hatches, materials, type Hatch, type Layer } from './materials'
import { OpeningDrawing } from './OpeningDrawing'
import { changeOpening, openingLabel, saveOpening, useOpenings, type Composition } from './openings'
import './openings.css'

export function OpeningDialog({ children, close, title }: { children: ReactNode; close: () => void; title: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className="opening-dialog" aria-label={title} ref={ref} onCancel={close}>
      <div className="op-row op-head">
        <b>{title}</b>
        <button className="btn-link" onClick={close}>Закрыть</button>
      </div>
      {children}
    </dialog>
  )
}

function LayerEditor({ initial, done, close }: { initial?: Layer; done: (l: Layer) => void; close: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [hatch, setHatch] = useState<Hatch>(initial?.hatch ?? 'air')
  const [amount, setAmount] = useState(initial?.mm?.toString() ?? '')
  const [search, setSearch] = useState(!initial)
  const [query, setQuery] = useState('')
  const thickness = useRef<HTMLInputElement>(null)
  const norm = (v: string) => v.toLowerCase().replaceAll('ё', 'е').trim()
  const mm = amount.trim() ? Number(amount.replace(',', '.')) : null
  const valid = mm === null || (/^\d+([.,]\d{1,3})?$/.test(amount.trim()) && mm > 0 && mm <= 100000)
  function select(material: Pick<Layer, 'name' | 'hatch'>) {
    setName(material.name)
    setHatch(material.hatch)
    setSearch(false)
    requestAnimationFrame(() => thickness.current?.focus())
  }
  return (
    <OpeningDialog title={search ? 'Материал' : 'Слой'} close={close}>
      {search ? <>
        <input className="field" placeholder="Поиск по материалам" value={query} onChange={e => setQuery(e.target.value)} />
        <button className="btn-link" onClick={() => select({ name: query.trim().slice(0, 120), hatch: 'air' })}>+ Свой материал</button>
        {materials.map(({ group, items }) => {
          const shown = items.filter(m => norm(m.name + ' ' + group).includes(norm(query)))
          return shown.length > 0 && (
            <details key={group + query} open={!!query}>
              <summary>{group}</summary>
              {shown.map(m => <button className="op-choice" key={m.name} onClick={() => select(m)}>{m.name}</button>)}
            </details>
          )
        })}
      </> : <form className="op-stack" onSubmit={e => {
        e.preventDefault()
        if (valid && name.trim()) done({ name: name.trim(), mm, hatch })
      }}>
        <label>Материал<input className="field" maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="btn-link" type="button" onClick={() => setSearch(true)}>Выбрать из справочника</button>
        <label>Толщина, мм<input ref={thickness} className="field" inputMode="decimal" placeholder="Без размера" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        {!valid && <small>Введите положительную толщину до 100 000 мм, до трёх знаков после запятой.</small>}
        <label>Штриховка<select className="field" value={hatch} onChange={e => setHatch(e.target.value as Hatch)}>
          {Object.entries(hatches).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <button className="btn" disabled={!valid || !name.trim()}>{initial ? 'Применить' : 'Добавить слой'}</button>
      </form>}
    </OpeningDialog>
  )
}

export function SectionPreview({ value }: { value: Composition }) {
  const sum = value.layers.reduce((n, l) => n + (l.mm ?? 0), 0)
  return <>
    <div className="op-drawing"><OpeningDrawing layers={value.layers} vertical={value.vertical} /></div>
    <div className="op-row"><small>{value.vertical ? 'Слева направо' : 'Сверху вниз'}</small>
      <b>{sum ? millimetres(sum) + ' мм' : 'Без размеров'}</b>
    </div>
    {sum > 0 && value.layers.some(l => !l.mm) && <small>Сумма только по измеренным слоям</small>}
  </>
}

function Editor({ projectId, original, number, close }: { projectId: string; original?: Opening; number: string; close: () => void }) {
  const [value, setValue] = useState<Composition>(original
    ? { floor: original.floor, number: original.number, vertical: original.vertical, layers: original.layers }
    : { floor: '', number, vertical: false, layers: [] })
  const [index, setIndex] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { layers } = value
  function move(i: number, to: number) {
    const updated = [...layers]
    updated.splice(to, 0, ...updated.splice(i, 1))
    setValue({ ...value, layers: updated })
  }
  async function save() {
    setBusy(true)
    try {
      await saveOpening(projectId, { ...value, floor: value.floor.trim(), number: value.number.trim() }, original)
      close()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return <OpeningDialog title={original ? 'Изменить вскрытие' : 'Новое вскрытие'} close={close}>
    <div className="op-stack">
      <div className="op-row">
        <label>Этаж<input className="field" placeholder="Например, 3н" maxLength={32} value={value.floor} onChange={e => setValue({ ...value, floor: e.target.value })} /></label>
        <label>Номер<input className="field" maxLength={32} value={value.number} onChange={e => setValue({ ...value, number: e.target.value })} /></label>
      </div>
      <div className="op-toggle">
        {['Горизонтально', 'Вертикально'].map((title, i) => <button key={title} aria-pressed={value.vertical === !!i} onClick={() => setValue({ ...value, vertical: !!i })}>{title}</button>)}
      </div>
      {!!layers.length && <SectionPreview value={value} />}
      {layers.map((l, i) => <div key={i} className="op-layer">
        <button onClick={() => setIndex(i)}>{l.name}<small>{l.mm ? millimetres(l.mm) + ' мм' : 'Без размера'}</small></button>
        <button aria-label="Раньше" disabled={!i} onClick={() => move(i, i - 1)}>↑</button>
        <button aria-label="Позже" disabled={i === layers.length - 1} onClick={() => move(i, i + 1)}>↓</button>
        <button aria-label="Убрать слой" onClick={() => setValue({ ...value, layers: layers.filter((_, n) => n !== i) })}>×</button>
      </div>)}
      <button className="btn btn-outline" disabled={layers.length >= 100} onClick={() => setIndex(layers.length)}>+ Добавить слой</button>
      {error && <div role="alert">{error}</div>}
      <button className="btn" disabled={!layers.length || !value.number.trim() || busy} onClick={save}>Сохранить вскрытие</button>
    </div>
    {index !== null && <LayerEditor initial={layers[index]} close={() => setIndex(null)} done={l => {
      const updated = [...layers]
      updated[index] = l
      setValue({ ...value, layers: updated })
      setIndex(null)
    }} />}
  </OpeningDialog>
}

export function OpeningsPanel({ projectId }: { projectId: string }) {
  const all = useOpenings(projectId)
  const mine = useLiveQuery(() => getMyIds(), [])
  const sheets = useLiveQuery(() => db.sheets.where('projectId').equals(projectId).filter(s => !s.deleted).toArray(), [projectId])
  const [edit, setEdit] = useState<Opening | 'new' | null>(null)
  if (!all) return null
  let next = 1
  while (all.some(o => o.number === String(next))) next++
  return <div className="op-stack">
    <button className="btn" onClick={() => setEdit('new')}>+ Создать вскрытие</button>
    {all.map(o => <article className="op-card op-stack" key={o.id}>
      <b>Вскрытие {openingLabel(o)}</b>
      <SectionPreview value={o} />
      <small>{sheets?.filter(s => o.places.some(p => p.sheetId === s.id)).map(s => s.name).join(', ') || 'Место на плане не указано'}</small>
      {mine?.has(o.authorId) && <div className="op-row">
        <button className="btn-link" onClick={() => setEdit(o)}>Изменить</button>
        <button className="btn-link danger" onClick={async () => {
          if (confirm('Удалить вскрытие и все его отметки на планах?')) {
            try { await changeOpening(o, { deleted: true }) } catch (e) { alert((e as Error).message) }
          }
        }}>Удалить</button>
      </div>}
    </article>)}
    {edit && <Editor projectId={projectId} original={edit === 'new' ? undefined : edit} number={String(next)} close={() => setEdit(null)} />}
  </div>
}
