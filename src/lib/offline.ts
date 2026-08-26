/**
 * طابور البيع بدون نت.
 *
 * الكشك بيعمل 150–200 عملية باليوم والنت بينقطع. كل عملية بيع بتنحفظ
 * محلياً بـ IndexedDB أول شي، وبعدين بتتزامن. الشاشة ما بتستنى الشبكة أبداً.
 *
 * الأمان من التكرار: كل عملية إلها client_uuid ثابت. دالة create_sale
 * بقاعدة البيانات بتفحصه — لو وصلها نفس المفتاح مرتين (مثلاً الشبكة تعلّقت
 * وأعدنا الإرسال)، بترجّع الفاتورة الأصلية بدل ما تسجّل عملية ثانية.
 */

import { supabase } from './supabase'

const DB_NAME = 'kiosk-deirawi'
const STORE = 'pending_sales'
const FAILED = 'failed_sales'
const DB_VERSION = 2

export interface PendingSale {
  client_uuid: string
  shop_id: string
  payload: unknown
  created_at: number
  attempts: number
  last_error?: string
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'client_uuid' })
      }
      if (!db.objectStoreNames.contains(FAILED)) {
        db.createObjectStore(FAILED, { keyPath: 'client_uuid' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
  store: string = STORE,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode)
        const req = fn(t.objectStore(store))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      }),
  )
}

export const queue = {
  add: (s: PendingSale) => tx('readwrite', (st) => st.put(s)),
  remove: (id: string) => tx('readwrite', (st) => st.delete(id)),
  all: () => tx<PendingSale[]>('readonly', (st) => st.getAll()),
  count: () => tx<number>('readonly', (st) => st.count()),
}

/** بيعات رفضتها القاعدة نهائياً — بتنشال من الطابور عشان ما تحشره */
export const failed = {
  add: (s: PendingSale) => tx('readwrite', (st) => st.put(s), FAILED),
  all: () => tx<PendingSale[]>('readonly', (st) => st.getAll(), FAILED),
  count: () => tx<number>('readonly', (st) => st.count(), FAILED),
  clear: (id: string) => tx('readwrite', (st) => st.delete(id), FAILED),
}

export function newUuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  // احتياط للمتصفحات القديمة
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/** يرسل عملية واحدة. يرجّع true لو انحفظت على السيرفر. */
async function push(s: PendingSale): Promise<boolean> {
  const { error } = await supabase.rpc('create_sale', {
    p_shop_id: s.shop_id,
    p_payload: s.payload,
  })

  if (!error) {
    await queue.remove(s.client_uuid)
    return true
  }

  // خطأ من القاعدة نفسها (مخزون ناقص، صلاحية، بيانات غلط) — إعادة المحاولة
  // ما رح تنفع أبداً. لازم تنشال من الطابور، وإلا بتحشر كل البيعات ورا
  // واحدة فاشلة وما بترفع ولا عملية بعدها.
  const permanent =
    (typeof error.code === 'string' && error.code.startsWith('P')) || s.attempts >= 8

  if (permanent) {
    await queue.remove(s.client_uuid)
    await failed.add({ ...s, attempts: s.attempts + 1, last_error: error.message })
    return true // نكمّل الطابور، ما نوقف
  }

  // خطأ شبكة مؤقّت — نزوّد العدّاد ونوقف لنحافظ على الترتيب
  await queue.add({ ...s, attempts: s.attempts + 1, last_error: error.message })
  return false
}

/** يفرّغ الطابور بالترتيب. آمن لو انندهت أكتر من مرة. */
let flushing = false
export async function flush(): Promise<{ sent: number; left: number; failed: number }> {
  if (flushing || !navigator.onLine) {
    return { sent: 0, left: await queue.count(), failed: await failed.count() }
  }
  flushing = true
  let sent = 0
  try {
    const items = (await queue.all()).sort((a, b) => a.created_at - b.created_at)
    for (const item of items) {
      const ok = await push(item)
      if (ok) sent++
      else break // النت راح — نوقف ونكمّل لاحقاً
    }
  } finally {
    flushing = false
  }
  return { sent, left: await queue.count(), failed: await failed.count() }
}

/** يسجّل عملية بيع: محلياً أولاً، وبعدها محاولة إرسال فورية. */
export async function recordSale(shop_id: string, payload: Record<string, unknown>) {
  const client_uuid = (payload.client_uuid as string) || newUuid()
  await queue.add({
    client_uuid,
    shop_id,
    payload: { ...payload, client_uuid },
    created_at: Date.now(),
    attempts: 0,
  })
  flush().catch(() => {})
  return client_uuid
}

/** يشغّل المزامنة عند رجوع النت وكل دقيقة. */
export function startSync(onChange?: (left: number, failed: number) => void) {
  const run = async () => {
    const r = await flush()
    onChange?.(r.left, r.failed)
  }
  window.addEventListener('online', run)
  const timer = window.setInterval(run, 60_000)
  run()
  return () => {
    window.removeEventListener('online', run)
    clearInterval(timer)
  }
}
