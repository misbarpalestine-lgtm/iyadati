-- عيادتي — المرحلة 1 / تحصين: إرسال مؤكَّد، انتهاء حتمي، سجل كامل، روابط محددة الصلاحية

-- (6) العرض بيبدأ 'draft' بلا مهلة؛ المهلة تبدأ عند تأكيد الإرسال
alter table slot_offers drop constraint slot_offers_status_check;
alter table slot_offers add constraint slot_offers_status_check
  check (status in ('draft','pending','accepted','declined','expired','lost'));
alter table slot_offers alter column expires_at drop not null;
alter table slot_offers alter column status set default 'draft';
alter table slot_offers add column sent_at timestamptz, add column sent_by uuid;
alter table slot_offers add constraint pending_has_timer check (status <> 'pending' or (sent_at is not null and expires_at is not null));
drop index one_pending_offer;
create unique index one_open_offer on slot_offers (cancelled_appointment_id) where status in ('draft','pending');

-- (3) صلاحيات وانتهاء للروابط
alter table patient_links add column scope text not null default 'family_view'
  check (scope in ('family_view')), add column expires_at timestamptz not null default now() + interval '180 days';

create or replace function revoke_patient_link(p_clinic uuid, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_clinic) then raise exception 'not allowed'; end if;
  update patient_links set revoked_at = now() where clinic_id = p_clinic and phone = p_phone;
  insert into audit_logs (clinic_id, actor, action, entity, data) values (p_clinic, auth.uid(), 'link_revoked', 'patient_links', jsonb_build_object('phone', p_phone));
end $$;

create or replace function link_ok(p_token text) returns table (clinic_id uuid, phone text)
language sql stable security definer set search_path = public as $$
  select clinic_id, phone from patient_links
  where token_hash = digest(p_token, 'sha256') and revoked_at is null and expires_at > now()
$$;

create or replace function my_family_appointments(p_token text)
returns table (patient_name text, doctor_name text, starts_at timestamptz, status text, queue_no int)
language sql stable security definer set search_path = public as $$
  select p.full_name, d.full_name, a.starts_at, a.status, a.queue_no
  from link_ok(p_token) l
  join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone
  join appointments a on a.patient_id = p.id and a.starts_at >= now() - interval '1 day'
  join doctors d on d.id = a.doctor_id
  order by a.starts_at;
$$;

-- (7) سجل تلقائي لكل حجز/إلغاء/تغيير حالة موعد أو عرض
create or replace function audit_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
  values (new.clinic_id, auth.uid(),
          tg_table_name || ':' || case when tg_op = 'INSERT' then 'created' else coalesce(old.status,'') || '->' || new.status end,
          tg_table_name, new.id, jsonb_build_object('status', new.status));
  return new;
end $$;
create trigger appt_audit after insert or update of status on appointments for each row execute function audit_trg();
create trigger offer_audit after insert or update of status on slot_offers for each row execute function audit_trg();
create trigger wait_audit after insert or update of status on waiting_list for each row execute function audit_trg();

-- (5) المحرك: كل الحالة بالقاعدة؛ الدوال idempotent وبتكمّل بعد أي إعادة تشغيل
create or replace function offer_next(p_cancelled uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a appointments; w waiting_list; o uuid; tz text;
begin
  select * into a from appointments where id = p_cancelled for update;
  if a.status <> 'cancelled' then raise exception 'appointment not cancelled'; end if;
  if auth.uid() is not null and not is_member(a.clinic_id) then raise exception 'not allowed'; end if;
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

-- الموظف بيأكّد إنه بعت رسالة الواتس → هون بتبدأ المهلة
create or replace function mark_offer_sent(p_offer uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare o slot_offers; mins int;
begin
  select * into o from slot_offers where id = p_offer for update;
  if not is_member(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status = 'pending' then return o.expires_at; end if;   -- idempotent
  if o.status <> 'draft' then raise exception 'offer is %', o.status; end if;
  select offer_minutes into mins from clinics where id = o.clinic_id;
  update slot_offers set status = 'pending', sent_at = now(), sent_by = auth.uid(),
         expires_at = now() + make_interval(mins => mins) where id = p_offer returning expires_at into o.expires_at;
  return o.expires_at;
end $$;

-- رفض من المريض
create or replace function decline_offer(p_offer uuid, p_token text) returns void
language plpgsql security definer set search_path = public as $$
declare o slot_offers; w waiting_list;
begin
  select * into o from slot_offers where id = p_offer for update;
  select * into w from waiting_list where id = o.waiting_id;
  if not exists (select 1 from link_ok(p_token) l join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone where p.id = w.patient_id)
     and not is_member(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status not in ('draft','pending') then raise exception 'offer is %', o.status; end if;
  update slot_offers set status = 'declined' where id = p_offer;
  update waiting_list set status = 'left' where id = w.id;
end $$;

-- كنّاس دوري (cron كل دقيقة): بينهي المنتهي ويطلّع مسودة للتالي. آمن للتكرار والتوازي.
create or replace function sweep_offers() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id, cancelled_appointment_id, waiting_id from slot_offers
           where status = 'pending' and expires_at <= now() for update skip locked loop
    update slot_offers set status = 'expired' where id = r.id;
    update waiting_list set status = 'waiting' where id = r.waiting_id and status = 'offered';
    n := n + 1;
  end loop;
  -- كل موعد ملغي مستقبلي بلا عرض مفتوح → العرض التالي (بيغطي حالة الرفض والانتهاء والانقطاع)
  for r in select a.id from appointments a
           where a.status = 'cancelled' and a.starts_at > now()
             and not exists (select 1 from slot_offers s where s.cancelled_appointment_id = a.id and s.status in ('draft','pending','accepted'))
             and exists (select 1 from waiting_list w where w.doctor_id = a.doctor_id and w.status = 'waiting')
           for update skip locked loop
    perform offer_next(r.id);
  end loop;
  return n;
end $$;

-- accept: نفس القفل + التوكن عبر link_ok + لازم يكون انبعت
create or replace function accept_offer(p_offer uuid, p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o slot_offers; a appointments; w waiting_list; new_id uuid;
begin
  select * into o from slot_offers where id = p_offer;
  if not found then raise exception 'offer not found'; end if;
  select * into a from appointments where id = o.cancelled_appointment_id for update;
  select * into o from slot_offers where id = p_offer;
  if o.status <> 'pending' then raise exception 'offer is %', o.status; end if;
  if o.expires_at <= now() then raise exception 'offer expired'; end if;
  select * into w from waiting_list where id = o.waiting_id;
  if not exists (select 1 from link_ok(p_token) l join patients p on p.clinic_id = l.clinic_id and p.phone = l.phone where p.id = w.patient_id)
     and not is_member(a.clinic_id) then raise exception 'not allowed'; end if;
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
    values (a.clinic_id, a.doctor_id, w.patient_id, a.starts_at, a.ends_at, 'recovery') returning id into new_id;
  update slot_offers set status = 'accepted', result_appointment_id = new_id where id = p_offer;
  update waiting_list set status = 'booked' where id = w.id;
  return new_id;
end $$;

revoke all on function revoke_patient_link, link_ok, mark_offer_sent, decline_offer, sweep_offers from public;
grant execute on function revoke_patient_link, mark_offer_sent to authenticated;
grant execute on function decline_offer to anon, authenticated;
grant execute on function sweep_offers to service_role;
