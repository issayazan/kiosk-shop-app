-- ═══════════════════════════════════════════════════════════════
-- كشك الديراوي — 06: ربط حسابك بالمتجر
--
-- ⚠ قبل تشغيل هذا الملف لازم تكون أنشأت المستخدم من:
--    Authentication → Users → Add user
--    الإيميل: issayazan775@gmail.com   مع تفعيل Auto Confirm User
--
-- بدون هذا الربط رح تسجّل دخول بنجاح لكن ما تشوف ولا صف بيانات،
-- لأن سياسات الحماية بتمرّر الوصول عبر عضويتك في المتجر فقط.
-- ═══════════════════════════════════════════════════════════════

insert into shop_users (shop_id, user_id, role, active)
select s.id, u.id, 'owner', true
from shops s
cross join auth.users u
where s.name = 'كشك الديراوي'
  and u.email = 'issayazan775@gmail.com'
on conflict (shop_id, user_id) do update
  set role = 'owner', active = true;

-- تحقق: لازم يرجّع صف واحد فيه إيميلك ودورك owner
select sh.name as المتجر, u.email as الحساب, su.role as الدور, su.active as فعّال
from shop_users su
join shops sh on sh.id = su.shop_id
join auth.users u on u.id = su.user_id;
