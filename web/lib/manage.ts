import 'server-only';
import { asUser } from './db';
import { UserError } from './reception';

export type MDoctor = { id: string; full_name: string; specialty: string | null; active: boolean; future: number; department_id: string | null };
export type MDept = { id: string; name: string; doctors: number };
export type MOff = { id: string; label: string; reason: string | null; doctor_id: string };
export type MBlock = { id: string; weekday: number; start: string; end: string; slot_minutes: number };
export type Orphan = { appointment_id: string; doctor_name: string; patient_name: string; phone: string; starts_at: Date; reason: string; doctor_id: string; department_id: string | null };
export type Notice = { id: string; kind: 'moved' | 'cancelled_by_clinic'; patient_name: string; phone: string; starts_at: Date; from_name: string | null; to_name: string | null; clinic_name: string };
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function friendly(e: unknown): never {
  const err = e as { code?: string; constraint?: string };
  if (err.code === '23P01') throw new UserError('هالفترة بتتداخل مع فترة ثانية بنفس اليوم');
  if (err.code === '23514' && err.constraint === 'offer_minutes_range') throw new UserError('مهلة العرض لازم تكون بين ٢ و ٦٠ دقيقة');
  if (err.code === '23514') throw new UserError('تأكد من الأوقات: النهاية بعد البداية، ومدة الموعد بين ٥ و ١٢٠ دقيقة');
  if (err.code === '42501') throw new UserError('ما عندك صلاحية');
  if (err.code === '22P02' || err.code === '22007' || err.code === '22008') throw new UserError('قيمة غلط');
  throw e;
}
const run = async <T,>(uid: string, fn: (c: import('pg').PoolClient) => Promise<T>) => { try { return await asUser(uid, fn); } catch (e) { if (e instanceof UserError) throw e; friendly(e); } };

export async function listDoctors(uid: string, clinicId: string) {
  return (await run(uid, async (c) => {
    const d = await c.query<MDoctor>(`select d.id, d.full_name, d.specialty, d.active, d.department_id, d.room,
        (select count(*)::int from appointments a where a.doctor_id = d.id and a.status = 'booked' and a.starts_at > now()) future
        from doctors d where clinic_id = $1 order by d.active desc, d.full_name`, [clinicId]);
    const s = await c.query<MBlock & { doctor_id: string }>(`select id, doctor_id, weekday, to_char(start_time,'HH24:MI') start, to_char(end_time,'HH24:MI') "end", slot_minutes
        from schedules where clinic_id = $1 order by weekday, start_time`, [clinicId]);
    const deps = await c.query<MDept>(`select dp.id, dp.name, (select count(*)::int from doctors x where x.department_id = dp.id and x.active) doctors
        from departments dp where dp.clinic_id = $1 order by dp.name`, [clinicId]);
    const off = await c.query<MOff>(`select t.id, t.doctor_id, t.reason,
        case when (t.starts_at at time zone cl.timezone)::time = '00:00' and (t.ends_at at time zone cl.timezone)::time = '00:00'
             then to_char(t.starts_at at time zone cl.timezone, 'DD/MM') || case when t.ends_at - t.starts_at > interval '1 day' then ' → ' || to_char((t.ends_at at time zone cl.timezone) - interval '1 day', 'DD/MM') else '' end || ' · اليوم كله'
             else to_char(t.starts_at at time zone cl.timezone, 'DD/MM HH24:MI') || '–' || to_char(t.ends_at at time zone cl.timezone, 'HH24:MI') end label
        from doctor_time_off t join clinics cl on cl.id = t.clinic_id where t.clinic_id = $1 and t.ends_at > now() order by t.starts_at`, [clinicId]);
    return { doctors: d.rows, blocks: s.rows, departments: deps.rows, timeOff: off.rows };
  }))!;
}

export async function addDoctor(uid: string, clinicId: string, name: string, specialty: string) {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length < 3) throw new UserError('اكتب اسم الدكتور');
  return (await run(uid, async (c) => (await c.query('insert into doctors (clinic_id, full_name, specialty) values ($1,$2,$3) returning id', [clinicId, n, specialty.trim() || null])).rows[0].id as string))!;
}

