-- المرحلة 3: جدول الصفحة العامة + حد IP (يشتغل بعد 04 على قاعدة t)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r4 (n serial, test text, ok boolean);
grant all on r4, r4_n_seq to anon;
\set D1 'd1000000-0000-0000-0000-000000000001'
-- د. سامي: دوام كل يوم 08:00–20:00 (بخانات 15 دقيقة) عشان الاختبار ما يعتمد على اليوم
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
  select '11111111-0000-0000-0000-000000000001', :'D1', g, '00:00', '23:45', 15 from generate_series(0,6) g
  where not exists (select 1 from schedules where doctor_id = :'D1' and weekday = g);
set role anon;
insert into r4(test,ok) select 'الصفحة بترجّع معرّف الدكتور', bool_and(doctor_id is not null) and count(*) > 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 1);
insert into r4(test,ok) select 'اليوم: الخانات اللي فاتت ما بتطلع', bool_and(slot_start > now()) from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date);
insert into r4(test,ok) select 'يوم فات: ولا خانة', count(*) = 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date - 1);
insert into r4(test,ok) select 'أبعد من 14 يوم: ولا خانة', count(*) = 0 from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 15);
insert into r4(test,ok) select 'عيادة مش موجودة: ولا خانة', count(*) = 0 from public_schedule('nope', (now() at time zone 'Asia/Hebron')::date + 1);
insert into r4(test,ok) select 'اسم العيادة واليوم بتوقيتها', name = 'عيادة الأسنان' and today = (now() at time zone 'Asia/Hebron')::date from public_clinic('dent');
-- حجز من الصفحة، والخانة بتصير مش فاضية
select (book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 2 + time '10:00') at time zone 'Asia/Hebron',
        'صفحة عامة تجربة أولى', '0597000001', 'pp-dev-0001', '10.0.0.1')->>'ok')::boolean as ok1 \gset
insert into r4(test,ok) values ('حجز من الصفحة مع IP', :'ok1');
insert into r4(test,ok) select 'الخانة المحجوزة صارت مش فاضية', not is_free from public_schedule('dent', (now() at time zone 'Asia/Hebron')::date + 2)
  where doctor_id = :'D1' and slot_start = ((now() at time zone 'Asia/Hebron')::date + 2 + time '10:00') at time zone 'Asia/Hebron';
-- حد IP: 30 محاولة من نفس الشبكة بأجهزة وأرقام مختلفة
select book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 3 + time '23:59') at time zone 'Asia/Hebron',
        'تجربة تجربة تجربة تجربة', '05972000' || lpad(g::text, 2, '0'), 'ip-dev-' || lpad(g::text, 4, '0'), '10.9.9.9')
  from generate_series(1, 29) g \g /dev/null
insert into r4(test,ok) select 'المحاولة 30 من نفس الشبكة لسا مسموحة', book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 3 + time '10:00') at time zone 'Asia/Hebron',
        'تجربة شبكة ثلاثين ثلاثين', '0597300030', 'ip-dev-0030', '10.9.9.9')->>'error' is distinct from 'too many attempts';
insert into r4(test,ok) select 'المحاولة 31 من نفس الشبكة → كثير محاولات', book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 3 + time '10:15') at time zone 'Asia/Hebron',
        'تجربة شبكة واحد ثلاثين', '0597300031', 'ip-dev-0031', '10.9.9.9')->>'error' = 'too many attempts';
insert into r4(test,ok) select 'شبكة ثانية ما بتتأثر', (book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 3 + time '10:30') at time zone 'Asia/Hebron',
        'تجربة شبكة ثانية نظيفة', '0597300032', 'ip-dev-0032', '10.8.8.8')->>'ok')::boolean;
insert into r4(test,ok) select 'الاستدعاء القديم بدون IP لسا شغّال', (book_public('dent', :'D1', ((now() at time zone 'Asia/Hebron')::date + 4 + time '10:00') at time zone 'Asia/Hebron',
        'تجربة بدون عنوان شبكة', '0597300033', 'ip-dev-0033')->>'ok')::boolean;
reset role;
insert into r4(test,ok) select 'المحاولات بتنسجل مع IP (المرفوضة بالحد ما بتنعد)', count(*) = 30 from public_booking_attempts where ip = '10.9.9.9';
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r4 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r4;
