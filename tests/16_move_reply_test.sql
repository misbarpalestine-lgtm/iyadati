\set ON_ERROR_STOP 1
do $$
declare c uuid; d1 uuid; d2 uuid; pt uuid; ap uuid; tok text; mgr uuid := gen_random_uuid(); r jsonb; n int; ok int := 0;
begin
  insert into auth.users(id) values (mgr);
  insert into clinics(name, slug) values ('T16','t16-'||left(gen_random_uuid()::text,6)) returning id into c;
  insert into clinic_members(clinic_id, user_id, role) values (c, mgr, 'admin');
  insert into doctors(clinic_id, full_name) values (c,'د.أ') returning id into d1;
  insert into doctors(clinic_id, full_name) values (c,'د.ب') returning id into d2;
  insert into schedules(clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
    select c, d, g, '00:00', '23:59', 15 from unnest(array[d1,d2]) d, generate_series(0,6) g;
  insert into patients(clinic_id, full_name, phone) values (c,'أحمد محمد علي حسن','970599111222') returning id into pt;
  insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at)
    values (c, d1, pt, date_trunc('hour', now()) + interval '1 day 2 hour', date_trunc('hour', now()) + interval '1 day 2 hour 15 min') returning id into ap;
  perform set_config('request.jwt.claim.sub', mgr::text, true);
  tok := issue_patient_link(c, '970599111222', false);
  select count(*) into n from family_moves(tok); if n = 0 then ok := ok+1; else raise exception 'T1 no moves before'; end if;
  r := move_appointment(ap, d2); if (r->>'ok')::bool then ok := ok+1; else raise exception 'T2 move %', r; end if;
  select count(*) into n from family_moves(tok); if n = 1 then ok := ok+1; else raise exception 'T3 shows move'; end if;
  if (select from_name from family_moves(tok)) = 'د.أ' and (select to_name from family_moves(tok)) = 'د.ب' then ok := ok+1; else raise exception 'T4 names'; end if;
  r := patient_ack_move('bad', ap); if not (r->>'ok')::bool then ok := ok+1; else raise exception 'T5 bad token'; end if;
  r := patient_ack_move(tok, ap); if (r->>'ok')::bool then ok := ok+1; else raise exception 'T6 ack %', r; end if;
  select count(*) into n from family_moves(tok); if n = 0 then ok := ok+1; else raise exception 'T7 gone after ack'; end if;
  if (select doctor_id from appointments where id = ap) = d2 then ok := ok+1; else raise exception 'T8 stays with sub'; end if;
  r := patient_ack_move(tok, ap); if not (r->>'ok')::bool then ok := ok+1; else raise exception 'T9 double ack'; end if;
  -- نقل جديد رجعة للأول → بيطلع مرة ثانية، والإلغاء بيخفيه
  r := move_appointment(ap, d1); select count(*) into n from family_moves(tok); if n = 1 then ok := ok+1; else raise exception 'T10'; end if;
  r := patient_cancel(tok, ap); select count(*) into n from family_moves(tok); if n = 0 then ok := ok+1; else raise exception 'T11 hidden after cancel'; end if;
  if exists (select 1 from audit_logs where entity_id = ap and action = 'patient_accepted_move') then ok := ok+1; else raise exception 'T12 audit'; end if;
  raise notice 'RESULT 16_move_reply: %/12', ok;
end $$;
