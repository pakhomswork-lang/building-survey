// База данных приложения на устройстве (IndexedDB через Dexie).
//
// Данные делятся на два вида:
// - записи (проект, лист, точка, фото) — их позже будем синхронизировать
//   с сервером (Р-14). У каждой есть id, автор, время изменения и флаг удаления;
// - файлы (картинка листа, сами фото) — только на этом устройстве, на сервер
//   не уходят (Р-13).

import type { Layer } from './materials'
import Dexie, { type EntityTable } from 'dexie'

/** Поля, которые есть у каждой синхронизируемой записи. */
export interface SyncFields {
  /** Уникальный номер записи, одинаковый на всех устройствах. */
  id: string
  /** Кто создал запись (id пользователя). */
  authorId: string
  createdAt: number
  updatedAt: number
  /** Удалённые записи не стираем, а помечаем, чтобы удаление дошло до других устройств. */
  deleted: boolean
  /** Какая правка (updatedAt) уже лежит на сервере. Не совпадает с updatedAt — ждёт отправки. */
  pushedAt?: number
}

export interface Project extends SyncFields {
  name: string
  /** Включено «Работать с бригадой»: объект синхронизируется с сервером (Р-32). */
  shared?: boolean
}

export interface Sheet extends SyncFields {
  projectId: string
  name: string
  /** Порядок листов в списке. */
  order: number
  /** Картинка листа уже загружена на сервер. */
  imagePushed?: boolean
}

export interface Point extends SyncFields {
  projectId: string
  sheetId: string
  /** Положение на листе в процентах от ширины и высоты (0–100). */
  x: number
  y: number
  comment: string
  /**
   * Помещение, выбранное вручную (Р-48): id помещения или ROOM_NONE («без помещения»).
   * null — помещение определяется по контурам на листе (src/rooms.ts).
   */
  roomId: string | null
}

/** Ручной выбор у точки «без помещения» (например, снято с улицы). */
export const ROOM_NONE = 'none'

/** Помещение на листе (Р-46, Р-48). В общем объекте рисует и правит только создатель объекта. */
export interface Room extends SyncFields {
  projectId: string
  sheetId: string
  /** Углы контура по порядку, [x, y] в процентах от ширины и высоты листа (0–100). Форма любая. */
  contour: [number, number][]
  /** Номер текстом: «1», «А1». Может быть пустым. */
  number: string
  name: string
  comment: string
}

export const PHOTO_TYPES = {
  general: 'Общий вид',
  defect: 'Дефект',
  measure: 'Замер',
  node: 'Узел',
  opening: 'Вскрытие, шурф',
} as const

export type PhotoType = keyof typeof PHOTO_TYPES

export interface Photo extends SyncFields {
  projectId: string
  sheetId: string
  pointId: string
  type: PhotoType
  /** Уникальное имя файла: по нему компьютер найдёт фото в папке (Р-13). */
  fileName: string
  takenAt: number
}

/** Позиция своего списка (Р-47, Р-55). id постоянный: по нему на позицию ссылаются отметки. */
export interface ListItem {
  id: string
  name: string
  /** Цвет отметок этой позиции, например #e8590c. */
  color: string
}

/** Свой список объекта: одна характеристика («Материал стен») и её позиции. Правит любой участник (Р-48). */
export interface List extends SyncFields {
  projectId: string
  name: string
  items: ListItem[]
}

/** Послойное вскрытие и его обозначения на листах объекта. */
export interface Opening extends SyncFields {
  projectId: string
  number: string
  floor: string
  vertical: boolean
  layers: Layer[]
  places: { id: string; sheetId: string; x: number; y: number }[]
}

/** Отметка на плане: одна позиция одного списка, без номера и фото (шаг 25). */
export interface Mark extends SyncFields {
  projectId: string
  sheetId: string
  listId: string
  itemId: string
  /** Положение на листе в процентах (0–100). */
  x: number
  y: number
}

/** Шаблон списка вне объекта, хранится в аккаунте (Р-48 п. 4). */
export interface ListTemplate extends SyncFields {
  name: string
  items: ListItem[]
}

/** Картинка листа. Пока хранится только на устройстве. */
export interface SheetImage {
  sheetId: string
  blob: Blob
  /** Маленькая копия для списка листов. */
  thumb: Blob
  /** Размер картинки в пикселях. */
  width: number
  height: number
}

