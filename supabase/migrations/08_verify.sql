-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — 08: التحقق النهائي
-- شغّله بعد كل الملفات. ابعتلي النتيجة.
-- ═══════════════════════════════════════════════════════════════

select
  (select count(*) from shops)                        as المتاجر,        -- متوقع 1
  (select count(*) from shop_users where active)      as المستخدمين,     -- متوقع 1
  (select count(*) from products)                     as المنتجات,       -- متوقع 11
  (select count(*) from product_sale_units)           as وحدات_البيع,    -- متوقع 14
  (select count(*) from price_groups)                 as مجموعات_السعر,  -- متوقع 4
  (select count(*) from customers)                    as الزبائن,        -- متوقع 255
  (select count(*) from customers where opening_balance > 0) as عليهم_دين, -- متوقع 95
  (select sum(opening_balance) from customers)        as إجمالي_الديون,  -- متوقع 11582
  (select count(*) from legacy_debt_ledger)           as الأرشيف,        -- متوقع 5834
  (select count(*) from pg_tables
     where schemaname='public' and rowsecurity)       as جداول_محمية;    -- متوقع 23

-- أعلى 10 أرصدة — راجعهم مع صاحب المحل قبل التشغيل الفعلي
select name as الزبون, opening_balance as الرصيد
from customers
where opening_balance > 0
order by opening_balance desc
limit 10;
