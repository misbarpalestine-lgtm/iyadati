-- 0023: رمز PIN قصير (4 أرقام) كبديل للرابط الطويل لشاشة التلفزيون، وصفحة عرض بديلة
-- بدون أي JS (meta-refresh) للتلفزيونات القديمة يلي متصفحها ما بيشغّل جافاسكربت.
-- إضافي بالكامل: ما بيلمس tv_token_hash ولا tv_issue/tv_revoke/tv_view/tv_clinic/tv_names
-- (الرابط الطويل القديم ضل شغال متل ما هو لأي عيادة بتفضل تستخدمه).

alter table clinics add column tv_pin_hash bytea unique;

create or replace function tv_set_pin(p_clinic uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pin text; tries int := 0;
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  loop
    pin := lpad((trunc(random() * 10000))::int::text, 4, '0');
    tries := tries + 1;
    begin
      update clinics set tv_pin_hash = digest(pin, 'sha256') where id = p_clinic;
      exit;
    exception when unique_violation then
      if tries > 20 then raise exception 'could not allocate a unique pin'; end if;
    end;
  end loop;
  perform audit_note(p_clinic, 'tv_pin_issued', 'clinics', p_clinic, null);
  return pin;
end $$;

create or replace function tv_revoke_pin(p_clinic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  update clinics set tv_pin_hash = null where id = p_clinic;
  perform audit_note(p_clinic, 'tv_pin_revoked', 'clinics', p_clinic, null);
end $$;

-- نفس tv_clinic بالضبط بس مفتاح البحث PIN بدل التوكن
create or replace function tv_clinic_by_pin(p_pin text) returns text
language sql stable security definer set search_path = public as $$
  select name from clinics where tv_pin_hash = digest(p_pin, 'sha256')
$$;

-- نفس tv_view بالضبط بس مفتاح البحث PIN بدل التوكن
create or replace function tv_view_by_pin(p_pin text)
returns table (clinic_name text, doctor_id uuid, doctor_name text, specialty text, room text, state text,
               current_no int, current_since timestamptz, next_nos int[])
language sql stable security definer set search_path = public as $$
  with c as (select * from clinics where tv_pin_hash = digest(p_pin, 'sha256'))
  select c.name, d.id, d.full_name, d.specialty, d.room, d.state,
         (select a.queue_no from appointments a where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         (select a.called_at from appointments a where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         array(select a.queue_no from appointments a where a.doctor_id = d.id and a.status = 'arrived' and a.queue_no is not null
                  and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date order by a.queue_no limit 5)
    from c join doctors d on d.clinic_id = c.id and d.active
   where exists (select 1 from appointments a where a.doctor_id = d.id and a.status in ('arrived','in_room')
                   and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date)
   order by d.full_name
$$;

-- نفس tv_names بالضبط بس مفتاح البحث PIN بدل التوكن
create or replace function tv_names_by_pin(p_pin text)
returns table (doctor_id uuid, current_first text, next_firsts text[])
language sql stable security definer set search_path = public as $$
  with c as (select * from clinics where tv_pin_hash = digest(p_pin, 'sha256'))
  select d.id,
         (select tv_first(p.full_name) from appointments a join patients p on p.id = a.patient_id
           where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         array(select tv_first(p.full_name) from appointments a join patients p on p.id = a.patient_id
                where a.doctor_id = d.id and a.status = 'arrived' and a.queue_no is not null
                  and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date order by a.queue_no limit 5)
    from c join doctors d on d.clinic_id = c.id and d.active
$$;

revoke all on function tv_set_pin(uuid), tv_revoke_pin(uuid) from public;
grant execute on function tv_set_pin(uuid), tv_revoke_pin(uuid) to authenticated;
revoke all on function tv_clinic_by_pin(text), tv_view_by_pin(text), tv_names_by_pin(text) from public;
grant execute on function tv_clinic_by_pin(text), tv_view_by_pin(text), tv_names_by_pin(text) to anon;
