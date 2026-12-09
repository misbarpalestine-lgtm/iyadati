-- عيادتي — المرحلة 1: قاعدة البيانات
-- العزل: كل جدول فيه clinic_id + RLS + مفاتيح أجنبية مركّبة (clinic_id, id)
-- عشان ما يقدر سجل بعيادة يأشّر على دكتور/مريض بعيادة ثانية.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

-- ========== الجداول ==========
create table clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,               -- للصفحة العامة
  offer_minutes int not null default 10,   -- مهلة عرض الموعد
  timezone text not null default 'Asia/Hebron',
  created_at timestamptz not null default now()
);

-- (إضافة ضرورية) ربط مستخدمي Supabase بالعيادة — أساس الـ RLS
create table clinic_members (
  clinic_id uuid not null references clinics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','reception','doctor')),
  primary key (clinic_id, user_id)
);

create table doctors (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  full_name text not null,
  specialty text,
  user_id uuid references auth.users(id),
  active boolean not null default true,
  unique (clinic_id, id)
);

create table schedules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  doctor_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),  -- 0 = الأحد
  start_time time not null,
  end_time time not null check (end_time > start_time),
  slot_minutes int not null default 15 check (slot_minutes between 5 and 120),
  foreign key (clinic_id, doctor_id) references doctors(clinic_id, id) on delete cascade
);

create table patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null check (phone ~ '^\+?[0-9]{9,15}$'),   -- رقم الواتس = هوية العيلة
  full_name text not null check (array_length(regexp_split_to_array(btrim(full_name), '\s+'), 1) >= 4),
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  unique (clinic_id, phone, full_name)
);
create index on patients (clinic_id, phone);

-- (إضافة ضرورية) الرابط المميّز: واحد لكل رقم بكل عيادة. نخزّن الهاش فقط.
create table patient_links (
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (clinic_id, phone)
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  doctor_id uuid not null,
  patient_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'booked'
    check (status in ('booked','arrived','done','cancelled','no_show')),
  queue_no int,
  source text not null default 'reception' check (source in ('reception','recovery','public')),
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, doctor_id) references doctors(clinic_id, id),
  foreign key (clinic_id, patient_id) references patients(clinic_id, id),
  -- ما في حجزين متداخلين لنفس الدكتور (الملغي ما بيحسب)
  exclude using gist (doctor_id with =, tstzrange(starts_at, ends_at) with &&)
    where (status <> 'cancelled')
);
create index on appointments (clinic_id, doctor_id, starts_at);

create table waiting_list (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  doctor_id uuid not null,
  patient_id uuid not null,
  wanted_date date not null,
  status text not null default 'waiting' check (status in ('waiting','offered','booked','left')),
  created_at timestamptz not null default now(),   -- الترتيب = وقت التسجيل
  unique (clinic_id, id),
  foreign key (clinic_id, doctor_id) references doctors(clinic_id, id),
  foreign key (clinic_id, patient_id) references patients(clinic_id, id)
);
create index on waiting_list (clinic_id, doctor_id, wanted_date, status, created_at);

create table slot_offers (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  cancelled_appointment_id uuid not null,
  waiting_id uuid not null,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','lost')),
  result_appointment_id uuid,
  foreign key (clinic_id, cancelled_appointment_id) references appointments(clinic_id, id),
  foreign key (clinic_id, waiting_id) references waiting_list(clinic_id, id)
);
-- عرض واحد معلّق بس لكل موعد ملغي بنفس اللحظة
create unique index one_pending_offer on slot_offers (cancelled_appointment_id) where status = 'pending';

create table audit_logs (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  actor uuid,                 -- auth.uid() أو null للمريض/النظام
  action text not null,
  entity text not null,
  entity_id uuid,
  data jsonb,
  at timestamptz not null default now()
);

-- ========== RLS ==========
create or replace function is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from clinic_members where clinic_id = c and user_id = auth.uid()) $$;

