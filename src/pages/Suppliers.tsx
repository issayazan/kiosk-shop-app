import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money } from '../lib/format'

/** الموردين وديونهم — مين باقي إله فلوس وكم. */

export interface Supplier {
  supplier_id: string
  name: string
  phone: string | null
  balance: number
}

export default function Suppliers() {
  const { shopId } = useAuth()
  const [list, setList] = useState<Supplier[]>([])
  const [open, setOpen] = useState<Supplier | null>(null)
  const [adding, setAdding] = useState(false)
  const [loading, setLoading] = useState(true)

  async function load() {
    const { data } = await supabase
      .from('supplier_balances')
      .select('supplier_id, name, phone, balance')
      .order('balance', { ascending: false })
    setList((data as Supplier[]) ?? [])
    setLoading(false)
  }
  useEffect(() => {
    if (shopId) load()
  }, [shopId])

  const owed = list.reduce((s, x) => s + Math.max(x.balance, 0), 0)

  if (loading) return <p className="p-8 text-center text-muted">جاري التحميل…</p>

  return (
    <div className="px-4 pt-4">
      <div className="mb-4 rounded-2xl border border-line bg-card p-4">
        <p className="text-sm text-muted">اللي عليك للموردين</p>
        <p className="font-mono tnum text-3xl font-bold text-clay">{money(owed)}</p>
      </div>

      <button onClick={() => setAdding(true)} className="btn-ghost mb-3 w-full">
        + مورد جديد
      </button>

      <div className="space-y-1.5">
        {list.map((s) => (
          <button
            key={s.supplier_id}
            onClick={() => setOpen(s)}
            className="tap flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3.5 text-right"
          >
            <span className="font-medium">{s.name}</span>
            <span
              className={`font-mono tnum font-semibold ${s.balance > 0 ? 'text-clay' : 'text-muted'}`}
            >
              {s.balance > 0 ? money(s.balance) : 'مسدّد'}
            </span>
          </button>
        ))}
        {list.length === 0 && (
          <p className="py-12 text-center text-sm text-muted">
            ما في موردين بعد. ضيف مورد عشان تقدر تسجّل شراء بالأجل.
          </p>
        )}
      </div>

      {adding && (
        <AddSupplier
          shopId={shopId!}
          onClose={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false)
            await load()
          }}
        />
      )}

      {open && (
        <PaySupplier
          supplier={open}
          shopId={shopId!}
          onClose={() => setOpen(null)}
          onPaid={async () => {
            setOpen(null)
            await load()
          }}
        />
      )}
    </div>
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
        <h2 className="mb-4 text-xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  )
}

function AddSupplier({
  shopId,
  onClose,
  onSaved,
}: {
  shopId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [opening, setOpening] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setErr(null)
    const { error } = await supabase.from('suppliers').insert({
      shop_id: shopId,
      name,
      phone: phone || null,
      opening_balance: Number(opening) || 0,
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    onSaved()
  }

  return (
    <Sheet title="مورد جديد" onClose={onClose}>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="الاسم"
        className="field mb-3"
      />
      <input
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        inputMode="tel"
        placeholder="التلفون (اختياري)"
        className="field mb-3"
      />
      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium">رصيد سابق عليك (اختياري)</span>
        <input
          value={opening}
          onChange={(e) => setOpening(e.target.value)}
          inputMode="decimal"
          placeholder="0"
          className="field font-mono tnum"
        />
      </label>
      {err && <p className="mb-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>}
      <button onClick={save} disabled={busy || !name} className="btn-primary w-full">
        {busy ? 'جاري الحفظ…' : 'احفظ'}
      </button>
    </Sheet>
  )
}

function PaySupplier({
  supplier,
  shopId,
  onClose,
  onPaid,
}: {
  supplier: Supplier
  shopId: string
  onClose: () => void
  onPaid: () => void
}) {
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function pay() {
    setBusy(true)
    setErr(null)
    const { error } = await supabase.rpc('pay_supplier', {
      p_shop_id: shopId,
      p_payload: { supplier_id: supplier.supplier_id, amount: Number(amount) },
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    onPaid()
  }

  const n = Number(amount)

  return (
    <Sheet title={supplier.name} onClose={onClose}>
      <p className="font-mono tnum mb-4 text-3xl font-bold text-clay">{money(supplier.balance)}</p>
      {supplier.balance > 0 ? (
        <>
          <div className="mb-3 flex gap-2">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              placeholder="المبلغ المدفوع"
              className="field font-mono tnum flex-1"
            />
            <button
              onClick={pay}
              disabled={busy || !(n > 0) || n > supplier.balance}
              className="btn-primary px-6"
            >
              ادفع
            </button>
          </div>
          <button
            onClick={() => setAmount(String(supplier.balance))}
            className="btn-ghost w-full text-sm tnum"
          >
            سدّد الكل ({money(supplier.balance)})
          </button>
        </>
      ) : (
        <p className="text-muted">ما في رصيد مستحق لهالمورد.</p>
      )}
      {err && <p className="mt-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>}
    </Sheet>
  )
}
