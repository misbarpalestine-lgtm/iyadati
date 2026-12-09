-- المريض بيرد على النقل: موافق / ألغي / أجّل. إذا ما ردّ، الموعد بيضل عند المناوب.
alter table appointment_notices add column patient_ack_at timestamptz;

-- النقلات اللي لسا ما ردّ عليها المريض (والموعد لسا محجوز)
create or replace function family_moves(p_token text)
returns table (appointment_id uuid, from_name text, to_name text)
language sql stable security definer set search_path = public as $$
  select a.id, df.full_name, dt.full_name
  from link_ok(p_token) l
  join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
  join appointments a on a.patient_id = p.id and a.status = 'booked' and a.starts_at > now()
  join lateral (select * from appointment_notices n where n.appointment_id = a.id and n.kind = 'moved' and n.to_doctor = a.doctor_id
                order by n.created_at desc limit 1) n on true
  join doctors df on df.id = n.from_doctor
  join doctors dt on dt.id = n.to_doctor
  where n.patient_ack_at is null and a.doctor_id = n.to_doctor;
$$;

create or replace function patient_ack_move(p_token text, p_appointment uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  select a2.* into a from appointments a2
    join patients p on p.id = a2.patient_id
    join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
   where a2.id = p_appointment;
  if not found then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  update appointment_notices set patient_ack_at = now()
   where appointment_id = a.id and kind = 'moved' and patient_ack_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'nothing to confirm'); end if;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (a.clinic_id, null, 'patient_accepted_move', 'appointments', a.id, jsonb_build_object('via', 'family_link'));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function family_moves(text), patient_ack_move(text, uuid) from public;
grant execute on function family_moves(text), patient_ack_move(text, uuid) to anon, authenticated;
