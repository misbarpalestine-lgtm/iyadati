-- 0029: (أ) ملاحظة الدكتور الطبية البسيطة على كل زيارة (سجل مريض موحّد)
--       (ب) تقييم بسيط من المريض بعد ما تخلص الزيارة (status = done)
--       (ج) سجل الزيارات السابقة للمريض على رابطه (واجهة المريض)
-- إضافي بالكامل: أعمدة جديدة + دوال جديدة، ما في تعديل على أي عمود أو دالة موجودة
-- غير notify_appt (بنفس نمط 0025: نفس الجسم + فرع جديد واحد بالآخر).

alter table appointments add column doctor_note text;
alter table appointments add column rating smallint;
alter table appointments add column rating_comment text;
alter table appointments add column rated_at timestamptz;
alter table appointments add column rate_request_at timestamptz;
alter table appointments add constraint appointments_rating_chk check (rating is null or (rating between 1 and 5));

-- الدكتور بيحفظ ملاحظة بسيطة عزيارة (بديل الاعتماد على عمود reception admin_note للطبي)
create or replace function doctor_set_note(p_appt uuid, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
declare d_id uuid; c_id uuid;
begin
  select doctor_id, clinic_id into d_id, c_id from appointments where id = p_appt;
  if d_id is null then raise exception 'not found'; end if;
  if d_id <> my_doctor(c_id) then raise exception 'not allowed'; end if;
  update appointments set doctor_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_appt;
  return true;
end $$;
revoke all on function doctor_set_note(uuid, text) from public;
grant execute on function doctor_set_note(uuid, text) to authenticated;

-- المريض بيقيّم زيارة خلصت (مرة وحدة لكل زيارة)
create or replace function rate_appointment(p_token text, p_appt uuid, p_rating int, p_comment text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare l record; a record;
begin
  select * into l from link_ok(p_token) limit 1;
  if not found then raise exception 'not allowed'; end if;
  select a2.* into a from appointments a2 where a2.id = p_appt;
  if not found or a.clinic_id <> l.clinic_id then raise exception 'not found'; end if;
  if not exists (select 1 from patients px where px.id = a.patient_id and px.phone = l.phone) then raise exception 'not allowed'; end if;
  if a.status <> 'done' then raise exception 'not done'; end if;
  if a.rating is not null then raise exception 'already rated'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad rating'; end if;
  update appointments set rating = p_rating, rating_comment = nullif(btrim(coalesce(p_comment, '')), ''), rated_at = now() where id = p_appt;
  return true;
end $$;
revoke all on function rate_appointment(text, uuid, int, text) from public;
grant execute on function rate_appointment(text, uuid, int, text) to anon, authenticated;

-- آخر الزيارات اللي خلصت لعيلة الرقم (لعرضها على رابط المريض) — بحد أقصى ١٠، وبس اللي محتاجة تقييم أو انقيّمت أخيرًا
create or replace function family_recent_visits(p_token text)
returns table (appointment_id uuid, patient_name text, doctor_name text, specialty text, starts_at timestamptz, rating smallint, rating_comment text)
language sql stable security definer set search_path = public as $$
  select a.id, p.full_name, d.full_name, d.specialty, a.starts_at, a.rating, a.rating_comment
  from link_ok(p_token) l
  join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
  join appointments a on a.patient_id = p.id
  join doctors d on d.id = a.doctor_id
  where a.status = 'done' and a.starts_at > now() - interval '30 days'
  order by a.starts_at desc
  limit 10
$$;
revoke all on function family_recent_visits(text) from public;
grant execute on function family_recent_visits(text) to anon, authenticated;

-- تذكير بالتقييم لما تخلص الزيارة (فرع جديد بنفس notify_appt، باقي الدالة متل 0025 تمامًا)
create or replace function notify_appt() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text; pname text; dname text; pphone text; r record;
begin
  select timezone into tz from clinics where id = new.clinic_id;
  select full_name, phone into pname, pphone from patients where id = new.patient_id;
  select full_name into dname from doctors where id = new.doctor_id;
  if tg_op = 'INSERT' and new.source = 'public' then
    insert into notification_queue (clinic_id, audience, kind, title, body, url)
    values (new.clinic_id, 'front', 'public_booking', 'حجز جديد من الصفحة',
            pname || ' · ' || dname || ' · ' || to_char(new.starts_at at time zone tz, 'DD/MM') || ' ' || hm(new.starts_at, tz),
            '/reception?doctor=' || new.doctor_id || '&day=' || to_char(new.starts_at at time zone tz, 'YYYY-MM-DD'));
    insert into notification_queue (clinic_id, audience, doctor_id, kind, title, body, url)
    values (new.clinic_id, 'doctor', new.doctor_id, 'public_booking', 'حجز جديد',
            pname || ' · ' || to_char(new.starts_at at time zone tz, 'DD/MM') || ' ' || hm(new.starts_at, tz), '/doctor/month');
  end if;
  if tg_op = 'UPDATE' and old.status = 'booked' and new.status = 'arrived' then
    insert into notification_queue (clinic_id, audience, doctor_id, kind, title, body, url)
    values (new.clinic_id, 'doctor', new.doctor_id, 'arrived', 'وصل مريض', pname || coalesce(' · دور ' || new.queue_no, ''), '/doctor');
  end if;
  if tg_op = 'UPDATE' and new.status = 'in_room' and old.status <> 'in_room' then
    for r in
      select a.id, a.queue_no, p.phone, p.full_name,
             (select count(*) from appointments x where x.doctor_id = a.doctor_id and x.status = 'arrived' and x.queue_no < a.queue_no
                and (x.starts_at at time zone tz)::date = (a.starts_at at time zone tz)::date) ahead
        from appointments a join patients p on p.id = a.patient_id
       where a.doctor_id = new.doctor_id and a.status = 'arrived'
         and (a.starts_at at time zone tz)::date = (new.starts_at at time zone tz)::date
    loop
      if r.ahead = 0 then
        insert into notification_queue (clinic_id, audience, phone, kind, title, body)
        values (new.clinic_id, 'family', r.phone, 'next', 'إنت الجاي', r.full_name || ' · ' || dname || ' — قرّب من غرفة الدكتور');
      elsif r.ahead = 2 then
        insert into notification_queue (clinic_id, audience, phone, kind, title, body)
        values (new.clinic_id, 'family', r.phone, 'near', 'قرب دورك', r.full_name || ' · قدامك اثنين عند ' || dname);
      end if;
    end loop;
  end if;
  -- جديد: الزيارة خلصت → تذكير بسيط بالتقييم (مرة وحدة لكل زيارة)
  if tg_op = 'UPDATE' and new.status = 'done' and old.status <> 'done' and new.rate_request_at is null then
    insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    values (new.clinic_id, 'family', pphone, 'rate_request', 'كيف كانت زيارتك؟',
            'قيّم زيارتك عند ' || dname || ' من رابطك بتطبيق عيادتي، بتساعدنا نتحسّن.');
    update appointments set rate_request_at = now() where id = new.id; -- تحديث منفصل: الدالة AFTER ما بيأثر تعديل NEW مباشرة
  end if;
  return new;
end $$;
