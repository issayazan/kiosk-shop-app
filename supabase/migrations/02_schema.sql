-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — المخطط الأساسي
-- 001_schema.sql
-- ═══════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ═══ الأساس ═══════════════════════════════════════════════════

create table shops (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text,
  currency    text not null default '₪',
  created_at  timestamptz not null default now()
);

create table shop_users (
  id       uuid primary key default gen_random_uuid(),
  shop_id  uuid not null references shops(id) on delete cascade,
  user_id  uuid not null,
  role     text not null default 'owner' check (role in ('owner','staff')),
  active   boolean not null default true,
  unique (shop_id, user_id)
);

create index on shop_users (user_id) where active;

-- ═══ المنتجات ═════════════════════════════════════════════════

create table categories (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references shops(id) on delete cascade,
  name        text not null,
  sort_order  int not null default 0
);

-- مجموعات السعر: تبويبات شاشة البيع السريع (½₪ · ١₪ · ٣₪ · ٦₪)
create table price_groups (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references shops(id) on delete cascade,
  name        text not null,
  price       numeric(12,2) not null check (price >= 0),
  sort_order  int not null default 0
);

create table products (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references shops(id) on delete cascade,
  name            text not null,
  category_id     uuid references categories(id) on delete set null,
  price_group_id  uuid references price_groups(id) on delete set null,

  -- نموذج الوحدات
  unit_type       text not null default 'piece' check (unit_type in ('piece','bulk')),
  base_unit       text not null default 'piece' check (base_unit in ('piece','liter','gram')),
  stock_base      numeric(14,3) not null default 0,
  avg_cost_base   numeric(14,4) not null default 0 check (avg_cost_base >= 0),
  min_stock_base  numeric(14,3) not null default 0,

  cost_entered    boolean not null default false,  -- شارة "تكلفة غير مُدخلة"
  track_batches   boolean not null default false,
  allow_negative  boolean not null default false,
  sales_rank      int not null default 0,          -- ترتيب الأكثر مبيعاً
  active          boolean not null default true,
  created_at      timestamptz not null default now(),

  -- السائب لا يُقاس بالحبة، والحبة لا تُقاس باللتر
  constraint bulk_unit_match check (
    (unit_type = 'piece' and base_unit = 'piece') or
    (unit_type = 'bulk'  and base_unit in ('liter','gram'))
  )
);

create index on products (shop_id, active, sales_rank desc);
create index on products (shop_id, price_group_id) where active;

