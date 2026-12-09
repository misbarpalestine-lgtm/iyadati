-- 0019 المختبر: أدوار منفصلة، طلبات، عينات، نتائج بتحقق حتمي، اعتماد مزدوج (أخصائي ثم طبيب)، نسخ، رابط للمريض بدون رمز
-- تراكمي: ما بيحذف إشي من القديم. تقارير 0017 من نوع lab صارت ما بتنطلق للمريض إلا عبر المسار الجديد.

-- ===== 1) الأدوار =====
alter table clinic_members drop constraint clinic_members_role_check;
alter table clinic_members add constraint clinic_members_role_check
  check (role in ('owner','admin','reception','doctor','lab','imaging','er','lab_reception','lab_tech','lab_specialist','lab_manager'));
update clinic_members set role = 'lab_tech' where role = 'lab';

create or replace function is_lab_role(c uuid) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role(c) in ('lab','lab_reception','lab_tech','lab_specialist','lab_manager'), false) $$;

-- قسم lab القديم (تقارير 0017) بيقبل كل أدوار المختبر للقراءة
create or replace function is_dept(c uuid, k text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role(c) = k or my_role(c) in ('owner','admin') or (k = 'lab' and is_lab_role(c)), false) $$;

-- صلاحيات المختبر حسب العملية
create or replace function lab_can(c uuid, act text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case act
    when 'order'         then my_role(c) in ('owner','admin','reception','doctor','lab_reception','lab_manager')
    when 'sample'        then my_role(c) in ('lab_reception','lab_tech','lab_specialist','lab_manager')
    when 'results_read'  then my_role(c) in ('owner','admin','lab','lab_tech','lab_specialist','lab_manager')
    when 'results_write' then my_role(c) in ('lab','lab_tech','lab_specialist','lab_manager')
    when 'approve'       then my_role(c) in ('lab_specialist','lab_manager')
    when 'manage'        then my_role(c) in ('owner','admin','lab_manager')
    else false end, false) $$;

-- سد ثغرة 0017: تقرير مختبر ما بينطلق للمريض من المسار القديم
create or replace function report_approve(p_report uuid, p_days int default 60) returns text
language plpgsql security definer set search_path = public as $$
declare x reports; tok text := encode(gen_random_bytes(24), 'hex');
begin
  select * into x from reports where id = p_report for update;
  if not found or not is_dept(x.clinic_id, x.kind) then raise exception 'not allowed'; end if;
  if x.kind = 'lab' then raise exception 'lab reports need double approval'; end if;
  if x.status = 'revoked' then raise exception 'revoked'; end if;
  if x.file_path is null then raise exception 'no file'; end if;
  if x.translation is null then raise exception 'no translation'; end if;
  update reports set status = 'approved', approved_by = coalesce(approved_by, auth.uid()), approved_at = coalesce(approved_at, now()),
         token_hash = digest(tok, 'sha256'), expires_at = now() + make_interval(days => least(greatest(p_days, 1), 365))
   where id = p_report;
  return tok;
end $$;

-- ===== 2) الجداول =====
create table lab_settings (
  clinic_id uuid primary key references clinics(id) on delete cascade,
  ai_enabled boolean not null default false,             -- Gemini مطفي إلا بموافقة المنشأة
  ai_consent_by uuid, ai_consent_at timestamptz,
  original_needs_doctor boolean not null default true,   -- الأصل كمان بستنى الطبيب
  link_days int not null default 30 check (link_days between 1 and 365)
);

create table lab_tests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9_.-]{1,20}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  unit text not null check (length(unit) between 1 and 20),
  kind text not null default 'numeric' check (kind in ('numeric','text')),
  decimals int not null default 2 check (decimals between 0 and 4),
  active boolean not null default true,
  unique (clinic_id, code)
);

-- النطاقات بيدخلها ويعتمدها الأخصائي. ما في نطاقات افتراضية.
create table lab_ranges (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  test_id uuid not null references lab_tests(id) on delete cascade,
  sex text not null default 'any' check (sex in ('any','m','f')),
  age_min int not null default 0, age_max int not null default 150,
  low numeric, high numeric, crit_low numeric, crit_high numeric,
  approved_by uuid, approved_at timestamptz,
  check (low is null or high is null or low <= high),
  check (crit_low is null or low is null or crit_low <= low),
  check (crit_high is null or high is null or crit_high >= high)
);

