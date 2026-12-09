-- اختبار العزل ومحرك الاستعادة. كل فحص بيطبع PASS أو بيوقف بخطأ.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- بيانات: عيادتين، مستخدم لكل وحدة
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
insert into clinics (id, name, slug) values
 ('11111111-0000-0000-0000-000000000001','عيادة الأسنان','dent'),
 ('22222222-0000-0000-0000-000000000002','عيادة الأطفال','kids');
insert into clinic_members values
 ('11111111-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','reception'),
 ('22222222-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','reception');
insert into doctors (id, clinic_id, full_name) values
 ('d1000000-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','د. سامي'),
 ('d2000000-0000-0000-0000-000000000002','22222222-0000-0000-0000-000000000002','د. ليلى');
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values
 ('11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001', extract(dow from current_date+1), '09:00','10:00',15);
insert into patients (id, clinic_id, phone, full_name) values
 ('a1000000-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','0599111111','محمد أحمد خليل يوسف'),
 ('a1000000-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000001','0599111111','سارة محمد أحمد خليل'),
 ('a1000000-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000001','0599222222','علي حسن علي حسن'),
 ('a2000000-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000002','0599333333','ريم سعيد ناصر عمر');
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ab000000-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001',
   ((current_date+1)+time '09:00') at time zone 'Asia/Hebron', ((current_date+1)+time '09:15') at time zone 'Asia/Hebron');

create temp table r (n serial, test text, ok boolean);
grant all on r, r_n_seq to authenticated, anon;

-- ===== كمستخدم العيادة A =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into r(test, ok) select 'A يشوف مرضاه بس (3)', count(*) = 3 from patients;
insert into r(test, ok) select 'A ما بيشوف دكاترة B', count(*) = 0 from doctors where clinic_id = '22222222-0000-0000-0000-000000000002';
insert into r(test, ok) select 'A يشوف عيادته بس', count(*) = 1 from clinics;
do $$ begin
  insert into patients (clinic_id, phone, full_name) values ('22222222-0000-0000-0000-000000000002','0599000000','دخيل دخيل دخيل دخيل');
  insert into r(test, ok) values ('A ما بيقدر يضيف مريض لـ B', false);
exception when insufficient_privilege then insert into r(test, ok) values ('A ما بيقدر يضيف مريض لـ B', true); end $$;
with u as (update patients set full_name = 'مخترق مخترق مخترق مخترق' where clinic_id = '22222222-0000-0000-0000-000000000002' returning 1)
insert into r(test, ok) select 'A ما بيقدر يعدّل مرضى B', count(*) = 0 from u;
with u as (delete from appointments where clinic_id = '22222222-0000-0000-0000-000000000002' returning 1)
insert into r(test, ok) select 'A ما بيقدر يحذف مواعيد B', count(*) = 0 from u;
do $$ begin  -- موعد بعيادة A لمريض من B (مفتاح مركّب)
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values
   ('11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001', now()+interval '3 day', now()+interval '3 day 15 min');
  insert into r(test, ok) values ('A ما بيقدر يربط مريض B بموعد عنده', false);
exception when foreign_key_violation then insert into r(test, ok) values ('A ما بيقدر يربط مريض B بموعد عنده', true); end $$;
do $$ begin
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values
   ('11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000003',
    ((current_date+1)+time '09:05') at time zone 'Asia/Hebron', ((current_date+1)+time '09:20') at time zone 'Asia/Hebron');
  insert into r(test, ok) values ('ما في حجز متداخل لنفس الدكتور', false);
exception when exclusion_violation then insert into r(test, ok) values ('ما في حجز متداخل لنفس الدكتور', true); end $$;
do $$ begin
  insert into patients (clinic_id, phone, full_name) values ('11111111-0000-0000-0000-000000000001','0599444444','اسم ثلاثي فقط');
  insert into r(test, ok) values ('الاسم لازم رباعي', false);
exception when check_violation then insert into r(test, ok) values ('الاسم لازم رباعي', true); end $$;
do $$ begin perform issue_patient_link('22222222-0000-0000-0000-000000000002','0599333333');
  insert into r(test, ok) values ('A ما بيقدر يطلع رابط لمريض B', false);
