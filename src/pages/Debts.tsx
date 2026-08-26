import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money } from '../lib/format'
import type { Customer } from '../lib/types'

interface SaleRow {
  id: string
  invoice_no: number
  total: number
  paid: number
  total_profit: number
  created_at: string
}

interface PaymentRow {
  id: string
  amount: number
  is_forgiven: boolean
  created_at: string
}

/** دفتر الدين — الأرصدة المُرحَّلة من البرنامج القديم + كل بيع بالدين بعدها. */
export default function Debts() {
  const { shopId } = useAuth()
  const [list, setList] = useState<Customer[]>([])
  const [q, setQ] = useState('')
  const [onlyOwing, setOnlyOwing] = useState(true)
  const [open, setOpen] = useState<Customer | null>(null)
  const [loading, setLoading] = useState(true)

  async function load() {
    const { data } = await supabase
      .from('customer_balances')
      .select('customer_id, name, balance')
      .order('balance', { ascending: false })
    setList((data as Customer[]) ?? [])
    setLoading(false)
  }
  useEffect(() => {
    if (shopId) load()
  }, [shopId])

  const shown = useMemo(
    () => list.filter((c) => c.name.includes(q) && (!onlyOwing || c.balance > 0)),
    [list, q, onlyOwing],
  )
  const totalOwed = useMemo(
    () => list.reduce((s, c) => s + Math.max(c.balance, 0), 0),
    [list],
  )

  if (loading) return <div className="p-8 text-center text-muted">جاري التحميل…</div>

  return (
    <div className="pb-24">
      <div className="border-b border-line bg-card px-4 py-4">
        <p className="text-sm text-muted">إجمالي اللي بذمة الناس</p>
        <p className="font-mono tnum text-3xl font-bold text-clay">{money(totalOwed)}</p>
        <p className="mt-1 text-xs text-muted tnum">
          {list.filter((c) => c.balance > 0).length} زبون من أصل {list.length}
        </p>
      </div>

      <div className="sticky top-0 z-10 space-y-2 bg-paper/95 px-4 py-3 backdrop-blur">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="دوّر باسم الزبون"
          className="field"
        />
        <div className="flex gap-2">
          <FilterBtn active={onlyOwing} onClick={() => setOnlyOwing(true)}>
            عليهم دين
          </FilterBtn>
          <FilterBtn active={!onlyOwing} onClick={() => setOnlyOwing(false)}>
            الكل
          </FilterBtn>
        </div>
      </div>

      <div className="space-y-1.5 px-4">
        {shown.map((c) => (
          <button
            key={c.customer_id}
            onClick={() => setOpen(c)}
            className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3.5 text-right"
          >
            <span className="font-medium">{c.name}</span>
            <span
              className={`font-mono tnum font-semibold ${c.balance > 0 ? 'text-clay' : 'text-muted'}`}
            >
              {c.balance > 0 ? money(c.balance) : 'مسدّد'}
            </span>
          </button>
        ))}
        {shown.length === 0 && (
          <p className="py-14 text-center text-sm text-muted">ما في زبون مطابق.</p>
        )}
      </div>

      {open && (
        <CustomerSheet
          customer={open}
          shopId={shopId!}
          onClose={() => setOpen(null)}
          onChanged={async () => {
            await load()
            setOpen(null)
          }}
        />
      )}
    </div>
  )
}

function FilterBtn({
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
      className={`tap rounded-full px-4 py-2 text-sm font-semibold ${
        active ? 'bg-ink text-white' : 'border border-line bg-card text-muted'
      }`}
    >
      {children}
    </button>
  )
}

