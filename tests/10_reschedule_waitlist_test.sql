-- تأجيل + «بدي موعد أقرب» (يشتغل بعد 09 على قاعدة t)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r6 (n serial, test text, ok boolean);
grant all on r6, r6_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
\set D3 'd3000000-0000-0000-0000-000000000003'
create function pg_temp.at(int, text) returns timestamptz language sql as $$ select ((now() at time zone 'Asia/Hebron')::date + $1 + $2::time) at time zone 'Asia/Hebron' $$;
insert into patients (id, clinic_id, phone, full_name) values
 ('aa100000-0000-0000-0000-000000000001',:'C','0598900001','مريض بدو يأجل موعده'),
 ('aa100000-0000-0000-0000-000000000002',:'C','0598900002','مريض بدو موعد أقرب'),
 ('aa100000-0000-0000-0000-000000000003',:'C','0598900003','منتظر عادي بلا موعد');
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ab100000-0000-0000-0000-000000000001',:'C',:'D3','aa100000-0000-0000-0000-000000000001', pg_temp.at(5,'09:00'), pg_temp.at(5,'09:15')),
 ('ab100000-0000-0000-0000-000000000002',:'C',:'D3','aa100000-0000-0000-0000-000000000002', pg_temp.at(6,'11:00'), pg_temp.at(6,'11:15')),
 ('ab100000-0000-0000-0000-000000000003',:'C',:'D3','aa100000-0000-0000-0000-000000000003', pg_temp.at(2,'10:00'), pg_temp.at(2,'10:15'));
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598900001') as t1 \gset
select issue_patient_link(:'C', '0598900002') as t2 \gset
select issue_patient_link(:'C', '0598900003') as t3 \gset
reset role; reset request.jwt.claim.sub;
set role anon;
-- ===== تأجيل =====
insert into r6(test,ok) select 'تأجيل لوقت مش خانة → مرفوض', patient_reschedule(:'t1', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(7,'09:07'))->>'error' = 'not a valid slot';
insert into r6(test,ok) select 'تأجيل لأبعد من 14 يوم → مرفوض', patient_reschedule(:'t1', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(16,'09:00'))->>'error' = 'not a valid slot';
insert into r6(test,ok) select 'تأجيل لوقت محجوز → مرفوض', patient_reschedule(:'t1', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(2,'10:00'))->>'error' = 'slot taken';
insert into r6(test,ok) select 'تأجيل موعد عيلة ثانية → مرفوض', patient_reschedule(:'t2', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(7,'09:00'))->>'error' = 'not found';
insert into r6(test,ok) select 'تأجيل صحيح', (patient_reschedule(:'t1', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(7,'09:00'))->>'ok')::boolean;
reset role;
insert into r6(test,ok) select 'القديم انلغى والجديد محجوز', (select status from appointments where id = 'ab100000-0000-0000-0000-000000000001') = 'cancelled'
  and exists (select 1 from appointments where patient_id = 'aa100000-0000-0000-0000-000000000001' and status = 'booked' and starts_at = pg_temp.at(7,'09:00'));
insert into r6(test,ok) select 'التأجيل انسجل', exists (select 1 from audit_logs where action = 'patient_rescheduled' and entity_id = 'ab100000-0000-0000-0000-000000000001');
set role anon;
insert into r6(test,ok) select 'تأجيل الملغي مرة ثانية → مرفوض', patient_reschedule(:'t1', 'ab100000-0000-0000-0000-000000000001', pg_temp.at(8,'09:00'))->>'error' = 'not cancellable';
-- ===== «بدي موعد أقرب» =====
insert into r6(test,ok) select 'عيلة ثانية ما بتسجّل «أقرب» على موعدي', patient_want_earlier(:'t1', 'ab100000-0000-0000-0000-000000000002', true)->>'error' = 'not found';
insert into r6(test,ok) select 'تسجيل «أقرب»: سطر لكل يوم لحد يوم الموعد (7)', (patient_want_earlier(:'t2', 'ab100000-0000-0000-0000-000000000002', true)->>'days')::int = 7;
insert into r6(test,ok) select 'تسجيل مرة ثانية ما بيكرر', (patient_want_earlier(:'t2', 'ab100000-0000-0000-0000-000000000002', true)->>'days')::int = 0;
insert into r6(test,ok) select 'الحالة ظاهرة بصفحة العيلة', count(*) = 1 from family_waiting(:'t2');
reset role;
-- عرض لموعد بنفس يوم موعده بس أبعد → ما بينعرض عليه
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at, status) values
 ('ab100000-0000-0000-0000-000000000009',:'C',:'D3','aa100000-0000-0000-0000-000000000003', pg_temp.at(6,'13:00'), pg_temp.at(6,'13:15'), 'cancelled');
