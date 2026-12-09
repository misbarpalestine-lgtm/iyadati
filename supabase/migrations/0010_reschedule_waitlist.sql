-- عيادتي — المرحلة 4 (تكملة، قرار المستخدم 2026-12-09):
-- 1) «تأجيل»: المريض بيختار وقت جديد عند نفس الدكتور؛ الجديد بينحجز أول، وبعدين القديم بينلغى وبينعرض على المنتظرين.
-- 2) «بدي موعد أقرب»: المريض بينضاف لقائمة الانتظار لكل يوم من اليوم لحد يوم موعده؛
--    إذا قبل عرض أقرب، موعده الأصلي بينلغى لحاله وبينعرض على غيره.

alter table waiting_list add column replaces_appointment uuid references appointments(id) on delete cascade;
create index on waiting_list (replaces_appointment) where replaces_appointment is not null;

-- إذا الموعد الأصلي ما عاد «محجوز» (انلغى، وصل، …) → طلبات «أقرب» المرتبطة فيه بتطلع من القائمة
create or replace function leave_waiting_on_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'booked' and new.status <> 'booked' then
    update waiting_list set status = 'left' where replaces_appointment = new.id and status = 'waiting';
  end if;
  return new;
end $$;
create trigger appt_leave_waiting after update of status on appointments for each row execute function leave_waiting_on_change();

-- المحرك: ما بيعرض على حدا موعد مش أقرب من موعده الأصلي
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

-- القبول: إذا الطلب «أقرب» → الموعد الأصلي بينلغى وبينعرض على غيره
create or replace function accept_offer(p_offer uuid, p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o slot_offers; a appointments; w waiting_list; orig appointments; new_id uuid;
begin
  select * into o from slot_offers where id = p_offer for update;
  if not found then raise exception 'offer not found'; end if;
  if o.status <> 'pending' then raise exception 'offer is %', o.status; end if;
  if o.expires_at <= now() then raise exception 'offer expired'; end if;
  select * into a from appointments where id = o.cancelled_appointment_id for update;
  select * into w from waiting_list where id = o.waiting_id;
  if not exists (select 1 from link_ok(p_token) l join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone where p.id = w.patient_id)
     and not is_front(a.clinic_id) then raise exception 'not allowed'; end if;
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
    values (a.clinic_id, a.doctor_id, w.patient_id, a.starts_at, a.ends_at, 'recovery') returning id into new_id;
  update slot_offers set status = 'accepted', result_appointment_id = new_id where id = p_offer;
  update waiting_list set status = 'booked' where id = w.id;
  if w.replaces_appointment is not null then
    select * into orig from appointments where id = w.replaces_appointment for update;
    if orig.status = 'booked' then
      update appointments set status = 'cancelled' where id = orig.id;   -- الـ trigger بيطلّع باقي طلباته من القائمة
      insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
        values (orig.clinic_id, auth.uid(), 'moved_earlier', 'appointments', orig.id, jsonb_build_object('new_appointment', new_id));
      perform offer_next(orig.id);
    end if;
  end if;
  return new_id;
end $$;

-- التأجيل: نفس الدكتور، خانة حقيقية بالدوام، بالمستقبل، لحد 14 يوم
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

-- «بدي موعد أقرب»: سطر بقائمة الانتظار لكل يوم من اليوم لحد يوم الموعد (حد أقصى 14)
create or replace function patient_want_earlier(p_token text, p_appointment uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; tz text; d date; last_d date; n int := 0;
begin
  select a2.* into a from appointments a2
    join patients p on p.id = a2.patient_id
    join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
   where a2.id = p_appointment for update of a2;
  if not found then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  if not p_on then
    update waiting_list set status = 'left' where replaces_appointment = a.id and status = 'waiting';
    return jsonb_build_object('ok', true, 'on', false);
  end if;
  if a.status <> 'booked' or a.starts_at <= now() then return jsonb_build_object('ok', false, 'error', 'not cancellable'); end if;
  select timezone into tz from clinics where id = a.clinic_id;
  d := (now() at time zone tz)::date;
  last_d := least((a.starts_at at time zone tz)::date, d + 14);
  while d <= last_d loop
    if not exists (select 1 from waiting_list where replaces_appointment = a.id and wanted_date = d and status in ('waiting','offered')) then
      insert into waiting_list (clinic_id, doctor_id, patient_id, wanted_date, replaces_appointment) values (a.clinic_id, a.doctor_id, a.patient_id, d, a.id);
      n := n + 1;
    end if;
    d := d + 1;
  end loop;
  return jsonb_build_object('ok', true, 'on', true, 'days', n);
end $$;

-- حالة «أقرب» لكل موعد بصفحة العيلة
create or replace function family_waiting(p_token text) returns table (appointment_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct w.replaces_appointment from waiting_list w
    join patients p on p.id = w.patient_id
    join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
   where w.replaces_appointment is not null and w.status in ('waiting','offered')
$$;

revoke all on function patient_reschedule, patient_want_earlier, family_waiting from public;
grant execute on function patient_reschedule, patient_want_earlier, family_waiting to anon, authenticated;