do $$ declare t text; begin
  foreach t in array array['clinics','clinic_members','doctors','schedules','patients','patient_links',
                           'appointments','waiting_list','slot_offers','audit_logs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

create policy clinics_member on clinics for select to authenticated using (is_member(id));
create policy members_read on clinic_members for select to authenticated using (is_member(clinic_id));

do $$ declare t text; begin
  foreach t in array array['doctors','schedules','patients','appointments','waiting_list','slot_offers'] loop
    execute format('create policy %I on %I for all to authenticated using (is_member(clinic_id)) with check (is_member(clinic_id))', t||'_iso', t);
  end loop;
end $$;
create policy audit_read on audit_logs for select to authenticated using (is_member(clinic_id));
create policy audit_insert on audit_logs for insert to authenticated with check (is_member(clinic_id));
-- patient_links: ولا سياسة = ما حدا يقراه مباشرة، بس عبر الدوال

grant select, insert, update, delete on doctors, schedules, patients, appointments, waiting_list, slot_offers to authenticated;
grant select on clinics, clinic_members to authenticated;
grant select, insert on audit_logs to authenticated;
-- anon: ولا صلاحية على الجداول. الوصول العام عبر دوال security definer فقط.

-- ========== الصفحة العامة ==========
create or replace function public_day(p_slug text, p_day date default current_date)
returns table (doctor_name text, specialty text, slot_start timestamptz, is_free boolean)
language sql stable security definer set search_path = public as $$
  select d.full_name, d.specialty, s.t, not exists (
           select 1 from appointments a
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
  order by 1, 3;
$$;

-- ========== رابط المريض ==========
create or replace function issue_patient_link(p_clinic uuid, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_member(p_clinic) then raise exception 'not allowed'; end if;
  insert into patient_links (clinic_id, phone, token_hash) values (p_clinic, p_phone, digest(tok, 'sha256'))
  on conflict (clinic_id, phone) do update set token_hash = excluded.token_hash, created_at = now(), revoked_at = null;
  insert into audit_logs (clinic_id, actor, action, entity, data) values (p_clinic, auth.uid(), 'link_issued', 'patient_links', jsonb_build_object('phone', p_phone));
  return tok;   -- يرجع مرة وحدة بس، ما بينخزن
end $$;

create or replace function my_family_appointments(p_token text)
returns table (patient_name text, doctor_name text, starts_at timestamptz, status text, queue_no int)
language sql stable security definer set search_path = public as $$
  select p.full_name, d.full_name, a.starts_at, a.status, a.queue_no
  from patient_links l
  join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
  join appointments a on a.patient_id = p.id and a.starts_at >= now() - interval '1 day'
  join doctors d on d.id = a.doctor_id
  where l.token_hash = digest(p_token, 'sha256') and l.revoked_at is null
  order by a.starts_at;
$$;

-- ========== محرك الاستعادة ==========
-- عرض الموعد الملغي على أول منتظر (بالترتيب)
create or replace function offer_next(p_cancelled uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; w waiting_list; o uuid; mins int;
begin
  select * into a from appointments where id = p_cancelled for update;
  if a.status <> 'cancelled' then raise exception 'appointment not cancelled'; end if;
  if auth.uid() is not null and not is_member(a.clinic_id) then raise exception 'not allowed'; end if;
  update slot_offers set status = 'expired' where cancelled_appointment_id = p_cancelled and status = 'pending' and expires_at <= now();
  update waiting_list set status = 'waiting' where id in (select waiting_id from slot_offers where cancelled_appointment_id = p_cancelled and status = 'expired') and status = 'offered';
  select * into w from waiting_list
   where clinic_id = a.clinic_id and doctor_id = a.doctor_id and wanted_date = (a.starts_at at time zone 'Asia/Hebron')::date
     and status = 'waiting'
     and id not in (select waiting_id from slot_offers where cancelled_appointment_id = p_cancelled)
   order by created_at limit 1 for update skip locked;
  if not found then return null; end if;
  select offer_minutes into mins from clinics where id = a.clinic_id;
  insert into slot_offers (clinic_id, cancelled_appointment_id, waiting_id, expires_at)
    values (a.clinic_id, p_cancelled, w.id, now() + make_interval(mins => mins)) returning id into o;
  update waiting_list set status = 'offered' where id = w.id;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id) values (a.clinic_id, auth.uid(), 'offer_sent', 'slot_offers', o);
  return o;
end $$;

-- قبول العرض: القفل على صف الموعد الملغي → أول موافقة بتثبّت
create or replace function accept_offer(p_offer uuid, p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o slot_offers; a appointments; w waiting_list; new_id uuid;
begin
  select * into o from slot_offers where id = p_offer;
  if not found then raise exception 'offer not found'; end if;
  select * into a from appointments where id = o.cancelled_appointment_id for update;  -- القفل
  select * into o from slot_offers where id = p_offer;                                 -- إعادة قراءة بعد القفل
  if o.status <> 'pending' then raise exception 'offer is %', o.status; end if;
  if o.expires_at <= now() then
    update slot_offers set status = 'expired' where id = p_offer;
    raise exception 'offer expired';
  end if;
  select * into w from waiting_list where id = o.waiting_id;
  -- لازم صاحب الرابط هو نفس عيلة المريض المعروض عليه
  if not exists (select 1 from patient_links l join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
                 where p.id = w.patient_id and l.revoked_at is null and l.token_hash = digest(p_token, 'sha256'))
     and not is_member(a.clinic_id) then raise exception 'not allowed'; end if;
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
    values (a.clinic_id, a.doctor_id, w.patient_id, a.starts_at, a.ends_at, 'recovery') returning id into new_id;
  update slot_offers set status = 'accepted', result_appointment_id = new_id where id = p_offer;
  update slot_offers set status = 'lost' where cancelled_appointment_id = a.id and status = 'pending' and id <> p_offer;
  update waiting_list set status = 'booked' where id = w.id;
  insert into audit_logs (clinic_id, action, entity, entity_id) values (a.clinic_id, 'offer_accepted', 'appointments', new_id);
  return new_id;
end $$;

revoke all on function public_day, issue_patient_link, my_family_appointments, offer_next, accept_offer from public;
grant execute on function public_day to anon, authenticated;
grant execute on function my_family_appointments to anon, authenticated;
grant execute on function issue_patient_link, offer_next to authenticated;
grant execute on function accept_offer to anon, authenticated;
