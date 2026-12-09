-- إصلاح: accept_offer يقفل صف العرض أولًا (الكنّاس بيتخطّاه بـ skip locked)، وبعدين الموعد.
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
     and not is_member(a.clinic_id) then raise exception 'not allowed'; end if;
  insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
    values (a.clinic_id, a.doctor_id, w.patient_id, a.starts_at, a.ends_at, 'recovery') returning id into new_id;
  update slot_offers set status = 'accepted', result_appointment_id = new_id where id = p_offer;
  update waiting_list set status = 'booked' where id = w.id;
  return new_id;
end $$;

-- إصلاح: إعادة إصدار الرابط لازم تجدد تاريخ الانتهاء كمان
create or replace function issue_patient_link(p_clinic uuid, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_member(p_clinic) then raise exception 'not allowed'; end if;
  insert into patient_links (clinic_id, phone, token_hash) values (p_clinic, p_phone, digest(tok, 'sha256'))
  on conflict (clinic_id, phone) do update
    set token_hash = excluded.token_hash, created_at = now(), revoked_at = null, expires_at = now() + interval '180 days';
  insert into audit_logs (clinic_id, actor, action, entity, data) values (p_clinic, auth.uid(), 'link_issued', 'patient_links', jsonb_build_object('phone', p_phone));
  return tok;
end $$;
