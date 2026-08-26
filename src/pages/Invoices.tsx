import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money, qty as fmtQty } from '../lib/format'
import { invalidate } from '../lib/cache'

/**
 * الفواتير والمرتجعات.
 *
 * البيع بالكشك سريع والغلط وارد — حبة زيادة، صنف غلط، زبون رجّع.
 * المرتجع بيرجّع الكمية للمخزون ويعكس الربح **بالتكلفة المجمّدة وقت
 * البيع الأصلي**، مش بالتكلفة الحالية، وإلا بتطلع أرباح وهمية لو كانت
 * التكلفة تغيّرت بين البيع والإرجاع.
 */

interface Line {
  id: string
  qty_base: number
  qty_units: number
  line_total: number
  products: { name: string } | null
  product_sale_units: { name: string } | null
  returned?: number
}

interface Sale {
  id: string
  invoice_no: number
  total: number
  payment_type: 'cash' | 'debt'
  created_at: string
  customers: { name: string } | null
}

export default function Invoices() {
  const { shopId } = useAuth()
  const [sales, setSales] = useState<Sale[]>([])
  const [open, setOpen] = useState<Sale | null>(null)
  const [loading, setLoading] = useState(true)

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('sales')
      .select('id, invoice_no, total, payment_type, created_at, customers(name)')
      .order('created_at', { ascending: false })
      .limit(60)
    setSales((data as unknown as Sale[]) ?? [])
    setLoading(false)
  }
  useEffect(() => {
    if (shopId) load()
  }, [shopId])

  if (loading) return <p className="p-8 text-center text-muted">جاري التحميل…</p>

  return (
    <div className="px-4">
      <p className="mb-3 text-sm text-muted">آخر ٦٠ فاتورة. اضغط على وحدة لإرجاع صنف منها.</p>
      <div className="space-y-1.5">
        {sales.map((s) => (
          <button
            key={s.id}
            onClick={() => setOpen(s)}
            className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3 text-right"
          >
            <span className="min-w-0">
              <span className="block text-sm font-medium tnum">
                #{s.invoice_no}
                {s.customers?.name && (
                  <span className="mr-2 font-normal text-muted">{s.customers.name}</span>
                )}
              </span>
              <span className="text-xs text-muted">
                {new Date(s.created_at).toLocaleString('ar', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {s.payment_type === 'debt' && <span className="mr-2 text-clay">دين</span>}
              </span>
            </span>
            <span className="font-mono tnum font-semibold">{money(s.total)}</span>
          </button>
        ))}
        {sales.length === 0 && <p className="py-14 text-center text-muted">ما في فواتير بعد.</p>}
      </div>

      {open && (
        <SaleSheet
          sale={open}
          shopId={shopId!}
          onClose={() => setOpen(null)}
          onReturned={async () => {
            setOpen(null)
            invalidate()
            await load()
          }}
        />
      )}
    </div>
  )
}

function SaleSheet({
  sale,
  shopId,
  onClose,
  onReturned,
}: {
  sale: Sale
  shopId: string
  onClose: () => void
  onReturned: () => void
}) {
  const [lines, setLines] = useState<Line[]>([])
  const [pick, setPick] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      const [l, r] = await Promise.all([
        supabase
          .from('sale_items')
          .select('id, qty_base, qty_units, line_total, products(name), product_sale_units(name)')
          .eq('sale_id', sale.id),
        supabase.from('sale_return_items').select('sale_item_id, qty_base'),
      ])
      const returned = new Map<string, number>()
      for (const x of (r.data ?? []) as any[]) {
        returned.set(x.sale_item_id, (returned.get(x.sale_item_id) ?? 0) + Number(x.qty_base))
      }
      setLines(
        ((l.data ?? []) as unknown as Line[]).map((x) => ({
          ...x,
          returned: returned.get(x.id) ?? 0,
        })),
      )
    })()
  }, [sale.id])

  async function submit() {
    const items = Object.entries(pick)
      .map(([sale_item_id, v]) => ({ sale_item_id, qty_base: Number(v) }))
      .filter((x) => x.qty_base > 0)
    if (!items.length) return
    setBusy(true)
    setErr(null)
    const { error } = await supabase.rpc('create_return', {
      p_shop_id: shopId,
      p_payload: { sale_id: sale.id, items, note: 'مرتجع من التطبيق' },
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    onReturned()
  }

  const any = Object.values(pick).some((v) => Number(v) > 0)

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="text-xl font-bold tnum">فاتورة #{sale.invoice_no}</h2>
        <p className="mt-1 text-sm text-muted tnum">
          {money(sale.total)} · {sale.payment_type === 'debt' ? 'على الدفتر' : 'كاش'}
        </p>

        <div className="mt-4 space-y-2">
          {lines.map((l) => {
            const left = l.qty_base - (l.returned ?? 0)
            return (
              <div key={l.id} className="rounded-xl border border-line bg-card p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">
                    {l.products?.name}
                    {l.product_sale_units?.name && (
                      <span className="text-muted"> · {l.product_sale_units.name}</span>
                    )}
                  </span>
                  <span className="font-mono tnum text-sm">{money(l.line_total)}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted tnum">
                  مباع {fmtQty(l.qty_base)}
                  {(l.returned ?? 0) > 0 && ` · مرتجع سابقاً ${fmtQty(l.returned!)}`}
                </p>
                {left > 0 ? (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      value={pick[l.id] ?? ''}
                      onChange={(e) => setPick((p) => ({ ...p, [l.id]: e.target.value }))}
                      inputMode="decimal"
                      placeholder="كمية الإرجاع"
                      className="field font-mono tnum !py-2 !text-base flex-1"
                    />
                    <button
                      onClick={() => setPick((p) => ({ ...p, [l.id]: String(left) }))}
                      className="btn-ghost !py-2 text-xs"
                    >
                      الكل
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-pine">مرتجع بالكامل</p>
                )}
                {Number(pick[l.id]) > left && (
                  <p className="mt-1 text-xs text-clay tnum">
                    أكبر من المتبقّي ({fmtQty(left)})
                  </p>
                )}
              </div>
            )
          })}
        </div>

        {err && <p className="mt-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>}

        <button onClick={submit} disabled={busy || !any} className="btn-primary mt-4 w-full">
          {busy ? 'جاري الحفظ…' : 'ثبّت المرتجع'}
        </button>
        <p className="mt-2 text-center text-xs text-muted">
          الكمية بترجع للمخزون والربح بينعكس بالتكلفة الأصلية.
        </p>
      </div>
    </div>
  )
}
