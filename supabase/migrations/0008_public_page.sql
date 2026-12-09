-- عيادتي — المرحلة 3: الصفحة العامة
-- 1) جدول الصفحة: بمعرّف الدكتور (لازم للحجز) والخانات الجاية بس
-- 2) حد محاولات حسب IP فوق حد الجهاز والرقم

alter table public_booking_attempts add column ip text;
create index on public_booking_attempts (clinic_id, ip, at);

create or replace function public_schedule(p_slug text, p_day date)
returns table (doctor_id uuid, doctor_name text, specialty text, state text, slot_start timestamptz, is_free boolean)
language sql stable security definer set search_path = public as $$
  select d.id, d.full_name, d.specialty, d.state, s.t,
         not exists (select 1 from appointments a
                      where a.doctor_id = d.id and a.status <> 'cancelled'
                        and tstzrange(a.starts_at, a.ends_at) && tstzrange(s.t, s.t + make_interval(mins => sc.slot_minutes)))
  from clinics c
  join doctors d on d.clinic_id = c.id and d.active
  join schedules sc on sc.doctor_id = d.id and sc.weekday = extract(dow from p_day)
  cross join lateral generate_series(
      (p_day + sc.start_time) at time zone c.timezone,
      (p_day + sc.end_time) at time zone c.timezone - make_interval(mins => sc.slot_minutes),
      make_interval(mins => sc.slot_minutes)) as s(t)
  where c.slug = p_slug
    and p_day between (now() at time zone c.timezone)::date and (now() at time zone c.timezone)::date + 14
    and s.t > now()
  order by d.full_name, s.t;
$$;

create or replace function public_clinic(p_slug text)
returns table (name text, today date) language sql stable security definer set search_path = public as $$
  select name, (now() at time zone timezone)::date from clinics where slug = p_slug
$$;

drop function book_public(text, uuid, timestamptz, text, text, text);
create or replace function book_public(p_slug text, p_doctor uuid, p_start timestamptz,
                                       p_full_name text, p_phone text, p_device text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c clinics; d doctors; sc schedules; pid uuid; aid uuid; local_ts timestamp; reason text;
begin
  select * into c from clinics where slug = p_slug;
  if not found then return jsonb_build_object('ok', false, 'error', 'clinic not found'); end if;
  p_phone := regexp_replace(coalesce(p_phone,''), '[\s-]', '', 'g');
  p_full_name := regexp_replace(btrim(coalesce(p_full_name,'')), '\s+', ' ', 'g');
  if coalesce(length(p_device),0) < 8 then return jsonb_build_object('ok', false, 'error', 'bad device'); end if;

  -- حدود المحاولات (تُحسب قبل أي فحص ثاني)
  if (select count(*) from public_booking_attempts where clinic_id = c.id and device_key = p_device and at > now() - interval '1 hour') >= 5
     or (select count(*) from public_booking_attempts where clinic_id = c.id and phone = p_phone and at > now() - interval '1 hour') >= 5
     -- حد أوسع حسب IP (بيصعّب تغيير مفتاح الجهاز). 30 لأنه شبكة وحدة ممكن يكون وراها ناس كثير (CGNAT)
     or (p_ip is not null and (select count(*) from public_booking_attempts where clinic_id = c.id and ip = p_ip and at > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('ok', false, 'error', 'too many attempts');
  end if;

  begin
    select * into d from doctors where id = p_doctor and clinic_id = c.id and active;
    if not found then reason := 'doctor not found'; raise exception using message = reason; end if;
    if p_start <= now() then reason := 'slot in past'; raise exception using message = reason; end if;
    -- لازم الوقت يكون خانة حقيقية بجدول الدوام
    local_ts := p_start at time zone c.timezone;
    select * into sc from schedules s
     where s.doctor_id = d.id and s.weekday = extract(dow from local_ts)
       and local_ts::time >= s.start_time
       and local_ts::time + make_interval(mins => s.slot_minutes) <= s.end_time
       and extract(epoch from (local_ts::time - s.start_time))::int % (s.slot_minutes * 60) = 0
     limit 1;
    if not found then reason := 'not a valid slot'; raise exception using message = reason; end if;

    select id into pid from patients where clinic_id = c.id and phone = p_phone and full_name = p_full_name;
    if not found then
      insert into patients (clinic_id, phone, full_name) values (c.id, p_phone, p_full_name) returning id into pid;
    end if;
    perform pg_advisory_xact_lock(hashtext(c.id::text || p_phone));   -- يسلسل حجوزات نفس الرقم
    if exists (select 1 from appointments where patient_id = pid and doctor_id = d.id and status in ('booked','arrived') and starts_at > now()) then
      reason := 'already booked with doctor'; raise exception using message = reason; end if;
    if (select count(*) from appointments a join patients p on p.id = a.patient_id
        where p.clinic_id = c.id and p.phone = p_phone and a.status in ('booked','arrived') and a.starts_at > now()) >= 3 then
      reason := 'phone limit reached'; raise exception using message = reason; end if;

    insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
      values (c.id, d.id, pid, p_start, p_start + make_interval(mins => sc.slot_minutes), 'public') returning id into aid;
  exception
    when exclusion_violation then reason := 'slot taken'; aid := null;
    when check_violation then reason := 'invalid name or phone'; aid := null;
    when raise_exception then reason := coalesce(reason, sqlerrm); aid := null;
  end;

  insert into public_booking_attempts (clinic_id, device_key, phone, ok, reason, ip) values (c.id, p_device, p_phone, aid is not null, reason, p_ip);
  if aid is null then return jsonb_build_object('ok', false, 'error', reason); end if;
  return jsonb_build_object('ok', true, 'appointment_id', aid);
end $$;

revoke all on function public_schedule, public_clinic, book_public from public;
grant execute on function public_schedule, public_clinic, book_public to anon, authenticated;
