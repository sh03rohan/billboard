/**
 * The ad being made, kept for this tab only, so a refresh or the back button
 * does not lose it. The text is in sessionStorage; the image or video, which is
 * too big for that, in IndexedDB.
 */
const KEY = 'kisumisu.draft'
const DAY = 86_400_000

interface Stored<F> {
  id: string
  form: F
  file: boolean
}
interface StoredFile {
  id: string
  at: number
  file: File
  optimizedFrom?: number
}

function read<F>(): Stored<F> | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}
function write(d: Stored<unknown>) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    /* storage blocked: a refresh then starts over, as before */
  }
}

async function files<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('kisumisu', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('drafts', { keyPath: 'id' })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', mode)
      const req = run(tx.objectStore('drafts'))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
const quietly = (p: Promise<unknown>) => void p.catch((e) => console.warn('[kisumisu] draft file', e))

export const loadDraft = <F>() => read<F>()

export function saveDraftForm(form: unknown) {
  const d = read()
  write({ id: d?.id ?? crypto.randomUUID(), file: d?.file ?? false, form })
}

export function saveDraftFile(media: { file: File; optimizedFrom?: number } | null) {
  const d = read()
  if (!d) return
  write({ ...d, file: !!media })
  quietly(
    media
      ? files('readwrite', (s) => s.put({ id: d.id, at: Date.now(), file: media.file, optimizedFrom: media.optimizedFrom } satisfies StoredFile))
      : files('readwrite', (s) => s.delete(d.id)),
  )
}

export async function loadDraftFile(id: string): Promise<{ file: File; optimizedFrom?: number } | null> {
  const all = (await files('readonly', (s) => s.getAll())) as StoredFile[]
  // left behind by tabs that were closed
  for (const f of all) if (f.id !== id && Date.now() - f.at > DAY) quietly(files('readwrite', (s) => s.delete(f.id)))
  return all.find((f) => f.id === id) ?? null
}

export function clearDraft() {
  const d = read()
  if (!d) return
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* storage blocked */
  }
  if (d.file) quietly(files('readwrite', (s) => s.delete(d.id)))
}
