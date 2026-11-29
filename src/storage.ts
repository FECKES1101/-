const PROFILE_KEY = 'only-us-profile-v1'
const CALENDAR_KEY = 'only-us-calendar-v1'
const LETTERS_KEY = 'only-us-letters-v1'
const ALBUM_KEY = 'only-us-album-v1'
const PLANS_KEY = 'only-us-plans-v1'
const DATABASE_NAME = 'only-us-local'
const IMAGE_STORE = 'media'
const HERO_IMAGE_KEY = 'hero-image'
const BACKUP_VERSION = 1
const REMOTE_SYNC_DELAY = 250

export type LocalBackup = {
  format: 'only-us-backup'
  version: number
  createdAt: string
  profile: Profile
  calendar: CalendarItem[]
  letters: LetterEntry[]
  album: AlbumEntry[]
  plans: PlanEntry[]
  images: { key: string; type: string; data: string }[]
}

export type SharedState = {
  profile: Profile
  calendar: CalendarItem[]
  letters: LetterEntry[]
  album: AlbumEntry[]
  plans: PlanEntry[]
  updatedAt?: string
}

export type Profile = {
  nameOne: string
  nameTwo: string
  relationshipDate: string
  nextAnniversary: string
  heroQuote: string
  heroCaption: string
  /** Legacy browser-only field; access is now protected by the server session. */
  entryPassword?: string
}

export type CalendarItem = {
  id: string
  title: string
  date: string
  note: string
}

export type LetterEntry = {
  id: string
  date: string
  mood: string
  body: string
}

export type AlbumEntry = {
  id: string
  date: string
  caption: string
}

export type PlanEntry = {
  id: string
  title: string
  date: string
  note: string
  completed: boolean
}

export const defaultProfile: Profile = {
  nameOne: '我',
  nameTwo: '你',
  relationshipDate: '2024-05-20',
  nextAnniversary: '2027-05-20',
  heroQuote: '把日常，留在这里。',
  heroCaption: '保存光线、地点，以及当时的我们',
}

export function loadProfile(): Profile {
  try {
    const saved = localStorage.getItem(PROFILE_KEY)
    if (!saved) return defaultProfile
    const parsed = { ...defaultProfile, ...JSON.parse(saved) } as Profile
    // Migrate the initial demo copy while preserving any text the couple has edited.
    if (parsed.heroQuote === '在喧嚣之外，为我们留一处安静。') parsed.heroQuote = defaultProfile.heroQuote
    if (parsed.heroCaption === '日常并不寻常，当它被我们共同经过') parsed.heroCaption = defaultProfile.heroCaption
    return parsed
  } catch {
    return defaultProfile
  }
}

export function saveProfile(profile: Profile) {
  const { entryPassword: _legacyPassword, ...safeProfile } = profile
  localStorage.setItem(PROFILE_KEY, JSON.stringify(safeProfile))
  queueRemoteSync()
}

export function loadCalendar(): CalendarItem[] {
  try {
    const saved = localStorage.getItem(CALENDAR_KEY)
    if (!saved) return []
    const parsed = JSON.parse(saved)
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.title && item.date) : []
  } catch {
    return []
  }
}

export function saveCalendar(items: CalendarItem[]) {
  localStorage.setItem(CALENDAR_KEY, JSON.stringify(items))
  queueRemoteSync()
}

export function loadLetters(): LetterEntry[] {
  try {
    const saved = localStorage.getItem(LETTERS_KEY)
    if (!saved) return []
    const parsed = JSON.parse(saved)
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.date && item.body) : []
  } catch {
    return []
  }
}

export function saveLetters(items: LetterEntry[]) {
  localStorage.setItem(LETTERS_KEY, JSON.stringify(items))
  queueRemoteSync()
}

export function loadAlbum(): AlbumEntry[] {
  try {
    const saved = localStorage.getItem(ALBUM_KEY)
    if (!saved) return []
    const parsed = JSON.parse(saved)
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.date) : []
  } catch {
    return []
  }
}

export function saveAlbum(items: AlbumEntry[]) {
  localStorage.setItem(ALBUM_KEY, JSON.stringify(items))
  queueRemoteSync()
}

