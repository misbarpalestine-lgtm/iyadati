-- عيادتي — نقل مواعيد دكتور بإجازة للمناوب، أو إلغاؤها، مع قائمة «لازم تبلّغ» (قرار المستخدم 2026-12-09)

create table appointment_notices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  appointment_id uuid not null references appointments(id) on delete cascade,
  kind text not null check (kind in ('moved','cancelled_by_clinic')),
  from_doctor uuid,
  to_doctor uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  notified_by uuid
);
create index on appointment_notices (clinic_id, notified_at);
alter table appointment_notices enable row level security;
alter table appointment_notices force row level security;
create policy notices_front on appointment_notices for select to authenticated using (is_front(clinic_id));
grant select on appointment_notices to authenticated;

-- نقل موعد لدكتور ثاني بنفس الوقت
create or replace function move_appointment(p_appointment uuid, p_doctor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; d doctors; tz text; local_s timestamp; local_e timestamp; old_doc uuid;
begin
  select * into a from appointments where id = p_appointment for update;
  if not found or not is_front(a.clinic_id) then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  if a.status <> 'booked' or a.starts_at <= now() then return jsonb_build_object('ok', false, 'error', 'not movable'); end if;
  select * into d from doctors where id = p_doctor and clinic_id = a.clinic_id;
  if not found or not d.active then return jsonb_build_object('ok', false, 'error', 'doctor not available'); end if;
  if d.id = a.doctor_id then return jsonb_build_object('ok', false, 'error', 'same doctor'); end if;
  select timezone into tz from clinics where id = a.clinic_id;
  local_s := a.starts_at at time zone tz; local_e := a.ends_at at time zone tz;
  if not exists (select 1 from schedules s where s.doctor_id = d.id and s.weekday = extract(dow from local_s)
                   and local_s::time >= s.start_time and local_e::time <= s.end_time) then
    return jsonb_build_object('ok', false, 'error', 'outside schedule'); end if;
  if exists (select 1 from doctor_time_off t where t.doctor_id = d.id and tstzrange(t.starts_at, t.ends_at) && tstzrange(a.starts_at, a.ends_at)) then
    return jsonb_build_object('ok', false, 'error', 'doctor off'); end if;
  old_doc := a.doctor_id;
  begin
    update appointments set doctor_id = d.id where id = a.id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'error', 'slot taken');
  end;
  insert into appointment_notices (clinic_id, appointment_id, kind, from_doctor, to_doctor, created_by)
    values (a.clinic_id, a.id, 'moved', old_doc, d.id, auth.uid());
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (a.clinic_id, auth.uid(), 'appointment_moved', 'appointments', a.id, jsonb_build_object('from', old_doc, 'to', d.id));
  insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    select a.clinic_id, 'family', p.phone, 'moved', 'تغيّر دكتور موعدك',
           p.full_name || ' · صار عند ' || d.full_name || ' بنفس الوقت ' || to_char(a.starts_at at time zone tz, 'DD/MM HH24:MI')
      from patients p where p.id = a.patient_id;
  return jsonb_build_object('ok', true);
end $$;

-- إلغاء من المستوصف (ما في مناوب) — بدون عرض للمنتظرين لأنه الدكتور مش موجود
create or replace function clinic_cancel_appointment(p_appointment uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; tz text;
begin
  select * into a from appointments where id = p_appointment for update;
  if not found or not is_front(a.clinic_id) then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  if a.status <> 'booked' then return jsonb_build_object('ok', false, 'error', 'not movable'); end if;
  update appointments set status = 'cancelled' where id = a.id;
  insert into appointment_notices (clinic_id, appointment_id, kind, from_doctor, created_by)
    values (a.clinic_id, a.id, 'cancelled_by_clinic', a.doctor_id, auth.uid());
  insert into audit_logs (clinic_id, actor, action, entity, entity_id) values (a.clinic_id, auth.uid(), 'cancelled_by_clinic', 'appointments', a.id);
  select timezone into tz from clinics where id = a.clinic_id;
  insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    select a.clinic_id, 'family', p.phone, 'cancelled_by_clinic', 'انلغى موعدك',
           p.full_name || ' · ' || to_char(a.starts_at at time zone tz, 'DD/MM HH24:MI') || ' — الدكتور مش موجود. تواصل معنا لموعد جديد.'
      from patients p where p.id = a.patient_id;
  return jsonb_build_object('ok', true);
end $$;

-- «انبعت» بعد ما الموظف يبعت رسالة الواتس
create or replace function mark_notice_sent(p_notice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n appointment_notices;
begin
  select * into n from appointment_notices where id = p_notice for update;
  if not found or not is_front(n.clinic_id) then raise exception 'not allowed'; end if;
  update appointment_notices set notified_at = coalesce(notified_at, now()), notified_by = coalesce(notified_by, auth.uid()) where id = n.id;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id) values (n.clinic_id, auth.uid(), 'patient_notified', 'appointment_notices', n.id);
end $$;

revoke all on function move_appointment, clinic_cancel_appointment, mark_notice_sent from public;
grant execute on function move_appointment, clinic_cancel_appointment, mark_notice_sent to authenticated;