create sequence lab_order_seq;
create table lab_orders (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  no text not null unique default ('L' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('lab_order_seq')::text, 5, '0')),
  patient_id uuid not null,
  doctor_id uuid not null,                     -- الطبيب المعالج المخوّل بالاعتماد النهائي
  patient_sex text check (patient_sex in ('m','f')), patient_age int check (patient_age between 0 and 150),
  status text not null default 'ordered' check (status in
    ('ordered','collected','in_progress','pending_specialist','pending_doctor','correction','released','cancelled')),
  current_version int not null default 0,
  created_by uuid, created_at timestamptz not null default now(),
  foreign key (clinic_id, patient_id) references patients(clinic_id, id),
  foreign key (doctor_id) references doctors(id)
);

create table lab_order_items (
  order_id uuid not null references lab_orders(id) on delete cascade,
  test_id uuid not null references lab_tests(id),
  primary key (order_id, test_id)
);

create table lab_samples (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  order_id uuid not null references lab_orders(id) on delete cascade,
  barcode text not null unique,
  status text not null default 'collected' check (status in ('collected','received','rejected')),
  reject_reason text,
  collected_by uuid, collected_at timestamptz not null default now()
);

create table lab_sample_events (
  id bigint generated always as identity primary key,
  sample_id uuid not null references lab_samples(id) on delete cascade,
  event text not null, note text, actor uuid, at timestamptz not null default now()
);

-- نسخ التقرير: النسخة بعد اعتماد الأخصائي ما بتتعدل (تصحيح = نسخة جديدة)
create table lab_report_versions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  order_id uuid not null references lab_orders(id) on delete cascade,
  version int not null,
  state text not null default 'draft' check (state in ('draft','specialist_approved','doctor_approved','returned','superseded')),
  explanation jsonb,                 -- شرح مبسّط (بدون تشخيص/علاج)، الطبيب بيعدله
  doctor_note text,
  return_reason text,
  content_hash bytea,
  specialist_by uuid, specialist_at timestamptz,
  doctor_by uuid, doctor_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, version)
);

create table lab_results (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references lab_report_versions(id) on delete cascade,
  test_id uuid not null references lab_tests(id),
  value_num numeric, value_text text,
  unit text not null,
  flag text check (flag in ('in_range','high','low','critical_high','critical_low','no_range')),
  range_id uuid references lab_ranges(id),
  entered_by uuid, entered_at timestamptz not null default now(),
  confirmed boolean not null default false,       -- مطابقة مع الأصل
  unique (version_id, test_id)
);

create table lab_validation_events (
  id bigint generated always as identity primary key,
  version_id uuid not null references lab_report_versions(id) on delete cascade,
  test_id uuid, problem text not null, input text, actor uuid, at timestamptz not null default now()
);

create table lab_critical_alerts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  order_id uuid not null references lab_orders(id) on delete cascade,
  result_id uuid not null references lab_results(id) on delete cascade,
  ack_by uuid, ack_at timestamptz, created_at timestamptz not null default now()
);

