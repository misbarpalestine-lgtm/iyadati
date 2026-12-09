-- النسخة الثانية: أقسام المختبر/التصوير/الطوارئ + تقارير مترجمة (بدون رأي طبي) + تحويل من الطوارئ
-- مبادئ: الترجمة بتنحفظ مسودة، وموظف القسم بيراجعها ويعتمدها قبل ما توصل للمريض. كل تقرير إله رابط خاص (منخزن الهاش بس).

-- ===== أدوار جديدة =====
alter table clinic_members drop constraint clinic_members_role_check;
alter table clinic_members add constraint clinic_members_role_check
  check (role in ('owner','admin','reception','doctor','lab','imaging','er'));

create or replace function is_dept(c uuid, k text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role(c) = k or my_role(c) in ('owner','admin'), false) $$;

-- ===== التقارير =====
create table reports (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  kind text not null check (kind in ('lab','imaging','er')),
  patient_id uuid not null,
  title text not null check (length(btrim(title)) between 2 and 120),
  file_path text,                          -- مسار الملف عالسيرفر (مش عام)
  file_mime text check (file_mime is null or file_mime in ('application/pdf','image/jpeg','image/png','image/webp')),
  translation jsonb,                       -- {intro, items:[{name_ar,name_orig,value,unit,range,meaning}], notes}
  status text not null default 'draft' check (status in ('draft','approved','revoked')),
  token_hash bytea unique,
  expires_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(),
  approved_by uuid, approved_at timestamptz,
  viewed_at timestamptz,
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references patients(clinic_id, id)
);
create index on reports (clinic_id, kind, created_at desc);
alter table reports enable row level security;
alter table reports force row level security;
create policy reports_dept on reports for select to authenticated using (is_dept(clinic_id, kind));
grant select on reports to authenticated;
-- موظف القسم بيشوف اسم ورقم المريض بس إذا إله تقرير عنده
create policy patients_dept_read on patients for select to authenticated using (
  exists (select 1 from reports r where r.patient_id = patients.id and r.clinic_id = patients.clinic_id and is_dept(r.clinic_id, r.kind)));

-- سجل التدقيق بدون محتوى طبي (العنوان والحالة بس، مش الترجمة ولا الهاش)
create or replace function audit_reports_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare x reports := coalesce(new, old);
begin
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
  values (x.clinic_id, auth.uid(), 'reports:' || lower(tg_op) ||
            case when tg_op = 'UPDATE' and new.status is distinct from old.status then ':' || new.status
                 when tg_op = 'UPDATE' and new.translation is distinct from old.translation then ':translation'
                 when tg_op = 'UPDATE' and new.file_path is distinct from old.file_path then ':file'
                 when tg_op = 'UPDATE' and new.viewed_at is distinct from old.viewed_at then ':viewed' else '' end,
          'reports', x.id, jsonb_build_object('kind', x.kind, 'title', x.title, 'status', x.status));
  return x;
end $$;
create trigger audit_reports after insert or update or delete on reports for each row execute function audit_reports_trg();