export function loadPlans(): PlanEntry[] {
  try {
    const saved = localStorage.getItem(PLANS_KEY)
    if (!saved) return []
    const parsed = JSON.parse(saved)
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.title).map((item) => ({ ...item, date: item.date ?? '', note: item.note ?? '', completed: Boolean(item.completed) })) : []
  } catch {
    return []
  }
}

export function savePlans(items: PlanEntry[]) {
  localStorage.setItem(PLANS_KEY, JSON.stringify(items))
  queueRemoteSync()
}

function readLocalState(): SharedState {
  const { entryPassword: _legacyPassword, ...profile } = loadProfile()
  return { profile, calendar: loadCalendar(), letters: loadLetters(), album: loadAlbum(), plans: loadPlans() }
}

let syncTimer: number | undefined

export function queueRemoteSync() {
  window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => {
    const state = readLocalState()
    void fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) }).catch(() => undefined)
  }, REMOTE_SYNC_DELAY)
}

export async function loadRemoteState(): Promise<SharedState | null> {
  const response = await fetch('/api/state', { cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('shared state unavailable')
  return await response.json() as SharedState
}

async function localImage(key: string): Promise<Blob | undefined> {
  const database = await openDatabase()
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = database.transaction(IMAGE_STORE, 'readonly').objectStore(IMAGE_STORE).get(key)
    request.onsuccess = () => resolve(request.result as Blob | undefined)
    request.onerror = () => reject(request.error)
  })
  database.close()
  return blob
}

async function cacheImage(key: string, blob: Blob) {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    transaction.objectStore(IMAGE_STORE).put(blob, key)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
}

async function syncImage(key: string, blob: Blob) {
  try {
    await fetch(`/api/media/${encodeURIComponent(key)}`, { method: 'PUT', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob })
  } catch {
    // Keep the local copy usable when the shared service is temporarily offline.
  }
}

async function loadSharedImage(key: string): Promise<Blob | undefined> {
  try {
    const response = await fetch(`/api/media/${encodeURIComponent(key)}`, { cache: 'no-store' })
    if (response.ok) {
      const blob = await response.blob()
      await cacheImage(key, blob)
      return blob
    }
  } catch {
    // Fall back to this browser's local image cache.
  }
  const local = await localImage(key)
  if (local) await syncImage(key, local)
  return local
}

export async function syncLocalMediaToServer() {
  const database = await openDatabase()
  const images = await new Promise<{ key: IDBValidKey; blob: Blob }[]>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readonly')
    const store = transaction.objectStore(IMAGE_STORE)
    const keysRequest = store.getAllKeys()
    const valuesRequest = store.getAll()
    transaction.oncomplete = () => resolve(keysRequest.result.flatMap((key, index) => {
      const blob = valuesRequest.result[index]
      return blob instanceof Blob ? [{ key, blob }] : []
    }))
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
  await Promise.all(images.map(({ key, blob }) => syncImage(String(key), blob)))
}

export function applySharedState(state: SharedState) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(state.profile))
  localStorage.setItem(CALENDAR_KEY, JSON.stringify(state.calendar))
  localStorage.setItem(LETTERS_KEY, JSON.stringify(state.letters))
  localStorage.setItem(ALBUM_KEY, JSON.stringify(state.album))
  localStorage.setItem(PLANS_KEY, JSON.stringify(state.plans))
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IMAGE_STORE)) {
        request.result.createObjectStore(IMAGE_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readImageAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('照片读取失败'))
    reader.onerror = () => reject(reader.error ?? new Error('照片读取失败'))
    reader.readAsDataURL(blob)
  })
}

