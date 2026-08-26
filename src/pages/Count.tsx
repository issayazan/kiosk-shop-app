import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money, qty as fmtQty, unitLabel } from '../lib/format'
import { invalidate } from '../lib/cache'
import type { Product } from '../lib/types'

/**
 * الجرد.
 *
 * هون بينكشف الفاقد: الفرق بين اللي بيقوله النظام واللي موجود فعلاً.
 * للبنزين تحديداً هاد الشي بيمسك التسريب والتعبئة الزائدة — وبدونه
 * ممكن يضيع منه لترات كل شهر وهو ما بينتبه.
 */
export default function Count({
  products,
  onDone,
}: {
  products: Product[]
  onDone: () => Promise<void> | void
}) {
  const { shopId } = useAuth()
  const [target, setTarget] = useState<Product | null>(null)
  const [counted, setCounted] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const n = Number(counted)
  const valid = counted.trim() !== '' && !Number.isNaN(n) && n >= 0
  const diff = target && valid ? n - target.stock_base : 0
  const diffCost = target && valid ? diff * target.avg_cost_base : 0

  async function apply() {
    if (!target || !valid) return
    setBusy(true)
    const { error } = await supabase.rpc('apply_stock_count', {
      p_shop_id: shopId,
      p_payload: { product_id: target.id, counted_base: n, note: 'جرد من التطبيق' },
    })
    setBusy(false)
    if (error) {
      setMsg(error.message)
      return
    }
    invalidate()
    setTarget(null)
    setCounted('')
    setMsg(
      diff === 0
        ? 'الجرد مطابق — ما في فاقد'
        : `انسجّل فرق ${fmtQty(Math.abs(diff))} بقيمة ${money(Math.abs(diffCost))}`,
    )
    setTimeout(() => setMsg(null), 3500)
    await onDone()
  }

  return (
    <div className="px-4 pt-4">
      <p className="mb-4 text-sm text-muted">
        عُدّ الموجود فعلاً وأدخل الرقم. الفرق بينسجّل كفاقد وبينصحّح المخزون.
      </p>

      <div className="space-y-2">
        {products.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              setTarget(p)
              setCounted('')
            }}
            className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3.5 text-right"
          >
            <span className="font-medium">{p.name}</span>
            <span className="text-sm text-muted tnum">
              النظام: {fmtQty(p.stock_base)} {unitLabel[p.base_unit]}
            </span>
          </button>
        ))}
      </div>

      {target && (
        <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
          <button
            className="absolute inset-0 bg-ink/40"
            onClick={() => setTarget(null)}
            aria-label="إغلاق"
          />
          <div className="relative w-full rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
            <h2 className="text-xl font-bold">{target.name}</h2>
            <p className="mt-1 text-sm text-muted tnum">
              النظام بيقول {fmtQty(target.stock_base)} {unitLabel[target.base_unit]}
            </p>

            <label className="mt-4 block">
              <span className="mb-1.5 block text-sm font-medium">
                كم {unitLabel[target.base_unit]} موجود فعلاً؟
              </span>
              <input
                autoFocus
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
                inputMode="decimal"
                className="field font-mono tnum text-2xl"
                placeholder="0"
              />
            </label>

            {valid && diff !== 0 && (
              <div
                className={`mt-3 rounded-xl px-4 py-3 text-sm ${
                  diff < 0 ? 'bg-clay-light text-clay' : 'bg-pine-light text-pine'
                }`}
              >
                <p className="font-semibold tnum">
                  {diff < 0 ? 'ناقص' : 'زايد'} {fmtQty(Math.abs(diff))}{' '}
                  {unitLabel[target.base_unit]} — {money(Math.abs(diffCost))}
                </p>
                {diff < 0 && (
                  <p className="mt-0.5 text-xs">
                    فاقد أو تسريب أو تعبئة زيادة. رح ينسجّل ويتخصم من الربح.
                  </p>
                )}
              </div>
            )}
            {valid && diff === 0 && (
              <p className="mt-3 rounded-xl bg-pine-light px-4 py-3 text-sm text-pine">
                مطابق تماماً — ما في فاقد.
              </p>
            )}

            <button onClick={apply} disabled={!valid || busy} className="btn-primary mt-4 w-full">
              {busy ? 'جاري الحفظ…' : 'ثبّت الجرد'}
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="fixed bottom-28 left-1/2 z-40 max-w-[90%] -translate-x-1/2 rounded-xl bg-ink px-5 py-3 text-center text-sm text-white shadow-lg">
          {msg}
        </div>
      )}
    </div>
  )
}
