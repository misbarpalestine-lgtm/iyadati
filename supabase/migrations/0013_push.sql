-- عيادتي — إشعارات الويب (Web Push) للاستقبال والدكتور والمريض (قرار المستخدم 2026-12-09)
-- التصميم:
--   * الأحداث بتنكتب بطابور notification_queue بـ triggers (داخل نفس المعاملة → ما بيضيع حدث).
--   * الإرسال بيعمله الخادم (dispatcher) — مش القاعدة.
--   * اشتراك المريض مربوط برابط العيلة (link_id)، والتوكن نفسه ما بينحفظ على الخادم.

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  clinic_id uuid not null references clinics(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,          -- موظف
  link_id uuid references patient_links(id) on delete cascade,       -- عيلة
  fail_count int not null default 0,                                 -- فشل متتالي؛ بعد 5 بينمسح
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (link_id is null))
);
alter table push_subscriptions enable row level security;
alter table push_subscriptions force row level security;   -- الخادم بس

create table notification_queue (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  audience text not null check (audience in ('front','doctor','family')),
  doctor_id uuid,
  phone text,
  kind text not null,
  title text not null,
  body text not null,
  url text,                    -- للموظفين
  offer_id uuid,               -- للعيلة (الـ service worker بيبني الرابط من التوكن المحفوظ عنده)
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0
);
create index on notification_queue (sent_at, created_at) where sent_at is null;
alter table notification_queue enable row level security;
alter table notification_queue force row level security;

create or replace function hm(t timestamptz, tz text) returns text language sql immutable as
$$ select to_char(t at time zone tz, 'HH24:MI') $$;

-- ===== أحداث المواعيد =====
create or replace function notify_appt() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text; pname text; dname text; r record;
begin
  select timezone into tz from clinics where id = new.clinic_id;
  select full_name into pname from patients where id = new.patient_id;
  select full_name into dname from doctors where id = new.doctor_id;
  -- حجز جديد من الصفحة العامة → الاستقبال
  if tg_op = 'INSERT' and new.source = 'public' then
    insert into notification_queue (clinic_id, audience, kind, title, body, url)
    values (new.clinic_id, 'front', 'public_booking', 'حجز جديد من الصفحة',
            pname || ' · ' || dname || ' · ' || to_char(new.starts_at at time zone tz, 'DD/MM') || ' ' || hm(new.starts_at, tz),
            '/reception?doctor=' || new.doctor_id || '&day=' || to_char(new.starts_at at time zone tz, 'YYYY-MM-DD'));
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
create trigger appt_notify after insert or update of status on appointments for each row execute function notify_appt();

-- ===== أحداث العروض =====
create or replace function notify_offer() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text; pname text; phone text; dname text; st timestamptz; did uuid;
begin
  if new.status = old.status then return new; end if;
  select c.timezone into tz from clinics c where c.id = new.clinic_id;
  select p.full_name, p.phone into pname, phone from waiting_list w join patients p on p.id = w.patient_id where w.id = new.waiting_id;
  select a.starts_at, a.doctor_id, d.full_name into st, did, dname from appointments a join doctors d on d.id = a.doctor_id where a.id = new.cancelled_appointment_id;
  if new.status = 'pending' then   -- الموظف أكّد الإرسال → إشعار للمريض كمان (إضافي للواتس)
    insert into notification_queue (clinic_id, audience, phone, kind, title, body, offer_id)
    values (new.clinic_id, 'family', phone, 'offer', 'صار في موعد أقرب', dname || ' · ' || to_char(st at time zone tz, 'DD/MM') || ' ' || hm(st, tz) || ' — عندك مهلة للرد', new.id);
  elsif new.status in ('accepted','declined','expired') then
    insert into notification_queue (clinic_id, audience, kind, title, body, url)
    values (new.clinic_id, 'front', 'offer_' || new.status,
            case new.status when 'accepted' then 'انقبل عرض' when 'declined' then 'انرفض عرض' else 'خلصت مهلة عرض' end,
            pname || ' · ' || dname || ' · ' || hm(st, tz) || case when new.status <> 'accepted' then ' — شوف التالي' else '' end,
            '/reception?doctor=' || did || '&day=' || to_char(st at time zone tz, 'YYYY-MM-DD'));
  end if;
  return new;
end $$;
create trigger offer_notify after update of status on slot_offers for each row execute function notify_offer();

-- ===== إلغاء/تأجيل من المريض → الاستقبال =====
create or replace function notify_patient_action() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text; pname text; dname text; st timestamptz; did uuid;
begin
  if new.action not in ('patient_cancelled','patient_rescheduled') then return new; end if;
  select c.timezone into tz from clinics c where c.id = new.clinic_id;
  select p.full_name, d.full_name, a.starts_at, a.doctor_id into pname, dname, st, did
    from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id where a.id = new.entity_id;
  insert into notification_queue (clinic_id, audience, kind, title, body, url)
  values (new.clinic_id, 'front', new.action,
          case new.action when 'patient_cancelled' then 'مريض لغى موعده' else 'مريض أجّل موعده' end,
          pname || ' · ' || dname || ' · ' || to_char(st at time zone tz, 'DD/MM') || ' ' || hm(st, tz),
          '/reception?doctor=' || did || '&day=' || to_char(st at time zone tz, 'YYYY-MM-DD'));
  return new;
end $$;
create trigger audit_notify after insert on audit_logs for each row execute function notify_patient_action();

-- ===== اشتراك عيلة: بالتوكن (الخادم بيستدعيها؛ التوكن ما بينحفظ) =====
create or replace function family_subscribe(p_token text, p_endpoint text, p_p256dh text, p_auth text) returns boolean
language plpgsql security definer set search_path = public as $$
declare l patient_links;
begin
  select * into l from patient_links where token_hash = digest(p_token, 'sha256') and revoked_at is null and expires_at > now();
  if not found then return false; end if;
  insert into push_subscriptions (endpoint, p256dh, auth, clinic_id, link_id)
  values (p_endpoint, p_p256dh, p_auth, l.clinic_id, l.id)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, clinic_id = excluded.clinic_id,
       link_id = excluded.link_id, user_id = null, created_at = now();
  return true;
end $$;
revoke all on function family_subscribe from public;
grant execute on function family_subscribe to anon;
