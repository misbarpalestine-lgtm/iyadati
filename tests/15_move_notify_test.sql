-- نقل للمناوب + إلغاء + «لازم تبلّغ» (يشتغل بعد 14)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r11 (n serial, test text, ok boolean);
grant all on r11, r11_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
create function pg_temp.at(int, text) returns timestamptz language sql as $$ select ((now() at time zone 'Asia/Hebron')::date + $1 + $2::time) at time zone 'Asia/Hebron' $$;
-- طبيبين أسنان من 14: صباحي (08–10) ومسائي (14–15، 16–17). مناوب جديد بنفس الوقت تبع الصباحي
insert into doctors (id, clinic_id, full_name, department_id) values ('df000000-0000-0000-0000-000000000003', :'C', 'د. مناوب', 'de000000-0000-0000-0000-000000000001');
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) select :'C'::uuid, 'df000000-0000-0000-0000-000000000003'::uuid, g, '08:00'::time, '12:00'::time, 30 from generate_series(0,6) g;
insert into patients (id, clinic_id, phone, full_name) values
 ('cf000000-0000-0000-0000-000000000001', :'C', '0598500001', 'مريض أول بدو ينتقل'),
 ('cf000000-0000-0000-0000-000000000002', :'C', '0598500002', 'مريض ثاني بدو ينتقل'),
 ('cf000000-0000-0000-0000-000000000003', :'C', '0598500003', 'مريض عند المناوب أصلا');
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ce000000-0000-0000-0000-000000000001', :'C', 'df000000-0000-0000-0000-000000000001', 'cf000000-0000-0000-0000-000000000001', pg_temp.at(6,'08:00'), pg_temp.at(6,'08:30')),
 ('ce000000-0000-0000-0000-000000000002', :'C', 'df000000-0000-0000-0000-000000000001', 'cf000000-0000-0000-0000-000000000002', pg_temp.at(6,'08:30'), pg_temp.at(6,'09:00')),
 ('ce000000-0000-0000-0000-000000000003', :'C', 'df000000-0000-0000-0000-000000000003', 'cf000000-0000-0000-0000-000000000003', pg_temp.at(6,'08:30'), pg_temp.at(6,'09:00'));
-- الصباحي أخذ إجازة يوم 6
insert into doctor_time_off (clinic_id, doctor_id, starts_at, ends_at) values (:'C', 'df000000-0000-0000-0000-000000000001', pg_temp.at(6,'00:00'), pg_temp.at(7,'00:00'));
delete from notification_queue;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into r11(test,ok) select 'قبل: الموعدين بقائمة «برّا الدوام»', count(*) = 2 from admin_orphan_appointments(:'C') where appointment_id::text like 'ce000000%';
insert into r11(test,ok) select 'نقل الأول للمناوب', (move_appointment('ce000000-0000-0000-0000-000000000001', 'df000000-0000-0000-0000-000000000003')->>'ok')::boolean;
insert into r11(test,ok) select 'نقل الثاني → المناوب عنده موعد بنفس الوقت', move_appointment('ce000000-0000-0000-0000-000000000002', 'df000000-0000-0000-0000-000000000003')->>'error' = 'slot taken';
insert into r11(test,ok) select 'نقل لدكتور برّا دوامه (المسائي الصبح) → مرفوض', move_appointment('ce000000-0000-0000-0000-000000000002', 'df000000-0000-0000-0000-000000000002')->>'error' = 'outside schedule';
insert into r11(test,ok) select 'نقل لدكتور عيادة ثانية → مرفوض', move_appointment('ce000000-0000-0000-0000-000000000002', 'd2000000-0000-0000-0000-000000000002')->>'error' = 'doctor not available';
insert into r11(test,ok) select 'بعد النقل: الأول طلع من التحذير والثاني لسا', (select count(*) from admin_orphan_appointments(:'C') where appointment_id = 'ce000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from admin_orphan_appointments(:'C') where appointment_id = 'ce000000-0000-0000-0000-000000000002') = 1;
insert into r11(test,ok) select 'إلغاء الثاني من المستوصف', (clinic_cancel_appointment('ce000000-0000-0000-0000-000000000002')->>'ok')::boolean;
insert into r11(test,ok) select '«لازم تبلّغ» فيها اثنين (نقل + إلغاء)', count(*) = 2 and count(*) filter (where kind = 'moved') = 1 and count(*) filter (where kind = 'cancelled_by_clinic') = 1
  from appointment_notices where notified_at is null and appointment_id::text like 'ce000000%';
select id as nid from appointment_notices where appointment_id = 'ce000000-0000-0000-0000-000000000001' \gset
select mark_notice_sent(:'nid') \g /dev/null
insert into r11(test,ok) select '«انبعت» بيشيلها من القائمة', count(*) = 1 from appointment_notices where notified_at is null and appointment_id::text like 'ce000000%';
reset role; reset request.jwt.claim.sub;
insert into r11(test,ok) select 'المريض المنقول والملغي بياخدوا إشعار تلقائي (إذا مفعّل)', count(*) = 2 and count(*) filter (where kind = 'moved') = 1 and count(*) filter (where kind = 'cancelled_by_clinic') = 1 from notification_queue where audience = 'family';
insert into r11(test,ok) select 'إلغاء المستوصف ما بيعرض الموعد على المنتظرين', count(*) = 0 from slot_offers where cancelled_appointment_id = 'ce000000-0000-0000-0000-000000000002';
insert into r11(test,ok) select 'السجل: نقل وإلغاء وتبليغ', count(distinct action) = 3 from audit_logs where action in ('appointment_moved','cancelled_by_clinic','patient_notified');
-- صلاحيات
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into r11(test,ok) select 'الدكتور ما بينقل مواعيد', move_appointment('ce000000-0000-0000-0000-000000000003', 'df000000-0000-0000-0000-000000000001')->>'error' = 'not allowed';
insert into r11(test,ok) select 'الدكتور ما بيشوف «لازم تبلّغ»', count(*) = 0 from appointment_notices;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r11(test,ok) select 'عيادة ثانية ما بتنقل مواعيدنا', move_appointment('ce000000-0000-0000-0000-000000000003', 'df000000-0000-0000-0000-000000000001')->>'error' = 'not allowed';
do $$ begin perform mark_notice_sent((select id from appointment_notices limit 1)); insert into r11(test,ok) values ('عيادة ثانية ما بتعلّم تبليغاتنا', false);
exception when others then insert into r11(test,ok) values ('عيادة ثانية ما بتعلّم تبليغاتنا', true); end $$;
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r11 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r11;
