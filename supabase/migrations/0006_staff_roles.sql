-- عيادتي — حسابات الموظفين، صلاحيات الدكتور، حالة «جوّا»، حالة الدكتور (متأخر/استراحة)

-- ===== حالة «جوّا عند الدكتور» =====
alter table appointments drop constraint appointments_status_check;
alter table appointments add constraint appointments_status_check
  check (status in ('booked','arrived','in_room','done','cancelled','no_show'));
alter table appointments add column called_at timestamptz;   -- وقت دخوله عند الدكتور
-- دكتور واحد = مريض واحد جوّا بنفس اللحظة
create unique index one_in_room on appointments (doctor_id) where status = 'in_room';

-- ===== حالة الدكتور =====
alter table doctors add column state text not null default 'available' check (state in ('available','late','break')),
                    add column state_until timestamptz;

-- ===== ربط عضوية الدكتور بسجل الدكتور =====
alter table clinic_members add column doctor_id uuid;
alter table clinic_members add constraint member_doctor_fk foreign key (clinic_id, doctor_id) references doctors(clinic_id, id) on delete cascade;
alter table clinic_members add constraint doctor_role_needs_doctor check ((role = 'doctor') = (doctor_id is not null));
create unique index one_account_per_doctor on clinic_members (doctor_id) where doctor_id is not null;

-- ===== حسابات الدخول (اسم + كلمة سر) =====
-- الهاش (scrypt) بينحسب بالخادم. الجدول مش مكشوف لأي دور: ما في سياسات ولا صلاحيات.
create table staff_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  password_hash text not null,
  active boolean not null default true,
  failed_count int not null default 0,
  locked_until timestamptz,
  session_version int not null default 1,
  created_at timestamptz not null default now()
);
alter table staff_accounts enable row level security;
alter table staff_accounts force row level security;

-- ===== مساعدات الدور =====
create or replace function my_role(c uuid) returns text language sql stable security definer set search_path = public as
$$ select role from clinic_members where clinic_id = c and user_id = auth.uid() $$;
create or replace function my_doctor(c uuid) returns uuid language sql stable security definer set search_path = public as
$$ select doctor_id from clinic_members where clinic_id = c and user_id = auth.uid() $$;
create or replace function is_manager(c uuid) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role(c) in ('owner','admin'), false) $$;
create or replace function is_front(c uuid) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role(c) in ('owner','admin','reception'), false) $$;

-- ===== سياسات جديدة: الدكتور بيشوف تبعه بس =====
drop policy appointments_iso on appointments;
create policy appt_front on appointments for all to authenticated using (is_front(clinic_id)) with check (is_front(clinic_id));
create policy appt_doctor_read on appointments for select to authenticated using (doctor_id = my_doctor(clinic_id));

drop policy patients_iso on patients;
create policy patients_front on patients for all to authenticated using (is_front(clinic_id)) with check (is_front(clinic_id));
create policy patients_doctor_read on patients for select to authenticated using (
  exists (select 1 from appointments a where a.patient_id = patients.id and a.doctor_id = my_doctor(patients.clinic_id)));

drop policy waiting_list_iso on waiting_list;
create policy waiting_front on waiting_list for all to authenticated using (is_front(clinic_id)) with check (is_front(clinic_id));

drop policy slot_offers_iso on slot_offers;
create policy offers_front on slot_offers for all to authenticated using (is_front(clinic_id)) with check (is_front(clinic_id));

drop policy doctors_iso on doctors;
create policy doctors_read on doctors for select to authenticated using (is_member(clinic_id));
create policy doctors_manage on doctors for all to authenticated using (is_manager(clinic_id)) with check (is_manager(clinic_id));

drop policy schedules_iso on schedules;
create policy schedules_read on schedules for select to authenticated using (is_member(clinic_id));
create policy schedules_manage on schedules for all to authenticated using (is_manager(clinic_id)) with check (is_manager(clinic_id));

