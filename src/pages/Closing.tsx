import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'

/**
 * تقفيل اليومية.
 *
 * بيقارن المتوقّع بالمعدود. الفرق هو الرقم اللي بيكشف الأخطاء —
 * بيعة ما انسجّلت، فكّة غلط، أو مصروف طلع من الدرج بدون تسجيل.
 */
export default function Closing({ shopId, onClose }: { shopId: string; onClose: () => void }) {
  const [cashSales, setCashSales] = useState(0)
  const [collected, setCollected] = useState(0)
  const [expenses, setExpenses] = useState(0)
  const [opening, setOpening] = useState('')
  const [countedCash, setCountedCash] = useState('')
  const [saved, setSaved] = useState<{ diff: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const from = today.toISOString()

  useEffect(() => {
    ;(async () => {
      const [s, p, e, prev] = await Promise.all([
        supabase.from('sales').select('total').eq('payment_type', 'cash').gte('created_at', from),
        supabase.from('debt_payments').select('amount, is_forgiven').gte('created_at', from),
        supabase.from('expenses').select('amount').gte('created_at', from),
        supabase
          .from('cash_closings')
          .select('counted_cash')
          .order('business_date', { ascending: false })
          .limit(1),
      ])
      setCashSales((s.data ?? []).reduce((a: number, x: any) => a + Number(x.total), 0))
      setCollected(
        (p.data ?? [])
          .filter((x: any) => !x.is_forgiven)
          .reduce((a: number, x: any) => a + Number(x.amount), 0),
      )
      setExpenses((e.data ?? []).reduce((a: number, x: any) => a + Number(x.amount), 0))
      // رصيد بداية اليوم = المعدود بآخر تقفيلة
      if (prev.data?.[0]) setOpening(String(prev.data[0].counted_cash))
      setLoading(false)
    })()
  }, [])

  const open = Number(opening) || 0
  const expected = open + cashSales + collected - expenses
  const counted = Number(countedCash)
  const diff = countedCash.trim() === '' ? null : counted - expected

  async function save() {
    if (diff === null) return
    setBusy(true)
    setErr(null)
    const { error } = await supabase.from('cash_closings').upsert(
      {
        shop_id: shopId,
        business_date: new Date().toISOString().slice(0, 10),
        opening_cash: open,
        cash_sales: cashSales,
        debt_collected: collected,
        cash_expenses: expenses,
        expected_cash: expected,
        counted_cash: counted,
        difference: diff,
      },
      { onConflict: 'shop_id,business_date' },
    )
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    setSaved({ diff })
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-4 text-xl font-bold">تقفيل اليومية</h2>

        {loading ? (
          <p className="py-8 text-center text-muted">جاري الحساب…</p>
        ) : saved ? (
          <div className="py-6 text-center">
            <p className="text-lg font-semibold">انحفظت التقفيلة</p>
            <p
              className={`font-mono tnum mt-2 text-3xl font-bold ${
                saved.diff === 0 ? 'text-pine' : 'text-clay'
              }`}
            >
              {saved.diff === 0
                ? 'مضبوط تماماً'
                : `${saved.diff > 0 ? 'زايد' : 'ناقص'} ${money(Math.abs(saved.diff))}`}
            </p>
            <button onClick={onClose} className="btn-primary mt-6 w-full">
              تمام
            </button>
          </div>
        ) : (
          <>
            <label className="mb-3 block">
              <span className="mb-1.5 block text-sm font-medium">كاش بداية اليوم</span>
              <input
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
                inputMode="decimal"
                className="field font-mono tnum"
                placeholder="0"
              />
            </label>

            <div className="mb-4 rounded-xl border border-line bg-card p-4 text-sm">
              <Row label="مبيعات كاش اليوم" value={cashSales} />
              <Row label="مقبوضات دين" value={collected} />
              <Row label="مصاريف" value={-expenses} />
              <div className="mt-2 flex justify-between border-t border-line pt-2 font-semibold">
                <span>المتوقّع بالدرج</span>
                <span className="font-mono tnum">{money(expected)}</span>
              </div>
            </div>

            <label className="mb-3 block">
              <span className="mb-1.5 block text-sm font-medium">كم عدّيت بالدرج فعلاً؟</span>
              <input
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                inputMode="decimal"
                className="field font-mono tnum text-2xl"
                placeholder="0"
              />
            </label>

            {diff !== null && (
              <div
                className={`mb-4 rounded-xl px-4 py-3 text-sm ${
                  diff === 0 ? 'bg-pine-light text-pine' : 'bg-clay-light text-clay'
                }`}
              >
                <p className="font-semibold tnum">
                  {diff === 0
                    ? 'مضبوط تماماً'
                    : `${diff > 0 ? 'زايد' : 'ناقص'} ${money(Math.abs(diff))}`}
                </p>
                {diff !== 0 && (
                  <p className="mt-0.5 text-xs">
                    غالباً بيعة ما انسجّلت، فكّة غلط، أو مصروف طلع بدون تسجيل.
                  </p>
                )}
              </div>
            )}

            {err && (
              <p className="mb-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>
            )}

            <button
              onClick={save}
              disabled={busy || diff === null}
              className="btn-primary w-full"
            >
              {busy ? 'جاري الحفظ…' : 'احفظ التقفيلة'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between py-0.5">
      <span className="text-muted">{label}</span>
      <span className={`font-mono tnum ${value < 0 ? 'text-clay' : ''}`}>{money(value)}</span>
    </div>
  )
}