-- مريض بالاسم والرقم (موجود أو جديد) — داخلي
create or replace function _patient_for(p_clinic uuid, p_name text, p_phone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare n text := regexp_replace(btrim(p_name), '\s+', ' ', 'g'); pid uuid;
begin
  select id into pid from patients where clinic_id = p_clinic and phone = p_phone and full_name = n;
  if pid is null then insert into patients (clinic_id, phone, full_name) values (p_clinic, p_phone, n) returning id into pid; end if;
  return pid;
end $$;
revoke all on function _patient_for(uuid, text, text) from public;

create or replace function report_create(p_clinic uuid, p_kind text, p_name text, p_phone text, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  if not is_dept(p_clinic, p_kind) then raise exception 'not allowed'; end if;
  insert into reports (clinic_id, kind, patient_id, title, created_by)
    values (p_clinic, p_kind, _patient_for(p_clinic, p_name, p_phone), btrim(p_title), auth.uid()) returning id into r;
  return r;
end $$;

-- الملف والترجمة بيتعدلوا بس وهو مسودة
create or replace function report_set_file(p_report uuid, p_path text, p_mime text) returns void
language plpgsql security definer set search_path = public as $$
declare x reports;
begin
  select * into x from reports where id = p_report for update;
  if not found or not is_dept(x.clinic_id, x.kind) then raise exception 'not allowed'; end if;
  if x.status <> 'draft' then raise exception 'not draft'; end if;
  update reports set file_path = p_path, file_mime = p_mime where id = p_report;
end $$;

create or replace function report_save_translation(p_report uuid, p_t jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x reports;
begin
  select * into x from reports where id = p_report for update;
  if not found or not is_dept(x.clinic_id, x.kind) then raise exception 'not allowed'; end if;
  if x.status <> 'draft' then raise exception 'not draft'; end if;
  if jsonb_typeof(p_t) <> 'object' or jsonb_typeof(p_t->'items') <> 'array' then raise exception 'bad translation'; end if;
  -- ممنوع حقول الرأي الطبي (حماية لو حدا حاول يدخلها)
  if p_t ?| array['status','summary','recommendations','suggestedMedications','risk'] then raise exception 'medical opinion not allowed'; end if;
  if exists (select 1 from jsonb_array_elements(p_t->'items') i where i ?| array['status','risk','advice']) then raise exception 'medical opinion not allowed'; end if;
  update reports set translation = p_t where id = p_report;
end $$;

-- الاعتماد: لازم يكون في ملف وترجمة. بيطلع توكن جديد (بيرجع مرة وحدة بس)
create or replace function report_approve(p_report uuid, p_days int default 60) returns text
language plpgsql security definer set search_path = public as $$
declare x reports; tok text := encode(gen_random_bytes(24), 'hex');
begin
  select * into x from reports where id = p_report for update;
  if not found or not is_dept(x.clinic_id, x.kind) then raise exception 'not allowed'; end if;
  if x.status = 'revoked' then raise exception 'revoked'; end if;
  if x.file_path is null then raise exception 'no file'; end if;
  if x.translation is null then raise exception 'no translation'; end if;
  update reports set status = 'approved', approved_by = coalesce(approved_by, auth.uid()), approved_at = coalesce(approved_at, now()),
         token_hash = digest(tok, 'sha256'), expires_at = now() + make_interval(days => least(greatest(p_days, 1), 365))
   where id = p_report;
  return tok;
end $$;

create or replace function report_revoke(p_report uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x reports;
begin
  select * into x from reports where id = p_report for update;
  if not found or not is_dept(x.clinic_id, x.kind) then raise exception 'not allowed'; end if;
  update reports set status = 'revoked', token_hash = null where id = p_report;
end $$;

-- صفحة المريض: بالتوكن بس، ومعتمد، ومش منتهي
create or replace function report_view(p_token text)
returns table (id uuid, kind text, title text, patient_name text, clinic_name text, translation jsonb, file_mime text, approved_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
  select r.id, r.kind, r.title, p.full_name, c.name, r.translation, r.file_mime, r.approved_at
    from reports r join patients p on p.id = r.patient_id join clinics c on c.id = r.clinic_id
   where r.token_hash = digest(p_token, 'sha256') and r.status = 'approved' and r.expires_at > now();
  update reports set viewed_at = now()
   where token_hash = digest(p_token, 'sha256') and status = 'approved' and expires_at > now() and viewed_at is null;
end $$;

-- مسار الملف للسيرفر بس (service_role) عشان ما يطلع المسار لأي حدا
create or replace function report_file_by_token(p_token text) returns table (file_path text, file_mime text)
language sql stable security definer set search_path = public as $$
  select file_path, file_mime from reports where token_hash = digest(p_token, 'sha256') and status = 'approved' and expires_at > now()
$$;
create or replace function report_file_staff(p_report uuid) returns table (file_path text, file_mime text)
language sql stable security definer set search_path = public as $$
  select file_path, file_mime from reports where id = p_report and is_dept(clinic_id, kind)
$$;

-- ===== التحويل من الطوارئ لدكتور مختص =====
alter table appointments drop constraint appointments_source_check;
alter table appointments add constraint appointments_source_check check (source in ('reception','recovery','public','er_referral'));
alter table appointments add column referral_note text check (referral_note is null or length(referral_note) <= 300);

create or replace function er_refer(p_clinic uuid, p_doctor uuid, p_start timestamptz, p_name text, p_phone text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d doctors; mins int; tz text; aid uuid;
begin
  if not is_dept(p_clinic, 'er') then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  select * into d from doctors where id = p_doctor and clinic_id = p_clinic and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'doctor not available'); end if;
  if p_start <= now() then return jsonb_build_object('ok', false, 'error', 'past'); end if;
  select timezone into tz from clinics where id = p_clinic;
  select sc.slot_minutes into mins from schedules sc
   where sc.doctor_id = p_doctor and sc.weekday = extract(dow from (p_start at time zone tz))
     and (p_start at time zone tz)::time >= sc.start_time and (p_start at time zone tz)::time < sc.end_time limit 1;
  if mins is null then return jsonb_build_object('ok', false, 'error', 'outside schedule'); end if;
  begin
    insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source, referral_note)
      values (p_clinic, p_doctor, _patient_for(p_clinic, p_name, p_phone), p_start, p_start + make_interval(mins => mins), 'er_referral', nullif(btrim(p_note), ''))
      returning id into aid;
  exception
    when exclusion_violation then return jsonb_build_object('ok', false, 'error', 'slot taken');
    when raise_exception then return jsonb_build_object('ok', false, 'error', case when sqlerrm = 'doctor off' then 'doctor off' else sqlerrm end);
    when check_violation then return jsonb_build_object('ok', false, 'error', 'bad input');
  end;
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (p_clinic, auth.uid(), 'er_referral', 'appointments', aid, jsonb_build_object('doctor', p_doctor));
  return jsonb_build_object('ok', true, 'id', aid);
end $$;

-- ===== الحسابات: الأدوار الجديدة =====
create or replace function admin_create_account(p_clinic uuid, p_username text, p_hash text, p_role text, p_doctor uuid, p_display text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_manager(p_clinic) then raise exception 'not allowed'; end if;
  if p_role not in ('admin','reception','doctor','lab','imaging','er') then raise exception 'bad role'; end if;
  if p_role = 'doctor' and not exists (select 1 from doctors where id = p_doctor and clinic_id = p_clinic) then raise exception 'doctor not in clinic'; end if;
  insert into auth.users (id, email) values (gen_random_uuid(), lower(p_username) || '@staff.local') returning id into uid;
  insert into staff_accounts (user_id, username, password_hash, must_change_password) values (uid, lower(p_username), p_hash, true);
  insert into clinic_members (clinic_id, user_id, role, doctor_id) values (p_clinic, uid, p_role, case when p_role = 'doctor' then p_doctor end);
  insert into audit_logs (clinic_id, actor, action, entity, entity_id, data)
    values (p_clinic, auth.uid(), 'account_created', 'staff_accounts', uid, jsonb_build_object('username', lower(p_username), 'role', p_role, 'name', p_display));
  return uid;
end $$;

revoke all on function is_dept(uuid, text), report_create(uuid, text, text, text, text), report_set_file(uuid, text, text),
  report_save_translation(uuid, jsonb), report_approve(uuid, int), report_revoke(uuid), report_file_staff(uuid),
  er_refer(uuid, uuid, timestamptz, text, text, text), report_view(text), report_file_by_token(text) from public;
grant execute on function is_dept(uuid, text), report_create(uuid, text, text, text, text), report_set_file(uuid, text, text),
  report_save_translation(uuid, jsonb), report_approve(uuid, int), report_revoke(uuid), report_file_staff(uuid),
  er_refer(uuid, uuid, timestamptz, text, text, text) to authenticated;
grant execute on function report_view(text), report_file_by_token(text) to anon, authenticated;
