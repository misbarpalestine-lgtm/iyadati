-- دعم إعادة التصميم (يشتغل بعد 18)
set client_min_messages = notice;
do $$
declare c uuid; c2 uuid; rec uuid := gen_random_uuid(); doc uuid := gen_random_uuid(); mgr uuid := gen_random_uuid(); rec2 uuid := gen_random_uuid();
        d1 uuid; d2 uuid; p1 uuid; p2 uuid; p3 uuid; a1 uuid; a2 uuid; a3 uuid; ok int := 0; j jsonb; t timestamptz; tok text; n int;
begin
  insert into auth.users(id) select unnest(array[rec, doc, mgr, rec2]);
  insert into clinics(name, slug) values ('T18','t18-'||left(gen_random_uuid()::text,6)) returning id into c;
  insert into clinics(name, slug) values ('T18b','t18b-'||left(gen_random_uuid()::text,6)) returning id into c2;
  insert into doctors(clinic_id, full_name) values (c,'د.أ') returning id into d1;
  insert into doctors(clinic_id, full_name) values (c,'د.ب') returning id into d2;
  insert into clinic_members(clinic_id, user_id, role, doctor_id) values (c, rec, 'reception', null), (c, doc, 'doctor', d1), (c, mgr, 'admin', null), (c2, rec2, 'reception', null);
  insert into schedules(clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) select c, d, g, '00:00', '23:59', 15 from unnest(array[d1,d2]) d, generate_series(0,6) g;
  insert into patients(clinic_id, full_name, phone) values (c,'أحمد محمد علي حسن','970599100001') returning id into p1;
  insert into patients(clinic_id, full_name, phone) values (c,'سارة محمد علي حسن','970599100001') returning id into p2;
  insert into patients(clinic_id, full_name, phone) values (c,'ليلى خالد سعيد ناصر','970599100003') returning id into p3;
  t := date_trunc('minute', now()) + interval '1 min';  -- كان +2 ساعة وبيفشل بعد 22:00 (بيقطع منتصف الليل)
  insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at) values (c, d1, p1, t, t + interval '15 min') returning id into a1;
  insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at) values (c, d1, p2, t + interval '15 min', t + interval '30 min') returning id into a2;
  insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at) values (c, d1, p3, t + interval '30 min', t + interval '45 min') returning id into a3;

  perform set_config('request.jwt.claim.sub', rec::text, true);
  -- ملاحظة
  perform appt_set_note(a1, 'بدو فاتورة'); if (select admin_note from appointments where id=a1) = 'بدو فاتورة' then ok:=ok+1; else raise exception 'T1'; end if;
  -- نقل لوقت ثاني
  j := staff_reschedule(a1, t + interval '1 day'); if (j->>'ok')::bool then ok:=ok+1; else raise exception 'T2 %', j; end if;
  if (select ends_at - starts_at from appointments where id=a1) = interval '15 min' then ok:=ok+1; else raise exception 'T3'; end if;
  j := staff_reschedule(a2, t + interval '1 day'); if j->>'error' = 'slot taken' then ok:=ok+1; else raise exception 'T4 %', j; end if;
  if (select starts_at from appointments where id=a2) = t + interval '15 min' then ok:=ok+1; else raise exception 'T5 not reverted'; end if;
  j := staff_reschedule(a2, now() - interval '1 hour'); if j->>'error' = 'past' then ok:=ok+1; else raise exception 'T6'; end if;
  j := staff_reschedule(a2, t + interval '1 day', d2); if (j->>'ok')::bool and (select doctor_id from appointments where id=a2) = d2 then ok:=ok+1; else raise exception 'T7 %', j; end if;
  insert into doctor_time_off(clinic_id, doctor_id, starts_at, ends_at) values (c, d2, t + interval '3 day', t + interval '3 day 2 hour');
  j := staff_reschedule(a2, t + interval '3 day'); if j->>'error' = 'doctor off' then ok:=ok+1; else raise exception 'T8 %', j; end if;
  if exists (select 1 from audit_logs where entity_id = a1 and action='appointment_rescheduled_staff') then ok:=ok+1; else raise exception 'T9'; end if;
  -- الدكتور ما بيقدر ينقل ولا يرتب
  perform set_config('request.jwt.claim.sub', doc::text, true);
  j := staff_reschedule(a3, t + interval '2 day'); if j->>'error' = 'not allowed' then ok:=ok+1; else raise exception 'T10'; end if;
  -- عيادة ثانية ما بتوصل
  perform set_config('request.jwt.claim.sub', rec2::text, true);
  j := staff_reschedule(a3, t + interval '2 day'); if j->>'error' = 'not allowed' then ok:=ok+1; else raise exception 'T11'; end if;
  begin perform appt_set_note(a3, 'x'); raise exception 'T12'; exception when raise_exception then if sqlerrm = 'not allowed' then ok:=ok+1; else raise; end if; end;
  -- الدور: وصول بيسجل الوقت والرقم، والتبديل
  perform set_config('request.jwt.claim.sub', rec::text, true);
  update appointments set starts_at = t, ends_at = t + interval '15 min' where id = a3;
  insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at) values (c, d1, p1, t + interval '15 min', t + interval '30 min') returning id into a1;
  update appointments set status='arrived' where id = a3;
  update appointments set status='arrived' where id = a1;
  if (select arrived_at is not null from appointments where id=a3) then ok:=ok+1; else raise exception 'T13'; end if;
  j := queue_swap(a1, -1); if (j->>'ok')::bool and (select queue_no from appointments where id=a1) < (select queue_no from appointments where id=a3) then ok:=ok+1; else raise exception 'T14 %', j; end if;
  j := queue_swap(a1, -1); if j->>'error' = 'edge' then ok:=ok+1; else raise exception 'T15'; end if;
  if exists (select 1 from audit_logs where action='queue_reordered') then ok:=ok+1; else raise exception 'T16'; end if;
  update appointments set status='done' where id = a3;
  if (select done_at is not null from appointments where id=a3) then ok:=ok+1; else raise exception 'T17'; end if;
  -- تعديل المريض
  j := patient_update(p3, 'ليلى خالد سعيد ناصر', '970599100009'); if (j->>'ok')::bool then ok:=ok+1; else raise exception 'T18'; end if;
  j := patient_update(p3, 'ليلى', '970599100009'); if j->>'error' = 'bad input' then ok:=ok+1; else raise exception 'T19'; end if;
  -- الاستقبال بيسجل تأخير
  perform front_set_doctor_state(d1, 'late', 20); if (select state from doctors where id=d1) = 'late' then ok:=ok+1; else raise exception 'T20'; end if;
  -- التلفزيون
  begin perform tv_issue(c); raise exception 'T21'; exception when raise_exception then if sqlerrm = 'not allowed' then ok:=ok+1; else raise; end if; end;
  perform set_config('request.jwt.claim.sub', mgr::text, true);
  tok := tv_issue(c);
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*) into n from tv_view(tok); if n = 1 then ok:=ok+1; else raise exception 'T22 %', n; end if;
  if (select next_nos from tv_view(tok)) = array[(select queue_no from appointments where id=a1)] then ok:=ok+1; else raise exception 'T23'; end if;
  select count(*) into n from tv_view('bad'); if n = 0 then ok:=ok+1; else raise exception 'T24'; end if;
  perform set_config('request.jwt.claim.sub', mgr::text, true); perform tv_revoke(c);
  select count(*) into n from tv_view(tok); if n = 0 then ok:=ok+1; else raise exception 'T25'; end if;
  -- تطبيع
  if ar_norm('أحمد') = ar_norm('احمد') and ar_norm('فاطمة') = ar_norm('فاطمه') and ar_norm('مصطفى') = ar_norm('مصطفي') then ok:=ok+1; else raise exception 'T26'; end if;
  -- الاستقبال بينادي اللي بعده لطبيب (نفس منطق الدكتور)
  perform set_config('request.jwt.claim.sub', rec::text, true);
  perform front_call_next(d1);
  if (select status from appointments where id = a1) = 'in_room' then ok:=ok+1; else raise exception 'T27'; end if;
  perform set_config('request.jwt.claim.sub', doc::text, true);
  begin perform front_call_next(d1); raise exception 'T28'; exception when raise_exception then if sqlerrm = 'not allowed' then ok:=ok+1; else raise; end if; end;
  raise notice 'RESULT 18_redesign: %/28', ok;
end $$;
