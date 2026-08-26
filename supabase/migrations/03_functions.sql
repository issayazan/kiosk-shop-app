-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — دوال الحساب (RPC)
-- 003_functions.sql
--
-- كل الحساب هنا داخل Postgres، لا في الواجهة.
-- كل دالة تعمل داخل transaction واحدة: إما تنجح كلها أو تفشل كلها.
-- ═══════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────
-- create_purchase — إدخال بضاعة + المتوسط المرجّح
--
-- payload:
-- {
--   "supplier_id": uuid|null, "invoice_no": text|null,
--   "payment_type": "cash"|"credit", "paid": numeric, "note": text|null,
--   "items": [{
--     "product_id": uuid,
--     "entry_mode": "by_total"|"by_unit_cost"|"by_profit",
--     "qty_base": numeric,          -- الكمية بالوحدة الأساسية
--     "total_cost": numeric,        -- لـ by_total
--     "unit_cost_base": numeric,    -- لـ by_unit_cost
--     "sale_price": numeric,        -- لـ by_profit
--     "profit_per_unit": numeric,   -- لـ by_profit
--     "units_per_pack": numeric, "packs_count": numeric
--   }]
-- }
-- ───────────────────────────────────────────────────────────────
create or replace function create_purchase(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_item        jsonb;
  v_prod        products%rowtype;
  v_qty         numeric(14,3);
  v_unit_cost   numeric(14,4);
  v_total_cost  numeric(14,2);
  v_sale_price  numeric(12,2);
  v_profit      numeric(12,2);
  v_old_stock   numeric(14,3);
  v_new_avg     numeric(14,4);
  v_pi_id       uuid;
  v_grand_total numeric(14,2) := 0;
begin
  -- ★ بوابة الصلاحية: الدالة SECURITY DEFINER فبتتخطى RLS، فلازم تتأكد
  --   بنفسها إن المستدعي عضو فعلاً بهذا المتجر. بدون هالسطر أي مستخدم
  --   مسجّل دخول بيقدر يمرّر shop_id غيره ويعدّل بيانات متجر مش تبعه.
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;
  if jsonb_array_length(coalesce(p_payload->'items','[]'::jsonb)) = 0 then
    raise exception 'لا يمكن حفظ فاتورة شراء بدون أصناف';
  end if;

  insert into purchases (shop_id, supplier_id, invoice_no, payment_type, paid, note, created_by)
  values (
    p_shop_id,
    nullif(p_payload->>'supplier_id','')::uuid,
    nullif(p_payload->>'invoice_no',''),
    coalesce(p_payload->>'payment_type','cash'),
    coalesce((p_payload->>'paid')::numeric, 0),
    nullif(p_payload->>'note',''),
    auth_uid()
  )
  returning id into v_purchase_id;

  for v_item in select * from jsonb_array_elements(p_payload->'items')
  loop
    -- قفل صف المنتج: يمنع تضارب دفعتين على نفس المنتج في نفس اللحظة
    select * into v_prod
    from products
    where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id
    for update;

    if not found then
      raise exception 'المنتج غير موجود: %', v_item->>'product_id';
    end if;

    v_qty := (v_item->>'qty_base')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'الكمية مطلوبة ولازم تكون أكبر من صفر — المنتج: %', v_prod.name;
    end if;

    -- ── اشتقاق التكلفة حسب طريقة الإدخال ──
    case v_item->>'entry_mode'

      when 'by_total' then
        v_total_cost := (v_item->>'total_cost')::numeric;
        if v_total_cost is null then
          raise exception 'المبلغ الإجمالي مطلوب — المنتج: %', v_prod.name;
        end if;
        v_unit_cost := v_total_cost / v_qty;

      when 'by_unit_cost' then
        v_unit_cost := (v_item->>'unit_cost_base')::numeric;
        if v_unit_cost is null then
          raise exception 'تكلفة الوحدة مطلوبة — المنتج: %', v_prod.name;
        end if;
        v_total_cost := round(v_unit_cost * v_qty, 2);

      -- الإدخال العكسي: صاحب المحل يعرف سعر البيع والربح، لا التكلفة
      when 'by_profit' then
        v_sale_price := (v_item->>'sale_price')::numeric;
        v_profit     := (v_item->>'profit_per_unit')::numeric;
        if v_sale_price is null or v_profit is null then
          raise exception 'سعر البيع والربح مطلوبين — المنتج: %', v_prod.name;
        end if;
        if v_profit >= v_sale_price then
          raise exception 'الربح (%) لازم يكون أقل من سعر البيع (%) — المنتج: %',
            v_profit, v_sale_price, v_prod.name;
        end if;
        v_unit_cost  := v_sale_price - v_profit;
        v_total_cost := round(v_unit_cost * v_qty, 2);

      else
        raise exception 'طريقة إدخال غير معروفة: %', v_item->>'entry_mode';
    end case;

    if v_unit_cost < 0 then
      raise exception 'التكلفة المحسوبة سالبة — المنتج: %', v_prod.name;
    end if;

    -- ── المتوسط المرجّح ──
    -- المخزون السالب يُعامل كصفر: لا معنى لترجيح كمية غير موجودة
    v_old_stock := greatest(v_prod.stock_base, 0);
    v_new_avg := round(
      ((v_old_stock * v_prod.avg_cost_base) + (v_qty * v_unit_cost))
      / (v_old_stock + v_qty)
    , 4);

    update products
    set stock_base    = stock_base + v_qty,
        avg_cost_base = v_new_avg,
        cost_entered  = true
    where id = v_prod.id;

    insert into purchase_items (
      purchase_id, product_id, entry_mode, qty_base,
      unit_cost_base, total_cost, units_per_pack, packs_count
    ) values (
      v_purchase_id, v_prod.id, v_item->>'entry_mode', v_qty,
      v_unit_cost, v_total_cost,
      (v_item->>'units_per_pack')::numeric,
      (v_item->>'packs_count')::numeric
    )
    returning id into v_pi_id;

    if v_prod.track_batches then
      insert into stock_batches (
        shop_id, product_id, purchase_item_id,
        qty_base_in, unit_cost_base, remaining_base
      ) values (p_shop_id, v_prod.id, v_pi_id, v_qty, v_unit_cost, v_qty);
    end if;

    v_grand_total := v_grand_total + v_total_cost;
  end loop;

  update purchases set total = v_grand_total where id = v_purchase_id;

  return v_purchase_id;
end;
$$;


-- ───────────────────────────────────────────────────────────────
-- create_sale — بيع ذرّي + تجميد التكلفة + مقاومة التكرار
--
-- payload:
-- {
--   "client_uuid": uuid,        -- ★ مفتاح المزامنة: نفس المفتاح = نفس العملية
--   "customer_id": uuid|null,
--   "payment_type": "cash"|"debt",
--   "discount": numeric, "paid": numeric, "note": text|null,
--   "items": [{
--     "product_id": uuid,
--     "sale_unit_id": uuid|null,  -- فارغ = الوحدة الافتراضية
--     "qty_units": numeric,
--     "unit_price": numeric|null, -- فارغ = سعر الوحدة المعرّف
--     "discount": numeric
--   }]
-- }
-- ───────────────────────────────────────────────────────────────
create or replace function create_sale(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_id      uuid;
  v_client_uuid  uuid;
  v_item         jsonb;
  v_prod         products%rowtype;
  v_unit         product_sale_units%rowtype;
  v_qty_units    numeric(12,3);
  v_qty_base     numeric(14,3);
  v_price        numeric(12,2);
  v_disc         numeric(12,2);
  v_line_total   numeric(14,2);
  v_line_cost    numeric(14,2);
  v_subtotal     numeric(14,2) := 0;
  v_total_cost   numeric(14,2) := 0;
  v_head_disc    numeric(14,2);
  v_total        numeric(14,2);
  v_paid         numeric(14,2);
  v_ptype        text;
begin
  -- ★ بوابة الصلاحية: الدالة SECURITY DEFINER فبتتخطى RLS، فلازم تتأكد
  --   بنفسها إن المستدعي عضو فعلاً بهذا المتجر. بدون هالسطر أي مستخدم
  --   مسجّل دخول بيقدر يمرّر shop_id غيره ويعدّل بيانات متجر مش تبعه.
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;
  v_client_uuid := nullif(p_payload->>'client_uuid','')::uuid;

  -- ★ مقاومة التكرار: لو الجهاز أعاد إرسال نفس العملية بعد رجوع النت،
  --   نُرجع الفاتورة الأصلية بدل ما نسجّلها مرتين.
  if v_client_uuid is not null then
    select id into v_sale_id from sales
    where client_uuid = v_client_uuid and shop_id = p_shop_id;
    if found then
      return v_sale_id;
    end if;
  end if;

  if jsonb_array_length(coalesce(p_payload->'items','[]'::jsonb)) = 0 then
    raise exception 'لا يمكن حفظ عملية بيع فاضية';
  end if;

  v_ptype := coalesce(p_payload->>'payment_type','cash');

  insert into sales (
    shop_id, client_uuid, customer_id, payment_type,
    subtotal, discount, total, paid, note, created_by
  ) values (
    p_shop_id, v_client_uuid,
    nullif(p_payload->>'customer_id','')::uuid,
    v_ptype, 0, 0, 0, 0,
    nullif(p_payload->>'note',''),
    auth_uid()
  )
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_payload->'items')
  loop
    select * into v_prod
    from products
    where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id
    for update;

    if not found then
      raise exception 'المنتج غير موجود: %', v_item->>'product_id';
    end if;

    -- وحدة البيع: المحددة، أو الافتراضية للمنتج
    if nullif(v_item->>'sale_unit_id','') is not null then
      select * into v_unit from product_sale_units
      where id = (v_item->>'sale_unit_id')::uuid and product_id = v_prod.id;
    else
      select * into v_unit from product_sale_units
      where product_id = v_prod.id and is_default and active;
    end if;

    if not found then
      raise exception 'ما في وحدة بيع معرّفة للمنتج: %', v_prod.name;
    end if;

    v_qty_units := (v_item->>'qty_units')::numeric;
    if v_qty_units is null or v_qty_units <= 0 then
      raise exception 'الكمية لازم تكون أكبر من صفر — المنتج: %', v_prod.name;
    end if;

    v_qty_base := v_qty_units * v_unit.factor;
    v_price    := coalesce((v_item->>'unit_price')::numeric, v_unit.sale_price);
    v_disc     := coalesce((v_item->>'discount')::numeric, 0);

    if not v_prod.allow_negative and v_prod.stock_base < v_qty_base then
      raise exception 'المخزون ما بكفّي — %: متوفر % والمطلوب %',
        v_prod.name, v_prod.stock_base, v_qty_base;
    end if;

    v_line_total := round(v_qty_units * v_price - v_disc, 2);
    -- ★ التكلفة تُجمَّد هنا بقيمة avg_cost_base الحالية ولا تتغيّر أبداً بعدها
    v_line_cost  := round(v_qty_base * v_prod.avg_cost_base, 2);

    insert into sale_items (
      sale_id, product_id, sale_unit_id, qty_units, qty_base,
      unit_price, discount, line_total,
      unit_cost_at_sale, line_cost, line_profit
    ) values (
      v_sale_id, v_prod.id, v_unit.id, v_qty_units, v_qty_base,
      v_price, v_disc, v_line_total,
      v_prod.avg_cost_base, v_line_cost, v_line_total - v_line_cost
    );

    update products
    set stock_base = stock_base - v_qty_base,
        sales_rank = sales_rank + 1
    where id = v_prod.id;

    v_subtotal   := v_subtotal + v_line_total;
    v_total_cost := v_total_cost + v_line_cost;
  end loop;

  v_head_disc := coalesce((p_payload->>'discount')::numeric, 0);
  v_total     := round(v_subtotal - v_head_disc, 2);

  if v_total < 0 then
    raise exception 'الخصم أكبر من قيمة الفاتورة';
  end if;

  -- كاش: مدفوع بالكامل. دين: المدفوع هو الدفعة المقدّمة فقط (وقد تكون صفر)
  if v_ptype = 'cash' then
    v_paid := v_total;
  else
    v_paid := least(coalesce((p_payload->>'paid')::numeric, 0), v_total);
  end if;

  update sales
  set subtotal     = v_subtotal,
      discount     = v_head_disc,
      total        = v_total,
      paid         = v_paid,
      total_cost   = v_total_cost,
      -- الربح يُحتسب على قيمة الفاتورة بعد خصم الرأس
      total_profit = v_total - v_total_cost
  where id = v_sale_id;

  return v_sale_id;
end;
$$;


-- ───────────────────────────────────────────────────────────────
-- pay_debt — تسديد دين (كامل أو جزئي) أو إسقاط الباقي
-- ───────────────────────────────────────────────────────────────
create or replace function pay_debt(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id       uuid;
  v_cust     uuid;
  v_amount   numeric(14,2);
  v_balance  numeric(14,2);
begin
  -- ★ بوابة الصلاحية: الدالة SECURITY DEFINER فبتتخطى RLS، فلازم تتأكد
  --   بنفسها إن المستدعي عضو فعلاً بهذا المتجر. بدون هالسطر أي مستخدم
  --   مسجّل دخول بيقدر يمرّر shop_id غيره ويعدّل بيانات متجر مش تبعه.
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;
  v_cust   := (p_payload->>'customer_id')::uuid;
  v_amount := (p_payload->>'amount')::numeric;

  if v_amount is null or v_amount <= 0 then
    raise exception 'المبلغ لازم يكون أكبر من صفر';
  end if;

  -- الزبون لازم يكون تبع نفس المتجر، مش أي زبون بالنظام
  select cb.balance into v_balance
  from customer_balances cb
  join customers c on c.id = cb.customer_id
  where cb.customer_id = v_cust and c.shop_id = p_shop_id;

  if not found then
    raise exception 'الزبون غير موجود بهذا المتجر';
  end if;

  -- منع الدفع الزائد: لا يُقبض من زبون أكثر مما عليه
  if v_amount > v_balance then
    raise exception 'المبلغ (%) أكبر من رصيد الزبون (%)', v_amount, v_balance;
  end if;

  insert into debt_payments (shop_id, customer_id, sale_id, amount, is_forgiven, note, created_by)
  values (
    p_shop_id, v_cust,
    nullif(p_payload->>'sale_id','')::uuid,
    v_amount,
    coalesce((p_payload->>'is_forgiven')::boolean, false),
    nullif(p_payload->>'note',''),
    auth_uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;


-- ───────────────────────────────────────────────────────────────
-- apply_stock_count — الجرد: تسجيل الفرق كفاقد وتصحيح المخزون
-- ───────────────────────────────────────────────────────────────
create or replace function apply_stock_count(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod     products%rowtype;
  v_counted  numeric(14,3);
  v_diff     numeric(14,3);
  v_cost     numeric(14,2);
  v_id       uuid;
begin
  -- ★ بوابة الصلاحية: الدالة SECURITY DEFINER فبتتخطى RLS، فلازم تتأكد
  --   بنفسها إن المستدعي عضو فعلاً بهذا المتجر. بدون هالسطر أي مستخدم
  --   مسجّل دخول بيقدر يمرّر shop_id غيره ويعدّل بيانات متجر مش تبعه.
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;
  select * into v_prod
  from products
  where id = (p_payload->>'product_id')::uuid and shop_id = p_shop_id
  for update;

  if not found then
    raise exception 'المنتج غير موجود';
  end if;

  v_counted := (p_payload->>'counted_base')::numeric;
  if v_counted is null or v_counted < 0 then
    raise exception 'الكمية المعدودة غير صحيحة';
  end if;

  v_diff := v_counted - v_prod.stock_base;          -- سالب = فاقد
  v_cost := round(v_diff * v_prod.avg_cost_base, 2);

  insert into stock_counts (
    shop_id, product_id, system_base, counted_base,
    diff_base, diff_cost, note, counted_by
  ) values (
    p_shop_id, v_prod.id, v_prod.stock_base, v_counted,
    v_diff, v_cost, nullif(p_payload->>'note',''), auth_uid()
  )
  returning id into v_id;

  if v_diff <> 0 then
    insert into stock_adjustments (
      shop_id, product_id, qty_base_delta, cost_delta, reason, note
    ) values (
      p_shop_id, v_prod.id, v_diff, v_cost, 'count', nullif(p_payload->>'note','')
    );

    update products set stock_base = v_counted where id = v_prod.id;
  end if;

  return v_id;
end;
$$;


-- ───────────────────────────────────────────────────────────────
-- create_return — مرتجع بالتكلفة المجمّدة الأصلية، لا التكلفة الحالية
-- ───────────────────────────────────────────────────────────────
create or replace function create_return(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ret_id      uuid;
  v_item        jsonb;
  v_si          sale_items%rowtype;
  v_qty         numeric(14,3);
  v_line_total  numeric(14,2);
  v_line_cost   numeric(14,2);
  v_total       numeric(14,2) := 0;
  v_total_cost  numeric(14,2) := 0;
  v_returned    numeric(14,3);
begin
  -- ★ بوابة الصلاحية: الدالة SECURITY DEFINER فبتتخطى RLS، فلازم تتأكد
  --   بنفسها إن المستدعي عضو فعلاً بهذا المتجر. بدون هالسطر أي مستخدم
  --   مسجّل دخول بيقدر يمرّر shop_id غيره ويعدّل بيانات متجر مش تبعه.
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;
  insert into sale_returns (shop_id, sale_id, total, note, created_by)
  values (
    p_shop_id, nullif(p_payload->>'sale_id','')::uuid, 0,
    nullif(p_payload->>'note',''), auth_uid()
  )
  returning id into v_ret_id;

  for v_item in select * from jsonb_array_elements(p_payload->'items')
  loop
    -- سطر البيع لازم يكون من فاتورة تبع نفس المتجر
    select si.* into v_si
    from sale_items si
    join sales sa on sa.id = si.sale_id
    where si.id = (v_item->>'sale_item_id')::uuid
      and sa.shop_id = p_shop_id;

    if not found then
      raise exception 'سطر البيع غير موجود بهذا المتجر';
    end if;

    v_qty := (v_item->>'qty_base')::numeric;

    -- منع إرجاع أكثر مما بيع فعلاً
    select coalesce(sum(qty_base), 0) into v_returned
    from sale_return_items where sale_item_id = v_si.id;

    if v_qty + v_returned > v_si.qty_base then
      raise exception 'الكمية المرتجعة أكبر من المباعة (مباع: %، مرتجع سابقاً: %)',
        v_si.qty_base, v_returned;
    end if;

    -- ★ بالتكلفة المجمّدة وقت البيع الأصلي
    v_line_cost  := round(v_qty * v_si.unit_cost_at_sale, 2);
    v_line_total := round(v_qty / v_si.qty_base * v_si.line_total, 2);

    insert into sale_return_items (
      return_id, sale_item_id, product_id, qty_base, line_total, line_cost
    ) values (v_ret_id, v_si.id, v_si.product_id, v_qty, v_line_total, v_line_cost);

    update products set stock_base = stock_base + v_qty where id = v_si.product_id;

    v_total      := v_total + v_line_total;
    v_total_cost := v_total_cost + v_line_cost;
  end loop;

  update sale_returns
  set total = v_total, total_cost = v_total_cost
  where id = v_ret_id;

  return v_ret_id;
end;
$$;


-- ───────────────────────────────────────────────────────────────
-- pay_supplier — تسديد دفعة لمورد، مع منع الدفع الزائد
-- ───────────────────────────────────────────────────────────────
create or replace function pay_supplier(p_shop_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      uuid;
  v_sup     uuid;
  v_amount  numeric(14,2);
  v_balance numeric(14,2);
begin
  if not is_shop_member(p_shop_id) then
    raise exception 'ما عندك صلاحية على هذا المتجر';
  end if;

  v_sup    := (p_payload->>'supplier_id')::uuid;
  v_amount := (p_payload->>'amount')::numeric;

  if v_amount is null or v_amount <= 0 then
    raise exception 'المبلغ لازم يكون أكبر من صفر';
  end if;

  select sb.balance into v_balance
  from supplier_balances sb
  join suppliers s on s.id = sb.supplier_id
  where sb.supplier_id = v_sup and s.shop_id = p_shop_id;

  if not found then
    raise exception 'المورد غير موجود بهذا المتجر';
  end if;

  if v_amount > v_balance then
    raise exception 'المبلغ (%) أكبر من رصيد المورد (%)', v_amount, v_balance;
  end if;

  insert into supplier_payments (shop_id, supplier_id, amount, note)
  values (p_shop_id, v_sup, v_amount, nullif(p_payload->>'note',''))
  returning id into v_id;

  return v_id;
end;
$$;
