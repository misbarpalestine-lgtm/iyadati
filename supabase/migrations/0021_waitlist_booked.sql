-- 0021 الحجز من قائمة الانتظار بيشيل المريض منها لحاله (بس لو الموعد فعلاً لنفس المريض ومحجوز)
create or replace function waitlist_mark_booked(p_wait uuid, p_appt uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare w waiting_list; a appointments;
begin
  select * into w from waiting_list where id = p_wait for update;
  if not found or not is_front(w.clinic_id) then raise exception 'not allowed'; end if;
  select * into a from appointments where id = p_appt;
  if not found or a.clinic_id <> w.clinic_id or a.patient_id <> w.patient_id or a.status <> 'booked' then return false; end if;
  if w.status not in ('waiting','offered') then return false; end if;
  update waiting_list set status = 'booked' where id = w.id;
  insert into audit_logs(clinic_id, actor, action, entity, entity_id, data)
    values (w.clinic_id, auth.uid(), 'waitlist_booked_manual', 'waiting_list', w.id, jsonb_build_object('appointment', a.id));
  return true;
end $$;
revoke all on function waitlist_mark_booked(uuid, uuid) from public;
grant execute on function waitlist_mark_booked(uuid, uuid) to authenticated;
