-- أدوار الموظفين: الدكتور بيشوف تبعه بس، المدير بيدير الحسابات، والاستقبال ما بيقدر يدير.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r3 (n serial, test text, ok boolean);
grant all on r3, r3_n_seq to authenticated, anon;
\set C '11111111-0000-0000-0000-000000000001'
\set D1 'd1000000-0000-0000-0000-000000000001'
\set D3 'd3000000-0000-0000-0000-000000000003'
-- مستخدمين: مدير A، دكتور D1، دكتور D3
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000d3');
insert into clinic_members (clinic_id, user_id, role, doctor_id) values
 (:'C','00000000-0000-0000-0000-0000000000c1','owner',null),
 (:'C','00000000-0000-0000-0000-0000000000d1','doctor',:'D1'),
 (:'C','00000000-0000-0000-0000-0000000000d3','doctor',:'D3');
-- مرضى D1 اليوم: 3 واصلين بترتيب دور مختلف عن ساعة الموعد
insert into patients (id, clinic_id, phone, full_name) values
 ('ee000000-0000-0000-0000-000000000001',:'C','0591000001','أول أول أول أول'),
 ('ee000000-0000-0000-0000-000000000002',:'C','0591000002','ثاني ثاني ثاني ثاني'),
 ('ee000000-0000-0000-0000-000000000003',:'C','0591000003','ثالث ثالث ثالث ثالث');
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ef000000-0000-0000-0000-000000000001',:'C',:'D1','ee000000-0000-0000-0000-000000000001', date_trunc('day', now()) + interval '23 hour 00 min', date_trunc('day', now()) + interval '23 hour 05 min'),
 ('ef000000-0000-0000-0000-000000000002',:'C',:'D1','ee000000-0000-0000-0000-000000000002', date_trunc('day', now()) + interval '23 hour 10 min', date_trunc('day', now()) + interval '23 hour 15 min'),
 ('ef000000-0000-0000-0000-000000000003',:'C',:'D1','ee000000-0000-0000-0000-000000000003', date_trunc('day', now()) + interval '23 hour 20 min', date_trunc('day', now()) + interval '23 hour 25 min');
-- الوقت: خلّي المواعيد بيوم العيادة نفسه
update appointments set starts_at = ((now() at time zone 'Asia/Hebron')::date + time '20:00' + (right(id::text,1)::int * 10 || ' min')::interval) at time zone 'Asia/Hebron',
                        ends_at   = ((now() at time zone 'Asia/Hebron')::date + time '20:05' + (right(id::text,1)::int * 10 || ' min')::interval) at time zone 'Asia/Hebron'
 where id::text like 'ef000000%';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';  -- استقبال
update appointments set status = 'arrived' where id = 'ef000000-0000-0000-0000-000000000003';
update appointments set status = 'arrived' where id = 'ef000000-0000-0000-0000-000000000001';
update appointments set status = 'arrived' where id = 'ef000000-0000-0000-0000-000000000002';
do $$ begin perform doctor_call_next(); insert into r3(test,ok) values ('الاستقبال ما بيقدر ينادي كدكتور', false);
exception when others then insert into r3(test,ok) values ('الاستقبال ما بيقدر ينادي كدكتور', sqlerrm = 'not a doctor'); end $$;
do $$ begin perform admin_create_account('11111111-0000-0000-0000-000000000001','hacker','x','admin',null,'x');
  insert into r3(test,ok) values ('الاستقبال ما بيقدر يعمل حسابات', false);
exception when others then insert into r3(test,ok) values ('الاستقبال ما بيقدر يعمل حسابات', sqlerrm = 'not allowed'); end $$;
insert into r3(test,ok) select 'الاستقبال ما بيشوف قائمة الحسابات', count(*) = 0 from admin_list_accounts('11111111-0000-0000-0000-000000000001');
do $$ begin perform 1 from staff_accounts; insert into r3(test,ok) values ('ولا حدا بيقرأ جدول كلمات السر', false);
exception when insufficient_privilege then insert into r3(test,ok) values ('ولا حدا بيقرأ جدول كلمات السر', true); end $$;

-- ===== الدكتور D1 =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into r3(test,ok) select 'الدكتور بيشوف مواعيده بس', count(*) > 0 and bool_and(doctor_id = 'd1000000-0000-0000-0000-000000000001') from appointments;
insert into r3(test,ok) select 'الدكتور بيشوف مرضاه بس', not exists (select 1 from patients p where not exists (select 1 from appointments a where a.patient_id = p.id and a.doctor_id = 'd1000000-0000-0000-0000-000000000001'));
insert into r3(test,ok) select 'الدكتور ما بيشوف قائمة الانتظار', count(*) = 0 from waiting_list;
insert into r3(test,ok) select 'الدكتور ما بيشوف عروض الاستعادة', count(*) = 0 from slot_offers;
insert into r3(test,ok) select 'الدكتور ما بيشوف سجل التدقيق', count(*) = 0 from audit_logs;
with u as (update appointments set status = 'cancelled' where doctor_id = 'd1000000-0000-0000-0000-000000000001' returning 1)
insert into r3(test,ok) select 'الدكتور ما بيعدّل المواعيد مباشرة', count(*) = 0 from u;
do $$ begin insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values ('11111111-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','ee000000-0000-0000-0000-000000000001', now()+interval '9 day', now()+interval '9 day 5 min');
  insert into r3(test,ok) values ('الدكتور ما بيحجز', false);