exception when others then insert into r(test, ok) values ('A ما بيقدر يطلع رابط لمريض B', true); end $$;
select issue_patient_link('11111111-0000-0000-0000-000000000001','0599111111') as tok_family \gset
select issue_patient_link('11111111-0000-0000-0000-000000000001','0599222222') as tok_ali \gset
do $$ begin perform 1 from patient_links; insert into r(test, ok) values ('A ما بيقرأ هاشات الروابط', false);
exception when insufficient_privilege then insert into r(test, ok) values ('A ما بيقرأ هاشات الروابط', true); end $$;

-- ===== كمستخدم B =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r(test, ok) select 'B يشوف مريضه بس (1)', count(*) = 1 from patients;
insert into r(test, ok) select 'B ما بيشوف مواعيد A', count(*) = 0 from appointments;
insert into r(test, ok) select 'B ما بيشوف سجل تدقيق A', count(*) = 0 from audit_logs where clinic_id = '11111111-0000-0000-0000-000000000001';

-- ===== زائر anon =====
reset request.jwt.claim.sub; set role anon;
do $$ begin perform link_ok('x'); insert into r(test, ok) values ('anon ما بيستدعي link_ok مباشرة', false);
exception when insufficient_privilege then insert into r(test, ok) values ('anon ما بيستدعي link_ok مباشرة', true); end $$;
do $$ begin perform 1 from patients; insert into r(test, ok) values ('anon ما بيقرأ الجداول', false);
exception when insufficient_privilege then insert into r(test, ok) values ('anon ما بيقرأ الجداول', true); end $$;
insert into r(test, ok) select 'الصفحة العامة: 4 خانات، 3 فاضية', count(*) = 4 and count(*) filter (where is_free) = 3
  from public_day('dent', current_date + 1);
insert into r(test, ok) select 'رابط العيلة بيرجع موعد العيلة', count(*) = 1 from my_family_appointments(:'tok_family');
insert into r(test, ok) select 'رابط غلط ما بيرجع شي', count(*) = 0 from my_family_appointments('xxxx');

-- ===== محرك الاستعادة =====
reset role;
insert into waiting_list (id, clinic_id, doctor_id, patient_id, wanted_date, created_at) values
 ('aa000000-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000003', current_date+1, now()-interval '2 hour'),
 ('aa000000-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000002', current_date+1, now()-interval '1 hour');
update appointments set status = 'cancelled' where id = 'ab000000-0000-0000-0000-000000000001';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select offer_next('ab000000-0000-0000-0000-000000000001') as offer1 \gset
insert into r(test, ok) select 'العرض راح لأول واحد بالدور (علي)', waiting_id = 'aa000000-0000-0000-0000-000000000001' from slot_offers where id = :'offer1';
insert into r(test, ok) select 'العرض مسودة بلا مهلة قبل تأكيد الإرسال', status = 'draft' and expires_at is null from slot_offers where id = :'offer1';
insert into r(test, ok) select 'offer_next ثاني مرة بيرجع نفس العرض (idempotent)', offer_next('ab000000-0000-0000-0000-000000000001') = :'offer1';
select set_config('t.offer', :'offer1', false), set_config('t.fam', :'tok_family', false), set_config('t.ali', :'tok_ali', false) \g /dev/null
reset role; set role anon;
do $$ begin perform accept_offer(current_setting('t.offer')::uuid, current_setting('t.ali'));
  insert into r(test, ok) values ('ما بينقبل عرض قبل ما ينبعت', false);
exception when others then insert into r(test, ok) values ('ما بينقبل عرض قبل ما ينبعت', sqlerrm = 'offer is draft'); end $$;
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into r(test, ok) select 'المهلة 10 دقايق من لحظة تأكيد الإرسال', mark_offer_sent(:'offer1') between now() + interval '9 min 59 s' and now() + interval '10 min 1 s';
reset request.jwt.claim.sub; reset role; set role anon;
do $$ begin perform accept_offer(current_setting('t.offer')::uuid, current_setting('t.fam'));
  insert into r(test, ok) values ('رابط عيلة ثانية ما بيقبل عرض مش إلها', false);
exception when others then insert into r(test, ok) values ('رابط عيلة ثانية ما بيقبل عرض مش إلها', sqlerrm = 'not allowed'); end $$;
select accept_offer(:'offer1', :'tok_ali') as new_appt \gset
do $$ begin perform accept_offer(current_setting('t.offer')::uuid, current_setting('t.ali'));
  insert into r(test, ok) values ('القبول مرة وحدة بس', false);
