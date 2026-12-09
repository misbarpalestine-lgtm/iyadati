-- أقسام + إجازات (يشتغل بعد 13)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r10 (n serial, test text, ok boolean);
grant all on r10, r10_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
create function pg_temp.at(int, text) returns timestamptz language sql as $$ select ((now() at time zone 'Asia/Hebron')::date + $1 + $2::time) at time zone 'Asia/Hebron' $$;
-- قسم أسنان فيه دكتورين: صباحي ومسائي، والمسائي دوامه مقسوم
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into departments (id, clinic_id, name) values ('de000000-0000-0000-0000-000000000001', :'C', 'أسنان');
insert into doctors (id, clinic_id, full_name, department_id) values
 ('df000000-0000-0000-0000-000000000001', :'C', 'د. صباحي', 'de000000-0000-0000-0000-000000000001'),
 ('df000000-0000-0000-0000-000000000002', :'C', 'د. مسائي', 'de000000-0000-0000-0000-000000000001');
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
 select :'C'::uuid, 'df000000-0000-0000-0000-000000000001'::uuid, g, '08:00'::time, '10:00'::time, 30 from generate_series(0,6) g;
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
 select :'C'::uuid, 'df000000-0000-0000-0000-000000000002'::uuid, g, '14:00'::time, '15:00'::time, 30 from generate_series(0,6) g
 union all select :'C'::uuid, 'df000000-0000-0000-0000-000000000002'::uuid, g, '16:00'::time, '17:00'::time, 30 from generate_series(0,6) g;
reset role; reset request.jwt.claim.sub;
set role anon;
insert into r10(test,ok) select 'القسم بيجمع الدكتورين بالصفحة العامة', count(distinct doctor_id) = 2 and bool_and(department_name = 'أسنان')
  from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 3) where department_id = 'de000000-0000-0000-0000-000000000001';
insert into r10(test,ok) select 'الدوام المقسوم: ما في خانات بين 15:00 و16:00', count(*) = 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 3)
  where doctor_id = 'df000000-0000-0000-0000-000000000002' and slot_start >= pg_temp.at(3,'15:00') and slot_start < pg_temp.at(3,'16:00');
insert into r10(test,ok) select 'خانات القسم: صبح (4) + مسا (4)', count(*) = 8 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 3)
  where department_id = 'de000000-0000-0000-0000-000000000001';
select (book_public('dent', 'df000000-0000-0000-0000-000000000002', pg_temp.at(3,'16:30'), 'مريض أسنان مسائي هون', '0598600001', 'dep-dev-0001')->>'ok')::boolean as b1 \gset
insert into r10(test,ok) values ('حجز عند الدكتور المسائي بالفترة الثانية', :'b1');
reset role;
-- إجازة: الاستقبال بيسكّر يوم كامل للمسائي، وساعة للصباحي
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into doctor_time_off (clinic_id, doctor_id, starts_at, ends_at, reason) values
 (:'C', 'df000000-0000-0000-0000-000000000002', pg_temp.at(3,'00:00'), pg_temp.at(4,'00:00'), 'إجازة'),
 (:'C', 'df000000-0000-0000-0000-000000000001', pg_temp.at(3,'09:00'), pg_temp.at(3,'10:00'), 'مغادرة');
insert into r10(test,ok) select 'الاستقبال بيسجّل إجازة ومغادرة', count(*) = 2 from doctor_time_off where doctor_id::text like 'df000000%';
insert into r10(test,ok) select 'الموعد اللي كان بالإجازة بيطلع «إجازة» بالتحذير', count(*) = 1 and bool_and(reason = 'time_off') from admin_orphan_appointments(:'C') where doctor_name = 'د. مسائي';
do $$ begin
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) select '11111111-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000001', id,
    ((now() at time zone 'Asia/Hebron')::date + 3 + time '09:00') at time zone 'Asia/Hebron', ((now() at time zone 'Asia/Hebron')::date + 3 + time '09:30') at time zone 'Asia/Hebron' from patients where phone = '0598600001' limit 1;
  insert into r10(test,ok) values ('الاستقبال ما بيحجز بوقت المغادرة', false);