export async function createLocalBackup(): Promise<LocalBackup> {
  const keys = [HERO_IMAGE_KEY, ...loadAlbum().map((item) => `album-image:${item.id}`)]
  const media = (await Promise.all(keys.map(async (key) => ({ key, blob: await loadSharedImage(key) })))).filter((item): item is { key: string; blob: Blob } => Boolean(item.blob))

  return {
    format: 'only-us-backup',
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    profile: (() => {
      const { entryPassword: _legacyPassword, ...safeProfile } = loadProfile()
      return safeProfile
    })(),
    calendar: loadCalendar(),
    letters: loadLetters(),
    album: loadAlbum(),
    plans: loadPlans(),
    images: await Promise.all(media.map(async ({ key, blob }) => ({ key, type: blob.type || 'application/octet-stream', data: await readImageAsDataUrl(blob) }))),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateBackup(value: unknown): asserts value is LocalBackup {
  if (!isRecord(value) || value.format !== 'only-us-backup' || value.version !== BACKUP_VERSION) {
    throw new Error('这不是可识别的 Only Us 备份文件。')
  }
  const profile = value.profile
  if (!isRecord(profile) || !['nameOne', 'nameTwo', 'relationshipDate', 'nextAnniversary', 'heroQuote', 'heroCaption'].every((key) => typeof profile[key] === 'string')) {
    throw new Error('备份中的首页资料不完整。')
  }
  if (!Array.isArray(value.calendar) || !Array.isArray(value.letters) || !Array.isArray(value.album) || !Array.isArray(value.plans) || !Array.isArray(value.images)) {
    throw new Error('备份内容不完整或格式已损坏。')
  }
  for (const image of value.images) {
    if (!isRecord(image) || typeof image.key !== 'string' || typeof image.type !== 'string' || typeof image.data !== 'string' || !image.data.startsWith('data:')) {
      throw new Error('备份中的照片数据无法识别。')
    }
    if (image.key !== HERO_IMAGE_KEY && !image.key.startsWith('album-image:')) {
      throw new Error('备份中包含无法识别的照片条目。')
    }
  }
}

function blobFromDataUrl(dataUrl: string, type: string): Blob {
  const separator = dataUrl.indexOf(',')
  if (separator < 0) throw new Error('备份中的照片数据无法读取。')
  const binary = atob(dataUrl.slice(separator + 1))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type })
}

export async function restoreLocalBackup(input: unknown): Promise<void> {
  validateBackup(input)
  const restoredImages = input.images.map((image) => ({ key: image.key, blob: blobFromDataUrl(image.data, image.type) }))
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    const store = transaction.objectStore(IMAGE_STORE)
    store.clear()
    restoredImages.forEach(({ key, blob }) => store.put(blob, key))
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('恢复照片失败'))
    transaction.onabort = () => reject(transaction.error ?? new Error('恢复照片失败'))
  })
  database.close()

  const { entryPassword: _legacyPassword, ...safeProfile } = input.profile
  localStorage.setItem(PROFILE_KEY, JSON.stringify(safeProfile))
  localStorage.setItem(CALENDAR_KEY, JSON.stringify(input.calendar))
  localStorage.setItem(LETTERS_KEY, JSON.stringify(input.letters))
  localStorage.setItem(ALBUM_KEY, JSON.stringify(input.album))
  localStorage.setItem(PLANS_KEY, JSON.stringify(input.plans))
  const response = await fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: safeProfile, calendar: input.calendar, letters: input.letters, album: input.album, plans: input.plans }) })
  if (!response.ok) throw new Error('资料已在本机恢复，但暂时无法同步到共享服务。')
  await syncLocalMediaToServer()
}

export async function saveHeroImage(file: Blob): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    transaction.objectStore(IMAGE_STORE).put(file, HERO_IMAGE_KEY)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
  await syncImage(HERO_IMAGE_KEY, file)
}

export async function loadHeroImage(): Promise<string | null> {
  const blob = await loadSharedImage(HERO_IMAGE_KEY)
  return blob ? URL.createObjectURL(blob) : null
}

export async function removeHeroImage(): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    transaction.objectStore(IMAGE_STORE).delete(HERO_IMAGE_KEY)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
  await fetch(`/api/media/${encodeURIComponent(HERO_IMAGE_KEY)}`, { method: 'DELETE' }).catch(() => undefined)
}

export async function saveAlbumImage(id: string, file: Blob): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    transaction.objectStore(IMAGE_STORE).put(file, `album-image:${id}`)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
  await syncImage(`album-image:${id}`, file)
}

export async function loadAlbumImage(id: string): Promise<string | null> {
  const blob = await loadSharedImage(`album-image:${id}`)
  return blob ? URL.createObjectURL(blob) : null
}

export async function removeAlbumImage(id: string): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE, 'readwrite')
    transaction.objectStore(IMAGE_STORE).delete(`album-image:${id}`)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
  await fetch(`/api/media/${encodeURIComponent(`album-image:${id}`)}`, { method: 'DELETE' }).catch(() => undefined)
}
