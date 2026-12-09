-- عيادتي — إصلاح: عرض جديد للمريض كان يصدر رابط عيلة جديد ويبطّل القديم،
-- فالمريض اللي سجّل «بدي موعد أقرب» من رابطه بيخسر الرابط لحظة ما يوصله العرض.
-- الحل: العيلة ممكن يكون إلها أكثر من رابط فعّال.
--   issue_patient_link(clinic, phone)            → رابط جديد وبيبطّل القديم (إعادة إصدار صريحة من الاستقبال) — نفس السلوك القديم
--   issue_patient_link(clinic, phone, false)     → رابط إضافي بدون إبطال (مع رسائل العروض)

alter table patient_links drop constraint patient_links_pkey;
alter table patient_links add column id uuid not null default gen_random_uuid() primary key;
create index on patient_links (clinic_id, phone);

drop function issue_patient_link(uuid, text);
create or replace function issue_patient_link(p_clinic uuid, p_phone text, p_rotate boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_front(p_clinic) then raise exception 'not allowed'; end if;
  if p_rotate then
    update patient_links set revoked_at = now() where clinic_id = p_clinic and phone = p_phone and revoked_at is null;
  end if;
  insert into patient_links (clinic_id, phone, token_hash) values (p_clinic, p_phone, digest(tok, 'sha256'));
  insert into audit_logs (clinic_id, actor, action, entity, data)
    values (p_clinic, auth.uid(), case when p_rotate then 'link_issued' else 'link_added' end, 'patient_links', jsonb_build_object('phone', p_phone));
  return tok;
end $$;
revoke all on function issue_patient_link(uuid, text, boolean) from public;
grant execute on function issue_patient_link(uuid, text, boolean) to authenticated;

-- link_ok لازم يرجّع سطر واحد لكل توكن (كان مضمون بالمفتاح القديم، وهلّق مضمون بـ unique token_hash)