-- ===== دوال الدكتور =====
-- «خلّصت — نادي اللي بعده»: اللي جوّا → خلص، وأول واصل بالدور → جوّا. ذرّي.
create or replace function doctor_call_next() returns table (called_id uuid, finished_id uuid)
language plpgsql security definer set search_path = public as $$
declare m clinic_members; tz text; cur uuid; nxt uuid;
begin
  select * into m from clinic_members where user_id = auth.uid() and role = 'doctor' limit 1;
  if not found then raise exception 'not a doctor'; end if;
  select timezone into tz from clinics where id = m.clinic_id;
  perform pg_advisory_xact_lock(hashtext('call:' || m.doctor_id::text));
  update appointments set status = 'done' where doctor_id = m.doctor_id and status = 'in_room' returning id into cur;
  select id into nxt from appointments
   where doctor_id = m.doctor_id and status = 'arrived'
     and (starts_at at time zone tz)::date = (now() at time zone tz)::date
   order by queue_no nulls last, starts_at limit 1 for update;
  if nxt is not null then
    update appointments set status = 'in_room', called_at = now() where id = nxt;
  end if;
  update doctors set state = 'available', state_until = null where id = m.doctor_id and state <> 'available';
  return query select nxt, cur;
end $$;

-- متأخر/استراحة/متاح
create or replace function doctor_set_state(p_state text, p_minutes int default null) returns void
language plpgsql security definer set search_path = public as $$
declare m clinic_members;
begin
  select * into m from clinic_members where user_id = auth.uid() and role = 'doctor' limit 1;
  if not found then raise exception 'not a doctor'; end if;
  if p_state not in ('available','late','break') then raise exception 'bad state'; end if;
  update doctors set state = p_state,
         state_until = case when p_state = 'available' or p_minutes is null then null else now() + make_interval(mins => least(greatest(p_minutes,1),240)) end
   where id = m.doctor_id;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (m.clinic_id, auth.uid(), 'doctor_state', 'doctors', m.doctor_id, jsonb_build_object('state', p_state, 'minutes', p_minutes));
end $$;