exception when others then insert into r(test, ok) values ('القبول مرة وحدة بس', sqlerrm = 'offer is accepted'); end $$;
reset role;
insert into r(test, ok) select 'الموعد الجديد لعلي من مصدر الاستعادة', patient_id = 'a1000000-0000-0000-0000-000000000003' and source = 'recovery' from appointments where id = :'new_appt';

-- انتهاء المهلة + الكنّاس
update appointments set status = 'cancelled' where id = :'new_appt';
select sweep_offers() \g /dev/null
select id as offer2 from slot_offers where cancelled_appointment_id = :'new_appt' and status = 'draft' \gset
insert into r(test, ok) select 'الكنّاس طلّع مسودة لسارة (التالية)', waiting_id = 'aa000000-0000-0000-0000-000000000002' from slot_offers where id = :'offer2';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select mark_offer_sent(:'offer2') \g /dev/null
reset request.jwt.claim.sub; reset role;
update slot_offers set expires_at = now() - interval '1 second', sent_at = now() - interval '11 min' where id = :'offer2';
select set_config('t.offer2', :'offer2', false) \g /dev/null
set role anon;
do $$ begin perform accept_offer(current_setting('t.offer2')::uuid, current_setting('t.fam'));
  insert into r(test, ok) values ('عرض منتهي ما بينقبل', false);
exception when others then insert into r(test, ok) values ('عرض منتهي ما بينقبل', sqlerrm = 'offer expired'); end $$;
reset role;
insert into waiting_list (id, clinic_id, doctor_id, patient_id, wanted_date) values
 ('aa000000-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000001', current_date+1);
insert into r(test, ok) select 'الكنّاس أنهى عرض واحد', sweep_offers() = 1;
insert into r(test, ok) select 'تشغيل الكنّاس مرة ثانية ما بيغيّر شي', sweep_offers() = 0;
insert into r(test, ok) select 'سارة رجعت لقائمة الانتظار بعد الانتهاء', status in ('waiting','offered') from waiting_list where id = 'aa000000-0000-0000-0000-000000000002';

-- رفض
select id as offer3 from slot_offers where cancelled_appointment_id = :'new_appt' and status = 'draft' \gset
insert into r(test, ok) select 'بعد الانتهاء العرض راح للتالي (محمد) مش لسارة مرة ثانية', waiting_id = 'aa000000-0000-0000-0000-000000000003' from slot_offers where id = :'offer3';
set role anon;
select decline_offer(:'offer3', :'tok_family') \g /dev/null
reset role;
insert into r(test, ok) select 'الرفض انسجل', status = 'declined' from slot_offers where id = :'offer3';

-- الروابط
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select revoke_patient_link('11111111-0000-0000-0000-000000000001','0599111111') \g /dev/null
reset request.jwt.claim.sub; set role anon;
insert into r(test, ok) select 'رابط ملغي ما بيرجع شي', count(*) = 0 from my_family_appointments(:'tok_family');
reset role; update patient_links set expires_at = now() - interval '1 s' where phone = '0599222222';
set role anon;
insert into r(test, ok) select 'رابط منتهي ما بيرجع شي', count(*) = 0 from my_family_appointments(:'tok_ali');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link('11111111-0000-0000-0000-000000000001','0599222222') as tok_ali2 \gset
reset request.jwt.claim.sub; reset role;
insert into r(test, ok) select 'إعادة إصدار رابط منتهي بترجّعه يشتغل', exists (select 1 from link_ok(:'tok_ali2'));
insert into r(test, ok) select 'الرابط القديم بطل يشتغل بعد إعادة الإصدار', not exists (select 1 from link_ok(:'tok_ali'));
insert into r(test, ok) select 'طول التوكن 48 خانة hex (192 بت)', length(:'tok_ali') = 48;

-- السجل
insert into r(test, ok) select 'السجل فيه: حجز، إلغاء، عرض، إرسال، قبول، رفض، انتهاء، إلغاء رابط',
  bool_and(x) from (select exists (select 1 from audit_logs where action like pat) x from unnest(array[
   'appointments:created','appointments:booked->cancelled','slot_offers:created','slot_offers:draft->pending',
   'slot_offers:pending->accepted','slot_offers:draft->declined','slot_offers:pending->expired','link_revoked']) pat) q;

select n, case when ok then 'PASS' else 'FAIL' end as result, test from r order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r;
