-- عيادتي — المرحلة 5: إدارة الدكاترة والدوام وإعدادات العيادة (للمالك/المدير)

-- ما في فترتين دوام متداخلات لنفس الدكتور بنفس اليوم
create or replace function minutes_of(t time) returns int language sql immutable as
$$ select (extract(hour from t) * 60 + extract(minute from t))::int $$;
alter table schedules add constraint schedules_no_overlap
  exclude using gist (doctor_id with =, weekday with =, int4range(minutes_of(start_time), minutes_of(end_time)) with &&);

-- المدير بيعدّل اسم العيادة ومهلة العرض بس
alter table clinics add constraint offer_minutes_range check (offer_minutes between 2 and 60);
create policy clinics_manage on clinics for update to authenticated using (is_manager(id)) with check (is_manager(id));
grant update (name, offer_minutes) on clinics to authenticated;

-- سجل تلقائي لتغييرات الإدارة
create or replace function audit_admin_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb; cid uuid; eid uuid;
begin
  j := to_jsonb(coalesce(new, old));
  cid := case tg_table_name when 'clinics' then (j->>'id')::uuid else (j->>'clinic_id')::uuid end;
  eid := (j->>'id')::uuid;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
  values (cid, auth.uid(), tg_table_name || ':' || lower(tg_op), tg_table_name, eid,
          j);
  return coalesce(new, old);
end $$;
create trigger doctors_admin_audit after insert or update or delete on doctors for each row execute function audit_admin_trg();
create trigger schedules_admin_audit after insert or update or delete on schedules for each row execute function audit_admin_trg();
create trigger clinics_admin_audit after update on clinics for each row execute function audit_admin_trg();

-- مواعيد جاية محجوزة صارت برّا الدوام (بعد تعديل الدوام أو تعطيل الدكتور) — الاستقبال لازم يتواصل معهم
create or replace function admin_orphan_appointments(p_clinic uuid)
returns table (appointment_id uuid, doctor_name text, patient_name text, phone text, starts_at timestamptz, reason text)
language sql stable security definer set search_path = public as $$
  select a.id, d.full_name, p.full_name, p.phone, a.starts_at,
         case when not d.active then 'doctor_inactive' else 'outside_schedule' end
  from appointments a
  join doctors d on d.id = a.doctor_id
  join patients p on p.id = a.patient_id
  join clinics c on c.id = a.clinic_id
  where a.clinic_id = p_clinic and is_front(p_clinic)
    and a.status = 'booked' and a.starts_at > now()
    and (not d.active or not exists (
      select 1 from schedules s
       where s.doctor_id = a.doctor_id
         and s.weekday = extract(dow from (a.starts_at at time zone c.timezone))
         and (a.starts_at at time zone c.timezone)::time >= s.start_time
         and (a.ends_at at time zone c.timezone)::time <= s.end_time))
  order by a.starts_at
$$;
revoke all on function admin_orphan_appointments from public;
grant execute on function admin_orphan_appointments to authenticated;
