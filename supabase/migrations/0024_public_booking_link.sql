-- 0024: book_public بيصدر كمان رابط المريض الخاص (/p/[token]) وقت الحجز العام نفسه،
-- عشان يظهر مباشرة بصفحة "تم الحجز" بدون ما يحتاج الاستقبال يتدخل.
-- إضافي على نفس منطق book_public (0008) بدون أي تغيير بقواعد الحجز/الحدود/القفل —
-- بس إضافة: توليد توكن وإدراجه بـ patient_links (بدون ما يبطّل أي رابط سابق للعيلة،
-- نفس سلوك issue_patient_link(..., rotate=false)).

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

    -- رابط المريض الخاص: إضافي بدون إبطال أي رابط سابق لنفس الرقم (rotate=false)
    if not exists (select 1 from patient_links where clinic_id = c.id and phone = p_phone and revoked_at is null) then
      link_tok := encode(gen_random_bytes(24), 'hex');
      insert into patient_links (clinic_id, phone, token_hash) values (c.id, p_phone, digest(link_tok, 'sha256'));
    end if;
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
