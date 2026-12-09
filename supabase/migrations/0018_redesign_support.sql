-- دعم إعادة التصميم (بموافقة المستخدم 2026-12-09): ملاحظات، غرفة، صورة دكتور، أوقات الوصول والانتهاء،
-- شاشة صالة الانتظار برابط سري، ترتيب الدور يدويًا، نقل الموعد لوقت/دكتور ثاني.
-- ما في أي تغيير على محرك الاستعادة ولا قواعد الأولوية. كل إشي تراكمي وبيحافظ على البيانات.

alter table appointments add column admin_note text check (admin_note is null or length(admin_note) <= 500);
alter table appointments add column arrived_at timestamptz;
alter table appointments add column done_at timestamptz;
alter table doctors add column room text check (room is null or length(room) <= 20);
alter table doctors add column photo_path text;
alter table clinics add column tv_token_hash bytea unique;

-- وقت الوصول والانتهاء بينسجلوا لحالهم (لحساب الانتظار ومدة المعاينة) — ما بيغيّر أي منطق
create or replace function stamp_times() returns trigger language plpgsql as $$
begin
  if new.status = 'arrived' and old.status is distinct from 'arrived' and new.arrived_at is null then new.arrived_at := now(); end if;
  if new.status = 'done' and old.status is distinct from 'done' then new.done_at := now(); end if;
  return new;
end $$;
create trigger appt_stamp_times before update of status on appointments for each row execute function stamp_times();

create or replace function audit_note(p_clinic uuid, p_action text, p_entity text, p_id uuid, p_data jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data) values (p_clinic, auth.uid(), p_action, p_entity, p_id, p_data)
$$;
revoke all on function audit_note(uuid, text, text, uuid, jsonb) from public;

