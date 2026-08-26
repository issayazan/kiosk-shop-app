-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — سياسات الحماية (Row Level Security)
-- 002_rls.sql
--
-- المبدأ: المستخدم يوصل للصف فقط إذا كان عضواً فعّالاً في متجره.
-- مطبّقة من اليوم الأول رغم أن المتجر واحد — عشان لما تبيع التطبيق
-- لأكشاك ثانية ما تحتاج تعيد كتابة أي شي.
-- ═══════════════════════════════════════════════════════════════

create or replace function is_shop_member(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from shop_users
    where shop_id = p_shop_id
      and user_id = auth_uid()
      and active
  );
$$;

-- ───────────────────────────────────────────────────────────────
-- الجداول التي تحمل shop_id مباشرة
-- ───────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories','price_groups','products','product_sale_units',
    'suppliers','purchases','supplier_payments',
    'stock_batches','stock_counts','stock_adjustments',
    'customers','sales','sale_returns','debt_payments',
    'legacy_debt_ledger','expenses','cash_closings','settings'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($f$
      create policy shop_isolation on %I
        for all
        using (is_shop_member(shop_id))
        with check (is_shop_member(shop_id))
    $f$, t);
  end loop;
end;
$$;

-- ───────────────────────────────────────────────────────────────
-- الجداول الأبناء: تُشتق من الأب
-- ───────────────────────────────────────────────────────────────
alter table purchase_items enable row level security;
alter table purchase_items force row level security;
create policy shop_isolation on purchase_items
  for all
  using (exists (
    select 1 from purchases p
    where p.id = purchase_items.purchase_id and is_shop_member(p.shop_id)
  ))
  with check (exists (
    select 1 from purchases p
    where p.id = purchase_items.purchase_id and is_shop_member(p.shop_id)
  ));

alter table sale_items enable row level security;
alter table sale_items force row level security;
create policy shop_isolation on sale_items
  for all
  using (exists (
    select 1 from sales s
    where s.id = sale_items.sale_id and is_shop_member(s.shop_id)
  ))
  with check (exists (
    select 1 from sales s
    where s.id = sale_items.sale_id and is_shop_member(s.shop_id)
  ));

alter table sale_return_items enable row level security;
alter table sale_return_items force row level security;
create policy shop_isolation on sale_return_items
  for all
  using (exists (
    select 1 from sale_returns r
    where r.id = sale_return_items.return_id and is_shop_member(r.shop_id)
  ))
  with check (exists (
    select 1 from sale_returns r
    where r.id = sale_return_items.return_id and is_shop_member(r.shop_id)
  ));

-- ───────────────────────────────────────────────────────────────
-- المتاجر والمستخدمون
-- ───────────────────────────────────────────────────────────────
alter table shops enable row level security;
create policy shop_read on shops
  for select using (is_shop_member(id));

alter table shop_users enable row level security;
create policy own_membership on shop_users
  for select using (user_id = auth_uid());

-- ملاحظة: العروض (customer_balances, profit_by_sale_unit) ترث حماية
-- الجداول التي تقرأ منها لأنها تُنفَّذ بصلاحيات المستدعي (security invoker).
