import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { money, qty as fmtQty, unitLabel } from '../lib/format'
import { invalidate } from '../lib/cache'
import type { Product, PriceGroup } from '../lib/types'

/** إدارة الأصناف: إضافة، وتعديل أسعار وأحجام البيع. */
export default function Products() {
  const { shopId } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [groups, setGroups] = useState<PriceGroup[]>([])
  const [adding, setAdding] = useState(false)
  const [managingGroups, setManagingGroups] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [loading, setLoading] = useState(true)

  async function load() {
    invalidate() // الأصناف تغيّرت — خلي شاشة البيع تجيبها من جديد
    const [p, g] = await Promise.all([
      supabase.from('products').select('*, product_sale_units(*)').eq('active', true).order('name'),
      supabase.from('price_groups').select('*').order('sort_order'),
    ])
    setProducts((p.data as Product[]) ?? [])
    setGroups((g.data as PriceGroup[]) ?? [])
    setLoading(false)
  }
  useEffect(() => { if (shopId) load() }, [shopId])

  if (loading) return <div className="p-8 text-center text-muted">جاري التحميل…</div>

  return (
    <div className="pb-24 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">الأصناف</h2>
        <div className="flex gap-2">
          <button onClick={() => setManagingGroups(true)} className="btn-ghost text-sm">الأسعار</button>
          <button onClick={() => setAdding(true)} className="btn-ghost text-sm">+ صنف</button>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {products.map((p) => (
          <button key={p.id} onClick={() => setEditing(p)}
            className="tap block w-full rounded-xl border border-line bg-card p-3.5 text-right">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold">{p.name}</span>
              <span className="text-xs text-muted tnum">
                {fmtQty(p.stock_base)} {unitLabel[p.base_unit]}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted">
              {p.product_sale_units.map((u) => (
                <span key={u.id} className="rounded bg-paper px-2 py-0.5 tnum">
                  {u.name} · {money(u.sale_price)}
                </span>
              ))}
              {p.cost_entered
                ? <span className="tnum text-pine">التكلفة {money(p.avg_cost_base)}</span>
                : <span className="rounded bg-brass-light px-2 py-0.5 text-brass">بدون تكلفة</span>}
            </div>
          </button>
        ))}
      </div>

      {managingGroups && (
        <PriceGroupsSheet
          groups={groups}
          shopId={shopId!}
          onClose={() => setManagingGroups(false)}
          onSaved={async () => { setManagingGroups(false); await load() }}
        />
      )}

      {(adding || editing) && (
        <ProductSheet
          product={editing}
          groups={groups}
          shopId={shopId!}
          onClose={() => { setAdding(false); setEditing(null) }}
          onSaved={async () => { setAdding(false); setEditing(null); await load() }}
        />
      )}
    </div>
  )
}

