-- 0025: إشعار الدكتور كمان (إضافة لإشعار الاستقبال الموجود أصلاً) لما يصير حجز من الصفحة العامة.
-- إضافي بالكامل: نفس دالة notify_appt() بالضبط، بس زدنا إدراج واحد جديد audience='doctor'
-- بفرع "حجز جديد من الصفحة العامة" (كل الفروع التانية — وصل مريض / تحرّك الدور — ما انلمست).

create or replace function notify_appt() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text; pname text; dname text; r record;
begin
  select timezone into tz from clinics where id = new.clinic_id;
  select full_name into pname from patients where id = new.patient_id;
  select full_name into dname from doctors where id = new.doctor_id;
  -- حجز جديد من الصفحة العامة → الاستقبال (موجودة أصلاً) + الدكتور (جديد)
  if tg_op = 'INSERT' and new.source = 'public' then
    insert into notification_queue (clinic_id, audience, kind, title, body, url)
    values (new.clinic_id, 'front', 'public_booking', 'حجز جديد من الصفحة',
            pname || ' · ' || dname || ' · ' || to_char(new.starts_at at time zone tz, 'DD/MM') || ' ' || hm(new.starts_at, tz),
            '/reception?doctor=' || new.doctor_id || '&day=' || to_char(new.starts_at at time zone tz, 'YYYY-MM-DD'));
    insert into notification_queue (clinic_id, audience, doctor_id, kind, title, body, url)
    values (new.clinic_id, 'doctor', new.doctor_id, 'public_booking', 'حجز جديد',
            pname || ' · ' || to_char(new.starts_at at time zone tz, 'DD/MM') || ' ' || hm(new.starts_at, tz), '/doctor/month');
  end if;
  -- مريض وصل → الدكتور
  if tg_op = 'UPDATE' and old.status = 'booked' and new.status = 'arrived' then
    insert into notification_queue (clinic_id, audience, doctor_id, kind, title, body, url)
    values (new.clinic_id, 'doctor', new.doctor_id, 'arrived', 'وصل مريض', pname || coalesce(' · دور ' || new.queue_no, ''), '/doctor');
  end if;
  -- الدور تحرّك (حدا دخل) → المرضى الواصلين اللي صار قدامهم 0 أو 2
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
  return new;
end $$;
