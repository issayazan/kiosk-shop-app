import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money, qty as fmtQty } from '../lib/format'
import Closing from './Closing'
import Invoices from './Invoices'

type Range = 'today' | 'week' | 'month'

interface ItemRow {
  qty_units: number
  line_total: number
  line_cost: number
  line_profit: number
  products: { name: string; cost_entered: boolean } | null
  product_sale_units: { name: string } | null
  sales: { payment_type: 'cash' | 'debt' } | null
}

function rangeStart(r: Range): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  if (r === 'week') d.setDate(d.getDate() - 6)
  if (r === 'month') d.setDate(1)
  return d
}

export default function Reports() {
  const { shopId } = useAuth()
  const [range, setRange] = useState<Range>('today')
  const [items, setItems] = useState<ItemRow[]>([])
  const [expenses, setExpenses] = useState(0)
  const [collected, setCollected] = useState(0)
  const [loading, setLoading] = useState(true)
  const [addingExpense, setAddingExpense] = useState(false)
  const [closing, setClosing] = useState(false)
  const [view, setView] = useState<'sum' | 'inv'>('sum')

  async function load() {
    setLoading(true)
    const from = rangeStart(range).toISOString()

    const [i, e, p] = await Promise.all([
      supabase
        .from('sale_items')
        .select(
          'qty_units, line_total, line_cost, line_profit, products(name, cost_entered), product_sale_units(name), sales!inner(payment_type, created_at)',
        )
        .gte('sales.created_at', from),
      supabase.from('expenses').select('amount').gte('created_at', from),
      supabase.from('debt_payments').select('amount, is_forgiven').gte('created_at', from),
    ])

    setItems((i.data as unknown as ItemRow[]) ?? [])
    setExpenses((e.data ?? []).reduce((a: number, x: any) => a + Number(x.amount), 0))
    setCollected(
      (p.data ?? [])
        .filter((x: any) => !x.is_forgiven)
        .reduce((a: number, x: any) => a + Number(x.amount), 0),
    )
    setLoading(false)
  }
  useEffect(() => {
    if (shopId) load()
  }, [shopId, range])

  const k = useMemo(() => {
    let cashSales = 0, debtSales = 0, cogs = 0, realizedProfit = 0, pendingProfit = 0,
      // أصناف بدون تكلفة مُدخلة: ربحها المسجّل = سعر البيع كامل، وهاد رقم
      // كذب. منعزل مبيعاتها بدل ما تلوّث صافي الربح.
      untrustedSales = 0
    for (const it of items) {
      const cash = it.sales?.payment_type === 'cash'
      const trusted = it.products?.cost_entered !== false
      const total = Number(it.line_total)
      if (cash) cashSales += total; else debtSales += total
      if (!trusted) { untrustedSales += total; continue }
      cogs += Number(it.line_cost)
      if (cash) realizedProfit += Number(it.line_profit)
      else pendingProfit += Number(it.line_profit)
    }
    return { cashSales, debtSales, cogs, realizedProfit, pendingProfit, untrustedSales, count: items.length }
  }, [items])

  const byProduct = useMemo(() => {
    const m = new Map<string, { qty: number; revenue: number; profit: number; ok: boolean }>()
    for (const it of items) {
      const name = it.products?.name ?? '—'
      const cur = m.get(name) ?? { qty: 0, revenue: 0, profit: 0, ok: true }
      cur.qty += Number(it.qty_units)
      cur.revenue += Number(it.line_total)
      cur.profit += Number(it.line_profit)
      cur.ok = cur.ok && it.products?.cost_entered !== false
      m.set(name, cur)
    }
    return [...m.entries()].sort((a, b) => b[1].profit - a[1].profit)
  }, [items])

  const byUnit = useMemo(() => {
    const m = new Map<string, { qty: number; profit: number }>()
    for (const it of items) {
      if (!it.product_sale_units?.name || it.products?.cost_entered === false) continue
      const key = `${it.products?.name ?? ''} · ${it.product_sale_units.name}`
      const cur = m.get(key) ?? { qty: 0, profit: 0 }
      cur.qty += Number(it.qty_units)
      cur.profit += Number(it.line_profit)
      m.set(key, cur)
    }
    return [...m.entries()].sort((a, b) => b[1].profit - a[1].profit)
  }, [items])

  const net = k.realizedProfit - expenses

  return (
    <div className="pb-24">
      <div className="flex gap-2 px-4 pt-4">
        <button onClick={() => setView('sum')}
          className={`tap flex-1 rounded-xl py-3 font-semibold ${view === 'sum' ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
          الملخص
        </button>
        <button onClick={() => setView('inv')}
          className={`tap flex-1 rounded-xl py-3 font-semibold ${view === 'inv' ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
          الفواتير والمرتجعات
        </button>
      </div>

      {view === 'inv' ? <div className="pt-4"><Invoices /></div> : (
      <>
      <div className="sticky top-0 z-10 flex gap-2 bg-paper/95 px-4 py-3 backdrop-blur">
        {(
          [
            ['today', 'اليوم'],
            ['week', 'آخر ٧ أيام'],
            ['month', 'هالشهر'],
          ] as [Range, string][]
        ).map(([r, label]) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`tap rounded-full px-4 py-2 text-sm font-semibold ${
              range === r ? 'bg-pine text-white' : 'border border-line bg-card text-muted'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="p-8 text-center text-muted">جاري الحساب…</p>
      ) : (
        <div className="space-y-4 px-4">
          {/* صافي الربح — الرقم اللي بدّه ياه */}
          <div className="rounded-2xl border border-line bg-card p-5">
            <p className="text-sm text-muted">صافي الربح</p>
            <p
              className={`font-mono tnum text-4xl font-bold ${net >= 0 ? 'text-pine' : 'text-clay'}`}
            >
              {money(net)}
            </p>
            <p className="mt-1 text-xs text-muted tnum">
              ربح محقّق {money(k.realizedProfit)} − مصاريف {money(expenses)}
            </p>
          </div>

          {k.untrustedSales > 0 && (
            <div className="rounded-xl border border-clay/30 bg-clay-light px-4 py-3 text-sm text-clay">
              <p className="font-semibold tnum">{money(k.untrustedSales)} مبيعات مستثناة من الربح</p>
              <p className="mt-0.5 text-xs">
                أصناف ما انسجّلت تكلفتها بعد، فربحها بيطلع مساوي لسعر البيع وهاد غلط.
                سجّل دفعة إلها من شاشة «بضاعة» عشان تدخل بالحساب.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <Stat label="مبيعات كاش" value={money(k.cashSales)} />
            <Stat label="تكلفة المباع" value={money(k.cogs)} />
            <Stat label="مقبوضات دين" value={money(collected)} tone="pine" />
            <Stat label="بيع على الدفتر" value={money(k.debtSales)} tone="clay" />
          </div>

          {k.pendingProfit > 0 && (
            <p className="rounded-xl bg-brass-light px-4 py-3 text-sm text-brass tnum">
              في {money(k.pendingProfit)} ربح معلّق ببيع الدين — ما بينحسب لحد ما تقبضه.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button onClick={() => setAddingExpense(true)} className="btn-ghost">+ مصروف</button>
            <button onClick={() => setClosing(true)} className="btn-ghost">تقفيل اليومية</button>
          </div>

          {/* ★ الربح حسب وحدة البيع — نفس الكمية بتعطي ربح مختلف */}
          {byUnit.length > 0 && (
            <Section title="الربح حسب حجم البيع">
              {byUnit.map(([name, v]) => (
                <RowLine key={name} name={name} sub={`${fmtQty(v.qty)} مبيع`} value={v.profit} />
              ))}
            </Section>
          )}

          {byProduct.length > 0 && (
            <Section title="الربح حسب الصنف">
              {byProduct.map(([name, v]) => (
                <RowLine
                  key={name}
                  name={name}
                  sub={v.ok ? `مبيعات ${money(v.revenue)}` : 'بدون تكلفة — الربح غير موثوق'}
                  value={v.profit}
                  muted={!v.ok}
                />
              ))}
            </Section>
          )}

          {k.count === 0 && (
            <p className="py-12 text-center text-muted">ما في مبيعات بهالفترة.</p>
          )}
        </div>
      )}

      </>
      )}

      {closing && <Closing shopId={shopId!} onClose={() => setClosing(false)} />}

      {addingExpense && (
        <ExpenseSheet
          shopId={shopId!}
          onClose={() => setAddingExpense(false)}
          onSaved={async () => {
            setAddingExpense(false)
            await load()
          }}
        />
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'pine' | 'clay' }) {
  return (
    <div className="rounded-xl border border-line bg-card p-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p
        className={`font-mono tnum mt-0.5 text-lg font-semibold ${
          tone === 'pine' ? 'text-pine' : tone === 'clay' ? 'text-clay' : ''
        }`}
      >
        {value}
      </p>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-muted">{title}</h3>
      <div className="space-y-1.5">{children}</div>
    </div>
  )
}

function RowLine({ name, sub, value, muted }: { name: string; sub: string; value: number; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-card px-3.5 py-3">
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className={`text-xs tnum ${muted ? 'text-clay' : 'text-muted'}`}>{sub}</span>
      </span>
      <span
        className={`font-mono tnum shrink-0 font-semibold ${
          muted ? 'text-muted line-through' : value >= 0 ? 'text-pine' : 'text-clay'
        }`}
      >
        {money(value)}
      </span>
    </div>
  )
}

function ExpenseSheet({
  shopId,
  onClose,
  onSaved,
}: {
  shopId: string
  onClose: () => void
  onSaved: () => void
}) {
  const CATS = ['كهربا', 'إيجار', 'مواصلات', 'صيانة', 'أخرى']
  const [cat, setCat] = useState(CATS[0])
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    await supabase
      .from('expenses')
      .insert({ shop_id: shopId, category: cat, amount: Number(amount), note: note || null })
    setBusy(false)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative w-full rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-4 text-xl font-bold">مصروف جديد</h2>

        <div className="mb-3 flex flex-wrap gap-2">
          {CATS.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`tap rounded-full px-4 py-2 text-sm ${
                cat === c ? 'bg-ink text-white' : 'border border-line bg-card text-muted'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          placeholder="المبلغ"
          className="field font-mono tnum mb-3"
        />
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="ملاحظة (اختياري)"
          className="field mb-4"
        />

        <button
          onClick={save}
          disabled={busy || !(Number(amount) > 0)}
          className="btn-primary w-full"
        >
          {busy ? 'جاري الحفظ…' : 'احفظ'}
        </button>
      </div>
    </div>
  )
}
