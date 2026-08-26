import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money, qty as fmtQty, unitLabel } from '../lib/format'
import { invalidate } from '../lib/cache'
import Count from './Count'
import Suppliers from './Suppliers'
import type { Product } from '../lib/types'

/**
 * إدخال بضاعة.
 *
 * النموذج بيتغيّر حسب نمط المنتج، وبيعرض التكلفة المحسوبة والمتوسط الجديد
 * *قبل* الحفظ — عشان يمسك الأخطاء وهو لسا قادر يصلّحها.
 */

type Mode = 'by_total' | 'by_unit_cost' | 'by_profit'

interface Line {
  key: string
  product: Product
  mode: Mode
  qty_base: number
  total_cost: number
  unit_cost: number
  units_per_pack?: number
  packs_count?: number
}

export default function Stock() {
  const { shopId } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'in' | 'count' | 'sup'>('in')
  // المورد وطريقة الدفع للدفعة الحالية
  const [supplierId, setSupplierId] = useState('')
  const [onCredit, setOnCredit] = useState(false)
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([])

  async function load() {
    const { data } = await supabase
      .from('products')
      .select('*, product_sale_units(*)')
      .eq('active', true)
      .order('name')
    setProducts((data as Product[]) ?? [])
    const { data: sup } = await supabase.from('suppliers').select('id, name').order('name')
    setSuppliers(sup ?? [])
    setLoading(false)
  }
  useEffect(() => {
    if (shopId) load()
  }, [shopId])

  const total = useMemo(() => lines.reduce((s, l) => s + l.total_cost, 0), [lines])

  async function save() {
    if (!shopId || !lines.length) return
    setBusy(true)
    const { error } = await supabase.rpc('create_purchase', {
      p_shop_id: shopId,
      p_payload: {
        supplier_id: supplierId || null,
        payment_type: onCredit ? 'credit' : 'cash',
        // بالأجل المدفوع صفر ⇒ المبلغ بيتقيّد دين على المتجر للمورد
        paid: onCredit ? 0 : lines.reduce((a, l) => a + l.total_cost, 0),
        // الواجهة اشتقّت التكلفة أصلاً (البيع − الربح)، فمنبعتها كتكلفة
        // وحدة مباشرة. أبسط وأقل عرضة للاختلاف عن اللي شافه بالمعاينة.
        items: lines.map((l) => ({
          product_id: l.product.id,
          entry_mode: l.mode === 'by_profit' ? 'by_unit_cost' : l.mode,
          qty_base: l.qty_base,
          total_cost: l.total_cost,
          unit_cost_base: l.unit_cost,
          units_per_pack: l.units_per_pack ?? null,
          packs_count: l.packs_count ?? null,
        })),
      },
    })
    setBusy(false)
    if (error) {
      setToast(error.message)
      setTimeout(() => setToast(null), 5000)
      return
    }
    setLines([])
    setSupplierId('')
    setOnCredit(false)
    invalidate() // التكاليف والمخزون تغيّروا — شاشة البيع لازم تحدّث
    await load()
    setToast('انحفظت البضاعة والتكاليف انحدّثت')
    setTimeout(() => setToast(null), 2500)
  }

  if (loading) return <div className="p-8 text-center text-muted">جاري التحميل…</div>

  return (
    <div className="pb-32">
      <div className="flex gap-2 px-4 pt-4">
        <button onClick={() => setTab('in')}
          className={`tap flex-1 rounded-xl py-3 font-semibold ${tab === 'in' ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
          إدخال بضاعة
        </button>
        <button onClick={() => setTab('count')}
          className={`tap flex-1 rounded-xl py-3 font-semibold ${tab === 'count' ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
          جرد
        </button>
        <button onClick={() => setTab('sup')}
          className={`tap flex-1 rounded-xl py-3 font-semibold ${tab === 'sup' ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
          موردين
        </button>
      </div>

      {tab === 'count' ? (
        <Count products={products} onDone={load} />
      ) : tab === 'sup' ? (
        <Suppliers />
      ) : (
      <>
      <div className="px-4 pt-4">
        <p className="text-sm text-muted">
          سجّل كل دفعة بتيجي. من هون بتتحسب تكلفتك وربحك.
        </p>
        <button onClick={() => setPicking(true)} className="btn-primary mt-4 w-full">
          + ضيف صنف
        </button>
      </div>

      {lines.length > 0 && (
        <div className="mt-5 px-4">
          <h3 className="mb-2 text-sm font-semibold text-muted">الدفعة الحالية</h3>
          <div className="space-y-2">
            {lines.map((l) => (
              <div key={l.key} className="rounded-xl border border-line bg-card p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-semibold">{l.product.name}</span>
                  <button
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    className="text-sm text-clay"
                  >
                    شيل
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted tnum">
                  <span>
                    {fmtQty(l.qty_base)} {unitLabel[l.product.base_unit]}
                  </span>
                  <span>المبلغ {money(l.total_cost)}</span>
                  <span className="text-pine font-medium">
                    التكلفة {money(l.unit_cost)}/{unitLabel[l.product.base_unit]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {picking && (
        <Sheet title="اختار الصنف" onClose={() => setPicking(false)}>
          <ProductPicker
            products={products}
            onPick={(p) => {
              setPicking(false)
              setEditing(p)
            }}
          />
        </Sheet>
      )}

      {editing && (
        <Sheet title={editing.name} onClose={() => setEditing(null)}>
          <LineForm
            product={editing}
            onAdd={(l) => {
              setLines((ls) => [...ls, l])
              setEditing(null)
            }}
          />
        </Sheet>
      )}

      {lines.length > 0 && (
        <div className="mt-5 space-y-2 px-4">
          <h3 className="text-sm font-semibold text-muted">من مين؟</h3>
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="field"
          >
            <option value="">بدون مورد محدّد</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setOnCredit(false)}
              className={`tap rounded-xl py-3 text-sm font-semibold ${!onCredit ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
              دفعت كاش
            </button>
            <button onClick={() => supplierId && setOnCredit(true)}
              disabled={!supplierId}
              className={`tap rounded-xl py-3 text-sm font-semibold disabled:opacity-40 ${onCredit ? 'bg-clay text-white' : 'border border-line bg-card text-muted'}`}>
              على الحساب
            </button>
          </div>
          {!supplierId && (
            <p className="text-xs text-muted">اختار مورد عشان تقدر تسجّلها على الحساب.</p>
          )}
        </div>
      )}

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-card p-3 shadow-tape pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button onClick={save} disabled={busy} className="btn-primary w-full tnum">
            {busy ? 'جاري الحفظ…' : `احفظ الدفعة — ${money(total)}`}
          </button>
        </div>
      )}

      </>
      )}

      {toast && (
        <div className="fixed bottom-28 left-1/2 z-40 max-w-[90%] -translate-x-1/2 rounded-xl bg-ink px-5 py-3 text-center text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}

function ProductPicker({
  products,
  onPick,
}: {
  products: Product[]
  onPick: (p: Product) => void
}) {
  const [q, setQ] = useState('')
  const list = products.filter((p) => p.name.includes(q))
  return (
    <>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="دوّر باسم الصنف"
        className="field mb-3"
      />
      <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
        {list.map((p) => (
          <button
            key={p.id}
            onClick={() => onPick(p)}
            className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3 text-right"
          >
            <span>
              <span className="font-medium">{p.name}</span>
              {!p.cost_entered && (
                <span className="mr-2 rounded bg-brass-light px-1.5 py-0.5 text-[10px] text-brass">
                  بدون تكلفة
                </span>
              )}
            </span>
            <span className="text-xs text-muted tnum">
              {fmtQty(p.stock_base)} {unitLabel[p.base_unit]}
            </span>
          </button>
        ))}
        {list.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">ما في صنف بهالاسم.</p>
        )}
      </div>
    </>
  )
}

function LineForm({ product, onAdd }: { product: Product; onAdd: (l: Line) => void }) {
  const isBulk = product.unit_type === 'bulk'
  const [mode, setMode] = useState<Mode>(isBulk ? 'by_total' : 'by_total')

  // by_total للسائب
  const [amount, setAmount] = useState('')
  const [quantity, setQuantity] = useState('')
  // by_total بالكراتين
  const [packs, setPacks] = useState('')
  const [perPack, setPerPack] = useState('')
  // by_profit
  const [salePrice, setSalePrice] = useState(
    String(product.product_sale_units[0]?.sale_price ?? ''),
  )
  const [profit, setProfit] = useState('')

  const n = (s: string) => (s.trim() === '' ? NaN : Number(s))
  const u = unitLabel[product.base_unit]

  const calc = useMemo(() => {
    if (mode === 'by_profit') {
      const q = n(quantity)
      const sp = n(salePrice)
      const pr = n(profit)
      if (!(q > 0) || !(sp > 0) || !(pr >= 0)) return null
      if (pr >= sp) return { error: 'الربح لازم يكون أقل من سعر البيع' }
      const uc = sp - pr
      return { qty_base: q, unit_cost: uc, total_cost: uc * q }
    }
    if (isBulk) {
      const q = n(quantity)
      const a = n(amount)
      if (!(q > 0)) return { error: 'لازم تدخل الكمية — بدونها ما في تكلفة ولا ربح' }
      if (!(a > 0)) return null
      return { qty_base: q, unit_cost: a / q, total_cost: a }
    }
    // كراتين
    const pk = n(packs)
    const pp = n(perPack)
    const a = n(amount)
    if (!(pk > 0) || !(pp > 0) || !(a > 0)) return null
    const q = pk * pp
    return { qty_base: q, unit_cost: a / q, total_cost: a, packs_count: pk, units_per_pack: pp }
  }, [mode, amount, quantity, packs, perPack, salePrice, profit, isBulk])

  // المتوسط المرجّح الجديد — نفس معادلة قاعدة البيانات، للعرض فقط
  const newAvg = useMemo(() => {
    if (!calc || 'error' in calc) return null
    const old = Math.max(product.stock_base, 0)
    const oldCost = (product as any).avg_cost_base ?? 0
    return (old * oldCost + calc.qty_base * calc.unit_cost) / (old + calc.qty_base)
  }, [calc, product])

  const ok = calc && !('error' in calc)

  return (
    <div className="space-y-4">
      {!isBulk && (
        <div className="grid grid-cols-2 gap-2">
          <ModeBtn active={mode === 'by_total'} onClick={() => setMode('by_total')}>
            كرتونة بمبلغ
          </ModeBtn>
          <ModeBtn active={mode === 'by_profit'} onClick={() => setMode('by_profit')}>
            بالربح
          </ModeBtn>
        </div>
      )}

      {mode === 'by_profit' ? (
        <>
          <Field label={`الكمية (${u})`} value={quantity} onChange={setQuantity} />
          <Field label="سعر البيع للحبة" value={salePrice} onChange={setSalePrice} />
          <Field label="الربح للحبة" value={profit} onChange={setProfit} />
        </>
      ) : isBulk ? (
        <>
          <Field
            label={`الكمية بالـ${u}`}
            value={quantity}
            onChange={setQuantity}
            hint={`لازم تعرف كم ${u} إجاك — بدونها ما بنقدر نحسب ربحك`}
          />
          <Field label="المبلغ الكلي المدفوع" value={amount} onChange={setAmount} />
        </>
      ) : (
        <>
          <Field label="عدد الكراتين" value={packs} onChange={setPacks} />
          <Field label="كم حبة بالكرتونة" value={perPack} onChange={setPerPack} />
          <Field label="المبلغ الكلي المدفوع" value={amount} onChange={setAmount} />
        </>
      )}

      {calc && 'error' in calc && (
        <p className="rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{calc.error}</p>
      )}

      {ok && (
        <div className="rounded-xl bg-pine-light p-4 text-sm">
          <div className="flex justify-between py-0.5">
            <span className="text-muted">الكمية</span>
            <span className="font-mono tnum">
              {fmtQty(calc.qty_base)} {u}
            </span>
          </div>
          <div className="flex justify-between py-0.5">
            <span className="text-muted">تكلفة الـ{u}</span>
            <span className="font-mono tnum font-semibold text-pine">
              {money(calc.unit_cost)}
            </span>
          </div>
          {newAvg !== null && product.stock_base > 0 && (
            <div className="mt-1.5 flex justify-between border-t border-pine/15 pt-1.5">
              <span className="text-muted">تكلفتك بعد الخلط</span>
              <span className="font-mono tnum font-semibold text-pine">{money(newAvg)}</span>
            </div>
          )}
        </div>
      )}

      <button
        disabled={!ok}
        onClick={() =>
          ok &&
          onAdd({
            key: `${product.id}-${Date.now()}`,
            product,
            mode,
            qty_base: calc.qty_base,
            total_cost: Math.round(calc.total_cost * 100) / 100,
            unit_cost: calc.unit_cost,
            units_per_pack: (calc as any).units_per_pack,
            packs_count: (calc as any).packs_count,
          })
        }
        className="btn-primary w-full"
      >
        ضيف للدفعة
      </button>
    </div>
  )
}

function ModeBtn({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`tap rounded-xl px-3 py-2.5 text-sm font-semibold ${
        active ? 'bg-pine text-white' : 'border border-line bg-card text-muted'
      }`}
    >
      {children}
    </button>
  )
}

function Field({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        className="field font-mono tnum"
        placeholder="0"
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[88vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-4 text-xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  )
}