-- رابط المريض: رابط بس (بدون رمز)، hash، انتهاء، إلغاء
create table lab_links (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  order_id uuid not null references lab_orders(id) on delete cascade,
  version_id uuid not null references lab_report_versions(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  views int not null default 0, last_view_at timestamptz,
  created_at timestamptz not null default now()
);

-- رمز التحقق من الأصالة (QR) — ما فيه أي بيانات مريض
create table lab_verifications (
  code text primary key,
  version_id uuid not null unique references lab_report_versions(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index on lab_orders (clinic_id, status, created_at desc);
create index on lab_orders (clinic_id, patient_id);
create index on lab_report_versions (order_id);
create index on lab_results (version_id);

-- ===== 3) RLS =====
do $$ declare t text; begin
  foreach t in array array['lab_settings','lab_tests','lab_ranges','lab_orders','lab_order_items','lab_samples','lab_sample_events',
    'lab_report_versions','lab_results','lab_validation_events','lab_critical_alerts','lab_links','lab_verifications'] loop
    execute format('alter table %I enable row level security; alter table %I force row level security;', t, t);
    execute format('revoke all on %I from anon, authenticated;', t);
  end loop; end $$;

create policy lab_settings_r on lab_settings for select to authenticated using (lab_can(clinic_id,'manage') or is_lab_role(clinic_id));
create policy lab_tests_r on lab_tests for select to authenticated using (is_member(clinic_id));
create policy lab_ranges_r on lab_ranges for select to authenticated using (lab_can(clinic_id,'results_read') or my_role(clinic_id) = 'doctor');
create policy lab_orders_r on lab_orders for select to authenticated
  using ((lab_can(clinic_id,'order') or lab_can(clinic_id,'sample') or lab_can(clinic_id,'results_read'))
         and (my_role(clinic_id) <> 'doctor' or doctor_id = my_doctor(clinic_id)));
create policy lab_items_r on lab_order_items for select to authenticated
  using (exists (select 1 from lab_orders o where o.id = order_id));
create policy lab_samples_r on lab_samples for select to authenticated using (lab_can(clinic_id,'sample') or lab_can(clinic_id,'results_read'));
create policy lab_versions_r on lab_report_versions for select to authenticated
  using (lab_can(clinic_id,'results_read') or exists (select 1 from lab_orders o where o.id = order_id and o.doctor_id = my_doctor(o.clinic_id)
         and state in ('specialist_approved','doctor_approved','returned','superseded')));
create policy lab_results_r on lab_results for select to authenticated
  using (exists (select 1 from lab_report_versions v where v.id = version_id));
create policy lab_alerts_r on lab_critical_alerts for select to authenticated
  using (lab_can(clinic_id,'results_read') or exists (select 1 from lab_orders o where o.id = order_id and o.doctor_id = my_doctor(o.clinic_id)));
grant select on lab_settings, lab_tests, lab_ranges, lab_orders, lab_order_items, lab_samples, lab_report_versions, lab_results, lab_critical_alerts to authenticated;
-- lab_links / lab_verifications / سجلات الأحداث: عبر الدوال بس

-- ===== 4) دوال =====
create or replace function lab_audit(c uuid, act text, ent text, eid uuid, d jsonb default '{}') returns void
language sql security definer set search_path = public as
$$ insert into audit_logs(clinic_id, actor, action, entity, entity_id, data) values (c, auth.uid(), act, ent, eid, d) $$;

create or replace function lab_setting_save(c uuid, p_ai boolean, p_orig boolean, p_days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not lab_can(c,'manage') then raise exception 'not allowed'; end if;
  insert into lab_settings(clinic_id, ai_enabled, ai_consent_by, ai_consent_at, original_needs_doctor, link_days)
  values (c, p_ai, case when p_ai then auth.uid() end, case when p_ai then now() end, p_orig, p_days)
  on conflict (clinic_id) do update set ai_enabled = excluded.ai_enabled,
    ai_consent_by = case when excluded.ai_enabled then auth.uid() end, ai_consent_at = case when excluded.ai_enabled then now() end,
    original_needs_doctor = excluded.original_needs_doctor, link_days = excluded.link_days;
  perform lab_audit(c, 'lab_settings', 'lab_settings', null, jsonb_build_object('ai', p_ai, 'orig', p_orig, 'days', p_days));
end $$;

create or replace function lab_test_save(c uuid, p_code text, p_name text, p_unit text, p_kind text default 'numeric', p_dec int default 2) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid;
begin
  if not (lab_can(c,'manage') or my_role(c) = 'lab_specialist') then raise exception 'not allowed'; end if;
  insert into lab_tests(clinic_id, code, name, unit, kind, decimals) values (c, p_code, p_name, p_unit, p_kind, p_dec)
  on conflict (clinic_id, code) do update set name = excluded.name, unit = excluded.unit, kind = excluded.kind, decimals = excluded.decimals
  returning id into i;
  perform lab_audit(c, 'lab_test_save', 'lab_tests', i, jsonb_build_object('code', p_code, 'unit', p_unit));
  return i;
end $$;

-- النطاق بيعتمده الأخصائي فقط
create or replace function lab_range_save(p_test uuid, p_sex text, p_amin int, p_amax int, p_low numeric, p_high numeric, p_cl numeric, p_ch numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare t lab_tests; i uuid;
begin
  select * into t from lab_tests where id = p_test;
  if not found or not lab_can(t.clinic_id,'approve') then raise exception 'not allowed'; end if;
  insert into lab_ranges(clinic_id, test_id, sex, age_min, age_max, low, high, crit_low, crit_high, approved_by, approved_at)
  values (t.clinic_id, p_test, p_sex, p_amin, p_amax, p_low, p_high, p_cl, p_ch, auth.uid(), now()) returning id into i;
  perform lab_audit(t.clinic_id, 'lab_range_save', 'lab_ranges', i, jsonb_build_object('test', t.code, 'low', p_low, 'high', p_high));
  return i;
end $$;

create or replace function lab_order_create(c uuid, p_patient uuid, p_doctor uuid, p_tests uuid[], p_sex text default null, p_age int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if not lab_can(c,'order') then raise exception 'not allowed'; end if;
  if my_role(c) = 'doctor' and p_doctor <> my_doctor(c) then raise exception 'not allowed'; end if;
  if not exists (select 1 from doctors where id = p_doctor and clinic_id = c and active) then raise exception 'bad doctor'; end if;
  if coalesce(array_length(p_tests,1),0) = 0 then raise exception 'no tests'; end if;
  if exists (select 1 from unnest(p_tests) x where not exists (select 1 from lab_tests where id = x and clinic_id = c and active))
    then raise exception 'bad test'; end if;
  insert into lab_orders(clinic_id, patient_id, doctor_id, patient_sex, patient_age, created_by)
  values (c, p_patient, p_doctor, p_sex, p_age, auth.uid()) returning id into o;
  insert into lab_order_items select o, x from (select distinct unnest(p_tests) x) s;
  perform lab_audit(c, 'lab_order_create', 'lab_orders', o, jsonb_build_object('tests', array_length(p_tests,1)));
  return o;
end $$;

create or replace function lab_sample_collect(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare o lab_orders; bc text; s uuid;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or not lab_can(o.clinic_id,'sample') then raise exception 'not allowed'; end if;
  if o.status not in ('ordered','collected') then raise exception 'bad state'; end if;
  bc := 'S' || upper(encode(gen_random_bytes(6), 'hex'));
  insert into lab_samples(clinic_id, order_id, barcode, collected_by) values (o.clinic_id, o.id, bc, auth.uid()) returning id into s;
  insert into lab_sample_events(sample_id, event, actor) values (s, 'collected', auth.uid());
  update lab_orders set status = 'collected' where id = o.id;
  perform lab_audit(o.clinic_id, 'lab_sample_collect', 'lab_samples', s, jsonb_build_object('barcode', bc));
  return bc;
end $$;

create or replace function lab_sample_reject(p_barcode text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s lab_samples;
begin
  select * into s from lab_samples where barcode = p_barcode for update;
  if not found or not lab_can(s.clinic_id,'sample') then raise exception 'not allowed'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'reason required'; end if;
  update lab_samples set status = 'rejected', reject_reason = p_reason where id = s.id;
  insert into lab_sample_events(sample_id, event, note, actor) values (s.id, 'rejected', p_reason, auth.uid());
  update lab_orders set status = 'ordered' where id = s.order_id and status = 'collected'
    and not exists (select 1 from lab_samples where order_id = s.order_id and status <> 'rejected');
  perform lab_audit(s.clinic_id, 'lab_sample_reject', 'lab_samples', s.id, jsonb_build_object('reason', p_reason));
end $$;

-- النسخة الحالية القابلة للتعديل (أو بتنشئها)
create or replace function lab_draft(o lab_orders) returns lab_report_versions
language plpgsql security definer set search_path = public as $$
declare v lab_report_versions;
begin
  select * into v from lab_report_versions where order_id = o.id and version = o.current_version;
  if found and v.state = 'draft' then return v; end if;
  if found and v.state <> 'returned' then raise exception 'locked'; end if;
  if found then update lab_report_versions set state = 'superseded' where id = v.id; end if;
  insert into lab_report_versions(clinic_id, order_id, version) values (o.clinic_id, o.id, o.current_version + 1) returning * into v;
  -- التصحيح: بننسخ النتائج القديمة كنقطة بداية (لازم إعادة تأكيد)
  if o.current_version > 0 then
    insert into lab_results(version_id, test_id, value_num, value_text, unit, flag, range_id, entered_by)
    select v.id, r.test_id, r.value_num, r.value_text, r.unit, r.flag, r.range_id, r.entered_by
      from lab_results r join lab_report_versions pv on pv.id = r.version_id
     where pv.order_id = o.id and pv.version = o.current_version;
  end if;
  update lab_orders set current_version = v.version, status = 'in_progress' where id = o.id;
  return v;
end $$;

-- إدخال نتيجة مع تحقق حتمي: الفحص من الطلب، الوحدة مطابقة، رقم صالح، التصنيف حسب نطاق معتمد
create or replace function lab_result_enter(p_order uuid, p_test uuid, p_value text, p_unit text) returns text
language plpgsql security definer set search_path = public as $$
declare o lab_orders; t lab_tests; v lab_report_versions; rg lab_ranges; n numeric; f text; rid uuid;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or not lab_can(o.clinic_id,'results_write') then raise exception 'not allowed'; end if;
  if o.status not in ('collected','in_progress','correction') then raise exception 'bad state'; end if;
  if not exists (select 1 from lab_samples where order_id = o.id and status <> 'rejected') then raise exception 'no sample'; end if;
  select * into t from lab_tests where id = p_test and clinic_id = o.clinic_id;
  if not found or not exists (select 1 from lab_order_items where order_id = o.id and test_id = p_test) then raise exception 'test not in order'; end if;
  v := lab_draft(o);
  if p_unit is distinct from t.unit then
    insert into lab_validation_events(version_id, test_id, problem, input, actor) values (v.id, p_test, 'unit_mismatch', p_unit, auth.uid());
    raise exception 'unit mismatch';
  end if;
  if t.kind = 'numeric' then
    if p_value !~ '^-?[0-9]+(\.[0-9]+)?$' then
      insert into lab_validation_events(version_id, test_id, problem, input, actor) values (v.id, p_test, 'not_numeric', left(p_value,40), auth.uid());
      raise exception 'invalid value';
    end if;
    n := round(p_value::numeric, t.decimals);
    select * into rg from lab_ranges where test_id = t.id and approved_at is not null
       and sex in ('any', coalesce(o.patient_sex,'any')) and coalesce(o.patient_age, 0) between age_min and age_max
     order by (sex <> 'any') desc, approved_at desc limit 1;
    f := case when rg.id is null then 'no_range'
              when rg.crit_low is not null and n < rg.crit_low then 'critical_low'
              when rg.crit_high is not null and n > rg.crit_high then 'critical_high'
              when rg.low is not null and n < rg.low then 'low'
              when rg.high is not null and n > rg.high then 'high'
              else 'in_range' end;
  else
    if length(btrim(coalesce(p_value,''))) = 0 then raise exception 'invalid value'; end if;
    f := 'no_range';
  end if;
  insert into lab_results(version_id, test_id, value_num, value_text, unit, flag, range_id, entered_by, confirmed)
  values (v.id, t.id, n, case when t.kind = 'text' then left(p_value, 200) end, p_unit, f, rg.id, auth.uid(), false)
  on conflict (version_id, test_id) do update set value_num = excluded.value_num, value_text = excluded.value_text,
     flag = excluded.flag, range_id = excluded.range_id, entered_by = excluded.entered_by, entered_at = now(), confirmed = false
  returning id into rid;
  perform lab_audit(o.clinic_id, 'lab_result_enter', 'lab_results', rid, jsonb_build_object('test', t.code, 'flag', f, 'v', v.version));
  return f;
end $$;

-- تأكيد المطابقة مع الأصل: لازم يعيد إدخال نفس القيمة (شخص ثاني أو نفس الفني)
create or replace function lab_result_confirm(p_order uuid, p_test uuid, p_value text) returns boolean
language plpgsql security definer set search_path = public as $$
declare o lab_orders; r lab_results; t lab_tests; ok boolean;
begin
  select * into o from lab_orders where id = p_order;
  if not found or not lab_can(o.clinic_id,'results_write') then raise exception 'not allowed'; end if;
  select r2.* into r from lab_results r2 join lab_report_versions v on v.id = r2.version_id
   where v.order_id = o.id and v.version = o.current_version and v.state = 'draft' and r2.test_id = p_test for update of r2;
  if not found then raise exception 'no result'; end if;
  select * into t from lab_tests where id = p_test;
  ok := case when t.kind = 'numeric' then p_value ~ '^-?[0-9]+(\.[0-9]+)?$' and round(p_value::numeric, t.decimals) = r.value_num
             else btrim(p_value) = btrim(r.value_text) end;
  if ok then update lab_results set confirmed = true where id = r.id;
  else insert into lab_validation_events(version_id, test_id, problem, input, actor) values (r.version_id, p_test, 'confirm_mismatch', left(p_value,40), auth.uid());
  end if;
  return ok;
end $$;

create or replace function lab_submit(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders; v lab_report_versions;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or not lab_can(o.clinic_id,'results_write') then raise exception 'not allowed'; end if;
  select * into v from lab_report_versions where order_id = o.id and version = o.current_version;
  if not found or v.state <> 'draft' then raise exception 'bad state'; end if;
  if exists (select 1 from lab_order_items i where i.order_id = o.id
              and not exists (select 1 from lab_results r where r.version_id = v.id and r.test_id = i.test_id and r.confirmed))
    then raise exception 'incomplete'; end if;
  update lab_orders set status = 'pending_specialist' where id = o.id;
  perform lab_audit(o.clinic_id, 'lab_submit', 'lab_orders', o.id, jsonb_build_object('v', v.version));
end $$;

create or replace function lab_version_hash(v uuid) returns bytea language sql stable security definer set search_path = public as $$
  select digest(coalesce(string_agg(t.code || '|' || coalesce(r.value_num::text, r.value_text, '') || '|' || r.unit || '|' || coalesce(r.flag,''), ';' order by t.code), ''), 'sha256')
    from lab_results r join lab_tests t on t.id = r.test_id where r.version_id = v $$;

-- اعتماد الأخصائي → بيروح للطبيب المعالج
create or replace function lab_specialist_approve(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders; v lab_report_versions;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or not lab_can(o.clinic_id,'approve') then raise exception 'not allowed'; end if;
  if o.status <> 'pending_specialist' then raise exception 'bad state'; end if;
  select * into v from lab_report_versions where order_id = o.id and version = o.current_version for update;
  update lab_report_versions set state = 'specialist_approved', specialist_by = auth.uid(), specialist_at = now(),
         content_hash = lab_version_hash(v.id) where id = v.id;
  insert into lab_critical_alerts(clinic_id, order_id, result_id)
    select o.clinic_id, o.id, r.id from lab_results r where r.version_id = v.id and r.flag in ('critical_high','critical_low');
  update lab_orders set status = 'pending_doctor' where id = o.id;
  perform lab_audit(o.clinic_id, 'lab_specialist_approve', 'lab_report_versions', v.id, jsonb_build_object('v', v.version));
end $$;

-- الأخصائي بيرجعها للفني قبل ما توصل الطبيب
create or replace function lab_specialist_return(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or not lab_can(o.clinic_id,'approve') then raise exception 'not allowed'; end if;
  if o.status <> 'pending_specialist' then raise exception 'bad state'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'reason required'; end if;
  update lab_report_versions set state = 'returned', return_reason = p_reason where order_id = o.id and version = o.current_version;
  update lab_orders set status = 'correction' where id = o.id;
  perform lab_audit(o.clinic_id, 'lab_specialist_return', 'lab_orders', o.id, jsonb_build_object('reason', p_reason));
end $$;

-- الطبيب: يعدل الشرح/الملاحظة قبل الاعتماد. الشرح ممنوع فيه تشخيص أو علاج.
create or replace function lab_doctor_edit(p_order uuid, p_expl jsonb, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or o.doctor_id is distinct from my_doctor(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status <> 'pending_doctor' then raise exception 'bad state'; end if;
  if p_expl is not null and (p_expl ? 'diagnosis' or p_expl ? 'treatment' or p_expl ? 'medications' or p_expl ? 'recommendations')
    then raise exception 'medical opinion not allowed'; end if;
  update lab_report_versions set explanation = p_expl, doctor_note = left(p_note, 2000)
   where order_id = o.id and version = o.current_version;
  perform lab_audit(o.clinic_id, 'lab_doctor_edit', 'lab_orders', o.id, '{}');
end $$;

create or replace function lab_doctor_return(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or o.doctor_id is distinct from my_doctor(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status not in ('pending_doctor','released') then raise exception 'bad state'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'reason required'; end if;
  update lab_report_versions set state = 'returned', return_reason = p_reason where order_id = o.id and version = o.current_version;
  update lab_links set revoked_at = now() where order_id = o.id and revoked_at is null;   -- تصحيح بعد الإصدار = الرابط القديم بيتلغى
  update lab_orders set status = 'correction' where id = o.id;
  perform lab_audit(o.clinic_id, 'lab_doctor_return', 'lab_orders', o.id, jsonb_build_object('reason', p_reason));
end $$;

-- اعتماد الطبيب = إصدار للمريض. بيرجع token الرابط (مرة وحدة) + رمز التحقق
create or replace function lab_doctor_approve(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o lab_orders; v lab_report_versions; tok text := encode(gen_random_bytes(24), 'hex'); code text; days int;
begin
  select * into o from lab_orders where id = p_order for update;
  if not found or o.doctor_id is distinct from my_doctor(o.clinic_id) then raise exception 'not allowed'; end if;
  if o.status <> 'pending_doctor' then raise exception 'bad state'; end if;
  select * into v from lab_report_versions where order_id = o.id and version = o.current_version for update;
  if v.content_hash is distinct from lab_version_hash(v.id) then raise exception 'tampered'; end if;
  update lab_report_versions set state = 'doctor_approved', doctor_by = auth.uid(), doctor_at = now() where id = v.id;
  update lab_orders set status = 'released' where id = o.id;
  select coalesce(link_days, 30) into days from lab_settings where clinic_id = o.clinic_id;
  insert into lab_links(clinic_id, order_id, version_id, token_hash, expires_at)
    values (o.clinic_id, o.id, v.id, digest(tok,'sha256'), now() + make_interval(days => coalesce(days, 30)));
  code := upper(encode(gen_random_bytes(8), 'hex'));
  insert into lab_verifications(code, version_id) values (code, v.id);
  perform lab_audit(o.clinic_id, 'lab_doctor_approve', 'lab_report_versions', v.id, jsonb_build_object('v', v.version));
  return jsonb_build_object('token', tok, 'verify', code);
end $$;

create or replace function lab_link_revoke(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o lab_orders;
begin
  select * into o from lab_orders where id = p_order;
  if not found or not (lab_can(o.clinic_id,'manage') or o.doctor_id = my_doctor(o.clinic_id)) then raise exception 'not allowed'; end if;
  update lab_links set revoked_at = now() where order_id = o.id and revoked_at is null;
  perform lab_audit(o.clinic_id, 'lab_link_revoke', 'lab_orders', o.id, '{}');
end $$;

-- المريض (anon): بالرابط بس. بيرجع النتائج + شرح الطبيب. ولا إشي قبل اعتماد الطبيب.
create or replace function lab_link_view(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l lab_links; v lab_report_versions; o lab_orders; res jsonb;
begin
  select * into l from lab_links where token_hash = digest(coalesce(p_token,''),'sha256') for update;
  if not found or l.revoked_at is not null or l.expires_at < now() then return null; end if;
  select * into v from lab_report_versions where id = l.version_id;
  if v.state <> 'doctor_approved' then return null; end if;
  select * into o from lab_orders where id = l.order_id;
  update lab_links set views = views + 1, last_view_at = now() where id = l.id;
  insert into audit_logs(clinic_id, actor, action, entity, entity_id, data) values (l.clinic_id, null, 'lab_link_view', 'lab_links', l.id, '{}');
  select jsonb_agg(jsonb_build_object('name', t.name, 'value', coalesce(r.value_num::text, r.value_text), 'unit', r.unit, 'flag', r.flag,
           'low', rg.low, 'high', rg.high) order by t.name) into res
    from lab_results r join lab_tests t on t.id = r.test_id left join lab_ranges rg on rg.id = r.range_id where r.version_id = v.id;
  return jsonb_build_object('no', o.no, 'version', v.version, 'approved_at', v.doctor_at, 'clinic', (select name from clinics where id = o.clinic_id),
    'results', coalesce(res,'[]'), 'explanation', v.explanation, 'note', v.doctor_note,
    'verify', (select code from lab_verifications where version_id = v.id));
end $$;

-- التحقق من الأصالة (QR): بدون أي بيانات مريض
create or replace function lab_verify(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('valid', v.state = 'doctor_approved', 'state', v.state, 'version', v.version,
           'approved_at', v.doctor_at, 'clinic', c.name, 'hash', encode(v.content_hash,'hex'),
           'superseded', exists (select 1 from lab_report_versions x where x.order_id = v.order_id and x.version > v.version))
    from lab_verifications q join lab_report_versions v on v.id = q.version_id join clinics c on c.id = v.clinic_id
   where q.code = upper(p_code) $$;

-- مقارنة مع النتائج السابقة لنفس المريض (للطاقم)
create or replace function lab_history(p_order uuid) returns table (test_code text, value numeric, unit text, flag text, at timestamptz, order_no text)
language plpgsql stable security definer set search_path = public as $$
declare o lab_orders;
begin
  select * into o from lab_orders where id = p_order;
  if not found or not (lab_can(o.clinic_id,'results_read') or o.doctor_id = my_doctor(o.clinic_id)) then raise exception 'not allowed'; end if;
  return query select t.code, r.value_num, r.unit, r.flag, v.doctor_at, x.no
    from lab_orders x join lab_report_versions v on v.order_id = x.id and v.state = 'doctor_approved'
    join lab_results r on r.version_id = v.id join lab_tests t on t.id = r.test_id
   where x.clinic_id = o.clinic_id and x.patient_id = o.patient_id and x.id <> o.id
     and r.test_id in (select test_id from lab_order_items where order_id = o.id)
   order by v.doctor_at desc limit 200;
end $$;

create or replace function lab_alert_ack(p_alert uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a lab_critical_alerts; o lab_orders;
begin
  select * into a from lab_critical_alerts where id = p_alert for update;
  select * into o from lab_orders where id = a.order_id;
  if not found or not (lab_can(o.clinic_id,'approve') or o.doctor_id = my_doctor(o.clinic_id)) then raise exception 'not allowed'; end if;
  update lab_critical_alerts set ack_by = auth.uid(), ack_at = now() where id = a.id and ack_at is null;
  perform lab_audit(o.clinic_id, 'lab_alert_ack', 'lab_critical_alerts', a.id, '{}');
end $$;

-- ===== 5) الصلاحيات على الدوال =====
do $$ declare f text; begin
  foreach f in array array['is_lab_role(uuid)','lab_can(uuid,text)','lab_audit(uuid,text,text,uuid,jsonb)','lab_draft(lab_orders)','lab_version_hash(uuid)',
    'lab_setting_save(uuid,boolean,boolean,int)','lab_test_save(uuid,text,text,text,text,int)',
    'lab_range_save(uuid,text,int,int,numeric,numeric,numeric,numeric)','lab_order_create(uuid,uuid,uuid,uuid[],text,int)',
    'lab_sample_collect(uuid)','lab_sample_reject(text,text)','lab_result_enter(uuid,uuid,text,text)','lab_result_confirm(uuid,uuid,text)',
    'lab_submit(uuid)','lab_specialist_approve(uuid)','lab_specialist_return(uuid,text)','lab_doctor_edit(uuid,jsonb,text)',
    'lab_doctor_return(uuid,text)','lab_doctor_approve(uuid)','lab_link_revoke(uuid)','lab_link_view(text)','lab_verify(text)',
    'lab_history(uuid)','lab_alert_ack(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public';
  end loop; end $$;
grant execute on function is_lab_role(uuid), lab_can(uuid,text), lab_setting_save(uuid,boolean,boolean,int), lab_test_save(uuid,text,text,text,text,int),
  lab_range_save(uuid,text,int,int,numeric,numeric,numeric,numeric), lab_order_create(uuid,uuid,uuid,uuid[],text,int),
  lab_sample_collect(uuid), lab_sample_reject(text,text), lab_result_enter(uuid,uuid,text,text), lab_result_confirm(uuid,uuid,text),
  lab_submit(uuid), lab_specialist_approve(uuid), lab_specialist_return(uuid,text), lab_doctor_edit(uuid,jsonb,text),
  lab_doctor_return(uuid,text), lab_doctor_approve(uuid), lab_link_revoke(uuid), lab_history(uuid), lab_alert_ack(uuid) to authenticated;
grant execute on function lab_link_view(text), lab_verify(text) to anon, authenticated;