-- ===== إدارة الحسابات (للمدير) — الهاش بيجي من الخادم =====
create or replace function admin_create_account(p_clinic uuid, p_username text, p_hash text, p_role text, p_doctor uuid, p_display text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  if p_role not in ('admin','reception','doctor') then raise exception 'bad role'; end if;
  if p_role = 'doctor' and not exists (select 1 from doctors where id = p_doctor and clinic_id = p_clinic) then raise exception 'doctor not in clinic'; end if;
  insert into auth.users (id, email) values (gen_random_uuid(), lower(p_username) || '@staff.local') returning id into uid;
  insert into staff_accounts (user_id, username, password_hash) values (uid, lower(p_username), p_hash);
  insert into clinic_members (clinic_id, user_id, role, doctor_id) values (p_clinic, uid, p_role, case when p_role = 'doctor' then p_doctor end);
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (p_clinic, auth.uid(), 'account_created', 'staff_accounts', uid, jsonb_build_object('username', lower(p_username), 'role', p_role, 'name', p_display));
  return uid;
end $$;

create or replace function admin_reset_password(p_clinic uuid, p_user uuid, p_hash text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  if not exists (select 1 from clinic_members where clinic_id = p_clinic and user_id = p_user) then raise exception 'not in clinic'; end if;
  update staff_accounts set password_hash = p_hash, session_version = session_version + 1, failed_count = 0, locked_until = null where user_id = p_user;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id) values (p_clinic, auth.uid(), 'password_reset', 'staff_accounts', p_user);
end $$;

create or replace function admin_set_active(p_clinic uuid, p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  if p_user = auth.uid() then raise exception 'cannot disable self'; end if;
  if not exists (select 1 from clinic_members where clinic_id = p_clinic and user_id = p_user) then raise exception 'not in clinic'; end if;
  update staff_accounts set active = p_active, session_version = session_version + 1 where user_id = p_user;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data) values (p_clinic, auth.uid(), case when p_active then 'account_enabled' else 'account_disabled' end, 'staff_accounts', p_user, null);
end $$;

create or replace function admin_list_accounts(p_clinic uuid)
returns table (user_id uuid, username text, role text, doctor_id uuid, doctor_name text, active boolean, locked boolean)
language sql stable security definer set search_path = public as $$
  select m.user_id, s.username, m.role, m.doctor_id, d.full_name, s.active, coalesce(s.locked_until > now(), false)
    from clinic_members m join staff_accounts s on s.user_id = m.user_id left join doctors d on d.id = m.doctor_id
   where m.clinic_id = p_clinic and is_manager(p_clinic)
   order by m.role, s.username
$$;

-- الدوال الموجودة: صلاحية الاستقبال بدل أي عضو
create or replace function issue_patient_link(p_clinic uuid, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_front(p_clinic) then raise exception 'not allowed'; end if;
  insert into patient_links (clinic_id, phone, token_hash) values (p_clinic, p_phone, digest(tok, 'sha256'))
  on conflict (clinic_id, phone) do update
    set token_hash = excluded.token_hash, created_at = now(), revoked_at = null, expires_at = now() + interval '180 days';
  insert into audit_logs (clinic_id, actor, action, entity, data) values (p_clinic, auth.uid(), 'link_issued', 'patient_links', jsonb_build_object('phone', p_phone));
  return tok;
end $$;

revoke all on function my_role, my_doctor, is_manager, is_front, doctor_call_next, doctor_set_state,
  admin_create_account, admin_reset_password, admin_set_active, admin_list_accounts from public;
grant execute on function my_role, my_doctor, is_manager, is_front, doctor_call_next, doctor_set_state,
  admin_create_account, admin_reset_password, admin_set_active, admin_list_accounts to authenticated;

-- ===== الدوال الحساسة: استقبال/مدير بس (كانت أي عضو) =====
create or replace function offer_next(p_cancelled uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; w waiting_list; o uuid; tz text;
begin
  select * into a from appointments where id = p_cancelled for update;
  if a.status <> 'cancelled' then raise exception 'appointment not cancelled'; end if;
  if auth.uid() is not null and not is_front(a.clinic_id) then raise exception 'not allowed'; end if;
  select id into o from slot_offers where cancelled_appointment_id = p_cancelled and status in ('draft','pending','accepted');
  if found then return o; end if;   -- في عرض مفتوح أو مقبول: ما منعمل جديد
  select timezone into tz from clinics where id = a.clinic_id;
  select * into w from waiting_list
   where clinic_id = a.clinic_id and doctor_id = a.doctor_id and wanted_date = (a.starts_at at time zone tz)::date
     and status = 'waiting'
     and id not in (select waiting_id from slot_offers where cancelled_appointment_id = p_cancelled)
   order by created_at, id limit 1 for update;            -- ترتيب حتمي
  if not found then return null; end if;
  insert into slot_offers (clinic_id, cancelled_appointment_id, waiting_id) values (a.clinic_id, p_cancelled, w.id) returning id into o;
  update waiting_list set status = 'offered' where id = w.id;
  return o;
end $$;

create or replace function mark_offer_sent(p_offer uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare o slot_offers; mins int;
begin
  select * into o from slot_offers where id = p_offer for update;
  if not is_front(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status = 'pending' then return o.expires_at; end if;   -- idempotent
  if o.status <> 'draft' then raise exception 'offer is %', o.status; end if;
  select offer_minutes into mins from clinics where id = o.clinic_id;
  update slot_offers set status = 'pending', sent_at = now(), sent_by = auth.uid(),
         expires_at = now() + make_interval(mins => mins) where id = p_offer returning expires_at into o.expires_at;
  return o.expires_at;
end $$;

create or replace function decline_offer(p_offer uuid, p_token text) returns void
language plpgsql security definer set search_path = public as $$
declare o slot_offers; w waiting_list;
begin
  select * into o from slot_offers where id = p_offer for update;
  select * into w from waiting_list where id = o.waiting_id;
  if not exists (select 1 from link_ok(p_token) l join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone where p.id = w.patient_id)
     and not is_front(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status not in ('draft','pending') then raise exception 'offer is %', o.status; end if;
  update slot_offers set status = 'declined' where id = p_offer;
  update waiting_list set status = 'left' where id = w.id;
end $$;

create or replace function revoke_patient_link(p_clinic uuid, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_front(p_clinic) then raise exception 'not allowed'; end if;
  update patient_links set revoked_at = now() where clinic_id = p_clinic and phone = p_phone;
  insert into audit_logs (clinic_id, actor, action, entity, data) values (p_clinic, auth.uid(), 'link_revoked', 'patient_links', jsonb_build_object('phone', p_phone));
end $$;

create or replace function accept_offer(p_offer uuid, p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o slot_offers; a appointments; w waiting_list; new_id uuid;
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
  return new_id;
end $$;

drop policy audit_read on audit_logs;
drop policy audit_insert on audit_logs;
create policy audit_read on audit_logs for select to authenticated using (is_front(clinic_id));
create policy audit_insert on audit_logs for insert to authenticated with check (is_front(clinic_id));
drop policy pba_read on public_booking_attempts;
create policy pba_read on public_booking_attempts for select to authenticated using (is_front(clinic_id));

drop policy members_read on clinic_members;
create policy members_read on clinic_members for select to authenticated using (is_front(clinic_id) or user_id = auth.uid());
