import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { recordSale, newUuid } from '../lib/offline'
import { useCatalog, patchProducts } from '../lib/cache'
import { money, qty as fmtQty, unitLabel } from '../lib/format'
import type { Product, PriceGroup, SaleUnit, CartLine, Customer } from '../lib/types'

/**
 * شاشة البيع.
 *
 * القاعدة الحاكمة: البيع يخلص بنقرتين. تبويب السعر ← الصنف.
 * تبويب السعر لحاله ما بكفّي لأن متابعة المخزون كاملة — لازم نعرف
 * أي شبس انباع بالضبط، مش بس "حبة بشيكل".
 */
export default function POS() {
  const { shopId } = useAuth()
  const { products: cached, groups: cachedGroups, loading } = useCatalog(!!shopId)
  const products: Product[] = cached ?? []
  const groups: PriceGroup[] = cachedGroups ?? []
  const [tab, setTab] = useState<string>('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [picker, setPicker] = useState<Product | null>(null)
  const [checkout, setCheckout] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // أول تبويب متاح، بدون ما نضيّع اختياره لو حدّثت البيانات بالخلفية
  useEffect(() => {
    if (!tab && groups.length) setTab(groups[0].id)
  }, [groups, tab])

  const bulk = useMemo(() => products.filter((p) => p.unit_type === 'bulk'), [products])

  const shown = useMemo(() => {
    if (tab === 'bulk') return bulk
    if (tab === 'all') return products.filter((p) => p.unit_type === 'piece')
    return products.filter((p) => p.unit_type === 'piece' && p.price_group_id === tab)
  }, [tab, products, bulk])

  const total = useMemo(
    () => cart.reduce((s, l) => s + l.qty * l.unit.sale_price, 0),
    [cart],
  )

  function defaultUnit(p: Product): SaleUnit | undefined {
    return p.product_sale_units.find((u) => u.is_default) ?? p.product_sale_units[0]
  }

  function addLine(p: Product, u: SaleUnit, step = 1) {
    setCart((c) => {
      const key = `${p.id}:${u.id}`
      const i = c.findIndex((l) => l.key === key)
      if (i >= 0) {
        const next = [...c]
        const q = next[i].qty + step
        if (q <= 0) return next.filter((_, j) => j !== i)
        next[i] = { ...next[i], qty: q }
        return next
      }
      return step > 0 ? [...c, { key, product: p, unit: u, qty: step }] : c
    })
  }

  function tapProduct(p: Product) {
    // منتج بأكثر من حجم (بنزين، معسل) بدّه اختيار الحجم أولاً
    if (p.product_sale_units.length > 1) {
      setPicker(p)
      return
    }
    const u = defaultUnit(p)
    if (u) addLine(p, u)
  }

  async function submit(paymentType: 'cash' | 'debt', customerId?: string) {
    // قفل ضد الضغط المزدوج: بدونه ضغطتين سريعتين على «كاش» بتسجّل بيعتين
    // بمفتاحين مختلفين، فحماية التكرار بالقاعدة ما بتمسكها.
    if (!shopId || cart.length === 0 || saving) return
    setSaving(true)
    const payload = {
      client_uuid: newUuid(),
      payment_type: paymentType,
      customer_id: customerId ?? null,
      paid: 0,
      items: cart.map((l) => ({
        product_id: l.product.id,
        sale_unit_id: l.unit.id,
        qty_units: l.qty,
      })),
    }
    await recordSale(shopId, payload)

    // خصم محلي للمخزون: الشاشة ما بتستنى السيرفر
    patchProducts((ps) =>
      ps.map((p) => {
        const lines = cart.filter((l) => l.product.id === p.id)
        if (!lines.length) return p
        const used = lines.reduce((s, l) => s + l.qty * l.unit.factor, 0)
        return { ...p, stock_base: p.stock_base - used }
      }),
    )

    setToast(paymentType === 'debt' ? `انسجّل دين ${money(total)}` : `انباع ${money(total)}`)
    setTimeout(() => setToast(null), 2200)
    setCart([])
    setCheckout(false)
    setSaving(false)
  }

  if (loading) {
    return <div className="p-8 text-center text-muted">جاري التحميل…</div>
  }

  return (
    <div className="pb-32">
      {/* تبويبات الأسعار */}
      <div className="sticky top-0 z-20 bg-paper/95 backdrop-blur border-b border-line">
        <div className="flex gap-2 overflow-x-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {groups.map((g) => (
            <TabBtn key={g.id} active={tab === g.id} onClick={() => setTab(g.id)}>
              {g.name}
            </TabBtn>
          ))}
          {bulk.length > 0 && (
            <TabBtn active={tab === 'bulk'} onClick={() => setTab('bulk')} accent>
              بنزين ومعسل
            </TabBtn>
          )}
          <TabBtn active={tab === 'all'} onClick={() => setTab('all')}>
            الكل
          </TabBtn>
        </div>
      </div>

      {/* شبكة الأصناف */}
      <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3">
        {shown.map((p) => {
          const u = defaultUnit(p)
          const many = p.product_sale_units.length > 1
          const out = !p.allow_negative && p.stock_base <= 0
          return (
            <button
              key={p.id}
              onClick={() => tapProduct(p)}
              disabled={out}
              className={`tap rounded-2xl border p-3.5 text-right min-h-[92px] flex flex-col justify-between
                ${out ? 'border-line bg-line/30 opacity-50' : 'border-line bg-card active:border-pine'}`}
            >
              <span className="font-semibold leading-snug">{p.name}</span>
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono tnum text-pine font-semibold text-lg">
                  {many ? 'أحجام' : u ? money(u.sale_price) : '—'}
                </span>
                <span className="text-xs text-muted tnum">
                  {out ? 'خلص' : `${fmtQty(p.stock_base)} ${unitLabel[p.base_unit]}`}
                </span>
              </span>
              {!p.cost_entered && (
                <span className="mt-1 inline-block rounded bg-brass-light px-1.5 py-0.5 text-[10px] text-brass">
                  تكلفة غير مُدخلة
                </span>
              )}
            </button>
          )
        })}
        {shown.length === 0 && (
          <p className="col-span-full py-16 text-center text-muted">
            ما في أصناف بهالتبويب. ضيفها من شاشة الأصناف.
          </p>
        )}
        {shown.length > 0 && shown.every((p) => p.stock_base <= 0 && !p.allow_negative) && (
          <div className="col-span-full rounded-2xl border border-brass/30 bg-brass-light p-5 text-center">
            <p className="font-semibold text-brass">لسا ما في بضاعة بالمخزون</p>
            <p className="mt-1 text-sm text-brass/80">
              روح على تبويب «بضاعة» وسجّل أول دفعة — بعدها بتقدر تبيع وبتظهر أرباحك صح.
            </p>
          </div>
        )}
      </div>

      {/* اختيار الحجم للسائب */}
      {picker && (
        <Sheet onClose={() => setPicker(null)} title={picker.name}>
          <p className="mb-4 text-sm text-muted tnum">
            متوفر {fmtQty(picker.stock_base)} {unitLabel[picker.base_unit]}
          </p>
          <div className="space-y-2.5">
            {picker.product_sale_units.map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  addLine(picker, u)
                  setPicker(null)
                }}
                className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-4 text-lg"
              >
                <span className="font-semibold">{u.name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-muted tnum">
                    {fmtQty(u.factor)} {unitLabel[picker.base_unit]}
                  </span>
                  <span className="font-mono tnum font-semibold text-pine">
                    {money(u.sale_price)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {/* شريط السلّة اللزج */}
      {cart.length > 0 && !checkout && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-card shadow-tape border-t border-line pb-[env(safe-area-inset-bottom)]">
          <div className="max-h-40 overflow-y-auto px-3 pt-2">
            {cart.map((l) => (
              <div key={l.key} className="flex items-center gap-2 border-b border-line/60 py-2">
                <button
                  onClick={() => addLine(l.product, l.unit, -1)}
                  className="tap h-9 w-9 shrink-0 rounded-lg bg-paper text-xl font-semibold"
                  aria-label="أنقص"
                >
                  −
                </button>
                <span className="w-7 text-center font-mono tnum font-semibold">{l.qty}</span>
                <button
                  onClick={() => addLine(l.product, l.unit, 1)}
                  className="tap h-9 w-9 shrink-0 rounded-lg bg-paper text-xl font-semibold"
                  aria-label="زِد"
                >
                  +
                </button>
                <span className="flex-1 truncate text-sm">
                  {l.product.name}
                  {l.product.product_sale_units.length > 1 && (
                    <span className="text-muted"> · {l.unit.name}</span>
                  )}
                </span>
                <span className="font-mono tnum text-sm">{money(l.qty * l.unit.sale_price)}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 p-3">
            <button onClick={() => setCart([])} className="btn-ghost px-4">
              إلغاء
            </button>
            <button onClick={() => setCheckout(true)} className="btn-primary flex-1 tnum">
              قبض {money(total)}
            </button>
          </div>
        </div>
      )}

      {checkout && (
        <Checkout
          total={total}
          saving={saving}
          onCancel={() => setCheckout(false)}
          onDone={submit}
        />
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}

function TabBtn({
  active,
  accent,
  onClick,
  children,
}: {
  active: boolean
  accent?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`tap shrink-0 rounded-full px-5 py-2.5 font-semibold whitespace-nowrap
        ${
          active
            ? 'bg-pine text-white'
            : accent
              ? 'bg-brass-light text-brass'
              : 'bg-card border border-line text-ink'
        }`}
    >
      {children}
    </button>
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
      <div className="relative w-full rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-1 text-xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  )
}

function Checkout({
  total,
  saving,
  onCancel,
  onDone,
}: {
  total: number
  saving: boolean
  onCancel: () => void
  onDone: (t: 'cash' | 'debt', customerId?: string) => void
}) {
  const [mode, setMode] = useState<'pick' | 'debt'>('pick')
  const [q, setQ] = useState('')
  const [list, setList] = useState<Customer[]>([])

  useEffect(() => {
    if (mode !== 'debt') return
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('customer_balances')
        .select('customer_id, name, balance')
        .ilike('name', `%${q}%`)
        .order('balance', { ascending: false })
        .limit(30)
      setList((data as Customer[]) ?? [])
    }, 200)
    return () => clearTimeout(t)
  }, [q, mode])

  return (
    <Sheet title={mode === 'pick' ? `الإجمالي ${money(total)}` : 'مين الزبون؟'} onClose={onCancel}>
      {mode === 'pick' ? (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            onClick={() => onDone('cash')}
            disabled={saving}
            className="btn-primary py-6 text-xl"
          >
            {saving ? '…' : 'كاش'}
          </button>
          <button
            onClick={() => setMode('debt')}
            disabled={saving}
            className="tap rounded-xl border-2 border-clay bg-clay-light py-6 text-xl font-semibold text-clay"
          >
            على الدفتر
          </button>
        </div>
      ) : (
        <div className="mt-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="دوّر باسم الزبون"
            className="field mb-3"
          />
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {list.map((c) => (
              <button
                key={c.customer_id}
                disabled={saving}
                onClick={() => onDone('debt', c.customer_id)}
                className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3"
              >
                <span className="font-medium">{c.name}</span>
                <span
                  className={`font-mono tnum text-sm ${c.balance > 0 ? 'text-clay' : 'text-muted'}`}
                >
                  {c.balance > 0 ? `عليه ${money(c.balance)}` : 'مسدّد'}
                </span>
              </button>
            ))}
            {list.length === 0 && (
              <p className="py-8 text-center text-sm text-muted">ما في زبون بهالاسم.</p>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}