-- وحدات البيع: قنينة / نص جالون / جالون / كروزة / بكيت
create table product_sale_units (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references shops(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  name        text not null,
  factor      numeric(12,4) not null check (factor > 0),   -- كم وحدة أساسية
  sale_price  numeric(12,2) not null check (sale_price >= 0),
  is_default  boolean not null default false,
  active      boolean not null default true,
  sort_order  int not null default 0
);

create index on product_sale_units (product_id) where active;
-- وحدة افتراضية واحدة فقط لكل منتج
create unique index one_default_unit_per_product
  on product_sale_units (product_id) where is_default;

-- ═══ الموردون والشراء ═════════════════════════════════════════

create table suppliers (
  id               uuid primary key default gen_random_uuid(),
  shop_id          uuid not null references shops(id) on delete cascade,
  name             text not null,
  phone            text,
  opening_balance  numeric(14,2) not null default 0,
  note             text,
  created_at       timestamptz not null default now()
);

create table purchases (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references shops(id) on delete cascade,
  supplier_id   uuid references suppliers(id) on delete set null,
  invoice_no    text,
  total         numeric(14,2) not null default 0,
  paid          numeric(14,2) not null default 0,
  payment_type  text not null default 'cash' check (payment_type in ('cash','credit')),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  note          text
);

create index on purchases (shop_id, created_at desc);

create table purchase_items (
  id              uuid primary key default gen_random_uuid(),
  purchase_id     uuid not null references purchases(id) on delete cascade,
  product_id      uuid not null references products(id),
  -- by_total     : الكمية + المبلغ الإجمالي (البنزين، الكراتين)
  -- by_unit_cost : تكلفة الوحدة مباشرة
  -- by_profit    : سعر البيع + الربح  →  اشتقاق التكلفة (كزاز، روس)
  entry_mode      text not null check (entry_mode in ('by_total','by_unit_cost','by_profit')),
  qty_base        numeric(14,3) not null check (qty_base > 0),
  unit_cost_base  numeric(14,4) not null check (unit_cost_base >= 0),
  total_cost      numeric(14,2) not null,
  units_per_pack  numeric(12,3),   -- حبات بالكرتونة / بكيتات بالكروزة
  packs_count     numeric(12,3)
);

create index on purchase_items (purchase_id);
create index on purchase_items (product_id);

create table supplier_payments (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references shops(id) on delete cascade,
  supplier_id  uuid not null references suppliers(id) on delete cascade,
  amount       numeric(14,2) not null check (amount > 0),
  created_at   timestamptz not null default now(),
  note         text
);

-- ═══ المخزون ══════════════════════════════════════════════════

-- سجل تدقيقي للدفعات (المتوسط المرجّح يبقى الرقم الحيّ)
create table stock_batches (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references shops(id) on delete cascade,
  product_id        uuid not null references products(id) on delete cascade,
  purchase_item_id  uuid references purchase_items(id) on delete set null,
  qty_base_in       numeric(14,3) not null,
  unit_cost_base    numeric(14,4) not null,
  remaining_base    numeric(14,3) not null,
  received_at       timestamptz not null default now(),
  note              text
);

create index on stock_batches (shop_id, product_id, received_at);

create table stock_counts (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references shops(id) on delete cascade,
  product_id    uuid not null references products(id),
  system_base   numeric(14,3) not null,
  counted_base  numeric(14,3) not null,
  diff_base     numeric(14,3) not null,
  diff_cost     numeric(14,2) not null,
  counted_by    uuid,
  counted_at    timestamptz not null default now(),
  note          text
);

create index on stock_counts (shop_id, product_id, counted_at desc);

create table stock_adjustments (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references shops(id) on delete cascade,
  product_id      uuid not null references products(id),
  qty_base_delta  numeric(14,3) not null,
  cost_delta      numeric(14,2) not null,
  reason          text not null check (reason in ('count','damage','personal','correction')),
  created_at      timestamptz not null default now(),
  note            text
);

create index on stock_adjustments (shop_id, created_at desc);

-- ═══ الزبائن والبيع ═══════════════════════════════════════════

create table customers (
  id               uuid primary key default gen_random_uuid(),
  shop_id          uuid not null references shops(id) on delete cascade,
  name             text not null,
  phone            text,
  -- رصيد مُرحَّل من برنامج الدين القديم (Access) — لا يمثّل فاتورة
  opening_balance  numeric(14,2) not null default 0,
  note             text,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

create index on customers (shop_id, active);
create unique index on customers (shop_id, lower(name));

create sequence sale_invoice_seq;

create table sales (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references shops(id) on delete cascade,
  invoice_no    bigint not null default nextval('sale_invoice_seq'),
  -- مفتاح المزامنة بعد انقطاع النت: يمنع تسجيل نفس العملية مرتين
  client_uuid   uuid unique,
  customer_id   uuid references customers(id) on delete set null,
  payment_type  text not null check (payment_type in ('cash','debt')),
  subtotal      numeric(14,2) not null,
  discount      numeric(14,2) not null default 0,
  total         numeric(14,2) not null,
  paid          numeric(14,2) not null default 0,
  total_cost    numeric(14,2) not null default 0,
  total_profit  numeric(14,2) not null default 0,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  note          text,
  -- البيع بالدين يستلزم زبوناً معروفاً
  constraint debt_needs_customer check (payment_type <> 'debt' or customer_id is not null)
);

create index on sales (shop_id, created_at desc);
create index on sales (customer_id) where customer_id is not null;

create table sale_items (
  id                 uuid primary key default gen_random_uuid(),
  sale_id            uuid not null references sales(id) on delete cascade,
  product_id         uuid not null references products(id),
  sale_unit_id       uuid references product_sale_units(id),
  qty_units          numeric(12,3) not null check (qty_units > 0),
  qty_base           numeric(14,3) not null check (qty_base > 0),
  unit_price         numeric(12,2) not null,
  discount           numeric(12,2) not null default 0,
  line_total         numeric(14,2) not null,
  -- ★ التكلفة لحظة البيع — مجمّدة، لا تُحدَّث أبداً مهما تغيّرت تكلفة المنتج
  unit_cost_at_sale  numeric(14,4) not null,
  line_cost          numeric(14,2) not null,
  line_profit        numeric(14,2) not null
);

create index on sale_items (sale_id);
create index on sale_items (product_id);

create table sale_returns (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references shops(id) on delete cascade,
  sale_id     uuid references sales(id) on delete set null,
  total       numeric(14,2) not null,
  total_cost  numeric(14,2) not null default 0,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  note        text
);

create table sale_return_items (
  id            uuid primary key default gen_random_uuid(),
  return_id     uuid not null references sale_returns(id) on delete cascade,
  sale_item_id  uuid references sale_items(id),
  product_id    uuid not null references products(id),
  qty_base      numeric(14,3) not null check (qty_base > 0),
  line_total    numeric(14,2) not null,
  line_cost     numeric(14,2) not null   -- بالتكلفة المجمّدة الأصلية
);

create table debt_payments (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references shops(id) on delete cascade,
  customer_id  uuid not null references customers(id) on delete cascade,
  sale_id      uuid references sales(id) on delete set null,
  amount       numeric(14,2) not null check (amount > 0),
  is_forgiven  boolean not null default false,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  note         text
);

create index on debt_payments (shop_id, customer_id, created_at desc);

-- أرشيف دفتر الدين القديم (Access) — للقراءة فقط، لا يدخل أي حساب
create table legacy_debt_ledger (
  id             bigserial primary key,
  shop_id        uuid not null references shops(id) on delete cascade,
  customer_name  text not null,
  entry_type     text not null check (entry_type in ('دين','دفعة')),
  amount         numeric(14,2) not null,
  entry_date     timestamptz,
  note           text
);

create index on legacy_debt_ledger (shop_id, customer_name);

-- ═══ الصندوق والمصاريف ════════════════════════════════════════

create table expenses (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references shops(id) on delete cascade,
  category    text not null,
  amount      numeric(14,2) not null check (amount > 0),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  note        text
);

create index on expenses (shop_id, created_at desc);

create table cash_closings (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references shops(id) on delete cascade,
  business_date   date not null,
  opening_cash    numeric(14,2) not null default 0,
  cash_sales      numeric(14,2) not null default 0,
  debt_collected  numeric(14,2) not null default 0,
  cash_expenses   numeric(14,2) not null default 0,
  expected_cash   numeric(14,2) not null default 0,
  counted_cash    numeric(14,2) not null default 0,
  difference      numeric(14,2) not null default 0,
  closed_by       uuid,
  closed_at       timestamptz not null default now(),
  note            text,
  unique (shop_id, business_date)
);

create table settings (
  shop_id  uuid not null references shops(id) on delete cascade,
  key      text not null,
  value    jsonb not null,
  primary key (shop_id, key)
);

-- ═══ العروض (Views) ═══════════════════════════════════════════

-- رصيد كل زبون = المُرحَّل + الديون − المدفوع
-- security_invoker = true إلزامي: بدونه العرض بينفّذ بصلاحيات مالكه
-- ويتخطى RLS، فيسرّب أرصدة كل المتاجر لأي مستخدم مسجّل دخول.
create view customer_balances with (security_invoker = true) as
select
  c.id                as customer_id,
  c.shop_id,
  c.name,
  c.phone,
  c.opening_balance,
  coalesce(s.debt_total, 0)   as debt_sales,
  coalesce(s.paid_at_sale, 0) as paid_at_sale,
  coalesce(p.paid_later, 0)   as paid_later,
  c.opening_balance
    + coalesce(s.debt_total, 0)
    - coalesce(s.paid_at_sale, 0)
    - coalesce(p.paid_later, 0) as balance
from customers c
left join (
  select customer_id,
         sum(total) as debt_total,
         sum(paid)  as paid_at_sale
  from sales
  where payment_type = 'debt'
  group by customer_id
) s on s.customer_id = c.id
left join (
  select customer_id, sum(amount) as paid_later
  from debt_payments
  group by customer_id
) p on p.customer_id = c.id;

-- رصيد كل مورد = الافتتاحي + (المشتريات − المدفوع منها) − الدفعات اللاحقة
create view supplier_balances with (security_invoker = true) as
select
  s.id        as supplier_id,
  s.shop_id,
  s.name,
  s.phone,
  s.opening_balance,
  coalesce(p.billed, 0)     as billed,
  coalesce(p.paid_at_buy, 0) as paid_at_buy,
  coalesce(pay.paid_later, 0) as paid_later,
  s.opening_balance
    + coalesce(p.billed, 0)
    - coalesce(p.paid_at_buy, 0)
    - coalesce(pay.paid_later, 0) as balance
from suppliers s
left join (
  select supplier_id, sum(total) as billed, sum(paid) as paid_at_buy
  from purchases
  where supplier_id is not null
  group by supplier_id
) p on p.supplier_id = s.id
left join (
  select supplier_id, sum(amount) as paid_later
  from supplier_payments
  group by supplier_id
) pay on pay.supplier_id = s.id;

-- الربح مفصّلاً حسب وحدة البيع (قنينة مقابل جالون تعطي ربحاً مختلفاً جداً)
create view profit_by_sale_unit with (security_invoker = true) as
select
  s.shop_id,
  p.id            as product_id,
  p.name          as product_name,
  su.name         as unit_name,
  date_trunc('month', s.created_at) as month,
  sum(si.qty_units)   as units_sold,
  sum(si.line_total)  as revenue,
  sum(si.line_cost)   as cost,
  sum(si.line_profit) as profit
from sale_items si
join sales s    on s.id  = si.sale_id
join products p on p.id  = si.product_id
left join product_sale_units su on su.id = si.sale_unit_id
group by s.shop_id, p.id, p.name, su.name, date_trunc('month', s.created_at);
