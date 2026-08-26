-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — دوال مساعدة
-- 000_helpers.sql  (شغّله أول واحد)
-- ═══════════════════════════════════════════════════════════════

-- غلاف حول auth.uid() الخاص بـ Supabase.
-- على Supabase يرجّع معرّف المستخدم الحالي؛ محلياً (بدون سكيما auth) يرجّع null
-- حتى تقدر تشغّل نفس الملفات على قاعدة اختبار عادية.
create or replace function auth_uid()
returns uuid
language plpgsql
stable
as $$
begin
  return auth.uid();
exception
  when others then
    return null;
end;
$$;

-- ملاحظة: is_shop_member() معرّفة في 002_rls.sql لأنها تعتمد على جدول shop_users.
