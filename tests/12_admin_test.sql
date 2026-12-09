-- المرحلة 5: إدارة الدكاترة والدوام (يشتغل بعد 11 على قاعدة t)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r8 (n serial, test text, ok boolean);
grant all on r8, r8_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
-- المالك c1 (من 07)، استقبال a، دكتور d1
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into doctors (id, clinic_id, full_name, specialty) values ('ad000000-0000-0000-0000-000000000001', :'C', 'د. جديد', 'عيون');
insert into r8(test,ok) select 'المدير بيضيف دكتور', count(*) = 1 from doctors where id = 'ad000000-0000-0000-0000-000000000001';
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values (:'C', 'ad000000-0000-0000-0000-000000000001', 1, '08:00', '12:00', 15);
do $$ begin
  insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values ('11111111-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000001', 1, '11:00', '14:00', 15);
  insert into r8(test,ok) values ('فترتين متداخلات بنفس اليوم → مرفوض', false);
exception when exclusion_violation then insert into r8(test,ok) values ('فترتين متداخلات بنفس اليوم → مرفوض', true); end $$;
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values (:'C', 'ad000000-0000-0000-0000-000000000001', 1, '12:00', '14:00', 20);
insert into r8(test,ok) select 'فترة ملاصقة (12:00) مسموحة', count(*) = 2 from schedules where doctor_id = 'ad000000-0000-0000-0000-000000000001';
do $$ begin
  insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values ('11111111-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000001', 2, '14:00', '10:00', 15);
  insert into r8(test,ok) values ('نهاية قبل البداية → مرفوض', false);
exception when check_violation then insert into r8(test,ok) values ('نهاية قبل البداية → مرفوض', true); end $$;
update clinics set offer_minutes = 15 where id = :'C';
insert into r8(test,ok) select 'المدير بيغيّر مهلة العرض', offer_minutes = 15 from clinics where id = :'C';
do $$ begin update clinics set offer_minutes = 0 where id = '11111111-0000-0000-0000-000000000001'; insert into r8(test,ok) values ('مهلة 0 → مرفوض', false);
exception when check_violation then insert into r8(test,ok) values ('مهلة 0 → مرفوض', true); end $$;
do $$ begin update clinics set slug = 'hacked' where id = '11111111-0000-0000-0000-000000000001'; insert into r8(test,ok) values ('المدير ما بيغيّر رابط العيادة (slug)', false);
exception when insufficient_privilege then insert into r8(test,ok) values ('المدير ما بيغيّر رابط العيادة (slug)', true); end $$;
with u as (update clinics set name = 'مخترق' where id = '22222222-0000-0000-0000-000000000002' returning 1)
insert into r8(test,ok) select 'المدير ما بيعدّل عيادة ثانية', count(*) = 0 from u;
-- موعد جاي بيصير برّا الدوام
reset role;
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at)
 select 'ae000000-0000-0000-0000-000000000001', :'C', 'ad000000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000003',
        (((now() at time zone 'Asia/Hebron')::date + (8 - extract(dow from (now() at time zone 'Asia/Hebron'))::int) % 7 + 7) + time '09:00') at time zone 'Asia/Hebron',
        (((now() at time zone 'Asia/Hebron')::date + (8 - extract(dow from (now() at time zone 'Asia/Hebron'))::int) % 7 + 7) + time '09:15') at time zone 'Asia/Hebron';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into r8(test,ok) select 'قبل التعديل: ما في مواعيد برّا الدوام للدكتور الجديد', count(*) = 0 from admin_orphan_appointments(:'C') where doctor_name = 'د. جديد';
update schedules set start_time = '10:00' where doctor_id = 'ad000000-0000-0000-0000-000000000001' and start_time = '08:00';
insert into r8(test,ok) select 'بعد تقصير الدوام: الموعد بيطلع «برّا الدوام»', count(*) = 1 and bool_and(reason = 'outside_schedule') from admin_orphan_appointments(:'C') where doctor_name = 'د. جديد';
update doctors set active = false where id = 'ad000000-0000-0000-0000-000000000001';
insert into r8(test,ok) select 'تعطيل الدكتور: الموعد بيطلع «دكتور معطّل»', count(*) = 1 and bool_and(reason = 'doctor_inactive') from admin_orphan_appointments(:'C') where doctor_name = 'د. جديد';
reset role;
insert into r8(test,ok) select 'الصفحة العامة ما بتعرض دكتور معطّل', count(*) = 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 7) where doctor_id = 'ad000000-0000-0000-0000-000000000001';
insert into r8(test,ok) select 'السجل فيه إضافة الدكتور وتعديل الدوام والعيادة', count(distinct action) = 3 from audit_logs where action in ('doctors:insert','schedules:update','clinics:update');
-- الاستقبال والدكتور ما بيديروا
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin insert into doctors (clinic_id, full_name) values ('11111111-0000-0000-0000-000000000001', 'استقبال بيضيف'); insert into r8(test,ok) values ('الاستقبال ما بيضيف دكاترة', false);
exception when insufficient_privilege then insert into r8(test,ok) values ('الاستقبال ما بيضيف دكاترة', true); end $$;
with u as (update schedules set end_time = '23:00' where clinic_id = '11111111-0000-0000-0000-000000000001' returning 1)
insert into r8(test,ok) select 'الاستقبال ما بيعدّل الدوام', count(*) = 0 from u;
with u as (update clinics set offer_minutes = 30 where id = '11111111-0000-0000-0000-000000000001' returning 1)
insert into r8(test,ok) select 'الاستقبال ما بيغيّر الإعدادات', count(*) = 0 from u;
insert into r8(test,ok) select 'الاستقبال بيشوف المواعيد اللي برّا الدوام (ليتواصل معهم)', count(*) >= 1 from admin_orphan_appointments(:'C');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into r8(test,ok) select 'الدكتور ما بيشوف قائمة «برّا الدوام»', count(*) = 0 from admin_orphan_appointments(:'C');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r8(test,ok) select 'عيادة ثانية ما بتشوف «برّا الدوام» عندنا', count(*) = 0 from admin_orphan_appointments(:'C');
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r8 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r8;
