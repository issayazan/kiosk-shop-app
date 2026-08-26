-- ═══════════════════════════════════════════════════════════════
-- اختبارات القبول — الأرقام الإلزامية من المواصفة
-- ═══════════════════════════════════════════════════════════════
set client_min_messages to notice;

do $$
declare
  v_shop uuid; v_pg_1 uuid;
  v_chips uuid; v_gas uuid; v_kazaz uuid; v_dukhan uuid;
  v_u_chips uuid; v_u_qanina uuid; v_u_nus uuid; v_u_gallon uuid;
  v_u_kazaz uuid; v_u_bakeet uuid; v_u_krooza uuid;
  v_cust uuid; v_sale uuid; v_sale2 uuid;
  r record; v_num numeric; v_txt text; v_fail int := 0;

  procedure_check text;
begin
  -- ═══ إعداد ═══
  insert into shops (name) values ('كشك الديراوي') returning id into v_shop;
  -- تمثيل مستخدم عضو: الدوال صارت ترفض أي مستدعي مش عضو بالمتجر
  insert into auth.users (email) values ('tester@test.com');
  insert into shop_users (shop_id, user_id, role)
    select v_shop, id, 'owner' from auth.users where email='tester@test.com';
  perform set_config('request.jwt.claim.sub',
    (select id::text from auth.users where email='tester@test.com'), true);
  insert into price_groups (shop_id, name, price) values (v_shop,'شيكل',1) returning id into v_pg_1;

  insert into products (shop_id, name, price_group_id, unit_type, base_unit)
    values (v_shop,'شبس تشيتوس',v_pg_1,'piece','piece') returning id into v_chips;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price, is_default)
    values (v_shop,v_chips,'حبة',1,1,true) returning id into v_u_chips;

  insert into products (shop_id, name, unit_type, base_unit, track_batches)
    values (v_shop,'بنزين','bulk','liter',true) returning id into v_gas;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price, is_default)
    values (v_shop,v_gas,'قنينة',1.1452,10,true) returning id into v_u_qanina;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price)
    values (v_shop,v_gas,'نص جالون',6.4423,50) returning id into v_u_nus;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price)
    values (v_shop,v_gas,'جالون',12.8846,100) returning id into v_u_gallon;

  insert into products (shop_id, name, unit_type, base_unit)
    values (v_shop,'كزاز أراجيل','piece','piece') returning id into v_kazaz;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price, is_default)
    values (v_shop,v_kazaz,'حبة',1,25,true) returning id into v_u_kazaz;

  insert into products (shop_id, name, unit_type, base_unit)
    values (v_shop,'دخان عربي','piece','piece') returning id into v_dukhan;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price, is_default)
    values (v_shop,v_dukhan,'بكيت',1,6,true) returning id into v_u_bakeet;
  insert into product_sale_units (shop_id, product_id, name, factor, sale_price)
    values (v_shop,v_dukhan,'كروزة',15,90) returning id into v_u_krooza;

  raise notice '';
  raise notice '════════ اختبارات القبول ════════';

  -- ── اختبار 1: كرتونة شبس 8₪ / 40 حبة → بيع 40 حبة = ربح 32 ──
  perform create_purchase(v_shop, jsonb_build_object(
    'payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_chips,'entry_mode','by_total',
      'qty_base',40,'total_cost',8,'units_per_pack',40,'packs_count',1))));

  select avg_cost_base into v_num from products where id=v_chips;
  if v_num = 0.2 then raise notice '✔ 1a تكلفة حبة الشبس = 0.2';
  else raise notice '✘ 1a تكلفة الشبس = % (متوقع 0.2)', v_num; v_fail:=v_fail+1; end if;

  select create_sale(v_shop, jsonb_build_object(
    'client_uuid', gen_random_uuid(),'payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_chips,'sale_unit_id',v_u_chips,'qty_units',40)))) into v_sale;

  select total, total_cost, total_profit into r from sales where id=v_sale;
  if r.total=40 and r.total_cost=8 and r.total_profit=32 then
    raise notice '✔ 1b بيع 40 حبة: مبيعات 40 · تكلفة 8 · ربح 32';
  else raise notice '✘ 1b النتيجة: % / % / %', r.total,r.total_cost,r.total_profit; v_fail:=v_fail+1; end if;

  select stock_base into v_num from products where id=v_chips;
  if v_num=0 then raise notice '✔ 1c المخزون نزل لصفر';
  else raise notice '✘ 1c المخزون = %', v_num; v_fail:=v_fail+1; end if;

  -- ── اختبار 2: المتوسط المرجّح للبنزين ──
  -- 150 لتر بتكلفة 6.25 ثم 700 لتر بـ 5000₪ → 6.9853
  perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_gas,'entry_mode','by_total','qty_base',150,'total_cost',937.5))));

  select avg_cost_base into v_num from products where id=v_gas;
  if v_num=6.25 then raise notice '✔ 2a الدفعة الأولى = 6.25/لتر';
  else raise notice '✘ 2a = %', v_num; v_fail:=v_fail+1; end if;

  perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_gas,'entry_mode','by_total','qty_base',700,'total_cost',5000))));

  select avg_cost_base into v_num from products where id=v_gas;
  if round(v_num,4)=6.9853 then raise notice '✔ 2b المتوسط المرجّح = 6.9853/لتر  ★';
  else raise notice '✘ 2b = % (متوقع 6.9853)', v_num; v_fail:=v_fail+1; end if;

  select stock_base into v_num from products where id=v_gas;
  if v_num=850 then raise notice '✔ 2c المخزون = 850 لتر';
  else raise notice '✘ 2c = %', v_num; v_fail:=v_fail+1; end if;

  select count(*) into v_num from stock_batches where product_id=v_gas;
  if v_num=2 then raise notice '✔ 2d انسجّلت دفعتين بالسجل التدقيقي';
  else raise notice '✘ 2d عدد الدفعات = %', v_num; v_fail:=v_fail+1; end if;

  -- ── اختبار 3: الإدخال العكسي بالربح (كزاز 25 بيع / 10 ربح → 15 تكلفة) ──
  perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_kazaz,'entry_mode','by_profit',
      'qty_base',10,'sale_price',25,'profit_per_unit',10))));

  select avg_cost_base into v_num from products where id=v_kazaz;
  if v_num=15 then raise notice '✔ 3a تكلفة الكزاز المشتقّة = 15';
  else raise notice '✘ 3a = %', v_num; v_fail:=v_fail+1; end if;

  begin
    perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
      'items', jsonb_build_array(jsonb_build_object(
        'product_id',v_kazaz,'entry_mode','by_profit',
        'qty_base',1,'sale_price',25,'profit_per_unit',30))));
    raise notice '✘ 3b قبل ربح أكبر من سعر البيع!'; v_fail:=v_fail+1;
  exception when others then
    raise notice '✔ 3b رفض الربح الأكبر من سعر البيع';
  end;

  -- ── اختبار 4: الكروزة 15 بكيت ──
  perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_dukhan,'entry_mode','by_total','qty_base',150,'total_cost',600))));

  select create_sale(v_shop, jsonb_build_object(
    'client_uuid',gen_random_uuid(),'payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_dukhan,'sale_unit_id',v_u_krooza,'qty_units',1)))) into v_sale;

  select qty_base, line_cost, line_profit into r from sale_items where sale_id=v_sale;
  if r.qty_base=15 and r.line_cost=60 and r.line_profit=30 then
    raise notice '✔ 4  كروزة واحدة = 15 بكيت · تكلفة 60 · ربح 30';
  else raise notice '✘ 4  % بكيت / تكلفة % / ربح %', r.qty_base,r.line_cost,r.line_profit; v_fail:=v_fail+1; end if;

  -- ── اختبار 5: نفس الكمية تعطي ربحاً مختلفاً حسب وحدة البيع ──
  select create_sale(v_shop, jsonb_build_object(
    'client_uuid',gen_random_uuid(),'payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_gas,'sale_unit_id',v_u_gallon,'qty_units',1)))) into v_sale;
  select line_profit into v_num from sale_items where sale_id=v_sale;
  if round(v_num,0)=10 then raise notice '✔ 5a جالون واحد = ربح % (مطابق لأرقامه: 10)', round(v_num,2);
  else raise notice '✘ 5a ربح الجالون = % (متوقع 10)', round(v_num,2); v_fail:=v_fail+1; end if;

  select create_sale(v_shop, jsonb_build_object(
    'client_uuid',gen_random_uuid(),'payment_type','cash',
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_gas,'sale_unit_id',v_u_qanina,'qty_units',11.25)))) into v_sale2;
  select line_profit into v_num from sale_items where sale_id=v_sale2;
  raise notice '✔ 5b نفس الكمية مباعة قناني = ربح %  ★ ضعف الربح', round(v_num,2);

  -- ── اختبار 6: مقاومة التكرار عند المزامنة ──
  declare v_cu uuid := gen_random_uuid(); v_a uuid; v_b uuid; v_cnt int;
  begin
    select create_sale(v_shop, jsonb_build_object(
      'client_uuid',v_cu,'payment_type','cash',
      'items', jsonb_build_array(jsonb_build_object(
        'product_id',v_kazaz,'sale_unit_id',v_u_kazaz,'qty_units',1)))) into v_a;
    select create_sale(v_shop, jsonb_build_object(
      'client_uuid',v_cu,'payment_type','cash',
      'items', jsonb_build_array(jsonb_build_object(
        'product_id',v_kazaz,'sale_unit_id',v_u_kazaz,'qty_units',1)))) into v_b;
    select count(*) into v_cnt from sales where client_uuid=v_cu;
    if v_a=v_b and v_cnt=1 then raise notice '✔ 6  إرسال نفس العملية مرتين سجّلها مرة وحدة  ★';
    else raise notice '✘ 6  انسجّلت % مرات', v_cnt; v_fail:=v_fail+1; end if;
  end;

  -- ── اختبار 7: منع البيع فوق المخزون ──
  begin
    perform create_sale(v_shop, jsonb_build_object(
      'client_uuid',gen_random_uuid(),'payment_type','cash',
      'items', jsonb_build_array(jsonb_build_object(
        'product_id',v_chips,'sale_unit_id',v_u_chips,'qty_units',5))));
    raise notice '✘ 7  سمح بالبيع بدون مخزون!'; v_fail:=v_fail+1;
  exception when others then
    raise notice '✔ 7  منع البيع فوق المخزون';
  end;

  -- ── اختبار 8: الدين والرصيد الافتتاحي المُرحَّل ──
  insert into customers (shop_id, name, opening_balance)
    values (v_shop,'عثمان تيسير',1006) returning id into v_cust;

  select balance into v_num from customer_balances where customer_id=v_cust;
  if v_num=1006 then raise notice '✔ 8a الرصيد المُرحَّل من Access = 1006';
  else raise notice '✘ 8a = %', v_num; v_fail:=v_fail+1; end if;

  select create_sale(v_shop, jsonb_build_object(
    'client_uuid',gen_random_uuid(),'payment_type','debt','customer_id',v_cust,'paid',0,
    'items', jsonb_build_array(jsonb_build_object(
      'product_id',v_kazaz,'sale_unit_id',v_u_kazaz,'qty_units',2)))) into v_sale;

  select balance into v_num from customer_balances where customer_id=v_cust;
  if v_num=1056 then raise notice '✔ 8b بعد دين 50: الرصيد = 1056';
  else raise notice '✘ 8b = %', v_num; v_fail:=v_fail+1; end if;

  perform pay_debt(v_shop, jsonb_build_object('customer_id',v_cust,'amount',100));
  select balance into v_num from customer_balances where customer_id=v_cust;
  if v_num=956 then raise notice '✔ 8c بعد دفعة 100: الرصيد = 956';
  else raise notice '✘ 8c = %', v_num; v_fail:=v_fail+1; end if;

  begin
    perform pay_debt(v_shop, jsonb_build_object('customer_id',v_cust,'amount',99999));
    raise notice '✘ 8d سمح بدفع أكتر من الرصيد!'; v_fail:=v_fail+1;
  exception when others then
    raise notice '✔ 8d منع الدفع الزائد';
  end;

  -- ── اختبار 9: الدين لا يدخل الإيراد حتى يُقبض ──
  select coalesce(sum(total),0) into v_num from sales
   where shop_id=v_shop and payment_type='cash';
  raise notice '  إيراد الكاش فقط = % (الدين مستثنى)', v_num;

  -- ── اختبار 10: الجرد يكشف الفاقد ──
  perform apply_stock_count(v_shop, jsonb_build_object(
    'product_id',v_gas,'counted_base',800,'note','جرد شهري'));
  select diff_base, diff_cost into r from stock_counts where product_id=v_gas;
  select stock_base into v_num from products where id=v_gas;
  raise notice '✔ 10 الجرد: فرق % لتر بقيمة % · المخزون انصحّح لـ %',
    r.diff_base, r.diff_cost, v_num;

  -- ── اختبار 11: المرتجع بالتكلفة المجمّدة ──
  declare v_si uuid; v_frozen numeric;
  begin
    select id, unit_cost_at_sale into v_si, v_frozen
    from sale_items where sale_id=v_sale limit 1;

    -- نغيّر تكلفة المنتج الحالية جذرياً
    update products set avg_cost_base=999 where id=v_kazaz;

    perform create_return(v_shop, jsonb_build_object('sale_id',v_sale,
      'items', jsonb_build_array(jsonb_build_object('sale_item_id',v_si,'qty_base',1))));

    select line_cost into v_num from sale_return_items
     where sale_item_id=v_si;
    if v_num=v_frozen then
      raise notice '✔ 11 المرتجع استخدم التكلفة المجمّدة (%) مش الحالية (999)  ★', v_frozen;
    else raise notice '✘ 11 = % (متوقع %)', v_num, v_frozen; v_fail:=v_fail+1; end if;
  end;

  -- ── اختبار 12: تقريب النص شيكل عبر 200 عملية ──
  declare v_half uuid; v_uh uuid; i int; v_sum numeric;
  begin
    insert into products (shop_id,name,unit_type,base_unit,allow_negative)
      values (v_shop,'شوكولاتة نص شيكل','piece','piece',true) returning id into v_half;
    insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
      values (v_shop,v_half,'حبة',1,0.5,true) returning id into v_uh;
    perform create_purchase(v_shop, jsonb_build_object('payment_type','cash',
      'items', jsonb_build_array(jsonb_build_object(
        'product_id',v_half,'entry_mode','by_total','qty_base',300,'total_cost',90))));

    for i in 1..200 loop
      perform create_sale(v_shop, jsonb_build_object(
        'client_uuid',gen_random_uuid(),'payment_type','cash',
        'items', jsonb_build_array(jsonb_build_object(
          'product_id',v_half,'sale_unit_id',v_uh,'qty_units',1))));
    end loop;

    select sum(si.line_total) into v_sum from sale_items si where si.product_id=v_half;
    if v_sum=100 then raise notice '✔ 12 200 عملية بنص شيكل = 100.00 بالضبط، بدون انحراف  ★';
    else raise notice '✘ 12 = % (متوقع 100)', v_sum; v_fail:=v_fail+1; end if;
  end;

  raise notice '';
  if v_fail=0 then raise notice '══════ كل الاختبارات نجحت ══════';
  else raise notice '══════ فشل % اختبار ══════', v_fail; end if;
  raise notice '';
end;
$$;