/** Само фото. Только на этом устройстве. */
export interface PhotoFile {
  fileName: string
  blob: Blob
  /** Маленькая копия для списков. */
  thumb: Blob
  /** Фото уже записано в папку телефона (Р-21). */
  savedToFolder?: boolean
}

/** Миниатюра фото из папки на компьютере (17а): делается один раз, потом открывается сразу. */
export interface FolderThumb {
  fileName: string
  thumb: Blob
}

/** Исходный PDF листа на компьютере (17б-4, Р-42): лист рисуется из него чётко. Только на этом устройстве. */
export interface SheetPdf {
  sheetId: string
  blob: Blob
  /** Имя файла, чтобы показать, какой PDF выбран. */
  name: string
  /** Номер страницы PDF, с 1. */
  page: number
}

/** Настройки устройства: кто пользователь и т. п. */
export interface Setting {
  key: string
  value: string
}

/** Доступ к папке телефона. Браузер разрешает хранить его в базе. */
export interface FolderRecord {
  key: string
  handle: FileSystemDirectoryHandle
}

export const db = new Dexie('building-survey') as Dexie & {
  projects: EntityTable<Project, 'id'>
  sheets: EntityTable<Sheet, 'id'>
  points: EntityTable<Point, 'id'>
  photos: EntityTable<Photo, 'id'>
  sheetImages: EntityTable<SheetImage, 'sheetId'>
  photoFiles: EntityTable<PhotoFile, 'fileName'>
  settings: EntityTable<Setting, 'key'>
  folders: EntityTable<FolderRecord, 'key'>
  folderThumbs: EntityTable<FolderThumb, 'fileName'>
  sheetPdfs: EntityTable<SheetPdf, 'sheetId'>
  rooms: EntityTable<Room, 'id'>
  lists: EntityTable<List, 'id'>
  openings: EntityTable<Opening, 'id'>
  marks: EntityTable<Mark, 'id'>
  listTemplates: EntityTable<ListTemplate, 'id'>
}

// Здесь перечислены только поля, по которым ищем. Остальные поля хранятся и так.
db.version(1).stores({
  projects: 'id, updatedAt',
  sheets: 'id, projectId, updatedAt',
  points: 'id, projectId, sheetId, roomId, updatedAt',
  photos: 'id, projectId, sheetId, pointId, type, fileName, updatedAt',
  sheetImages: 'sheetId',
  photoFiles: 'fileName',
  settings: 'key',
})

// v2: доступ к папке телефона, куда сохраняются фото (Р-21)
db.version(2).stores({
  folders: 'key',
})

// v3: миниатюры фото из папки на компьютере (Р-39)
db.version(3).stores({
  folderThumbs: 'fileName',
})

// v4: исходные PDF листов на компьютере (Р-42)
db.version(4).stores({
  sheetPdfs: 'sheetId',
})

// v5: помещения на листах (Р-46, Р-48)
db.version(5).stores({
  rooms: 'id, projectId, sheetId, updatedAt',
})

// v6: свои списки, отметки на плане, шаблоны списков (Р-47, Р-55)
db.version(6).stores({
  lists: 'id, projectId, updatedAt',
  marks: 'id, projectId, sheetId, listId, updatedAt',
  listTemplates: 'id, updatedAt',
})

db.version(7).stores({ openings: 'id, projectId, updatedAt' })

/** id пользователя этого устройства. Создаётся один раз при первом запуске. */
export async function getUserId(): Promise<string> {
  const saved = await db.settings.get('userId')
  if (saved) return saved.value
  const userId = crypto.randomUUID()
  await db.settings.put({ key: 'userId', value: userId })
  return userId
}

/** id аккаунта, если на телефоне выполнен вход, иначе null. */
export async function getAccountId(): Promise<string | null> {
  return (await db.settings.get('accountId'))?.value ?? null
}

/** Забыть, докуда забрали данные с сервера: следующее получение заберёт всё заново. */
export async function resetPullCursors() {
  await db.settings.where('key').startsWith('pull:').delete()
}