insert into r6(test,ok) select 'موعد أبعد من موعده بنفس اليوم ما بينعرض عليه', offer_next('ab100000-0000-0000-0000-000000000009') is null;
-- إلغاء موعد أقرب (بعد يومين) → بينعرض عليه
update appointments set status = 'cancelled' where id = 'ab100000-0000-0000-0000-000000000003';
select offer_next('ab100000-0000-0000-0000-000000000003') as off \gset
insert into r6(test,ok) select 'موعد أقرب انلغى → العرض راحله', w.replaces_appointment = 'ab100000-0000-0000-0000-000000000002' from slot_offers o join waiting_list w on w.id = o.waiting_id where o.id = :'off';
update slot_offers set status = 'pending', sent_at = now(), expires_at = now() + interval '10 min' where id = :'off';
set role anon;
select accept_offer(:'off', :'t2') as newid \gset
reset role;
insert into r6(test,ok) select 'بعد القبول: الموعد الأصلي انلغى لحاله', status = 'cancelled' from appointments where id = 'ab100000-0000-0000-0000-000000000002';
insert into r6(test,ok) select 'والجديد محجوز إله', status = 'booked' and patient_id = 'aa100000-0000-0000-0000-000000000002' from appointments where id = :'newid';
insert into r6(test,ok) select 'باقي أيام «أقرب» طلعت من القائمة', count(*) = 0 from waiting_list where replaces_appointment = 'ab100000-0000-0000-0000-000000000002' and status = 'waiting';
insert into r6(test,ok) select 'انسجل «moved_earlier»', exists (select 1 from audit_logs where action = 'moved_earlier' and entity_id = 'ab100000-0000-0000-0000-000000000002');
-- إلغاء الموعد الأصلي بيطلّع طلبات «أقرب»
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ab100000-0000-0000-0000-000000000005',:'C',:'D3','aa100000-0000-0000-0000-000000000003', pg_temp.at(4,'12:00'), pg_temp.at(4,'12:15'));
set role anon;
select patient_want_earlier(:'t3', 'ab100000-0000-0000-0000-000000000005', true) \g /dev/null
select patient_cancel(:'t3', 'ab100000-0000-0000-0000-000000000005') \g /dev/null
reset role;
insert into r6(test,ok) select 'إلغاء الموعد الأصلي بيطلّعه من «أقرب»', count(*) = 0 from waiting_list where replaces_appointment = 'ab100000-0000-0000-0000-000000000005' and status = 'waiting';
-- إيقاف «أقرب» يدويًا
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ab100000-0000-0000-0000-000000000006',:'C',:'D3','aa100000-0000-0000-0000-000000000003', pg_temp.at(4,'12:30'), pg_temp.at(4,'12:45'));
set role anon;
select patient_want_earlier(:'t3', 'ab100000-0000-0000-0000-000000000006', true) \g /dev/null
insert into r6(test,ok) select 'إيقاف «أقرب» بيرجّع ok', (patient_want_earlier(:'t3', 'ab100000-0000-0000-0000-000000000006', false)->>'ok')::boolean;
insert into r6(test,ok) select 'بعد الإيقاف ما بيظهر «أقرب»', not exists (select 1 from family_waiting(:'t3'));
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r6 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r6;
