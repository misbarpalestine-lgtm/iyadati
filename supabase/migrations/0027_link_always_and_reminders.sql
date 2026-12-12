-- 0027: (أ) book_public يعمل رابط مريض كل حجز (بدون شرط "إذا ما كان عندو واحد")
--          — هيك أي رابط ثبّته المريض عالشاشة الرئيسية بيضل شغال (ما في إلغاء)،
--          وبنفس الوقت صفحة التأكيد دايماً بتعرض رابط. (ما في تشفير جديد ولا عمود جديد لهاي.)
--       (ب) تذكير تلقائي: مرة "قبل يوم"، وكل ساعتين بيوم الموعد لين يجي وقته.

create or replace function book_public(p_slug text, p_doctor uuid, p_start timestamptz,
                                       p_full_name text, p_phone text, p_device text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c clinics; d doctors; sc schedules; pid uuid; aid uuid; local_ts timestamp; reason text; link_tok text;
begin
  select * into c from clinics where slug = p_slug;
  if not found then return jsonb_build_object('ok', false, 'error', 'clinic not found'); end if;
  p_phone := regexp_replace(coalesce(p_phone,''), '[\s-]', '', 'g');
  p_full_name := regexp_replace(btrim(coalesce(p_full_name,'')), '\s+', ' ', 'g');
  if coalesce(length(p_device),0) < 8 then return jsonb_build_object('ok', false, 'error', 'bad device'); end if;

  if (select count(*) from public_booking_attempts where clinic_id = c.id and device_key = p_device and at > now() - interval '1 hour') >= 5
     or (select count(*) from public_booking_attempts where clinic_id = c.id and phone = p_phone and at > now() - interval '1 hour') >= 5
     or (p_ip is not null and (select count(*) from public_booking_attempts where clinic_id = c.id and ip = p_ip and at > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('ok', false, 'error', 'too many attempts');
  end if;

  begin
    select * into d from doctors where id = p_doctor and clinic_id = c.id and active;
    if not found then reason := 'doctor not found'; raise exception using message = reason; end if;
    if p_start <= now() then reason := 'slot in past'; raise exception using message = reason; end if;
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
    perform pg_advisory_xact_lock(hashtext(c.id::text || p_phone));
    if exists (select 1 from appointments where patient_id = pid and doctor_id = d.id and status in ('booked','arrived') and starts_at > now()) then
      reason := 'already booked with doctor'; raise exception using message = reason; end if;
    if (select count(*) from appointments a join patients p on p.id = a.patient_id
        where p.clinic_id = c.id and p.phone = p_phone and a.status in ('booked','arrived') and a.starts_at > now()) >= 3 then
      reason := 'phone limit reached'; raise exception using message = reason; end if;

    insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
      values (c.id, d.id, pid, p_start, p_start + make_interval(mins => sc.slot_minutes), 'public') returning id into aid;

    -- رابط المريض الخاص: دايماً بينعمل رابط جديد (مش بس أول مرة)، وما في إلغاء لأي رابط قديم
    link_tok := encode(gen_random_bytes(24), 'hex');
    insert into patient_links (clinic_id, phone, token_hash) values (c.id, p_phone, digest(link_tok, 'sha256'));
  exception
    when exclusion_violation then reason := 'slot taken'; aid := null;
    when check_violation then reason := 'invalid name or phone'; aid := null;
    when raise_exception then reason := coalesce(reason, sqlerrm); aid := null;
  end;

  insert into public_booking_attempts (clinic_id, device_key, phone, ok, reason, ip) values (c.id, p_device, p_phone, aid is not null, reason, p_ip);
  if aid is null then return jsonb_build_object('ok', false, 'error', reason); end if;
  return jsonb_build_object('ok', true, 'appointment_id', aid, 'link_token', link_tok);
end $$;

revoke all on function book_public from public;
grant execute on function book_public to anon, authenticated;

-- ===== تذكير المواعيد =====
alter table appointments add column reminder_day_before_at timestamptz;
alter table appointments add column last_reminder_at timestamptz;

create or replace function sweep_appointment_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  -- تذكير وحيد "قبل يوم" لمواعيد بكرا
  for r in
    select a.id, a.clinic_id, a.starts_at, p.phone, d.full_name dname, c.timezone tz
      from appointments a
      join patients p on p.id = a.patient_id
      join doctors d on d.id = a.doctor_id
      join clinics c on c.id = a.clinic_id
     where a.status = 'booked' and a.reminder_day_before_at is null
       and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date + 1
  loop
    insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    values (r.clinic_id, 'family', r.phone, 'reminder_day_before', 'تذكير بموعدك بكرا',
            r.dname || ' · الساعة ' || to_char(r.starts_at at time zone r.tz, 'HH24:MI'));
    update appointments set reminder_day_before_at = now() where id = r.id;
    n := n + 1;
  end loop;

  -- تذكير كل ساعتين بيوم الموعد نفسه، لين يجي وقته
  for r in
    select a.id, a.clinic_id, a.starts_at, p.phone, d.full_name dname, c.timezone tz
      from appointments a
      join patients p on p.id = a.patient_id
      join doctors d on d.id = a.doctor_id
      join clinics c on c.id = a.clinic_id
     where a.status = 'booked'
       and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date
       and a.starts_at > now()
       and (a.last_reminder_at is null or a.last_reminder_at < now() - interval '2 hours')
  loop
    insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    values (r.clinic_id, 'family', r.phone, 'reminder_today', 'موعدك اليوم',
            r.dname || ' · الساعة ' || to_char(r.starts_at at time zone r.tz, 'HH24:MI'));
    update appointments set last_reminder_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function sweep_appointment_reminders from public;
grant execute on function sweep_appointment_reminders to authenticated, service_role;
