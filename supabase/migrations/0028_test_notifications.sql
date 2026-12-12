-- 0028: زر "فحص الإشعارات" — إشعار تجربة فوري لكل جهة (استقبال/إدارة، دكتور، مريض).
-- ما بيغيّر آلية الإشعارات الموجودة، بس بيحط صف بنفس notification_queue يلي الموزّع (dispatch.mjs) أصلاً بيقرأ منه.

create or replace function test_notify_front(p_clinic uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_front(p_clinic) then raise exception 'not allowed'; end if;
  insert into notification_queue (clinic_id, audience, kind, title, body, url)
    values (p_clinic, 'front', 'test', 'إشعار تجربة', 'إذا وصلك هاد، الإشعارات شغّالة تمام ✅', '/reception');
  return true;
end $$;

create or replace function test_notify_doctor(p_clinic uuid, p_doctor uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not (is_front(p_clinic) or my_doctor(p_clinic) = p_doctor) then raise exception 'not allowed'; end if;
  insert into notification_queue (clinic_id, audience, doctor_id, kind, title, body, url)
    values (p_clinic, 'doctor', p_doctor, 'test', 'إشعار تجربة', 'إذا وصلك هاد، الإشعارات شغّالة تمام ✅', '/doctor');
  return true;
end $$;

create or replace function test_notify_family(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  select * into l from link_ok(p_token) limit 1;
  if not found then raise exception 'not allowed'; end if;
  insert into notification_queue (clinic_id, audience, phone, kind, title, body)
    values (l.clinic_id, 'family', l.phone, 'test', 'إشعار تجربة', 'إذا وصلك هاد، الإشعارات شغّالة تمام ✅');
  return true;
end $$;

revoke all on function test_notify_front(uuid) from public;
revoke all on function test_notify_doctor(uuid, uuid) from public;
revoke all on function test_notify_family(text) from public;
grant execute on function test_notify_front(uuid) to authenticated;
grant execute on function test_notify_doctor(uuid, uuid) to authenticated;
grant execute on function test_notify_family(text) to anon, authenticated;
