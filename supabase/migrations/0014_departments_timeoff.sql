-- عيادتي — أقسام (مثل «أسنان» فيها أكثر من دكتور) + إجازات/مغادرات ليوم أو ساعات (قرار المستخدم 2026-12-09)

-- ===== الأقسام =====
create table departments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 60),
  created_at timestamptz not null default now(),
  unique (clinic_id, name),
  unique (clinic_id, id)
);
alter table departments enable row level security;
alter table departments force row level security;
create policy departments_read on departments for select to authenticated using (is_member(clinic_id));
create policy departments_manage on departments for all to authenticated using (is_manager(clinic_id)) with check (is_manager(clinic_id));
grant select, insert, update, delete on departments to authenticated;
alter table doctors add column department_id uuid;
alter table doctors add constraint doctor_department_fk foreign key (clinic_id, department_id) references departments(clinic_id, id) on delete set null (department_id);
create trigger departments_admin_audit after insert or update or delete on departments for each row execute function audit_admin_trg();

-- ===== الإجازات / المغادرات =====
create table doctor_time_off (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  doctor_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at and ends_at - starts_at <= interval '62 days'),
  reason text check (reason is null or length(reason) <= 120),   -- داخلي، ما بيظهر للمرضى
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (clinic_id, doctor_id) references doctors(clinic_id, id) on delete cascade
);
create index on doctor_time_off (doctor_id, starts_at);
alter table doctor_time_off enable row level security;
alter table doctor_time_off force row level security;
-- الاستقبال والمدير بيديروا الإجازات (شغل يومي)؛ الدكتور بيشوف تبعه
create policy timeoff_front on doctor_time_off for all to authenticated using (is_front(clinic_id)) with check (is_front(clinic_id));
create policy timeoff_doctor_read on doctor_time_off for select to authenticated using (doctor_id = my_doctor(clinic_id));
grant select, insert, update, delete on doctor_time_off to authenticated;
create trigger timeoff_admin_audit after insert or update or delete on doctor_time_off for each row execute function audit_admin_trg();

-- فرض الإجازة على كل حجز من أي مسار (استقبال، صفحة، تأجيل، قبول عرض)
create or replace function block_time_off() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'booked' and exists (select 1 from doctor_time_off t where t.doctor_id = new.doctor_id and tstzrange(t.starts_at, t.ends_at) && tstzrange(new.starts_at, new.ends_at)) then
    raise exception 'doctor off';
  end if;
  return new;
end $$;
create trigger appt_block_time_off before insert on appointments for each row execute function block_time_off();

-- ===== الصفحة العامة: القسم + بلا خانات الإجازة =====
drop function public_schedule(text, date);
create or replace function public_schedule(p_slug text, p_day date)
returns table (doctor_id uuid, doctor_name text, specialty text, state text, slot_start timestamptz, is_free boolean, department_id uuid, department_name text)
language sql stable security definer set search_path = public as $$
  select d.id, d.full_name, d.specialty, d.state, s.t,
         not exists (select 1 from appointments a
                      where a.doctor_id = d.id and a.status <> 'cancelled'
                        and tstzrange(a.starts_at, a.ends_at) && tstzrange(s.t, s.t + make_interval(mins => sc.slot_minutes))),
         dp.id, dp.name
  from clinics c
  join doctors d on d.clinic_id = c.id and d.active
  left join departments dp on dp.id = d.department_id
  join schedules sc on sc.doctor_id = d.id and sc.weekday = extract(dow from p_day)
  cross join lateral generate_series(
      (p_day + sc.start_time) at time zone c.timezone,
      (p_day + sc.end_time) at time zone c.timezone - make_interval(mins => sc.slot_minutes),
      make_interval(mins => sc.slot_minutes)) as s(t)
  where c.slug = p_slug
    and p_day between (now() at time zone c.timezone)::date and (now() at time zone c.timezone)::date + 14
    and s.t > now()
    and not exists (select 1 from doctor_time_off t where t.doctor_id = d.id and tstzrange(t.starts_at, t.ends_at) && tstzrange(s.t, s.t + make_interval(mins => sc.slot_minutes)))
  order by dp.name nulls last, d.full_name, s.t;
$$;
revoke all on function public_schedule(text, date) from public;
grant execute on function public_schedule(text, date) to anon, authenticated;

