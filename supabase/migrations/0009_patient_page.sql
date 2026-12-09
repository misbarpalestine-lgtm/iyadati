-- عيادتي — المرحلة 4: صفحة المريض (رابط العيلة)
-- كل الدوال بتاخد التوكن وبتتحقق منه عبر link_ok؛ ولا وحدة بترجّع بيانات خارج العيلة.

-- مواعيد العيلة الجاية + الدور اليوم
create or replace function family_view(p_token text)
returns table (appointment_id uuid, doctor_id uuid, patient_name text, doctor_name text, specialty text, clinic_name text, clinic_slug text,
               starts_at timestamptz, status text, queue_no int, ahead int, doctor_busy boolean, slot_minutes int, is_today boolean)
language sql stable security definer set search_path = public as $$
  select a.id, d.id, p.full_name, d.full_name, d.specialty, c.name, c.slug, a.starts_at, a.status, a.queue_no,
         case when a.status = 'arrived' then
           (select count(*)::int from appointments x
             where x.doctor_id = a.doctor_id and (x.starts_at at time zone c.timezone)::date = (a.starts_at at time zone c.timezone)::date
               and x.status = 'arrived' and x.queue_no < a.queue_no)
         end,
         -- في مريض جوّا هلّق؟ (بيدخل بتقدير الوقت، مش بعدد اللي قدامك)
         exists (select 1 from appointments x where x.doctor_id = a.doctor_id and x.status = 'in_room'),
         (select min(sc.slot_minutes) from schedules sc where sc.doctor_id = a.doctor_id),
         (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date
  from link_ok(p_token) l
  join clinics c on c.id = l.clinic_id
  join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
  join appointments a on a.patient_id = p.id
  join doctors d on d.id = a.doctor_id
  where a.status in ('booked','arrived','in_room')
    and (a.starts_at at time zone c.timezone)::date >= (now() at time zone c.timezone)::date
  order by a.starts_at;
$$;

-- رقم العيلة (للعنوان) — مخفي جزئيًا
create or replace function family_label(p_token text) returns text
language sql stable security definer set search_path = public as $$
  select left(phone, 3) || '•••' || right(phone, 3) from link_ok(p_token) limit 1
$$;

-- المريض بيلغي موعده من الرابط → المحرك بيجهّز عرض للمنتظرين فورًا
create or replace function patient_cancel(p_token text, p_appointment uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; offer uuid;
begin
  select a2.* into a from appointments a2
    join patients p on p.id = a2.patient_id
    join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
   where a2.id = p_appointment
   for update of a2;
  if not found then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  if a.status <> 'booked' then return jsonb_build_object('ok', false, 'error', 'not cancellable'); end if;
  if a.starts_at <= now() then return jsonb_build_object('ok', false, 'error', 'too late'); end if;
  update appointments set status = 'cancelled' where id = a.id;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (a.clinic_id, null, 'patient_cancelled', 'appointments', a.id, jsonb_build_object('via', 'family_link'));
  offer := offer_next(a.id);
  return jsonb_build_object('ok', true, 'offer_drafted', offer is not null);
end $$;

-- تفاصيل عرض الاستعادة لصاحب الرابط بس
create or replace function family_offer(p_token text, p_offer uuid)
returns table (offer_id uuid, status text, expires_at timestamptz, patient_name text, doctor_name text, specialty text, starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id,
         case when o.status = 'pending' and o.expires_at <= now() then 'expired' else o.status end,
         o.expires_at, p.full_name, d.full_name, d.specialty, a.starts_at
  from slot_offers o
  join waiting_list w on w.id = o.waiting_id
  join patients p on p.id = w.patient_id
  join link_ok(p_token) l on l.clinic_id = p.clinic_id and l.phone = p.phone
  join appointments a on a.id = o.cancelled_appointment_id
  join doctors d on d.id = a.doctor_id
  where o.id = p_offer
$$;

revoke all on function family_view, family_label, patient_cancel, family_offer from public;
grant execute on function family_view, family_label, patient_cancel, family_offer to anon, authenticated;
