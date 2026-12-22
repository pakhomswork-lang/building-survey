import { useLiveQuery } from 'dexie-react-hooks'
import { db, getMyIds, newRecordFields, type Opening } from './db'

export function openingLabel(o: Pick<Opening, 'floor' | 'number'>) {
  return o.floor ? o.floor + '-' + o.number : o.number
}

export function useOpenings(projectId?: string) {
  return useLiveQuery(async () => {
    if (!projectId) return []
    const all = await db.openings.where('projectId').equals(projectId).sortBy('createdAt')
    return all.filter(o => !o.deleted)
  }, [projectId])
}

export type Composition = Pick<Opening, 'floor' | 'number' | 'vertical' | 'layers'>

export async function saveOpening(projectId: string, value: Composition, original?: Opening) {
  const fields = original ?? await newRecordFields()
  await db.transaction('rw', db.openings, db.settings, db.projects, async () => {
    const project = await db.projects.get(projectId)
    if (!project || project.deleted) throw Error('Объект удалён')
    const duplicate = await db.openings.where('projectId').equals(projectId)
      .filter(o => !o.deleted && o.id !== fields.id && openingLabel(o) === openingLabel(value)).first()
    if (duplicate) throw Error('Такое обозначение уже есть. Измените этаж или номер.')
    if (original) await changeOpening(original, value)
    else await db.openings.add({ ...fields, ...value, projectId, places: [] })
  })
}

export async function changeOpening(o: Opening, changes: Partial<Composition & Pick<Opening, 'places' | 'deleted'>>) {
  await db.transaction('rw', db.openings, db.settings, async () => {
    const current = await db.openings.get(o.id)
    if (!current || current.deleted || current.updatedAt !== o.updatedAt) throw Error('Вскрытие изменилось. Откройте его заново.')
    if (!(await getMyIds()).has(current.authorId)) throw Error('Изменения доступны автору вскрытия')
    await db.openings.update(o.id, { ...changes, updatedAt: Math.max(Date.now(), current.updatedAt + 1) })
  })
}
