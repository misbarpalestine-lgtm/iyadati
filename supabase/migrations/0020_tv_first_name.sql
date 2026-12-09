-- 0020 شاشة الدور: الاسم الأول بس جنب الرقم (قرار المستخدم 2026-12-09). ما في اسم عيلة ولا هاتف.
create or replace function tv_first(n text) returns text language sql immutable as
$$ select left(split_part(btrim(coalesce(n,'')), ' ', 1), 20) $$;

create or replace function tv_names(p_token text)
returns table (doctor_id uuid, current_first text, next_firsts text[])
language sql stable security definer set search_path = public as $$
  with c as (select * from clinics where tv_token_hash = digest(p_token, 'sha256'))
  select d.id,
         (select tv_first(p.full_name) from appointments a join patients p on p.id = a.patient_id
           where a.doctor_id = d.id and a.status = 'in_room' limit 1),
         array(select tv_first(p.full_name) from appointments a join patients p on p.id = a.patient_id
                where a.doctor_id = d.id and a.status = 'arrived' and a.queue_no is not null
                  and (a.starts_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date order by a.queue_no limit 5)
    from c join doctors d on d.clinic_id = c.id and d.active
$$;
revoke all on function tv_names(text), tv_first(text) from public;
grant execute on function tv_names(text) to anon;
