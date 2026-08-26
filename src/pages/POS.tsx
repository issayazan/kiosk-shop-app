import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { recordSale, newUuid } from '../lib/offline'
import { useCatalog, patchProducts } from '../lib/cache'
import { money, qty as fmtQty, unitLabel } from '../lib/format'
import Sheet from '../components/Sheet'
import type { Product, PriceGroup, SaleUnit, CartLine, Customer } from '../lib/types'

/**
 * شاشة البيع.
 *
 * موبايل : شبكة أصناف + سلّة لزجة تحت. البيع بنقرتين.
 * كمبيوتر: عمودين — الأصناف يسار والسلّة ثابتة يمين دايماً ظاهرة،
 *          مع بحث بالكيبورد. اللي بيشتغل على كمبيوتر بيكتب أسرع
 *          ما بيدوّر بعينه.
 */
export default function POS() {
  const { shopId } = useAuth()
  const { products: cached, groups: cachedGroups, loading } = useCatalog(!!shopId)
  const products: Product[] = cached ?? []
  const groups: PriceGroup[] = cachedGroups ?? []

  const [tab, setTab] = useState<string>('')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [picker, setPicker] = useState<Product | null>(null)
  const [checkout, setCheckout] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!tab && groups.length) setTab(groups[0].id)
  }, [groups, tab])

  // اختصارات كيبورد: / للبحث، Esc لتفريغ البحث
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(
        (e.target as HTMLElement)?.tagName,
      )
      if (e.key === '/' && !typing) {
        e.preventDefault()
        searchRef.current?.focus()
      }
      if (e.key === 'Escape' && typing) {
        setSearch('')
        ;(e.target as HTMLElement).blur()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const bulk = useMemo(() => products.filter((p) => p.unit_type === 'bulk'), [products])

  const shown = useMemo(() => {
    // البحث بيتخطى التبويبات: بيدوّر بكل الأصناف
    if (search.trim()) {
      const q = search.trim()
      return products.filter((p) => p.name.includes(q))
    }
    if (tab === 'bulk') return bulk
    if (tab === 'all') return products.filter((p) => p.unit_type === 'piece')
    return products.filter((p) => p.unit_type === 'piece' && p.price_group_id === tab)
  }, [tab, products, bulk, search])

  const total = useMemo(() => cart.reduce((s, l) => s + l.qty * l.unit.sale_price, 0), [cart])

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
    if (p.product_sale_units.length > 1) return setPicker(p)
    const u = defaultUnit(p)
    if (u) addLine(p, u)
  }

  async function submit(paymentType: 'cash' | 'debt', customerId?: string) {
    if (!shopId || cart.length === 0 || saving) return
    setSaving(true)
    await recordSale(shopId, {
      client_uuid: newUuid(),
      payment_type: paymentType,
      customer_id: customerId ?? null,
      paid: 0,
      items: cart.map((l) => ({
        product_id: l.product.id,
        sale_unit_id: l.unit.id,
        qty_units: l.qty,
      })),
    })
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

  if (loading) return <div className="p-8 text-center text-muted">جاري التحميل…</div>

  const allEmpty = shown.length > 0 && shown.every((p) => p.stock_base <= 0 && !p.allow_negative)

  return (
    <div className="md:flex md:h-dvh md:gap-4 md:p-4">
      {/* ─── الأصناف ─── */}
      <div className="min-w-0 flex-1 pb-40 md:overflow-y-auto md:pb-0">
        <div className="sticky top-0 z-20 space-y-2 bg-paper/95 px-3 py-3 backdrop-blur md:static md:px-0 md:pt-0">
          <div className="relative">
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="دوّر باسم الصنف…"
              className="field !py-2.5"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-xl text-muted"
                aria-label="مسح البحث"
              >
                ×
              </button>
            )}
          </div>

          {!search && (
            <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible">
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
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 md:grid-cols-4 md:p-0 md:pt-3">
          {shown.map((p) => {
            const u = defaultUnit(p)
            const many = p.product_sale_units.length > 1
            const out = !p.allow_negative && p.stock_base <= 0
            return (
              <button
                key={p.id}
                onClick={() => tapProduct(p)}
                disabled={out}
                className={`tap flex min-h-[96px] flex-col justify-between rounded-2xl border p-3.5 text-right
                  ${out ? 'border-line bg-line/30 opacity-50' : 'border-line bg-card hover:border-pine active:border-pine'}`}
              >
                <span className="font-semibold leading-snug">{p.name}</span>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono tnum text-lg font-semibold text-pine">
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
              {search ? 'ما في صنف بهالاسم.' : 'ما في أصناف بهالتبويب. ضيفها من شاشة الأصناف.'}
            </p>
          )}

          {allEmpty && (
            <div className="col-span-full rounded-2xl border border-brass/30 bg-brass-light p-5 text-center">
              <p className="font-semibold text-brass">لسا ما في بضاعة بالمخزون</p>
              <p className="mt-1 text-sm text-brass/80">
                روح على «بضاعة» وسجّل أول دفعة — بعدها بتقدر تبيع وبتظهر أرباحك صح.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ─── السلّة: عمود ثابت على الكمبيوتر ─── */}
      <aside className="hidden w-80 shrink-0 flex-col rounded-2xl border border-line bg-card md:flex">
        <h2 className="border-b border-line px-4 py-3 font-bold">السلّة</h2>

        <div className="flex-1 overflow-y-auto p-3">
          {cart.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted">
              اضغط على صنف عشان تضيفه.
              <br />
              <span className="text-xs">اضغط / للبحث السريع</span>
            </p>
          ) : (
            <div className="space-y-2">
              {cart.map((l) => (
                <CartRow key={l.key} line={l} onStep={addLine} />
              ))}
            </div>
          )}
        </div>

        {cart.length > 0 && (
          <div className="space-y-2 border-t border-line p-3">
            <div className="flex items-center justify-between px-1 text-lg font-bold">
              <span>الإجمالي</span>
              <span className="font-mono tnum">{money(total)}</span>
            </div>
            <button onClick={() => setCheckout(true)} className="btn-primary w-full">
              قبض
            </button>
            <button onClick={() => setCart([])} className="btn-ghost w-full text-sm">
              إلغاء السلّة
            </button>
          </div>
        )}
      </aside>

      {/* ─── السلّة اللزجة: موبايل ─── */}
      {cart.length > 0 && !checkout && (
        <div className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-card shadow-tape md:hidden">
          <div className="max-h-40 overflow-y-auto px-3 pt-2">
            {cart.map((l) => (
              <CartRow key={l.key} line={l} onStep={addLine} compact />
            ))}
          </div>
          <div className="flex items-center gap-3 p-3">
            <button onClick={() => setCart([])} className="btn-ghost px-4">
              إلغاء
            </button>
            <button onClick={() => setCheckout(true)} className="btn-primary tnum flex-1">
              قبض {money(total)}
            </button>
          </div>
        </div>
      )}

      {picker && (
        <Sheet
          title={picker.name}
          subtitle={`متوفر ${fmtQty(picker.stock_base)} ${unitLabel[picker.base_unit]}`}
          onClose={() => setPicker(null)}
        >
          <div className="space-y-2.5">
            {picker.product_sale_units.map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  addLine(picker, u)
                  setPicker(null)
                }}
                className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-4 text-lg hover:border-pine"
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

      {checkout && (
        <Checkout
          total={total}
          saving={saving}
          onCancel={() => setCheckout(false)}
          onDone={submit}
        />
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm text-white shadow-lg md:bottom-8">
          {toast}
        </div>
      )}
    </div>
  )
}

function CartRow({
  line,
  onStep,
  compact,
}: {
  line: CartLine
  onStep: (p: Product, u: SaleUnit, step: number) => void
  compact?: boolean
}) {
  return (
    <div
      className={`flex items-center gap-2 ${compact ? 'border-b border-line/60 py-2' : 'rounded-xl bg-paper p-2'}`}
    >
      <button
        onClick={() => onStep(line.product, line.unit, -1)}
        className="tap h-9 w-9 shrink-0 rounded-lg bg-card text-xl font-semibold"
        aria-label="أنقص"
      >
        −
      </button>
      <span className="w-7 text-center font-mono tnum font-semibold">{line.qty}</span>
      <button
        onClick={() => onStep(line.product, line.unit, 1)}
        className="tap h-9 w-9 shrink-0 rounded-lg bg-card text-xl font-semibold"
        aria-label="زِد"
      >
        +
      </button>
      <span className="min-w-0 flex-1 truncate text-sm">
        {line.product.name}
        {line.product.product_sale_units.length > 1 && (
          <span className="text-muted"> · {line.unit.name}</span>
        )}
      </span>
      <span className="font-mono tnum shrink-0 text-sm">
        {money(line.qty * line.unit.sale_price)}
      </span>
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
      className={`tap shrink-0 whitespace-nowrap rounded-full px-5 py-2.5 font-semibold
        ${
          active
            ? 'bg-pine text-white'
            : accent
              ? 'bg-brass-light text-brass'
              : 'border border-line bg-card text-ink hover:border-pine'
        }`}
    >
      {children}
    </button>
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

  // Enter = كاش. أسرع طريقة على الكيبورد.
  useEffect(() => {
    if (mode !== 'pick') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !saving) onDone('cash')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mode, saving, onDone])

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
    <Sheet
      title={mode === 'pick' ? `الإجمالي ${money(total)}` : 'مين الزبون؟'}
      subtitle={mode === 'pick' ? 'اضغط Enter للكاش' : undefined}
      onClose={onCancel}
    >
      {mode === 'pick' ? (
        <div className="grid grid-cols-2 gap-3 pb-2">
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
        <div>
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
                className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3 hover:border-pine"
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
