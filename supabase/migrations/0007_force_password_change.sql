-- عيادتي — إجبار تغيير كلمة السر أول دخول (قرار المستخدم 2026-12-08)
-- أي كلمة سر بيحطها المدير (حساب جديد أو تغيير) = مؤقتة، وصاحب الحساب لازم يغيّرها.
alter table staff_accounts add column must_change_password boolean not null default false;

create or replace function admin_create_account(p_clinic uuid, p_username text, p_hash text, p_role text, p_doctor uuid, p_display text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  if p_role not in ('admin','reception','doctor') then raise exception 'bad role'; end if;
  if p_role = 'doctor' and not exists (select 1 from doctors where id = p_doctor and clinic_id = p_clinic) then raise exception 'doctor not in clinic'; end if;
  insert into auth.users (id, email) values (gen_random_uuid(), lower(p_username) || '@staff.local') returning id into uid;
  insert into staff_accounts (user_id, username, password_hash, must_change_password) values (uid, lower(p_username), p_hash, true);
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
  update staff_accounts set password_hash = p_hash, must_change_password = true, session_version = session_version + 1, failed_count = 0, locked_until = null where user_id = p_user;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id) values (p_clinic, auth.uid(), 'password_reset', 'staff_accounts', p_user);
end $$;
