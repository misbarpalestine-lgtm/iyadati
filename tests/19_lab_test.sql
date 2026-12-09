-- المختبر والاعتماد المزدوج (بعد 19). بيانات وهمية بالكامل.
set client_min_messages = notice;
create or replace function pg_temp.expect(q text, msg text) returns int language plpgsql as $$
begin execute q; raise exception 'EXPECTED % GOT nothing: %', msg, q;
exception when raise_exception then if sqlerrm = msg then return 1; elsif sqlerrm like 'EXPECTED%' then raise; else raise exception 'EXPECTED % GOT %: %', msg, sqlerrm, q; end if;
end $$;
create or replace function pg_temp.cnt(q text) returns int language plpgsql as $$
declare n int; begin execute 'set local role authenticated'; execute q into n; execute 'reset role'; return n; end $$;
create or replace function pg_temp.as_(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;

do $$
declare c uuid; c2 uuid; mgr uuid := gen_random_uuid(); lrec uuid := gen_random_uuid(); tech uuid := gen_random_uuid();
  spec uuid := gen_random_uuid(); duser uuid := gen_random_uuid(); d2user uuid := gen_random_uuid(); rec uuid := gen_random_uuid();
  oldlab uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  d uuid; d2 uuid; p uuid; hb uuid; glu uuid; o uuid; o2 uuid; bc text; f text; j jsonb; tok text; code text; ok int := 0; n int; r uuid;
begin
  insert into auth.users(id) select unnest(array[mgr,lrec,tech,spec,duser,d2user,rec,oldlab,other]);
  insert into clinics(name, slug) values ('L19','l19-'||left(gen_random_uuid()::text,6)) returning id into c;
  insert into clinics(name, slug) values ('L19b','l19b-'||left(gen_random_uuid()::text,6)) returning id into c2;
  insert into doctors(clinic_id, full_name, user_id) values (c, 'د.معالج', duser) returning id into d;
  insert into doctors(clinic_id, full_name, user_id) values (c, 'د.ثاني', d2user) returning id into d2;
  insert into clinic_members(clinic_id, user_id, role, doctor_id) values
    (c, mgr, 'admin', null), (c, lrec, 'lab_reception', null), (c, tech, 'lab_tech', null), (c, spec, 'lab_specialist', null),
    (c, duser, 'doctor', d), (c, d2user, 'doctor', d2), (c, rec, 'reception', null), (c2, other, 'lab_tech', null);
  insert into patients(clinic_id, phone, full_name) values (c, '970599000111', 'مريض تجريبي اسم وهمي') returning id into p;

  -- إعداد الفحوص: الأخصائي فقط بيعتمد النطاقات
  perform pg_temp.as_(spec);
  hb := lab_test_save(c, 'HB', 'هيموغلوبين', 'g/dL');
  glu := lab_test_save(c, 'GLU', 'سكر صائم', 'mg/dL', 'numeric', 0);
  perform lab_range_save(hb, 'any', 0, 150, 12, 17, 7, 20);
  perform pg_temp.as_(tech);
  ok := ok + pg_temp.expect(format('select lab_range_save(%L,''any'',0,150,1,2,null,null)', hb), 'not allowed');   -- T1 الفني ما بيعتمد نطاق

  -- الطلب: استقبال المختبر بيطلب، الفني لا
  ok := ok + pg_temp.expect(format('select lab_order_create(%L,%L,%L,array[%L]::uuid[])', c, p, d, hb), 'not allowed'); -- T2
  perform pg_temp.as_(lrec);
  o := lab_order_create(c, p, d, array[hb, glu], 'm', 40); ok := ok + 1;                                              -- T3
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''13'',''g/dL'')', o, hb), 'not allowed');          -- T4 الاستقبال ما بيدخل نتائج
  n := pg_temp.cnt('select count(*) from lab_results'); if n = 0 then ok := ok + 1; end if;                                       -- T5 الاستقبال ما بيشوف نتائج (RLS)

  -- العينة والباركود
  perform pg_temp.as_(tech);
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''13'',''g/dL'')', o, hb), 'bad state');            -- T6 بدون عينة
  perform pg_temp.as_(lrec);
  bc := lab_sample_collect(o); if bc ~ '^S[0-9A-F]{12}$' then ok := ok + 1; end if;                                  -- T7

  -- التحقق الحتمي
  perform pg_temp.as_(tech);
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''13'',''mg/dL'')', o, hb), 'unit mismatch');        -- T8
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''1o3'',''g/dL'')', o, hb), 'invalid value');        -- T9
  f := lab_result_enter(o, hb, '21.5', 'g/dL'); if f = 'critical_high' then ok := ok + 1; end if;                    -- T10
  f := lab_result_enter(o, hb, '11', 'g/dL'); if f = 'low' then ok := ok + 1; end if;                                -- T11 تعديل قبل الإرسال
  f := lab_result_enter(o, glu, '95', 'mg/dL'); if f = 'no_range' then ok := ok + 1; end if;                         -- T12 ما في نطاق افتراضي
  ok := ok + pg_temp.expect(format('select lab_submit(%L)', o), 'incomplete');                                        -- T13 بدون تأكيد المطابقة
  if not lab_result_confirm(o, hb, '12') then ok := ok + 1; end if;                                                  -- T14 مطابقة خاطئة
  if lab_result_confirm(o, hb, '11.00') and lab_result_confirm(o, glu, '95') then ok := ok + 1; end if;             -- T15
  perform lab_submit(o);
  ok := ok + pg_temp.expect(format('select lab_specialist_approve(%L)', o), 'not allowed');                           -- T16 الفني ما بيعتمد

  -- الطبيب ما بيشوف قبل اعتماد الأخصائي
  perform pg_temp.as_(duser);
  n := pg_temp.cnt(format('select count(*) from lab_report_versions where order_id = %L', o)); if n = 0 then ok := ok + 1; end if;          -- T17
  ok := ok + pg_temp.expect(format('select lab_doctor_approve(%L)', o), 'bad state');                                 -- T18

  perform pg_temp.as_(spec);
  perform lab_specialist_approve(o);
  select count(*) into n from lab_critical_alerts where order_id = o; if n = 0 then ok := ok + 1; end if;          -- T19 (11 مش حرجة)
  -- النسخة مقفولة بعد الاعتماد
  perform pg_temp.as_(tech);
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''13'',''g/dL'')', o, hb), 'bad state');            -- T20

  -- طبيب ثاني مش مخوّل
  perform pg_temp.as_(d2user);
  ok := ok + pg_temp.expect(format('select lab_doctor_approve(%L)', o), 'not allowed');                               -- T21
  n := pg_temp.cnt(format('select count(*) from lab_orders where id = %L', o)); if n = 0 then ok := ok + 1; end if;                          -- T22 ما بيشوف الطلب

  perform pg_temp.as_(duser);
  ok := ok + pg_temp.expect(format('select lab_doctor_edit(%L,%L::jsonb,null)', o, '{"diagnosis":"x"}'), 'medical opinion not allowed'); -- T23
  perform lab_doctor_edit(o, '{"intro":"شرح مبسط للقيم"}', 'راجعني بعد أسبوع');
  -- العبث بالقيمة بعد اعتماد الأخصائي بيتكشف بالـhash
  update lab_results set value_num = 14 where test_id = hb and version_id = (select id from lab_report_versions where order_id = o and version = 1);
  ok := ok + pg_temp.expect(format('select lab_doctor_approve(%L)', o), 'tampered');                                  -- T24
  update lab_results set value_num = 11.00 where test_id = hb and version_id = (select id from lab_report_versions where order_id = o and version = 1);
  j := lab_doctor_approve(o); tok := j->>'token'; code := j->>'verify';
  if length(tok) = 48 and length(code) = 16 then ok := ok + 1; end if;                                               -- T25

  -- المريض بالرابط
  perform set_config('request.jwt.claim.sub', '', true);
  j := lab_link_view(tok);
  if j->>'no' is not null and jsonb_array_length(j->'results') = 2 and j->>'note' = 'راجعني بعد أسبوع' then ok := ok + 1; end if; -- T26
  if j::text not like '%مريض تجريبي%' and j::text not like '%970599%' then ok := ok + 1; end if;                   -- T27 بدون اسم/رقم
  if lab_link_view('x' || tok) is null then ok := ok + 1; end if;                                                    -- T28
  j := lab_verify(lower(code));
  if (j->>'valid')::boolean and j::text not like '%مريض%' then ok := ok + 1; end if;                                 -- T29

  -- الطبيب بيرجع التقرير للتصحيح بعد الإصدار → الرابط بيتلغى ونسخة جديدة
  perform pg_temp.as_(duser);
  perform lab_doctor_return(o, 'قيمة الهيموغلوبين بدها مراجعة');
  if lab_link_view(tok) is null then ok := ok + 1; end if;                                                           -- T30
  perform pg_temp.as_(tech);
  f := lab_result_enter(o, hb, '12.5', 'g/dL');
  select current_version into n from lab_orders where id = o; if n = 2 then ok := ok + 1; end if;                   -- T31
  perform lab_result_confirm(o, hb, '12.5');
  ok := ok + pg_temp.expect(format('select lab_submit(%L)', o), 'incomplete');                                        -- T32 المنسوخة بدها تأكيد
  perform lab_result_confirm(o, glu, '95'); perform lab_submit(o);
  perform pg_temp.as_(spec); perform lab_specialist_approve(o);
  perform pg_temp.as_(duser); j := lab_doctor_approve(o);
  if (lab_verify(code)->>'superseded')::boolean and (lab_verify(j->>'verify')->>'valid')::boolean then ok := ok + 1; end if; -- T33
  if (lab_link_view(j->>'token')->>'version')::int = 2 then ok := ok + 1; end if;                                    -- T34

  -- مقارنة بالسابق
  perform pg_temp.as_(lrec); o2 := lab_order_create(c, p, d, array[hb]); perform lab_sample_collect(o2);
  perform pg_temp.as_(tech);
  select count(*) into n from lab_history(o2); if n = 1 then ok := ok + 1; end if;                                  -- T35 (نسخة 2 بس، HB بس)

  -- عزل المنشآت
  perform pg_temp.as_(other);
  n := pg_temp.cnt('select count(*) from lab_orders'); if n = 0 then ok := ok + 1; end if;                                       -- T36
  ok := ok + pg_temp.expect(format('select lab_result_enter(%L,%L,''13'',''g/dL'')', o2, hb), 'not allowed');         -- T37

  -- التقارير القديمة 0017 من نوع lab ما بتنطلق
  perform pg_temp.as_(tech);
  r := report_create(c, 'lab', 'مريض تجريبي اسم وهمي', '970599000111', 'تقرير قديم');
  perform report_set_file(r, 'x/1.pdf', 'application/pdf');
  perform report_save_translation(r, '{"intro":"x","items":[]}');
  ok := ok + pg_temp.expect(format('select report_approve(%L)', r), 'lab reports need double approval');              -- T38

  -- Gemini مطفي افتراضياً، والإعداد للمدير بس
  ok := ok + pg_temp.expect(format('select lab_setting_save(%L,true,true,30)', c), 'not allowed');                     -- T39
  perform pg_temp.as_(mgr); perform lab_setting_save(c, false, true, 30);
  select count(*) into n from lab_settings where clinic_id = c and not ai_enabled; if n = 1 then ok := ok + 1; end if; -- T40

  -- سجل التدقيق
  select count(*) into n from audit_logs where clinic_id = c and action like 'lab_%'; if n >= 15 then ok := ok + 1; end if; -- T41
  -- ما في دور lab قديم بالمنشأة (الترحيل نفسه بيتطبق بالـmigration)
  select count(*) into n from clinic_members where role = 'lab' and clinic_id in (c, c2); if n = 0 then ok := ok + 1; end if;               -- T42

  raise notice 'RESULT % / 42', ok;
  if ok <> 42 then raise exception 'FAIL %/42', ok; end if;
end $$;