create or replace function offer_next(p_cancelled uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; w waiting_list; o uuid; tz text;
begin
  select * into a from appointments where id = p_cancelled for update;
  if a.status <> 'cancelled' then raise exception 'appointment not cancelled'; end if;
  if auth.uid() is not null and not is_front(a.clinic_id) then raise exception 'not allowed'; end if;
  select id into o from slot_offers where cancelled_appointment_id = p_cancelled and status in ('draft','pending','accepted');
  if found then return o; end if;
  select timezone into tz from clinics where id = a.clinic_id;
  if exists (select 1 from doctor_time_off t where t.doctor_id = a.doctor_id and tstzrange(t.starts_at, t.ends_at) && tstzrange(a.starts_at, a.ends_at)) then return null; end if;   -- الدكتور بإجازة بهالوقت
  select wl.* into w from waiting_list wl
   where wl.clinic_id = a.clinic_id and wl.doctor_id = a.doctor_id and wl.wanted_date = (a.starts_at at time zone tz)::date
     and wl.status = 'waiting'
     and wl.id not in (select waiting_id from slot_offers where cancelled_appointment_id = p_cancelled)
     and (wl.replaces_appointment is null
          or exists (select 1 from appointments r where r.id = wl.replaces_appointment and r.status = 'booked' and r.starts_at > a.starts_at))
   order by wl.created_at, wl.id limit 1 for update of wl;
  if not found then return null; end if;
  insert into slot_offers (clinic_id, cancelled_appointment_id, waiting_id) values (a.clinic_id, p_cancelled, w.id) returning id into o;
  update waiting_list set status = 'offered' where id = w.id;
  return o;
end $$;

create or replace function patient_reschedule(p_token text, p_appointment uuid, p_new_start timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; c clinics; sc schedules; local_ts timestamp; new_id uuid;
begin
  select a2.* into a from appointments a2
    join patients p on p.id = a2.patient_id
    join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
   where a2.id = p_appointment for update of a2;
  if not found then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  if a.status <> 'booked' or a.starts_at <= now() then return jsonb_build_object('ok', false, 'error', 'not cancellable'); end if;
  if p_new_start = a.starts_at then return jsonb_build_object('ok', false, 'error', 'same slot'); end if;
  select * into c from clinics where id = a.clinic_id;
  if p_new_start <= now() or (p_new_start at time zone c.timezone)::date > (now() at time zone c.timezone)::date + 14 then
    return jsonb_build_object('ok', false, 'error', 'not a valid slot'); end if;
  local_ts := p_new_start at time zone c.timezone;
  select * into sc from schedules s
   where s.doctor_id = a.doctor_id and s.weekday = extract(dow from local_ts)
     and local_ts::time >= s.start_time and local_ts::time + make_interval(mins => s.slot_minutes) <= s.end_time
     and extract(epoch from (local_ts::time - s.start_time))::int % (s.slot_minutes * 60) = 0
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'not a valid slot'); end if;
  if exists (select 1 from doctor_time_off t where t.doctor_id = a.doctor_id and tstzrange(t.starts_at, t.ends_at) && tstzrange(p_new_start, p_new_start + make_interval(mins => sc.slot_minutes))) then
    return jsonb_build_object('ok', false, 'error', 'doctor off'); end if;
  begin
    insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
      values (a.clinic_id, a.doctor_id, a.patient_id, p_new_start, p_new_start + make_interval(mins => sc.slot_minutes), 'public')
      returning id into new_id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'error', 'slot taken');
  end;
  update appointments set status = 'cancelled' where id = a.id;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (a.clinic_id, null, 'patient_rescheduled', 'appointments', a.id, jsonb_build_object('new_appointment', new_id, 'via', 'family_link'));
  perform offer_next(a.id);
  return jsonb_build_object('ok', true, 'appointment_id', new_id);
end $$;

create or replace function admin_orphan_appointments(p_clinic uuid)
returns table (appointment_id uuid, doctor_name text, patient_name text, phone text, starts_at timestamptz, reason text)
language sql stable security definer set search_path = public as $$
  select a.id, d.full_name, p.full_name, p.phone, a.starts_at,
         case when not d.active then 'doctor_inactive'
              when exists (select 1 from doctor_time_off t where t.doctor_id = a.doctor_id and tstzrange(t.starts_at, t.ends_at) && tstzrange(a.starts_at, a.ends_at)) then 'time_off'
              else 'outside_schedule' end
  from appointments a
  join doctors d on d.id = a.doctor_id
  join patients p on p.id = a.patient_id
  join clinics c on c.id = a.clinic_id
  where a.clinic_id = p_clinic and is_front(p_clinic)
    and a.status = 'booked' and a.starts_at > now()
    and (not d.active or exists (select 1 from doctor_time_off t where t.doctor_id = a.doctor_id and tstzrange(t.starts_at, t.ends_at) && tstzrange(a.starts_at, a.ends_at)) or not exists (
      select 1 from schedules s
       where s.doctor_id = a.doctor_id
         and s.weekday = extract(dow from (a.starts_at at time zone c.timezone))
         and (a.starts_at at time zone c.timezone)::time >= s.start_time
         and (a.ends_at at time zone c.timezone)::time <= s.end_time))
  order by a.starts_at
$$;
