-- التقارير والتحويل (يشتغل بعد 17)
set client_min_messages = notice;
do $$
declare c uuid; c2 uuid; lab uuid := gen_random_uuid(); img uuid := gen_random_uuid(); er uuid := gen_random_uuid(); rec uuid := gen_random_uuid(); lab2 uuid := gen_random_uuid();
        d uuid; r uuid; tok text; tok2 text; ok int := 0; n int; j jsonb; t timestamptz;
begin
  insert into auth.users(id) select unnest(array[lab, img, er, rec, lab2]);
  insert into clinics(name, slug) values ('T17','t17-'||left(gen_random_uuid()::text,6)) returning id into c;
  insert into clinics(name, slug) values ('T17b','t17b-'||left(gen_random_uuid()::text,6)) returning id into c2;
  insert into clinic_members(clinic_id, user_id, role) values (c, lab, 'lab'), (c, img, 'imaging'), (c, er, 'er'), (c, rec, 'reception'), (c2, lab2, 'imaging');
  insert into doctors(clinic_id, full_name) values (c, 'د.مختص') returning id into d;
  insert into schedules(clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) select c, d, g, '00:00', '23:59', 15 from generate_series(0,6) g;

  -- 0019: تقرير المختبر ما بينطلق بالمسار القديم؛ المسار القديم بنختبره على الأشعة
  perform set_config('request.jwt.claim.sub', lab::text, true);
  r := report_create(c, 'lab', 'أحمد محمد علي حسن', '970599123456', 'فحص قديم');
  perform report_set_file(r, 'x/0.pdf', 'application/pdf'); perform report_save_translation(r, '{"intro":"x","items":[]}');
  begin perform report_approve(r); raise exception 'T0';
  exception when raise_exception then if sqlerrm <> 'lab reports need double approval' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', img::text, true);
  r := report_create(c, 'imaging', 'أحمد محمد علي حسن', '970599123456', 'فحص دم شامل'); ok := ok+1;  -- T1
  begin perform report_create(c, 'lab', 'أحمد محمد علي حسن', '970599123456', 'صورة'); raise exception 'T2';
  exception when raise_exception then if sqlerrm = 'not allowed' then ok := ok+1; else raise; end if; end;
  begin perform report_approve(r); raise exception 'T3';
  exception when raise_exception then if sqlerrm = 'no file' then ok := ok+1; else raise; end if; end;
  perform report_set_file(r, 'x/1.pdf', 'application/pdf');
  begin perform report_approve(r); raise exception 'T4';
  exception when raise_exception then if sqlerrm = 'no translation' then ok := ok+1; else raise; end if; end;
  begin perform report_save_translation(r, '{"items":[{"name_ar":"هيموغلوبين","value":"12","status":"low"}]}'); raise exception 'T5';
  exception when raise_exception then if sqlerrm = 'medical opinion not allowed' then ok := ok+1; else raise; end if; end;
  begin perform report_save_translation(r, '{"items":[],"recommendations":["x"]}'); raise exception 'T6';
  exception when raise_exception then if sqlerrm = 'medical opinion not allowed' then ok := ok+1; else raise; end if; end;
  perform report_save_translation(r, '{"intro":"هاد فحص دم","items":[{"name_ar":"هيموغلوبين","name_orig":"Hb","value":"12","unit":"g/dL","range":"13-17","meaning":"بروتين بالدم بيحمل الأكسجين"}]}'); ok := ok+1; -- T7
  tok := report_approve(r); if length(tok) = 48 then ok := ok+1; else raise exception 'T8'; end if;
  begin perform report_save_translation(r, '{"items":[]}'); raise exception 'T9';
  exception when raise_exception then if sqlerrm = 'not draft' then ok := ok+1; else raise; end if; end;

  -- المريض (anon)
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*) into n from report_view(tok); if n = 1 then ok := ok+1; else raise exception 'T10'; end if;
  select count(*) into n from report_view('bad'); if n = 0 then ok := ok+1; else raise exception 'T11'; end if;
  if (select patient_name from report_view(tok)) = 'أحمد محمد علي حسن' then ok := ok+1; else raise exception 'T12'; end if;
  if (select viewed_at from reports where id = r) is not null then ok := ok+1; else raise exception 'T13 viewed'; end if;
  if (select file_path from report_file_by_token(tok)) = 'x/1.pdf' then ok := ok+1; else raise exception 'T14'; end if;

  -- عزل: مختبر مستوصف ثاني والأشعة والاستقبال ما بيشوفوا
  perform set_config('request.jwt.claim.sub', lab2::text, true);
  begin perform report_set_file(r, 'y', 'application/pdf'); raise exception 'T15';
  exception when raise_exception then if sqlerrm = 'not allowed' then ok := ok+1; else raise; end if; end;
  select count(*) into n from report_file_staff(r); if n = 0 then ok := ok+1; else raise exception 'T16'; end if;
  perform set_config('request.jwt.claim.sub', lab::text, true);
  select count(*) into n from report_file_staff(r); if n = 0 then ok := ok+1; else raise exception 'T17'; end if;

  -- إعادة اعتماد بيطلع توكن جديد والقديم بيبطل
  perform set_config('request.jwt.claim.sub', img::text, true);
  tok2 := report_approve(r);
  select count(*) into n from report_view(tok); if n = 0 then ok := ok+1; else raise exception 'T18 old token'; end if;
  select count(*) into n from report_view(tok2); if n = 1 then ok := ok+1; else raise exception 'T19'; end if;
  perform report_revoke(r);
  select count(*) into n from report_view(tok2); if n = 0 then ok := ok+1; else raise exception 'T20 revoked'; end if;
  -- التدقيق بدون محتوى طبي
  if not exists (select 1 from audit_logs where entity = 'reports' and data::text like '%هيموغلوبين%') and
     exists (select 1 from audit_logs where entity_id = r and action = 'reports:update:approved') then ok := ok+1; else raise exception 'T21 audit'; end if;

  -- تحويل من الطوارئ
  t := date_trunc('hour', now()) + interval '1 day 3 hour';
  perform set_config('request.jwt.claim.sub', lab::text, true);
  j := er_refer(c, d, t, 'سامي خليل محمود ناصر', '970599000111', 'ألم بالصدر'); if j->>'error' = 'not allowed' then ok := ok+1; else raise exception 'T22 %', j; end if;
  perform set_config('request.jwt.claim.sub', er::text, true);
  j := er_refer(c, d, t, 'سامي خليل محمود ناصر', '970599000111', 'ألم بالصدر'); if (j->>'ok')::bool then ok := ok+1; else raise exception 'T23 %', j; end if;
  if (select source||'|'||referral_note from appointments where id = (j->>'id')::uuid) = 'er_referral|ألم بالصدر' then ok := ok+1; else raise exception 'T24'; end if;
  j := er_refer(c, d, t, 'رامي خليل محمود ناصر', '970599000112', ''); if j->>'error' = 'slot taken' then ok := ok+1; else raise exception 'T25 %', j; end if;
  j := er_refer(c, d, now() - interval '1 hour', 'رامي خليل محمود ناصر', '970599000112', ''); if j->>'error' = 'past' then ok := ok+1; else raise exception 'T26'; end if;
  -- الطوارئ ما بتشوف تقارير المختبر
  select count(*) into n from report_file_staff(r); if n = 0 then ok := ok+1; else raise exception 'T27'; end if;
  raise notice 'RESULT 17_reports: %/27', ok;
end $$;
-- RLS على الجدول مباشرة
select user_id as imguid from clinic_members where role='lab' limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'imguid', false);
select case when auth.uid() is not null then 'PASS T28a uid set' else 'FAIL T28a' end;
select case when count(*) = 0 then 'PASS T28 lab cant select imaging reports' else 'FAIL T28' end from reports where kind = 'imaging';
reset role;
select user_id as labuid from clinic_members where role='imaging' and clinic_id in (select clinic_id from reports) limit 1 \gset
select user_id as eruid from clinic_members where role='er' limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'labuid', false);
select case when count(*) = 1 then 'PASS T29 imaging sees only its report patient' else 'FAIL T29 '||count(*) end from patients;
select set_config('request.jwt.claim.sub', :'eruid', false);
select case when count(*) = 0 then 'PASS T30 er sees no patients' else 'FAIL T30 '||count(*) end from patients;
reset role;