-- ملاحظة إدارية
create or replace function appt_set_note(p_appointment uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments;
begin
  select * into a from appointments where id = p_appointment;
  if not found or not is_front(a.clinic_id) then raise exception 'not allowed'; end if;
  update appointments set admin_note = nullif(btrim(p_note), '') where id = a.id;
  perform audit_note(a.clinic_id, 'appointment_note', 'appointments', a.id, jsonb_build_object('len', length(coalesce(p_note,''))));
end $$;

-- نقل موعد محجوز لوقت آخر (ونفس أو غير دكتور) بنفس قواعد الحجز: دوام، إجازة، بلا تداخل، مش بالماضي
create or replace function staff_reschedule(p_appointment uuid, p_start timestamptz, p_doctor uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; d uuid; tz text; mins int; old_start timestamptz; old_doc uuid;
begin
  select * into a from appointments where id = p_appointment for update;
  if not found or not is_front(a.clinic_id) then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  if a.status <> 'booked' then return jsonb_build_object('ok', false, 'error', 'not movable'); end if;
  if p_start <= now() then return jsonb_build_object('ok', false, 'error', 'past'); end if;
  d := coalesce(p_doctor, a.doctor_id);
  if not exists (select 1 from doctors where id = d and clinic_id = a.clinic_id and active) then return jsonb_build_object('ok', false, 'error', 'doctor not available'); end if;
  select timezone into tz from clinics where id = a.clinic_id;
  select sc.slot_minutes into mins from schedules sc
   where sc.doctor_id = d and sc.weekday = extract(dow from (p_start at time zone tz))
     and (p_start at time zone tz)::time >= sc.start_time and (p_start at time zone tz)::time < sc.end_time limit 1;
  if mins is null then return jsonb_build_object('ok', false, 'error', 'outside schedule'); end if;
  if exists (select 1 from doctor_time_off t where t.doctor_id = d and tstzrange(t.starts_at, t.ends_at) && tstzrange(p_start, p_start + make_interval(mins => mins))) then
    return jsonb_build_object('ok', false, 'error', 'doctor off');
  end if;
  old_start := a.starts_at; old_doc := a.doctor_id;
  begin
    update appointments set starts_at = p_start, ends_at = p_start + make_interval(mins => mins), doctor_id = d where id = a.id;
  exception
    when exclusion_violation then return jsonb_build_object('ok', false, 'error', 'slot taken');
    when raise_exception then return jsonb_build_object('ok', false, 'error', case when sqlerrm = 'doctor off' then 'doctor off' else sqlerrm end);
  end;
  perform audit_note(a.clinic_id, 'appointment_rescheduled_staff', 'appointments', a.id,
    jsonb_build_object('from', old_start, 'to', p_start, 'from_doctor', old_doc, 'to_doctor', d));
  return jsonb_build_object('ok', true);
end $$;

-- ترتيب الدور يدويًا: تبديل رقمين متجاورين بين الواصلين لنفس الدكتور بنفس اليوم
create or replace function queue_swap(p_appointment uuid, p_dir int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; b appointments; tz text; q int;
begin
  select * into a from appointments where id = p_appointment for update;
  if not found or not is_front(a.clinic_id) then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  if a.status <> 'arrived' or a.queue_no is null then return jsonb_build_object('ok', false, 'error', 'not in queue'); end if;
  select timezone into tz from clinics where id = a.clinic_id;
  select * into b from appointments x
   where x.doctor_id = a.doctor_id and x.status = 'arrived' and x.queue_no is not null and x.id <> a.id
     and (x.starts_at at time zone tz)::date = (a.starts_at at time zone tz)::date
     and case when p_dir < 0 then x.queue_no < a.queue_no else x.queue_no > a.queue_no end
   order by case when p_dir < 0 then -x.queue_no else x.queue_no end limit 1
   for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'edge'); end if;
  q := a.queue_no;
  update appointments set queue_no = b.queue_no where id = a.id;
  update appointments set queue_no = q where id = b.id;
  perform audit_note(a.clinic_id, 'queue_reordered', 'appointments', a.id, jsonb_build_object('from', q, 'to', b.queue_no, 'swapped_with', b.id));
  return jsonb_build_object('ok', true);
end $$;

-- الاستقبال بيسجل التأخير/الاستراحة بدل الدكتور (تدخّل) — نفس حالات doctor_set_state
create or replace function front_set_doctor_state(p_doctor uuid, p_state text, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$
declare d doctors;
begin
  select * into d from doctors where id = p_doctor;
  if not found or not is_front(d.clinic_id) then raise exception 'not allowed'; end if;
  if p_state not in ('available','late','break') then raise exception 'bad state'; end if;
  update doctors set state = p_state,
         state_until = case when p_state = 'available' or p_minutes is null then null else now() + make_interval(mins => least(greatest(p_minutes,1),240)) end
   where id = d.id;
  perform audit_note(d.clinic_id, 'doctor_state_by_front', 'doctors', d.id, jsonb_build_object('state', p_state, 'minutes', p_minutes));
end $$;

-- الغرفة والصورة (المدير)
create or replace function admin_doctor_extra(p_doctor uuid, p_room text, p_photo text, p_set_photo boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d doctors;
begin
  select * into d from doctors where id = p_doctor;
  if not found or not is_manager(d.clinic_id) then raise exception 'not allowed'; end if;
  update doctors set room = nullif(btrim(p_room), ''), photo_path = case when p_set_photo then p_photo else photo_path end where id = d.id;
end $$;

-- تعديل بيانات تواصل المريض (اسم/رقم) — مع تدقيق
create or replace function patient_update(p_patient uuid, p_name text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p patients;
begin
  select * into p from patients where id = p_patient for update;
  if not found or not is_front(p.clinic_id) then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  begin
    update patients set full_name = regexp_replace(btrim(p_name), '\s+', ' ', 'g'), phone = p_phone where id = p.id;
  exception
    when check_violation then return jsonb_build_object('ok', false, 'error', 'bad input');
    when unique_violation then return jsonb_build_object('ok', false, 'error', 'duplicate');
  end;
  perform audit_note(p.clinic_id, 'patient_updated', 'patients', p.id, jsonb_build_object('phone_changed', p.phone <> p_phone, 'name_changed', p.full_name <> p_name));
  return jsonb_build_object('ok', true);
end $$;

-- ===== شاشة صالة الانتظار: رابط سري، أرقام دور بس (بدون أسماء ولا أرقام هواتف) =====
create or replace function tv_issue(p_clinic uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  update clinics set tv_token_hash = digest(tok, 'sha256') where id = p_clinic;
  perform audit_note(p_clinic, 'tv_link_issued', 'clinics', p_clinic, null);
  return tok;
end $$;
create or replace function tv_revoke(p_clinic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  update clinics set tv_token_hash = null where id = p_clinic;
  perform audit_note(p_clinic, 'tv_link_revoked', 'clinics', p_clinic, null);
end $$;
create or replace function tv_view(p_token text)
returns table (clinic_name text, doctor_id uuid, doctor_name text, specialty text, room text, state text,
               current_no int, current_since timestamptz, next_nos int[])
language sql stable security definer set search_path = public as $$
  with c as (select * from clinics where tv_token_hash = digest(p_token, 'sha256'))
  select c.name, d.id, d.full_name, d.specialty, d.room, d.state,
         (select a.queue_no from appointments a where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         (select a.called_at from appointments a where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         array(select a.queue_no from appointments a where a.doctor_id = d.id and a.status = 'arrived' and a.queue_no is not null
                  and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date order by a.queue_no limit 5)
    from c join doctors d on d.clinic_id = c.id and d.active
   where exists (select 1 from appointments a where a.doctor_id = d.id and a.status in ('arrived','in_room')
                   and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date)
   order by d.full_name
$$;

-- ===== البحث: تطبيع العربي (همزات/ألف/ياء/تاء مربوطة) =====
create or replace function ar_norm(t text) returns text language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'أإآٱىةؤئـ', 'اااايهوي')
$$;

grant execute on function appt_set_note(uuid, text), staff_reschedule(uuid, timestamptz, uuid), queue_swap(uuid, int),
  front_set_doctor_state(uuid, text, int), admin_doctor_extra(uuid, text, text, boolean), patient_update(uuid, text, text),
  tv_issue(uuid), tv_revoke(uuid), ar_norm(text) to authenticated;
grant execute on function tv_view(text), ar_norm(text) to anon;
revoke all on function appt_set_note(uuid, text), staff_reschedule(uuid, timestamptz, uuid), queue_swap(uuid, int),
  front_set_doctor_state(uuid, text, int), admin_doctor_extra(uuid, text, text, boolean), patient_update(uuid, text, text),
  tv_issue(uuid), tv_revoke(uuid) from public;

-- تدخّل الاستقبال بالدور: نفس منطق doctor_call_next بالزبط (نفس القفل ونفس الترتيب) بس لطبيب محدد، مع تدقيق
create or replace function front_call_next(p_doctor uuid) returns table (called_id uuid, finished_id uuid)
language plpgsql security definer set search_path = public as $$
declare d doctors; tz text; cur uuid; nxt uuid;
begin
  select * into d from doctors where id = p_doctor;
  if not found or not is_front(d.clinic_id) then raise exception 'not allowed'; end if;
  select timezone into tz from clinics where id = d.clinic_id;
  perform pg_advisory_xact_lock(hashtext('call:' || d.id::text));
  update appointments set status = 'done' where doctor_id = d.id and status = 'in_room' returning id into cur;
  select id into nxt from appointments
   where doctor_id = d.id and status = 'arrived'
     and (starts_at at time zone tz)::date = (now() at time zone tz)::date
   order by queue_no nulls last, starts_at limit 1 for update;
  if nxt is not null then
    update appointments set status = 'in_room', called_at = now() where id = nxt;
  end if;
  perform audit_note(d.clinic_id, 'queue_call_by_front', 'doctors', d.id, jsonb_build_object('called', nxt, 'finished', cur));
  return query select nxt, cur;
end $$;
revoke all on function front_call_next(uuid) from public;
grant execute on function front_call_next(uuid) to authenticated;

-- اسم المركز للشاشة (حتى لو ما في دور) — null إذا الرابط مش صالح
create or replace function tv_clinic(p_token text) returns text
language sql stable security definer set search_path = public as $$
  select name from clinics where tv_token_hash = digest(p_token, 'sha256')
$$;
grant execute on function tv_clinic(text) to anon, authenticated;
