-- المرحلة 4: صفحة المريض (يشتغل بعد كل الاختبارات السابقة على قاعدة t)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r5 (n serial, test text, ok boolean);
grant all on r5, r5_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
\set D3 'd3000000-0000-0000-0000-000000000003'
-- عيلة: أب + بنت، رقم واحد. وعيلة ثانية.
insert into patients (id, clinic_id, phone, full_name) values
 ('fa000000-0000-0000-0000-000000000001',:'C','0598800001','أب العيلة الأولى هون'),
 ('fa000000-0000-0000-0000-000000000002',:'C','0598800001','بنت العيلة الأولى هون'),
 ('fb000000-0000-0000-0000-000000000001',:'C','0598800002','عيلة ثانية مختلفة كليا');
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
  select :'C', :'D3', g, '00:00', '23:45', 15 from generate_series(0,6) g
  where not exists (select 1 from schedules where doctor_id = :'D3' and weekday = g);
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('fc000000-0000-0000-0000-000000000001',:'C',:'D3','fa000000-0000-0000-0000-000000000001', now() + interval '2 day', now() + interval '2 day 15 min'),
 ('fc000000-0000-0000-0000-000000000002',:'C',:'D3','fa000000-0000-0000-0000-000000000002', now() + interval '3 day', now() + interval '3 day 15 min'),
 ('fc000000-0000-0000-0000-000000000003',:'C',:'D3','fb000000-0000-0000-0000-000000000001', now() + interval '4 day', now() + interval '4 day 15 min'),
 ('fc000000-0000-0000-0000-000000000004',:'C',:'D3','fa000000-0000-0000-0000-000000000001', now() - interval '5 day', now() - interval '5 day' + interval '15 min');
-- الدور اليوم: 3 مواعيد اليوم عند D3
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at)
 select ('fd000000-0000-0000-0000-00000000000' || g)::uuid, :'C', :'D3', pid, now() + (g || ' hour')::interval, now() + (g || ' hour')::interval + interval '15 min'
   from (values (1,'fb000000-0000-0000-0000-000000000001'::uuid),(2,'fa000000-0000-0000-0000-000000000002'::uuid)) v(g, pid);
-- لو الساعات بتفوت لبكرا (آخر الليل) منرجّعها لليوم
update appointments set starts_at = date_trunc('minute', now()) + ((right(id::text,1))::int * interval '1 min') , ends_at = date_trunc('minute', now()) + ((right(id::text,1))::int * interval '1 min') + interval '1 min'
 where id::text like 'fd000000%';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598800001') as fam \gset
select issue_patient_link(:'C', '0598800002') as oth \gset
update appointments set status = 'arrived' where id = 'fd000000-0000-0000-0000-000000000001';  -- عيلة ثانية، دور أول
update appointments set status = 'arrived' where id = 'fd000000-0000-0000-0000-000000000002';  -- البنت، دور ثاني
reset role; reset request.jwt.claim.sub;
set role anon;
insert into r5(test,ok) select 'العيلة بتشوف مواعيدها الجاية بس (3: اثنين جايين + دور اليوم)', count(*) = 3 and bool_and(patient_name like '%العيلة الأولى%') from family_view(:'fam');
insert into r5(test,ok) select 'الموعد اللي فات ما بيطلع', count(*) = 0 from family_view(:'fam') where appointment_id = 'fc000000-0000-0000-0000-000000000004';
insert into r5(test,ok) select 'الدور: قدامها واحد واصل، وما في حدا جوّا', queue_no = 2 and ahead = 1 and not doctor_busy and is_today from family_view(:'fam') where appointment_id = 'fd000000-0000-0000-0000-000000000002';
insert into r5(test,ok) select 'رابط غلط: ولا إشي', count(*) = 0 from family_view('nope-nope');
insert into r5(test,ok) select 'العنوان: الرقم مخفي جزئيًا', family_label(:'fam') = '059•••001';
-- إلغاء
insert into r5(test,ok) select 'عيلة ثانية ما بتلغي موعد مش إلها', patient_cancel(:'oth', 'fc000000-0000-0000-0000-000000000001')->>'error' = 'not found';
insert into r5(test,ok) select 'رابط غلط ما بيلغي', patient_cancel('bad-token-xx', 'fc000000-0000-0000-0000-000000000001')->>'error' = 'not found';
insert into r5(test,ok) select 'موعد واصل ما بينلغى من الرابط', patient_cancel(:'fam', 'fd000000-0000-0000-0000-000000000002')->>'error' = 'not cancellable';
insert into r5(test,ok) select 'موعد فات ما بينلغى', patient_cancel(:'fam', 'fc000000-0000-0000-0000-000000000004')->>'error' in ('too late','not cancellable');
reset role;
insert into waiting_list (id, clinic_id, doctor_id, patient_id, wanted_date) values
 ('fe000000-0000-0000-0000-000000000001', :'C', :'D3', 'fb000000-0000-0000-0000-000000000001', ((now() + interval '2 day') at time zone 'Asia/Hebron')::date);
set role anon;
insert into r5(test,ok) select 'العيلة بتلغي موعدها → والمحرك جهّز عرض', (r->>'ok')::boolean and (r->>'offer_drafted')::boolean from (select patient_cancel(:'fam', 'fc000000-0000-0000-0000-000000000001') r) x;
insert into r5(test,ok) select 'إلغاء مرتين → مرفوض', patient_cancel(:'fam', 'fc000000-0000-0000-0000-000000000001')->>'error' = 'not cancellable';
reset role;
insert into r5(test,ok) select 'الإلغاء انسجل من رابط العيلة', exists (select 1 from audit_logs where action = 'patient_cancelled' and entity_id = 'fc000000-0000-0000-0000-000000000001');
select id as offer from slot_offers where cancelled_appointment_id = 'fc000000-0000-0000-0000-000000000001' \gset
set role anon;
insert into r5(test,ok) select 'العرض بيظهر لصاحبه (العيلة الثانية)', count(*) = 1 and bool_and(status = 'draft') from family_offer(:'oth', :'offer');
insert into r5(test,ok) select 'العرض ما بيظهر لعيلة ثانية', count(*) = 0 from family_offer(:'fam', :'offer');
reset role;
update slot_offers set status = 'pending', sent_at = now() - interval '11 min', expires_at = now() - interval '1 min' where id = :'offer';
set role anon;
insert into r5(test,ok) select 'العرض المنتهي بيبين «expired» حتى قبل الكنّاس', status = 'expired' from family_offer(:'oth', :'offer');
do $$ begin perform 1 from appointments; insert into r5(test,ok) values ('anon لسا ما بيقرأ الجداول', false);
exception when insufficient_privilege then insert into r5(test,ok) values ('anon لسا ما بيقرأ الجداول', true); end $$;
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r5 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r5;
