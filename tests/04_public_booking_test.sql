-- اختبار الحجز من الصفحة العامة (يشتغل بعد 01 على نفس القاعدة)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r2 (n serial, test text, ok boolean);
grant all on r2, r2_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
\set D1 'd1000000-0000-0000-0000-000000000001'
insert into doctors (id, clinic_id, full_name) values
 ('d3000000-0000-0000-0000-000000000003', :'C', 'د. هالة'), ('d4000000-0000-0000-0000-000000000004', :'C', 'د. عمر'),
 ('d5000000-0000-0000-0000-000000000005', :'C', 'د. نور');
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
 select :'C', d, extract(dow from current_date+8), '09:00', '10:00', 15
 from unnest(array['d3000000-0000-0000-0000-000000000003','d4000000-0000-0000-0000-000000000004','d5000000-0000-0000-0000-000000000005']::uuid[]) d;
-- slot(day, hh:mi) = توقيت المستوصف
create function pg_temp.slot(int, text) returns timestamptz language sql as $$ select ((current_date + $1) + $2::time) at time zone 'Asia/Hebron' $$;

set role anon;
create function pg_temp.bk(doc uuid, ts timestamptz, nm text, ph text, dev text) returns jsonb language sql as
$$ select book_public('dent', doc, ts, nm, ph, dev) $$;

insert into r2(test, ok) select 'حجز صحيح بيثبت فورًا', (pg_temp.bk(:'D1', pg_temp.slot(8,'09:15'), 'خالد يوسف محمود سالم', '0598000001', 'dev-aaaa-1')->>'ok')::boolean;
insert into r2(test, ok) select 'نفس الخانة لرقم ثاني → محجوزة', pg_temp.bk(:'D1', pg_temp.slot(8,'09:15'), 'منى علي حسن سعيد', '0598000002', 'dev-bbbb-1')->>'error' = 'slot taken';
insert into r2(test, ok) select 'نفس المريض عند نفس الدكتور مرة ثانية → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'09:30'), 'خالد يوسف محمود سالم', '0598000001', 'dev-cccc-1')->>'error' = 'already booked with doctor';
insert into r2(test, ok) select 'فرد ثاني من العيلة عند دكتور ثاني → ماشي', (pg_temp.bk('d3000000-0000-0000-0000-000000000003', pg_temp.slot(8,'09:00'), 'ليلى خالد يوسف محمود', '0598000001', 'dev-dddd-1')->>'ok')::boolean;
insert into r2(test, ok) select 'الحجز الثالث للرقم → ماشي', (pg_temp.bk('d4000000-0000-0000-0000-000000000004', pg_temp.slot(8,'09:00'), 'سامر خالد يوسف محمود', '0598000001', 'dev-eeee-1')->>'ok')::boolean;
insert into r2(test, ok) select 'الحجز الرابع لنفس الرقم → حد الرقم', pg_temp.bk('d5000000-0000-0000-0000-000000000005', pg_temp.slot(8,'09:00'), 'رنا خالد يوسف محمود', '0598000001', 'dev-ffff-1')->>'error' = 'phone limit reached';
insert into r2(test, ok) select 'وقت مش على حدود الخانة (09:07) → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'09:07'), 'منى علي حسن سعيد', '0598000002', 'dev-gggg-1')->>'error' = 'not a valid slot';
insert into r2(test, ok) select 'وقت خارج الدوام (11:00) → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'11:00'), 'منى علي حسن سعيد', '0598000002', 'dev-gggg-2')->>'error' = 'not a valid slot';
insert into r2(test, ok) select 'آخر خانة اللي بتخلص بعد الدوام (09:50) → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'09:50'), 'منى علي حسن سعيد', '0598000002', 'dev-gggg-3')->>'error' = 'not a valid slot';
insert into r2(test, ok) select 'وقت بالماضي → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(-7,'09:00'), 'منى علي حسن سعيد', '0598000003', 'dev-hhhh-1')->>'error' = 'slot in past';
insert into r2(test, ok) select 'دكتور من عيادة ثانية → مرفوض', pg_temp.bk('d2000000-0000-0000-0000-000000000002', pg_temp.slot(8,'09:00'), 'منى علي حسن سعيد', '0598000003', 'dev-hhhh-2')->>'error' = 'doctor not found';
insert into r2(test, ok) select 'اسم ثلاثي → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'09:45'), 'منى علي حسن', '0598000004', 'dev-iiii-1')->>'error' = 'invalid name or phone';
insert into r2(test, ok) select 'رقم غلط → مرفوض', pg_temp.bk(:'D1', pg_temp.slot(8,'09:45'), 'منى علي حسن سعيد', 'abc', 'dev-iiii-2')->>'error' = 'invalid name or phone';
insert into r2(test, ok) select 'مسافات وشحطات بالرقم بتنشال', (pg_temp.bk(:'D1', pg_temp.slot(8,'09:45'), '  منى   علي حسن سعيد ', '059-800 0005', 'dev-jjjj-1')->>'ok')::boolean;
insert into r2(test, ok) select 'عيادة مش موجودة', book_public('nope', :'D1', pg_temp.slot(8,'09:00'), 'منى علي حسن سعيد', '0598000006', 'dev-kkkk-1')->>'error' = 'clinic not found';
-- حد الجهاز: 5 بالساعة
select pg_temp.bk(:'D1', pg_temp.slot(8,'11:00'), 'تجربة تجربة تجربة تجربة', '059810000'||g, 'dev-spam-1') from generate_series(1,5) g \g /dev/null
insert into r2(test, ok) select 'المحاولة السادسة من نفس الجهاز → كثير محاولات', pg_temp.bk(:'D1', pg_temp.slot(8,'09:30'), 'منى علي حسن سعيد', '0598000009', 'dev-spam-1')->>'error' = 'too many attempts';
-- حد الرقم: 5 بالساعة من أجهزة مختلفة
select pg_temp.bk(:'D1', pg_temp.slot(8,'11:00'), 'تجربة تجربة تجربة تجربة', '0598200000', 'dev-ph-'||g) from generate_series(1,5) g \g /dev/null
insert into r2(test, ok) select 'المحاولة السادسة لنفس الرقم من جهاز جديد → كثير محاولات', pg_temp.bk(:'D1', pg_temp.slot(8,'09:30'), 'تجربة تجربة تجربة تجربة', '0598200000', 'dev-ph-new')->>'error' = 'too many attempts';
do $$ begin perform 1 from public_booking_attempts; insert into r2(test, ok) values ('anon ما بيقرأ سجل المحاولات', false);
exception when insufficient_privilege then insert into r2(test, ok) values ('anon ما بيقرأ سجل المحاولات', true); end $$;
reset role;
insert into r2(test, ok) select 'المحاولات الفاشلة انسجلت', count(*) filter (where not ok) >= 15 from public_booking_attempts;
insert into r2(test, ok) select 'الحجز الفاشل ما خلّف مريض يتيم', not exists (select 1 from patients where full_name = 'منى علي حسن' or phone = 'abc');
insert into r2(test, ok) select 'حجوزات الصفحة مميّزة source=public ومسجّلة بالسجل', count(*) = 4 and bool_and(exists (select 1 from audit_logs l where l.entity_id = a.id and l.action = 'appointments:created'))
  from appointments a where source = 'public';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r2(test, ok) select 'عيادة B ما بتشوف حجوزات الصفحة عند A', count(*) = 0 from appointments where source = 'public';
reset role;

select n, case when ok then 'PASS' else 'FAIL' end as result, test from r2 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r2;
