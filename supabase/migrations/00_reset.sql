-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — 00: تصفير القاعدة قبل إعادة البناء
--
-- ⚠️ هذا الملف يمسح كل جداول التطبيق وبياناتها.
--
-- شغّله فقط لأنك ركّبت نسخة سابقة من المخطط وما زال ما في مبيعات
-- حقيقية. النسخة السابقة كانت ناقصة:
--   • العروض كانت تتخطى RLS وتسرّب بيانات كل المتاجر
--   • دوال البيع والشراء ما كانت تتحقق من عضوية المستدعي
--   • ما كان فيها الموردين ولا دالة تسديدهم
--
-- ما بيمسّ حسابك: سكيما auth ما بتنلمس، فما بتحتاج تعمل مستخدم جديد.
-- بعده شغّل الملفات من 01 لـ 08 بالترتيب.
-- ═══════════════════════════════════════════════════════════════

drop schema public cascade;
create schema public;

-- إرجاع الصلاحيات اللي بتعتمد عليها Supabase.
-- بنتجاهل أي دور مش موجود بدل ما نوقف بخطأ.
do $$
declare r text;
begin
  foreach r in array array['postgres','anon','authenticated','service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant usage on schema public to %I', r);
      execute format('grant all on schema public to %I', r);
      execute format('alter default privileges in schema public grant all on tables to %I', r);
      execute format('alter default privileges in schema public grant all on functions to %I', r);
      execute format('alter default privileges in schema public grant all on sequences to %I', r);
    end if;
  end loop;
  raise notice 'انمسحت الجداول القديمة. هلأ شغّل 01 لـ 08 بالترتيب.';
end;
$$;