exception when raise_exception then insert into r10(test,ok) values ('الاستقبال ما بيحجز بوقت المغادرة', sqlerrm = 'doctor off'); end $$;
reset role; reset request.jwt.claim.sub;
set role anon;
insert into r10(test,ok) select 'الصفحة: المسائي ما إله ولا خانة بيوم الإجازة', count(*) = 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 3) where doctor_id = 'df000000-0000-0000-0000-000000000002';
insert into r10(test,ok) select 'الصفحة: الصباحي ضل إله 08:00 و08:30 بس', array_agg(to_char(slot_start at time zone 'Asia/Hebron','HH24:MI') order by slot_start) = array['08:00','08:30']
  from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 3) where doctor_id = 'df000000-0000-0000-0000-000000000001';
insert into r10(test,ok) select 'حجز من الصفحة بوقت المغادرة → «doctor off»', book_public('dent', 'df000000-0000-0000-0000-000000000001', pg_temp.at(3,'09:30'), 'محاولة حجز بوقت المغادرة', '0598600002', 'dep-dev-0002')->>'error' = 'doctor off';
reset role;
-- تأجيل لوقت إجازة
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at)
 select 'dd000000-0000-0000-0000-000000000001', :'C', 'df000000-0000-0000-0000-000000000001', id, pg_temp.at(5,'08:00'), pg_temp.at(5,'08:30') from patients where phone = '0598600001' limit 1;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598600001') as tk \gset
reset role; reset request.jwt.claim.sub;
set role anon;
insert into r10(test,ok) select 'تأجيل لوقت مغادرة → مرفوض', patient_reschedule(:'tk', 'dd000000-0000-0000-0000-000000000001', pg_temp.at(3,'09:00'))->>'error' = 'doctor off';
reset role;
-- محرك الاستعادة ما بيعرض خانة بالإجازة
insert into waiting_list (clinic_id, doctor_id, patient_id, wanted_date)
 select :'C', 'df000000-0000-0000-0000-000000000002', id, (now() at time zone 'Asia/Hebron')::date + 3 from patients where phone = '0598700014' limit 1;
update appointments set status = 'cancelled' where doctor_id = 'df000000-0000-0000-0000-000000000002' and status = 'booked';
select a.id as offapp from appointments a where a.doctor_id = 'df000000-0000-0000-0000-000000000002' and a.status = 'cancelled' limit 1 \gset
insert into r10(test,ok) select 'المحرك ما بيعرض موعد ملغي وقع بإجازة الدكتور', offer_next(:'offapp') is null;
-- الدكتور بيشوف إجازاته بس، وما بيعدّل
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into r10(test,ok) select 'الدكتور ما بيشوف إجازات غيره', count(*) = 0 from doctor_time_off where doctor_id::text like 'df000000%';
do $$ begin insert into doctor_time_off (clinic_id, doctor_id, starts_at, ends_at) values ('11111111-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', now(), now() + interval '1 hour');
  insert into r10(test,ok) values ('الدكتور ما بيسجّل إجازات', false);
exception when insufficient_privilege then insert into r10(test,ok) values ('الدكتور ما بيسجّل إجازات', true); end $$;
-- الاستقبال ما بيعدّل الأقسام
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin insert into departments (clinic_id, name) values ('11111111-0000-0000-0000-000000000001', 'قسم من الاستقبال');
  insert into r10(test,ok) values ('الاستقبال ما بيضيف أقسام', false);
exception when insufficient_privilege then insert into r10(test,ok) values ('الاستقبال ما بيضيف أقسام', true); end $$;
-- عيادة ثانية
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r10(test,ok) select 'عيادة ثانية ما بتشوف أقسامنا ولا إجازاتنا', (select count(*) from departments where clinic_id = '11111111-0000-0000-0000-000000000001') = 0
  and (select count(*) from doctor_time_off where clinic_id = '11111111-0000-0000-0000-000000000001') = 0;
reset role;
insert into r10(test,ok) select 'السجل فيه القسم والإجازة', exists (select 1 from audit_logs where action = 'departments:insert') and exists (select 1 from audit_logs where action = 'doctor_time_off:insert');
do $$ begin insert into doctor_time_off (clinic_id, doctor_id, starts_at, ends_at) values ('11111111-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000001', now() + interval '2 hour', now() + interval '1 hour');
  insert into r10(test,ok) values ('إجازة نهايتها قبل بدايتها → مرفوضة', false);
exception when check_violation then insert into r10(test,ok) values ('إجازة نهايتها قبل بدايتها → مرفوضة', true); end $$;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r10 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r10;
