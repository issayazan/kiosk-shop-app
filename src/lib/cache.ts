import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Product, PriceGroup } from './types'

/**
 * كاش مشترك بين الشاشات.
 *
 * قبله: كل مرة يتنقّل بين «بيع» و«بضاعة» و«أصناف» كانت الشاشة تفضى
 * وتعمل استعلام من جديد — تأخير محسوس مع كل ضغطة على شريط التنقّل.
 *
 * بعده: البيانات المحمّلة بتظهر فوراً، والتحديث بيصير بالخلفية.
 */

interface Cache {
  products: Product[] | null
  groups: PriceGroup[] | null
  at: number
}

const cache: Cache = { products: null, groups: null, at: 0 }
const listeners = new Set<() => void>()

const STALE_MS = 30_000

function notify() {
  listeners.forEach((l) => l())
}

/** يعدّل الكاش محلياً بدون رحلة للسيرفر (مثلاً خصم مخزون بعد بيعة) */
export function patchProducts(fn: (p: Product[]) => Product[]) {
  if (!cache.products) return
  cache.products = fn(cache.products)
  notify()
}

export function invalidate() {
  cache.at = 0
}

async function fetchAll() {
  const [p, g] = await Promise.all([
    supabase
      .from('products')
      .select('*, product_sale_units(*)')
      .eq('active', true)
      .order('sales_rank', { ascending: false }),
    supabase.from('price_groups').select('*').order('sort_order'),
  ])
  cache.products = (p.data as Product[]) ?? []
  cache.groups = (g.data as PriceGroup[]) ?? []
  cache.at = Date.now()
  notify()
}

let inflight: Promise<void> | null = null

export function useCatalog(enabled: boolean) {
  const [, force] = useState(0)

  useEffect(() => {
    const l = () => force((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    const fresh = Date.now() - cache.at < STALE_MS
    if (fresh && cache.products) return
    if (!inflight) {
      inflight = fetchAll().finally(() => {
        inflight = null
      })
    }
  }, [enabled])

  const refresh = useCallback(async () => {
    cache.at = 0
    if (!inflight) {
      inflight = fetchAll().finally(() => {
        inflight = null
      })
    }
    await inflight
  }, [])

  return {
    products: cache.products,
    groups: cache.groups,
    // «بيحمّل» فقط لما ما في ولا بيانات محفوظة — مش مع كل تنقّل
    loading: cache.products === null,
    refresh,
  }
}
