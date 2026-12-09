import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { asUser, asAnon } from './db';
import { UserError } from './reception';
import { clean, translateFile, TranslateError, type Translation } from './translate';
import { toWaNumber } from './phone';

export type Kind = 'lab' | 'imaging' | 'er';
export const KIND_AR: Record<Kind, string> = { lab: 'المختبر', imaging: 'التصوير', er: 'الطوارئ' };
export type Report = { id: string; kind: Kind; title: string; status: 'draft' | 'approved' | 'revoked'; patient_name: string; phone: string;
  file_mime: string | null; translation: Translation | null; created_at: Date; approved_at: Date | null; viewed_at: Date | null };

export const DIR = path.resolve(process.env.REPORTS_DIR || path.join(process.cwd(), 'storage', 'reports'));
const MAX = 10 * 1024 * 1024;
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** نتأكد من نوع الملف من أول بايتات (مش من الاسم) */
function sniff(b: Buffer): string | null {
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

function dbErr(e: unknown): never {
  const m = (e as { message?: string }).message || '';
  const map: Record<string, string> = {
    'not allowed': 'ما عندك صلاحية', 'not draft': 'التقرير انعتمد، ما بتقدر تعدله', 'no file': 'لازم ترفع ملف التقرير أول',
    'no translation': 'لازم تترجم التقرير أول', revoked: 'التقرير ملغي', 'medical opinion not allowed': 'ممنوع رأي طبي بالترجمة',
  };
  if (map[m]) throw new UserError(map[m]);
  const code = (e as { code?: string }).code;
  if (code === '23514') throw new UserError('تأكد من الاسم الرباعي والرقم والعنوان');
  throw e;
}

export async function list(uid: string, clinicId: string, kind: Kind) {
  return asUser(uid, async (c) => (await c.query<Report>(
    `select r.id, r.kind, r.title, r.status, p.full_name patient_name, p.phone, r.file_mime, r.translation, r.created_at, r.approved_at, r.viewed_at
       from reports r join patients p on p.id = r.patient_id where r.clinic_id = $1 and r.kind = $2 order by r.created_at desc limit 100`, [clinicId, kind])).rows);
}

export async function get(uid: string, id: string) {
  return asUser(uid, async (c) => (await c.query<Report>(
    `select r.id, r.kind, r.title, r.status, p.full_name patient_name, p.phone, r.file_mime, r.translation, r.created_at, r.approved_at, r.viewed_at
       from reports r join patients p on p.id = r.patient_id where r.id = $1`, [id])).rows[0] ?? null);
}

export async function create(uid: string, clinicId: string, kind: Kind, name: string, phone: string, title: string, file: File) {
  if (!file || file.size === 0) throw new UserError('اختار ملف التقرير (PDF أو صورة)');
  if (file.size > MAX) throw new UserError('الملف أكبر من ١٠ ميغا');
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniff(buf);
  if (!mime) throw new UserError('الملف لازم يكون PDF أو صورة (JPG/PNG/WEBP)');
  const rel = `${clinicId}/${randomBytes(16).toString('hex')}.${EXT[mime]}`;
  await mkdir(path.join(DIR, clinicId), { recursive: true });
  await writeFile(path.join(DIR, rel), buf, { flag: 'wx' });
  try {
    return await asUser(uid, async (c) => {
      const id = (await c.query('select report_create($1,$2,$3,$4,$5) id', [clinicId, kind, name, phone.replace(/[\s-]/g, ''), title])).rows[0].id as string;
      await c.query('select report_set_file($1,$2,$3)', [id, rel, mime]);
      return id;
    });
  } catch (e) { await unlink(path.join(DIR, rel)).catch(() => {}); dbErr(e); }
}

export async function translate(uid: string, id: string) {
  const f = await asUser(uid, async (c) => (await c.query<{ file_path: string; file_mime: string }>('select * from report_file_staff($1)', [id])).rows[0]);
  if (!f?.file_path) throw new UserError('ما لقيت الملف');
  let t: Translation;
  try { t = await translateFile(path.join(DIR, f.file_path), f.file_mime); }
  catch (e) { if (e instanceof TranslateError) throw new UserError(e.message); throw e; }
  try { await asUser(uid, (c) => c.query('select report_save_translation($1,$2)', [id, JSON.stringify(t)])); } catch (e) { dbErr(e); }
}

export async function saveEdits(uid: string, id: string, raw: unknown) {
  try { await asUser(uid, (c) => c.query('select report_save_translation($1,$2)', [id, JSON.stringify(clean(raw))])); } catch (e) { dbErr(e); }
}

/** بيرجع رابط واتساب فيه رابط التقرير الخاص */
export async function approve(uid: string, id: string) {
  try {
    return await asUser(uid, async (c) => {
      const tok = (await c.query('select report_approve($1) t', [id])).rows[0].t as string;
      const r = (await c.query<{ title: string; full_name: string; phone: string; name: string }>(
        'select r.title, p.full_name, p.phone, cl.name from reports r join patients p on p.id = r.patient_id join clinics cl on cl.id = r.clinic_id where r.id = $1', [id])).rows[0];
      const link = `${process.env.BASE_URL}/r/${tok}`;
      const text = `${r.name}: مرحبا ${r.full_name}، تقرير «${r.title}» جاهز. فيه الأصل وترجمة مبسطة للعربي:\n${link}\nالترجمة للتوضيح بس، ولأي سؤال عن النتيجة راجع دكتورك.`;
      return `https://wa.me/${toWaNumber(r.phone)}?text=${encodeURIComponent(text)}`;
    });
  } catch (e) { dbErr(e); }
}

export async function revoke(uid: string, id: string) {
  try { await asUser(uid, (c) => c.query('select report_revoke($1)', [id])); } catch (e) { dbErr(e); }
}

export async function staffFile(uid: string, id: string) {
  return asUser(uid, async (c) => (await c.query<{ file_path: string; file_mime: string }>('select * from report_file_staff($1)', [id])).rows[0] ?? null);
}

// ===== المريض =====
export const validToken = (t: string) => /^[0-9a-f]{48}$/.test(t);
export async function view(token: string) {
  if (!validToken(token)) return null;
  return asAnon(async (c) => (await c.query<{ id: string; kind: Kind; title: string; patient_name: string; clinic_name: string; translation: Translation; file_mime: string; approved_at: Date }>(
    'select * from report_view($1)', [token])).rows[0] ?? null);
}
export async function fileByToken(token: string) {
  if (!validToken(token)) return null;
  return asAnon(async (c) => (await c.query<{ file_path: string; file_mime: string }>('select * from report_file_by_token($1)', [token])).rows[0] ?? null);
}

// ===== تحويل الطوارئ =====
export async function freeSlots(uid: string, clinicId: string, day: string) {
  return asUser(uid, async (c) => {
    const slug = (await c.query('select slug from clinics where id = $1', [clinicId])).rows[0].slug as string;
    return (await c.query<{ doctor_id: string; doctor_name: string; specialty: string | null; department_name: string | null; slot_start: Date }>(
      `select doctor_id, doctor_name, specialty, department_name, slot_start from public_schedule($1, $2::date) where is_free and slot_start > now() order by department_name nulls last, doctor_name, slot_start`, [slug, day])).rows;
  });
}
const REF_ERR: Record<string, string> = { 'not allowed': 'ما عندك صلاحية', 'doctor not available': 'الدكتور مش متاح', past: 'الوقت راح', 'outside schedule': 'الوقت برّا دوام الدكتور',
  'slot taken': 'الوقت انحجز هلّق، اختار غيره', 'doctor off': 'الدكتور بإجازة بهالوقت', 'bad input': 'تأكد من الاسم الرباعي والرقم' };
export async function refer(uid: string, clinicId: string, doctorId: string, start: string, name: string, phone: string, note: string) {
  const r = await asUser(uid, async (c) => (await c.query<{ r: { ok: boolean; error?: string; id?: string } }>(
    'select er_refer($1,$2,$3::timestamptz,$4,$5,$6) r', [clinicId, doctorId, start, name, phone.replace(/[\s-]/g, ''), note])).rows[0].r);
  if (!r.ok) throw new UserError(REF_ERR[r.error!] ?? 'ما زبط التحويل');
  return r.id!;
}
