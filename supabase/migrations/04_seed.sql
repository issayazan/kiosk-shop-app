-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — بيانات البداية
-- 004_seed.sql
--
-- المتجر، مجموعات الأسعار، التصنيفات، والمنتجات الفعلية.
-- الكميات والتكاليف تُدخل لاحقاً من شاشة "إدخال بضاعة" — هذا الملف
-- يعرّف الأصناف فقط، لا يخترع أرقاماً.
-- ═══════════════════════════════════════════════════════════════

do $$
declare
  v_shop uuid;
  v_pg_half uuid; v_pg_1 uuid; v_pg_3 uuid; v_pg_6 uuid;
  v_cat_snack uuid; v_cat_smoke uuid; v_cat_fuel uuid; v_cat_argeela uuid;
  v_p uuid;
begin
  insert into shops (name, currency) values ('كشك الديراوي','₪')
  returning id into v_shop;

  -- ── مجموعات الأسعار: تبويبات شاشة البيع ──
  insert into price_groups (shop_id,name,price,sort_order) values
    (v_shop,'نص شيكل',0.5,1) returning id into v_pg_half;
  insert into price_groups (shop_id,name,price,sort_order) values
    (v_shop,'شيكل',1,2) returning id into v_pg_1;
  insert into price_groups (shop_id,name,price,sort_order) values
    (v_shop,'٣ شيكل',3,3) returning id into v_pg_3;
  insert into price_groups (shop_id,name,price,sort_order) values
    (v_shop,'٦ شيكل',6,4) returning id into v_pg_6;

  -- ── التصنيفات ──
  insert into categories (shop_id,name,sort_order) values (v_shop,'شبس وشوكولاتة',1)
    returning id into v_cat_snack;
  insert into categories (shop_id,name,sort_order) values (v_shop,'دخان',2)
    returning id into v_cat_smoke;
  insert into categories (shop_id,name,sort_order) values (v_shop,'بنزين',3)
    returning id into v_cat_fuel;
  insert into categories (shop_id,name,sort_order) values (v_shop,'أراجيل',4)
    returning id into v_cat_argeela;

  -- ═══ البنزين — النمط D (سائب، وحدته اللتر) ═══
  -- ⚠ المعاملات أدناه تقديرية مشتقّة من أسعاره (قنينة 10 · نص 50 · جالون 100)
  --   عند تكلفة ~7₪ للتر. عدّلها من شاشة المنتجات بالسعة الحقيقية باللتر.
  insert into products (shop_id,name,category_id,unit_type,base_unit,track_batches)
    values (v_shop,'بنزين',v_cat_fuel,'bulk','liter',true) returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default,sort_order) values
    (v_shop,v_p,'قنينة',    1.1452, 10,  true,  1),
    (v_shop,v_p,'نص جالون', 6.4423, 50,  false, 2),
    (v_shop,v_p,'جالون',   12.8846,100,  false, 3);

  -- ═══ المعسل — النمط D (سائب، وحدته الغرام) ═══
  -- يُضاف بدون تكلفة وبدون وحدات بيع. cost_entered=false ⇒ يظهر بشارة
  -- "تكلفة غير مُدخلة" ولا يُحتسب ربحه ضمن الربح الحقيقي.
  insert into products (shop_id,name,category_id,unit_type,base_unit,track_batches,allow_negative)
    values (v_shop,'معسل',v_cat_argeela,'bulk','gram',true,true);

  -- ═══ الأراجيل — النمط B (إدخال عكسي بالربح) ═══
  insert into products (shop_id,name,category_id,unit_type,base_unit)
    values (v_shop,'كزاز أراجيل',v_cat_argeela,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,25,true);

  insert into products (shop_id,name,category_id,unit_type,base_unit)
    values (v_shop,'روس أراجيل',v_cat_argeela,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,5,true);

  -- ═══ الدخان العربي — النمط A + C ═══
  -- الكروزة 10 بكيت
  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'دخان عربي',v_cat_smoke,v_pg_6,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default,sort_order) values
    (v_shop,v_p,'بكيت',  1, 6,true, 1),
    (v_shop,v_p,'كروزة',10,60,false,2);

  -- ⚠ النوع الوحيد اللي كروزته 15 بكيت — معرّف لوحده عن قصد
  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'دخان عربي (كروزة ١٥)',v_cat_smoke,v_pg_6,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default,sort_order) values
    (v_shop,v_p,'بكيت',  1, 6,true, 1),
    (v_shop,v_p,'كروزة',15,90,false,2);

  -- ═══ الشبس والشوكولاتة — النمط A ═══
  -- أصناف نموذجية: بدّل الأسماء بأسماء بضاعته الفعلية من شاشة المنتجات.
  -- كل صنف باسمه (مش بسعره فقط) لأن متابعة المخزون كاملة.
  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'شبس ١ شيكل — صنف ١',v_cat_snack,v_pg_1,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,1,true);

  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'شبس نص شيكل — صنف ١',v_cat_snack,v_pg_half,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,0.5,true);

  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'شوكولاتة ١ شيكل — صنف ١',v_cat_snack,v_pg_1,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,1,true);

  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'شوكولاتة ٣ شيكل — صنف ١',v_cat_snack,v_pg_3,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,3,true);

  insert into products (shop_id,name,category_id,price_group_id,unit_type,base_unit)
    values (v_shop,'شوكولاتة نص شيكل — صنف ١',v_cat_snack,v_pg_half,'piece','piece') returning id into v_p;
  insert into product_sale_units (shop_id,product_id,name,factor,sale_price,is_default)
    values (v_shop,v_p,'حبة',1,0.5,true);

  -- ── تصنيفات المصاريف الافتراضية ──
  insert into settings (shop_id,key,value) values
    (v_shop,'expense_categories','["كهربا","إيجار","مواصلات","صيانة","أخرى"]'::jsonb),
    (v_shop,'repricing_alert_threshold','0.03'::jsonb);  -- تنبيه عند تغيّر التكلفة 3%

  raise notice 'shop_id = %', v_shop;
  raise notice 'خزّن هذا المعرّف — بتحتاجه لملف استيراد الديون ولربط حسابك بالمتجر.';
end;
$$;
