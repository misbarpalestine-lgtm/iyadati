-- إشعارات: الأحداث بتنكتب بالطابور صح (يشتغل بعد 12)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r9 (n serial, test text, ok boolean);
grant all on r9, r9_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
\set D1 'd1000000-0000-0000-0000-000000000001'
delete from notification_queue;
-- حجز من الصفحة
set role anon;
select book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 9 + time '10:00') at time zone 'Asia/Hebron', 'زائر بدو إشعار للاستقبال', '0598700001', 'push-dev-0001') \g /dev/null
reset role;
insert into r9(test,ok) select 'حجز الصفحة → إشعار للاستقبال', count(*) = 1 and bool_and(title = 'حجز جديد من الصفحة' and url like '/reception?doctor=%') from notification_queue where audience = 'front' and kind = 'public_booking';
-- وصول → الدكتور؛ نداء → المرضى
insert into patients (id, clinic_id, phone, full_name) values
 ('ba000000-0000-0000-0000-000000000001',:'C','0598700011','أول بالدور هون تجربة'),
 ('ba000000-0000-0000-0000-000000000002',:'C','0598700012','ثاني بالدور هون تجربة'),
 ('ba000000-0000-0000-0000-000000000003',:'C','0598700013','ثالث بالدور هون تجربة'),
 ('ba000000-0000-0000-0000-000000000004',:'C','0598700014','رابع بالدور هون تجربة');
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at)
 select ('bb000000-0000-0000-0000-00000000000' || g)::uuid, :'C', :'D1', ('ba000000-0000-0000-0000-00000000000' || g)::uuid,
        date_trunc('minute', now()) + (g || ' min')::interval, date_trunc('minute', now()) + (g || ' min')::interval + interval '1 min'
 from generate_series(1,4) g;
update appointments set status = 'in_room' where doctor_id = :'D1' and status = 'in_room';  -- لا شيء
update appointments set status = 'done' where doctor_id = :'D1' and status = 'in_room';
update appointments set status = 'arrived' where id::text like 'bb000000%';
insert into r9(test,ok) select 'كل وصول → إشعار للدكتور (4) مع رقم الدور', count(*) = 4 and bool_and(doctor_id = :'D1' and body like '%دور%') from notification_queue where audience = 'doctor' and kind = 'arrived';
-- الأول دخل: الثاني صار «الجاي»، والرابع «قدامه اثنين»
update appointments set status = 'in_room' where id = 'bb000000-0000-0000-0000-000000000001';
insert into r9(test,ok) select '«إنت الجاي» للثاني', count(*) = 1 from notification_queue where audience = 'family' and kind = 'next' and phone = '0598700012';
insert into r9(test,ok) select '«قرب دورك» للرابع (قدامه اثنين)', count(*) = 1 from notification_queue where audience = 'family' and kind = 'near' and phone = '0598700014';
insert into r9(test,ok) select 'الثالث ما بياخد إشعار (قدامه واحد)', count(*) = 0 from notification_queue where audience = 'family' and phone = '0598700013';
-- عرض
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at, status) values
 ('bb000000-0000-0000-0000-000000000009', :'C', :'D1', 'ba000000-0000-0000-0000-000000000003', now() + interval '3 day', now() + interval '3 day 15 min', 'cancelled');
insert into waiting_list (id, clinic_id, doctor_id, patient_id, wanted_date) values
 ('bc000000-0000-0000-0000-000000000001', :'C', :'D1', 'ba000000-0000-0000-0000-000000000004', ((now() + interval '3 day') at time zone 'Asia/Hebron')::date);
select offer_next('bb000000-0000-0000-0000-000000000009') as off \gset
insert into r9(test,ok) select 'مسودة العرض ما بتبعت إشعار', count(*) = 0 from notification_queue where kind = 'offer';
update slot_offers set status = 'pending', sent_at = now(), expires_at = now() + interval '10 min' where id = :'off';
insert into r9(test,ok) select 'تأكيد الإرسال → إشعار عرض للعيلة (مع offer_id، بلا رابط)', count(*) = 1 and bool_and(offer_id = :'off' and url is null) from notification_queue where kind = 'offer' and phone = '0598700014';
update slot_offers set status = 'expired' where id = :'off';
insert into r9(test,ok) select 'انتهاء المهلة → إشعار للاستقبال', count(*) = 1 from notification_queue where audience = 'front' and kind = 'offer_expired';
-- إلغاء من العيلة
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598700001') as tk \gset
reset role; reset request.jwt.claim.sub;
select a.id as pubappt from appointments a join patients p on p.id = a.patient_id where p.phone = '0598700001' \gset
set role anon;
select patient_cancel(:'tk', :'pubappt') \g /dev/null
reset role;
insert into r9(test,ok) select 'إلغاء من المريض → إشعار للاستقبال', count(*) = 1 from notification_queue where kind = 'patient_cancelled';
-- اشتراك عيلة
set role anon;
insert into r9(test,ok) select 'اشتراك بتوكن صحيح', family_subscribe(:'tk', 'https://push.example/abc', 'p', 'a');
insert into r9(test,ok) select 'اشتراك بتوكن غلط → لأ', not family_subscribe('bad-token', 'https://push.example/xyz', 'p', 'a');
do $$ begin perform 1 from push_subscriptions; insert into r9(test,ok) values ('anon ما بيقرأ الاشتراكات', false);
exception when insufficient_privilege then insert into r9(test,ok) values ('anon ما بيقرأ الاشتراكات', true); end $$;
reset role;
insert into r9(test,ok) select 'الاشتراك مربوط برابط العيلة، والتوكن مش مخزّن', count(*) = 1 and bool_and(link_id is not null and user_id is null and endpoint not like '%' || :'tk' || '%') from push_subscriptions;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from notification_queue; insert into r9(test,ok) values ('الموظف ما بيقرأ الطابور مباشرة', false);
exception when insufficient_privilege then insert into r9(test,ok) values ('الموظف ما بيقرأ الطابور مباشرة', true); end $$;
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r9 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r9;
