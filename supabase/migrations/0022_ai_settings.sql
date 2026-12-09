-- 0022 إعدادات الذكاء الاصطناعي بالمختبر: المزوّد ومفتاحه (مشفّر بالخادم)، لكل منشأة.
-- المفتاح بينحفظ مشفّر (AES-256-GCM بمفتاح SETTINGS_SECRET عالخادم)، فحتى لو حدا وصل للقاعدة ما بينفعه.
-- بينحفظ عبر دالة للمدير بس، وبينقرأ لأي عضو بالمنشأة (الخادم هو اللي بيفك التشفير، مش المتصفح).

alter table lab_settings add column ai_provider text not null default 'gemini' check (ai_provider in ('gemini','deepseek','both'));
alter table lab_settings add column ai_key_enc text;     -- نص مشفّر، مش المفتاح نفسه
alter table lab_settings add column ai_key_hint text;     -- آخر ٤ خانات للتعرّف بس
alter table lab_settings add column ai_key_by uuid, add column ai_key_at timestamptz;

create or replace function lab_ai_key_save(c uuid, p_provider text, p_enc text, p_hint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not lab_can(c,'manage') then raise exception 'not allowed'; end if;
  if p_provider is not null and p_provider not in ('gemini','deepseek','both') then raise exception 'bad provider'; end if;
  insert into lab_settings(clinic_id, ai_provider, ai_key_enc, ai_key_hint, ai_key_by, ai_key_at)
  values (c, coalesce(p_provider,'gemini'), p_enc, p_hint, case when p_enc is not null then auth.uid() end, case when p_enc is not null then now() end)
  on conflict (clinic_id) do update set
    ai_provider = coalesce(p_provider, lab_settings.ai_provider),
    -- ما بنمسح المفتاح القديم إلا إذا انبعت واحد جديد أو انطلب المسح صراحة بـ ''
    ai_key_enc = case when p_enc = '' then null when p_enc is not null then p_enc else lab_settings.ai_key_enc end,
    ai_key_hint = case when p_enc = '' then null when p_enc is not null then p_hint else lab_settings.ai_key_hint end,
    ai_key_by = case when p_enc is not null then auth.uid() else lab_settings.ai_key_by end,
    ai_key_at = case when p_enc is not null then now() else lab_settings.ai_key_at end;
  perform lab_audit(c, 'lab_ai_key_save', 'lab_settings', null,
    jsonb_build_object('provider', p_provider, 'key_set', p_enc is not null and p_enc <> '', 'key_cleared', p_enc = ''));
end $$;

-- الخادم بياخد النص المشفّر عشان يفكّه ويستعمله. ما بيرجع المفتاح الخام أبدًا من القاعدة.
create or replace function lab_ai_conf(c uuid) returns table (provider text, key_enc text, enabled boolean)
language sql stable security definer set search_path = public as $$
  select s.ai_provider, s.ai_key_enc, s.ai_enabled from lab_settings s where s.clinic_id = c and is_member(c)
$$;

-- للعرض بالشاشة: بدون أي جزء من المفتاح غير آخر ٤ خانات
create or replace function lab_ai_status(c uuid) returns table (provider text, hint text, enabled boolean, set_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.ai_provider, s.ai_key_hint, s.ai_enabled, s.ai_key_at from lab_settings s where s.clinic_id = c and lab_can(c,'manage')
$$;

revoke all on function lab_ai_key_save(uuid, text, text, text), lab_ai_conf(uuid), lab_ai_status(uuid) from public;
grant execute on function lab_ai_key_save(uuid, text, text, text), lab_ai_conf(uuid), lab_ai_status(uuid) to authenticated;