/** Запоминаем вход: новые записи будут подписаны аккаунтом. null — вышли. */
export async function setAccountId(accountId: string | null) {
  const before = await getAccountId()
  // вошли в другой аккаунт — забираем его данные с сервера с самого начала (Р-33)
  if (accountId && before && before !== accountId) await resetPullCursors()
  if (accountId) await db.settings.put({ key: 'accountId', value: accountId })
  else await db.settings.delete('accountId')
}

/**
 * Автор новых записей: аккаунт, если вошли, иначе случайный id телефона.
 * Записи с id телефона получат автора-аккаунт, когда объект станет общим (Р-32).
 */
export async function getAuthorId(): Promise<string> {
  return (await getAccountId()) ?? (await getUserId())
}

/** Свои ли это записи: подписаны этим телефоном или аккаунтом, в который на нём вошли. */
export async function getMyIds(): Promise<Set<string>> {
  const ids = new Set([await getUserId()])
  const account = await getAccountId()
  if (account) ids.add(account)
  return ids
}

/** Заполняет общие поля для новой записи. */
export async function newRecordFields(): Promise<SyncFields> {
  const now = Date.now()
  return { id: crypto.randomUUID(), authorId: await getAuthorId(), createdAt: now, updatedAt: now, deleted: false }
}

/**
 * Записи объекта, подписанные id телефона, переподписываем аккаунтом:
 * сервер принимает записи только от имени вошедшего.
 */
export async function adoptDeviceRecords(projectId: string, accountId: string) {
  const deviceId = await getUserId()
  if (deviceId === accountId) return
  await db.transaction('rw', [db.projects, db.sheets, db.points, db.photos, db.rooms, db.lists, db.marks, db.openings], async () => {
    const project = await db.projects.get(projectId)
    if (project?.authorId === deviceId) await db.projects.update(projectId, { authorId: accountId })
    for (const table of [db.sheets, db.points, db.photos, db.rooms, db.lists, db.marks, db.openings] as const) {
      await (table as typeof db.sheets)
        .where('projectId')
        .equals(projectId)
        .filter(r => r.authorId === deviceId)
        .modify({ authorId: accountId })
    }
  })
}

/** «Работать с бригадой»: объект начинает уходить на сервер. */
export async function shareProject(projectId: string, accountId: string) {
  await adoptDeviceRecords(projectId, accountId)
  await db.projects.update(projectId, { shared: true })
}

export async function createProject(name: string): Promise<Project> {
  const project: Project = { ...(await newRecordFields()), name }
  await db.projects.add(project)
  return project
}

export async function renameProject(projectId: string, name: string) {
  await db.projects.update(projectId, { name, updatedAt: Date.now() })
}

/** Новая точка на листе. x и y — в процентах от ширины и высоты листа. */
export async function createPoint(projectId: string, sheetId: string, x: number, y: number): Promise<Point> {
  const point: Point = { ...(await newRecordFields()), projectId, sheetId, x, y, comment: '', roomId: null }
  await db.points.add(point)
  return point
}

// Удаление. Записи не стираем, а помечаем удалёнными, чтобы потом удаление дошло
// до других устройств (Р-14). Картинки листов и фото внутри приложения стираем,
// чтобы освободить место. Фото, уже сохранённые в папку телефона, остаются там.

const deletedNow = () => ({ deleted: true, updatedAt: Date.now() })

async function deletePhotosWhere(field: 'projectId' | 'sheetId' | 'pointId', id: string) {
  const photos = await db.photos.where(field).equals(id).toArray()
  await db.photos.bulkUpdate(photos.map(p => ({ key: p.id, changes: deletedNow() })))
  await db.photoFiles.bulkDelete(photos.map(p => p.fileName))
}

export async function deletePhoto(photoId: string) {
  const photo = await db.photos.get(photoId)
  if (!photo) return
  await db.transaction('rw', db.photos, db.photoFiles, async () => {
    await db.photos.update(photoId, deletedNow())
    await db.photoFiles.delete(photo.fileName)
  })
}

/** Исправить тип фото, если ошиблись при съёмке. Имя файла не меняется. */
export async function setPhotoType(photoId: string, type: PhotoType) {
  await db.photos.update(photoId, { type, updatedAt: Date.now() })
}