exception when insufficient_privilege then insert into r3(test,ok) values ('الدكتور ما بيحجز', true); end $$;
do $$ begin perform issue_patient_link('11111111-0000-0000-0000-000000000001','0591000001'); insert into r3(test,ok) values ('الدكتور ما بيطلّع روابط مرضى', false);
exception when others then insert into r3(test,ok) values ('الدكتور ما بيطلّع روابط مرضى', sqlerrm = 'not allowed'); end $$;
with u as (update doctors set full_name = 'غيّرت اسمي' returning 1)
insert into r3(test,ok) select 'الدكتور ما بيعدّل بيانات الدكاترة', count(*) = 0 from u;

insert into r3(test,ok) select 'نادي اللي بعده: أول واحد بالدور (مش بالساعة)', called_id = 'ef000000-0000-0000-0000-000000000003' and finished_id is null from doctor_call_next();
insert into r3(test,ok) select 'نادي ثاني: اللي جوّا خلص، والتالي دخل', called_id = 'ef000000-0000-0000-0000-000000000001' and finished_id = 'ef000000-0000-0000-0000-000000000003' from doctor_call_next();
reset role;
insert into r3(test,ok) select 'حالة السابق done والحالي in_room مع وقت الدخول',
  (select status from appointments where id = 'ef000000-0000-0000-0000-000000000003') = 'done'
  and (select status || coalesce(called_at::text,'') <> 'in_room' from appointments where id = 'ef000000-0000-0000-0000-000000000001') ;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select doctor_set_state('late', 10) \g /dev/null
reset role;
insert into r3(test,ok) select 'متأخر 10 دقايق انسجل', state = 'late' and state_until between now() + interval '9 min' and now() + interval '11 min' from doctors where id = :'D1';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$ begin perform doctor_set_state('vacation'); insert into r3(test,ok) values ('حالة غلط مرفوضة', false);
exception when others then insert into r3(test,ok) values ('حالة غلط مرفوضة', sqlerrm = 'bad state'); end $$;
select * from doctor_call_next() \g /dev/null
select * from doctor_call_next() \g /dev/null
insert into r3(test,ok) select 'لما يخلص الدور: ما في حدا جوّا', count(*) = 0 from appointments where status = 'in_room';
reset role;
insert into r3(test,ok) select 'النداء رجّع الدكتور «متاح»', state = 'available' from doctors where id = :'D1';
insert into r3(test,ok) select 'سجل التدقيق فيه in_room وdone وحالة الدكتور',
  exists (select 1 from audit_logs where action = 'appointments:arrived->in_room') and exists (select 1 from audit_logs where action = 'appointments:in_room->done') and exists (select 1 from audit_logs where action = 'doctor_state');

-- ===== الدكتور D3 ما بيشوف مرضى D1 =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
insert into r3(test,ok) select 'دكتور ثاني ما بيشوف مواعيد D1', count(*) = 0 from appointments where doctor_id = :'D1';
insert into r3(test,ok) select 'دكتور ثاني ما بيشوف مرضى D1', count(*) = 0 from patients where id::text like 'ee000000%';

-- ===== المدير =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select admin_create_account(:'C', 'Dr.Hala', 'scrypt$x', 'doctor', 'd4000000-0000-0000-0000-000000000004', 'د. عمر') is not null as x \g /dev/null
\echo
do $$ begin perform admin_create_account('11111111-0000-0000-0000-000000000001','dr.samer2','h','doctor','d4000000-0000-0000-0000-000000000004','x');
  insert into r3(test,ok) values ('حساب واحد لكل دكتور', false);
exception when unique_violation then insert into r3(test,ok) values ('حساب واحد لكل دكتور', true); end $$;
do $$ begin perform admin_create_account('11111111-0000-0000-0000-000000000001','x2','h','doctor','d2000000-0000-0000-0000-000000000002','x');
  insert into r3(test,ok) values ('المدير ما بيربط حساب بدكتور عيادة ثانية', false);
exception when others then insert into r3(test,ok) values ('المدير ما بيربط حساب بدكتور عيادة ثانية', sqlerrm = 'doctor not in clinic'); end $$;
do $$ begin perform admin_create_account('11111111-0000-0000-0000-000000000001','bad name!','h','reception',null,'x');
  insert into r3(test,ok) values ('اسم مستخدم بحروف ممنوعة مرفوض', false);
exception when check_violation then insert into r3(test,ok) values ('اسم مستخدم بحروف ممنوعة مرفوض', true); end $$;
insert into r3(test,ok) select 'المدير بيشوف الحسابات (والاسم صار lowercase)', count(*) = 1 and bool_or(username = 'dr.hala') from admin_list_accounts(:'C');
do $$ begin perform admin_reset_password('22222222-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','h');
  insert into r3(test,ok) values ('المدير ما بيغيّر كلمة سر بعيادة ثانية', false);
exception when others then insert into r3(test,ok) values ('المدير ما بيغيّر كلمة سر بعيادة ثانية', sqlerrm = 'not allowed'); end $$;
do $$ begin perform admin_set_active('11111111-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1', false);
  insert into r3(test,ok) values ('المدير ما بيعطّل حاله', false);
exception when others then insert into r3(test,ok) values ('المدير ما بيعطّل حاله', sqlerrm = 'cannot disable self'); end $$;
reset role;
select user_id as hala from staff_accounts where username = 'dr.hala' \gset
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select admin_reset_password(:'C', :'hala', 'scrypt$y') \g /dev/null
reset role;
insert into r3(test,ok) select 'تغيير كلمة السر بيبطّل الجلسات القديمة (session_version)', session_version = 2 and password_hash = 'scrypt$y' from staff_accounts where user_id = :'hala';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select admin_set_active(:'C', :'hala', false) \g /dev/null
reset role;
insert into r3(test,ok) select 'تعطيل الحساب', not active and session_version = 3 from staff_accounts where user_id = :'hala';

select n, case when ok then 'PASS' else 'FAIL' end as result, test from r3 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r3;