function ProductSheet({ product, groups, shopId, onClose, onSaved }: {
  product: Product | null
  groups: PriceGroup[]
  shopId: string
  onClose: () => void
  onSaved: () => void
}) {
  const isNew = !product
  const [name, setName] = useState(product?.name ?? '')
  const [bulk, setBulk] = useState(product?.unit_type === 'bulk')
  const [baseUnit, setBaseUnit] = useState(product?.base_unit ?? 'piece')
  const [groupId, setGroupId] = useState(product?.price_group_id ?? '')
  const [units, setUnits] = useState(
    product?.product_sale_units.map(u => ({
      id: u.id, name: u.name, factor: String(u.factor), sale_price: String(u.sale_price),
    })) ?? [{ id: '', name: 'حبة', factor: '1', sale_price: '' }],
  )
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function save() {
    setBusy(true); setErr(null)
    try {
      let pid = product?.id
      const body = {
        shop_id: shopId, name,
        unit_type: bulk ? 'bulk' : 'piece',
        base_unit: bulk ? baseUnit : 'piece',
        price_group_id: groupId || null,
      }
      if (isNew) {
        const { data, error } = await supabase.from('products').insert(body).select('id').single()
        if (error) throw error
        pid = data.id
      } else {
        const { error } = await supabase.from('products').update(body).eq('id', pid!)
        if (error) throw error
      }

      // في فهرس فريد بيسمح بوحدة افتراضية وحدة لكل منتج. لو حطينا
      // is_default=true على الأولى قبل ما نشيلها عن القديمة، بيصير صفّين
      // افتراضيين للحظة والحفظ بيفشل. فمنصفّر الكل أولاً، ومنعيّن بالآخر.
      const ids: string[] = []
      for (const [i, u] of units.entries()) {
        const row = {
          shop_id: shopId, product_id: pid!, name: u.name,
          factor: Number(u.factor), sale_price: Number(u.sale_price),
          is_default: false, sort_order: i,
        }
        if (u.id) {
          const { error } = await supabase.from('product_sale_units').update(row).eq('id', u.id)
          if (error) throw error
          ids.push(u.id)
        } else {
          const { data, error } = await supabase
            .from('product_sale_units').insert(row).select('id').single()
          if (error) throw error
          ids.push(data.id)
        }
      }
      if (ids[0]) {
        const { error } = await supabase
          .from('product_sale_units').update({ is_default: true }).eq('id', ids[0])
        if (error) throw error
      }
      onSaved()
    } catch (e: any) {
      setErr(e.message ?? 'ما زبطت')
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-4 text-xl font-bold">{isNew ? 'صنف جديد' : 'تعديل الصنف'}</h2>

        <label className="mb-3 block">
          <span className="mb-1.5 block text-sm font-medium">الاسم</span>
          <input value={name} onChange={e => setName(e.target.value)} className="field" placeholder="مثلاً: شبس تشيتوس" />
        </label>

        {isNew && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            <button onClick={() => { setBulk(false); setBaseUnit('piece') }}
              className={`tap rounded-xl px-3 py-3 text-sm font-semibold ${!bulk ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
              بالحبة
            </button>
            <button onClick={() => { setBulk(true); setBaseUnit('liter') }}
              className={`tap rounded-xl px-3 py-3 text-sm font-semibold ${bulk ? 'bg-pine text-white' : 'border border-line bg-card text-muted'}`}>
              سائب (وزن/لتر)
            </button>
          </div>
        )}

        {bulk && isNew && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            {(['liter', 'gram'] as const).map(b => (
              <button key={b} onClick={() => setBaseUnit(b)}
                className={`tap rounded-xl px-3 py-2.5 text-sm ${baseUnit === b ? 'bg-ink text-white' : 'border border-line bg-card'}`}>
                {unitLabel[b]}
              </button>
            ))}
          </div>
        )}

        {!bulk && (
          <label className="mb-4 block">
            <span className="mb-1.5 block text-sm font-medium">مجموعة السعر</span>
            <select value={groupId} onChange={e => setGroupId(e.target.value)} className="field">
              <option value="">بدون</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        )}

        <div className="mb-4">
          <span className="mb-2 block text-sm font-medium">أحجام البيع</span>
          <div className="space-y-2">
            {units.map((u, i) => (
              <div key={i} className="rounded-xl border border-line bg-card p-3">
                <div className="grid grid-cols-3 gap-2">
                  <input value={u.name} placeholder="الاسم" className="field !py-2 !text-base"
                    onChange={e => setUnits(us => us.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <input value={u.factor} inputMode="decimal" placeholder={unitLabel[baseUnit]}
                    className="field !py-2 !text-base font-mono tnum"
                    onChange={e => setUnits(us => us.map((x, j) => j === i ? { ...x, factor: e.target.value } : x))} />
                  <input value={u.sale_price} inputMode="decimal" placeholder="السعر"
                    className="field !py-2 !text-base font-mono tnum"
                    onChange={e => setUnits(us => us.map((x, j) => j === i ? { ...x, sale_price: e.target.value } : x))} />
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-[11px] text-muted">
                    الاسم · كم {unitLabel[baseUnit]} · سعر البيع
                  </span>
                  {units.length > 1 && (
                    <button onClick={() => setUnits(us => us.filter((_, j) => j !== i))} className="text-xs text-clay">شيل</button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button onClick={() => setUnits(us => [...us, { id: '', name: '', factor: '1', sale_price: '' }])}
            className="btn-ghost mt-2 w-full text-sm">+ حجم ثاني</button>
        </div>

        {err && <p className="mb-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>}

        <button onClick={save} disabled={busy || !name} className="btn-primary w-full">
          {busy ? 'جاري الحفظ…' : 'احفظ'}
        </button>
      </div>
    </div>
  )
}

/** مجموعات الأسعار: تبويبات شاشة البيع (½ · ١ · ٣ · ٦ …) */
function PriceGroupsSheet({ groups, shopId, onClose, onSaved }: {
  groups: PriceGroup[]
  shopId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [rows, setRows] = useState(
    groups.map(g => ({ id: g.id, name: g.name, price: String(g.price) })),
  )
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function save() {
    setBusy(true); setErr(null)
    try {
      for (const [i, r] of rows.entries()) {
        const body = { shop_id: shopId, name: r.name, price: Number(r.price), sort_order: i }
        const { error } = r.id
          ? await supabase.from('price_groups').update(body).eq('id', r.id)
          : await supabase.from('price_groups').insert(body)
        if (error) throw error
      }
      onSaved()
    } catch (e: any) {
      setErr(e.message ?? 'ما زبطت')
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="إغلاق" />
      <div className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
        <h2 className="mb-1 text-xl font-bold">مجموعات الأسعار</h2>
        <p className="mb-4 text-sm text-muted">هاي التبويبات اللي بتظهر فوق شاشة البيع.</p>

        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-2 gap-2">
              <input value={r.name} placeholder="الاسم"
                className="field !py-2 !text-base"
                onChange={e => setRows(rs => rs.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <input value={r.price} inputMode="decimal" placeholder="السعر"
                className="field !py-2 !text-base font-mono tnum"
                onChange={e => setRows(rs => rs.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} />
            </div>
          ))}
        </div>

        <button onClick={() => setRows(rs => [...rs, { id: '', name: '', price: '' }])}
          className="btn-ghost mt-2 w-full text-sm">+ مجموعة</button>

        {err && <p className="mt-3 rounded-lg bg-clay-light px-3 py-2 text-sm text-clay">{err}</p>}

        <button onClick={save} disabled={busy} className="btn-primary mt-4 w-full">
          {busy ? 'جاري الحفظ…' : 'احفظ'}
        </button>
        <p className="mt-2 text-center text-xs text-muted">
          حذف مجموعة مش متاح — الأصناف المربوطة فيها بتفقد تبويبها.
        </p>
      </div>
    </div>
  )
}