export async function updateDoctor(uid: string, id: string, name: string, specialty: string, departmentId: string | null) {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length < 3) throw new UserError('اكتب اسم الدكتور');
  await run(uid, async (c) => { const r = await c.query('update doctors set full_name = $2, specialty = $3, department_id = $4 where id = $1', [id, n, specialty.trim() || null, departmentId || null]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

export async function addDepartment(uid: string, clinicId: string, name: string) {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length < 2) throw new UserError('اكتب اسم القسم');
  try { await asUser(uid, (c) => c.query('insert into departments (clinic_id, name) values ($1, $2)', [clinicId, n])); }
  catch (e) { if ((e as { code?: string }).code === '23505') throw new UserError('القسم موجود'); if ((e as { code?: string }).code === '42501') throw new UserError('ما عندك صلاحية'); throw e; }
}

export async function deleteDepartment(uid: string, id: string) {
  await run(uid, async (c) => { const r = await c.query('delete from departments where id = $1', [id]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

export async function setDoctorActive(uid: string, id: string, active: boolean) {
  await run(uid, async (c) => { const r = await c.query('update doctors set active = $2 where id = $1', [id, active]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

export async function addBlock(uid: string, clinicId: string, doctorId: string, weekday: number, start: string, end: string, slot: number) {
  if (!(weekday >= 0 && weekday <= 6)) throw new UserError('اختار اليوم');
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) throw new UserError('اكتب وقت البداية والنهاية');
  if (!(slot >= 5 && slot <= 120)) throw new UserError('مدة الموعد بين ٥ و ١٢٠ دقيقة');
  await run(uid, (c) => c.query('insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values ($1,$2,$3,$4,$5,$6)', [clinicId, doctorId, weekday, start, end, slot]));
}

export async function deleteBlock(uid: string, id: string) {
  await run(uid, async (c) => { const r = await c.query('delete from schedules where id = $1', [id]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

export async function clinicSettings(uid: string, clinicId: string) {
  return (await run(uid, async (c) => (await c.query<{ name: string; slug: string; offer_minutes: number; logo_path: string | null }>('select name, slug, offer_minutes, logo_path from clinics where id = $1', [clinicId])).rows[0]))!;
}

export async function saveSettings(uid: string, clinicId: string, name: string, offerMinutes: number) {
  if (name.trim().length < 3) throw new UserError('اكتب اسم المستوصف');
  await run(uid, async (c) => { const r = await c.query('update clinics set name = $2, offer_minutes = $3 where id = $1', [clinicId, name.trim(), offerMinutes]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

/** بيرجّع مسار الشعار الحالي (حتى نمسحه بعد ما نحفظ الجديد) */
export async function currentLogo(uid: string, clinicId: string) {
  return (await run(uid, async (c) => (await c.query<{ logo_path: string | null }>('select logo_path from clinics where id = $1', [clinicId])).rows[0]?.logo_path ?? null))!;
}

export async function setLogo(uid: string, clinicId: string, rel: string | null) {
  await run(uid, async (c) => { const r = await c.query('update clinics set logo_path = $2 where id = $1', [clinicId, rel]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}

export async function orphans(uid: string, clinicId: string) {
  return (await run(uid, async (c) => (await c.query<Orphan>(
    `select o.*, a.doctor_id, d.department_id from admin_orphan_appointments($1) o
       join appointments a on a.id = o.appointment_id join doctors d on d.id = a.doctor_id order by o.starts_at`, [clinicId])).rows))!;
}

export async function pendingNotices(uid: string, clinicId: string) {
  return (await run(uid, async (c) => (await c.query<Notice>(
    `select n.id, n.kind, p.full_name patient_name, p.phone, a.starts_at, df.full_name from_name, dt.full_name to_name, cl.name clinic_name
       from appointment_notices n join appointments a on a.id = n.appointment_id join patients p on p.id = a.patient_id
       join clinics cl on cl.id = n.clinic_id left join doctors df on df.id = n.from_doctor left join doctors dt on dt.id = n.to_doctor
      where n.clinic_id = $1 and n.notified_at is null order by n.created_at`, [clinicId])).rows))!;
}

const MOVE_ERR: Record<string, string> = {
  'slot taken': 'المناوب عنده موعد بنفس الوقت', 'outside schedule': 'المناوب مش داوم بهالوقت', 'doctor off': 'المناوب كمان بإجازة',
  'doctor not available': 'الدكتور مش متاح', 'not movable': 'الموعد ما عاد محجوز', 'same doctor': 'نفس الدكتور', 'not allowed': 'ما عندك صلاحية',
};
export async function moveAppointment(uid: string, id: string, doctorId: string) {
  const r = (await run(uid, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select move_appointment($1::uuid, $2::uuid) r', [id, doctorId])).rows[0].r))!;
  if (!r.ok) throw new UserError(MOVE_ERR[r.error!] ?? 'ما زبط النقل');
}
export async function clinicCancel(uid: string, id: string) {
  const r = (await run(uid, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select clinic_cancel_appointment($1::uuid) r', [id])).rows[0].r))!;
  if (!r.ok) throw new UserError(MOVE_ERR[r.error!] ?? 'ما زبط الإلغاء');
}
export async function markNotice(uid: string, id: string) {
  await run(uid, (c) => c.query('select mark_notice_sent($1::uuid)', [id]));
}

/** نص الواتساب مع رابط العيلة (رابط إضافي، ما بيلغي القديم) */
export async function noticeWhatsapp(uid: string, noticeId: string): Promise<string> {
  const { waLink } = await import('./phone');
  return (await run(uid, async (c) => {
    const n = (await c.query<Notice & { clinic_id: string; timezone: string }>(
      `select n.id, n.kind, n.clinic_id, p.full_name patient_name, p.phone, a.starts_at, df.full_name from_name, dt.full_name to_name, cl.name clinic_name, cl.timezone
         from appointment_notices n join appointments a on a.id = n.appointment_id join patients p on p.id = a.patient_id
         join clinics cl on cl.id = n.clinic_id left join doctors df on df.id = n.from_doctor left join doctors dt on dt.id = n.to_doctor
        where n.id = $1`, [noticeId])).rows[0];
    if (!n) throw new UserError('ما لقيت الرسالة');
    const tok = (await c.query('select issue_patient_link($1,$2,false) t', [n.clinic_id, n.phone])).rows[0].t as string;
    const t = new Date(n.starts_at);
    const when = new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: n.timezone }).format(t) + ' الساعة ' + new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: n.timezone }).format(t);
    const link = `${process.env.BASE_URL}/p/${tok}`;
    const text = n.kind === 'moved'
      ? `${n.clinic_name}: مرحبا ${n.patient_name}، ${n.from_name} مش موجود بوقت موعدك (${when}). موعدك صار عند ${n.to_name} بنفس الوقت.\nوافق أو أجّل أو ألغي من هون: ${link}\nإذا ما ردّيت بيضل الموعد عند ${n.to_name}.`
      : `${n.clinic_name}: مرحبا ${n.patient_name}، نعتذر، موعدك عند ${n.from_name} (${when}) انلغى لأنه الدكتور مش موجود. احجز موعد جديد من هون: ${link}`;
    return waLink(n.phone, text);
  }))!;
}

// ===== إعدادات الذكاء الاصطناعي (مفتاح المزوّد) — أُضيفت ٢٠٢٦-١٢-١٠ =====
import { seal, hint as keyHint, SecretError } from './secretbox';
import { UserError as UE } from './reception';

export type AiStatus = { provider: 'gemini' | 'deepseek' | 'both'; hint: string | null; enabled: boolean; set_at: Date | null };

export async function aiStatus(uid: string, clinicId: string): Promise<AiStatus> {
  const r = await asUser(uid, async (c) => (await c.query<AiStatus>('select * from lab_ai_status($1)', [clinicId])).rows[0]);
  return r ?? { provider: 'gemini', hint: null, enabled: false, set_at: null };
}

/** p_key: مفتاح جديد، أو '' للمسح، أو null لتركه زي ما هو */
export async function saveAi(uid: string, clinicId: string, provider: string, rawKey: string | null) {
  if (!['gemini', 'deepseek', 'both'].includes(provider)) throw new UE('مزوّد غير معروف');
  let enc: string | null = null;
  if (rawKey !== null) {
    const k = rawKey.trim();
    if (k === '') enc = '';
    else {
      if (k.length < 20 || /\s/.test(k)) throw new UE('المفتاح مش شكله صحيح');
      try { enc = seal(k); } catch (e) { if (e instanceof SecretError) throw new UE(e.message); throw e; }
    }
  }
  const h = rawKey && rawKey.trim() ? keyHint(rawKey.trim()) : null;
  await asUser(uid, (c) => c.query('select lab_ai_key_save($1,$2,$3,$4)', [clinicId, provider, enc, h]));
}