/** Комментарий к точке (необязательный текст). */
export async function setPointComment(pointId: string, comment: string) {
  await db.points.update(pointId, { comment, updatedAt: Date.now() })
}

export async function deletePoint(pointId: string) {
  await db.transaction('rw', db.points, db.photos, db.photoFiles, async () => {
    await db.points.update(pointId, deletedNow())
    await deletePhotosWhere('pointId', pointId)
  })
}

export async function deleteSheet(sheetId: string) {
  await db.transaction('rw', [db.sheets, db.sheetImages, db.points, db.photos, db.photoFiles, db.rooms, db.marks], async () => {
    await db.sheets.update(sheetId, deletedNow())
    await db.sheetImages.delete(sheetId)
    const points = await db.points.where('sheetId').equals(sheetId).primaryKeys()
    await db.points.bulkUpdate(points.map(key => ({ key, changes: deletedNow() })))
    // помещения листа уходят вместе с ним (на сервере их удалит только создатель объекта —
    // у остальных удаление останется в телефоне, лист всё равно удалён)
    const rooms = await db.rooms.where('sheetId').equals(sheetId).primaryKeys()
    await db.rooms.bulkUpdate(rooms.map(key => ({ key, changes: deletedNow() })))
    const marks = await db.marks.where('sheetId').equals(sheetId).primaryKeys()
    await db.marks.bulkUpdate(marks.map(key => ({ key, changes: deletedNow() })))
    await deletePhotosWhere('sheetId', sheetId)
  })
}

export async function deleteProject(projectId: string) {
  await db.transaction('rw', [db.projects, db.sheets, db.sheetImages, db.points, db.photos, db.photoFiles, db.rooms, db.lists, db.marks, db.openings], async () => {
    await db.projects.update(projectId, deletedNow())
    for (const table of [db.lists, db.marks, db.openings] as const) {
      const keys = await (table as typeof db.lists).where('projectId').equals(projectId).primaryKeys()
      await (table as typeof db.lists).bulkUpdate(keys.map(key => ({ key, changes: deletedNow() })))
    }
    const rooms = await db.rooms.where('projectId').equals(projectId).primaryKeys()
    await db.rooms.bulkUpdate(rooms.map(key => ({ key, changes: deletedNow() })))
    const sheets = await db.sheets.where('projectId').equals(projectId).primaryKeys()
    await db.sheets.bulkUpdate(sheets.map(key => ({ key, changes: deletedNow() })))
    await db.sheetImages.bulkDelete(sheets)
    const points = await db.points.where('projectId').equals(projectId).primaryKeys()
    await db.points.bulkUpdate(points.map(key => ({ key, changes: deletedNow() })))
    await deletePhotosWhere('projectId', projectId)
  })
}

/** Кто работает на этом устройстве. */
export interface UserProfile {
  id: string
  /** Имя для людей, например «Иванов И.». */
  name: string
  /** Короткий код автора латиницей, стоит в начале имени каждого фото (Р-18). */
  code: string
}

/** Код автора: 2–5 латинских букв или цифр. */
export const USER_CODE_PATTERN = /^[A-Z0-9]{2,5}$/

/** Профиль пользователя или null, если он ещё не заполнен. */
export async function getUserProfile(): Promise<UserProfile | null> {
  const [name, code] = await Promise.all([db.settings.get('userName'), db.settings.get('userCode')])
  if (!name || !code) return null
  return { id: await getUserId(), name: name.value, code: code.value }
}

export async function saveUserProfile(name: string, code: string): Promise<UserProfile> {
  if (!USER_CODE_PATTERN.test(code)) throw new Error('Код: 2–5 латинских букв или цифр')
  await db.settings.bulkPut([
    { key: 'userName', value: name },
    { key: 'userCode', value: code },
  ])
  return { id: await getUserId(), name, code }
}

/**
 * Уникальное имя файла фото, например IVA_20261028_221438_1sr8.jpg:
 * код автора, дата и время съёмки, 4 случайных символа.
 * Дата вместо счётчика нужна потому, что счётчик начнётся заново после
 * переустановки приложения, и имена повторятся.
 */
export function makePhotoFileName(userCode: string, date = new Date(), ext = 'jpg'): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp =
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  return `${userCode}_${stamp}_${rand}.${ext}`
}