function CustomerSheet({
  customer,
  shopId,
  onClose,
  onChanged,
}: {
  customer: Customer
  shopId: string
  onClose: () => void
  onChanged: () => void
}) {
  const [amount, setAmount] = useState('')
  const [sales, setSales] = useState<SaleRow[]>([])
  const [payments, setPayments] = useState<PaymentRow[]>([])
  const [opening, setOpening] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      const [s, p, c] = await Promise.all([
        supabase
          .from('sales')
          .select('id, invoice_no, total, paid, total_profit, created_at')
          .eq('customer_id', customer.customer_id)
          .eq('payment_type', 'debt')
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('debt_payments')
          .select('id, amount, is_forgiven, created_at')
          .eq('customer_id', customer.customer_id)
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('customers')
          .select('opening_balance')
          .eq('id', customer.customer_id)
          .single(),
      ])
      setSales((s.data as SaleRow[]) ?? [])
      setPayments((p.data as PaymentRow[]) ?? [])
      setOpening(c.data?.opening_balance ?? 0)
    })()
  }, [customer.customer_id])

  async function pay(value: number, forgive = false) {
    if (!(value > 0)) return
    setBusy(true)
    setErr(null)
    const { error } = await supabase.rpc('pay_debt', {
      p_shop_id: shopId,
      p_payload: {
        customer_id: customer.customer_id,
        amount: value,
        is_forgiven: forgive,
        note: forgive ? 'إسقاط الباقي' : null,
      },
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    onChanged()
  }

  // ربح الفواتير غير المسدّدة — يشوفه قبل ما يقرر يُسقط الباقي
  const unpaidProfit = sales.reduce((s, x) => s + x.total_profit, 0)

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />

        <h2 className="text-xl font-bold">{customer.name}</h2>
        <p className="font-mono tnum mt-1 text-3xl font-bold text-clay">
          {money(customer.balance)}
        </p>
        {opening > 0 && (
          <p className="mt-1 text-xs text-muted tnum">
            منها {money(opening)} رصيد مُرحَّل من الدفتر القديم
          </p>
        )}

        {customer.balance > 0 && (
          <div className="mt-5 space-y-3">
            <div className="flex gap-2">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="المبلغ المقبوض"
                className="field font-mono tnum flex-1"
              />
              <button
                onClick={() => pay(Number(amount))}
                disabled={busy || !(Number(amount) > 0) || Number(amount) > customer.balance}
                className="btn-primary px-6"
              >
                اقبض
              </button>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setAmount(String(customer.balance))}
                className="btn-ghost flex-1 text-sm tnum"
              >
                سدّد الكل ({money(customer.balance)})
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      `إسقاط ${money(customer.balance)} من على ${customer.name}؟ ما بتقدر ترجع عنها.`,
                    )
                  )
                    pay(customer.balance, true)
                }}
                className="tap rounded-xl border border-clay/40 px-4 py-3 text-sm font-medium text-clay"
              >
                أسقط الباقي
              </button>
            </div>

            {unpaidProfit > 0 && (
              <p className="rounded-lg bg-brass-light px-3 py-2 text-xs text-brass tnum">
                ربحك من فواتيره غير المسدّدة {money(unpaidProfit)} — خد بالك قبل ما تُسقط.
              </p>
            )}
          </div>
        )}

        {err && (
          <p className="mt-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>
        )}

        <h3 className="mb-2 mt-6 text-sm font-semibold text-muted">الحركات</h3>
        <div className="space-y-1.5">
          {payments.map((p) => (
            <Row
              key={p.id}
              label={p.is_forgiven ? 'إسقاط' : 'دفعة'}
              date={p.created_at}
              amount={-p.amount}
            />
          ))}
          {sales.map((s) => (
            <Row
              key={s.id}
              label={`فاتورة #${s.invoice_no}`}
              date={s.created_at}
              amount={s.total - s.paid}
            />
          ))}
          {opening > 0 && (
            <div className="flex items-center justify-between rounded-lg bg-paper px-3 py-2 text-sm">
              <span className="text-muted">رصيد مُرحَّل من الدفتر القديم</span>
              <span className="font-mono tnum">{money(opening)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, date, amount }: { label: string; date: string; amount: number }) {
  const neg = amount < 0
  return (
    <div className="flex items-center justify-between rounded-lg border border-line bg-card px-3 py-2 text-sm">
      <span>
        <span className={neg ? 'text-pine' : ''}>{label}</span>
        <span className="mr-2 text-xs text-muted">
          {new Date(date).toLocaleDateString('ar', { day: 'numeric', month: 'short' })}
        </span>
      </span>
      <span className={`font-mono tnum ${neg ? 'text-pine' : 'text-clay'}`}>
        {neg ? '−' : '+'}
        {money(Math.abs(amount))}
      </span>
    </div>
  )
}
