'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import * as R from '@/lib/reception';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const FRONT = ['owner', 'admin', 'reception'] as const;
// الرجوع لنفس الصفحة (بنقبل مسارات داخلية بس)
const safeBack = (b: string) => (b.startsWith('/') && !b.startsWith('//') ? b : '/reception');
const go = (back: string, k: 'msg' | 'err', t: string): never => { const u = safeBack(back); redirect(`${u}${u.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(t)}`); };

async function run(fd: FormData, f: (uid: string, id: string) => Promise<string>) {
  const m = await requireRole([...FRONT]);
  const back = s(fd, 'back'), id = s(fd, 'id');
  if (!/^[0-9a-f-]{36}$/i.test(id)) go(back, 'err', 'طلب غلط');
  let msg = '';
  try { msg = await f(m.uid, id); } catch (e) { if (e instanceof R.UserError) go(back, 'err', e.message); throw e; }
  revalidatePath('/', 'layout');
  go(back, 'msg', msg);
}
export async function drawerArrive(fd: FormData) { await run(fd, async (u, id) => { const q = await R.arrive(u, id); return `انسجل الوصول. رقم الدور ${q}`; }); }
export async function drawerCancel(fd: FormData) { await run(fd, async (u, id) => { const o = await R.cancel(u, id); return o ? 'انلغى الموعد، وفي عرض جاهز للمنتظرين بصفحة الاستعادة' : 'انلغى الموعد'; }); }
export async function drawerDone(fd: FormData) { await run(fd, async (u, id) => { await R.markDone(u, id); return 'انسجل إنه خلص'; }); }
export async function drawerNoShow(fd: FormData) { await run(fd, async (u, id) => { await R.markNoShow(u, id); return 'انسجل «ما إجا»'; }); }
export async function drawerNote(fd: FormData) { await run(fd, async (u, id) => { await asUser(u, (c) => c.query('select appt_set_note($1,$2)', [id, s(fd, 'note').slice(0, 500)])); return 'انحفظت الملاحظة'; }); }
const RES: Record<string, string> = { 'not allowed': 'ما عندك صلاحية', 'not movable': 'بس المواعيد المحجوزة (قبل الوصول) بتنتقل', past: 'الوقت راح', 'doctor not available': 'الطبيب مش متاح',
  'outside schedule': 'الوقت برّا دوام الطبيب', 'slot taken': 'الوقت محجوز لمريض ثاني', 'doctor off': 'الطبيب بإجازة/مغادرة بهالوقت' };
export async function drawerMove(fd: FormData) {
  await run(fd, async (u, id) => {
    const at = s(fd, 'at'), day = s(fd, 'day'), doc = s(fd, 'doctor') || null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(at)) throw new R.UserError('اختار اليوم والساعة');
    const r = await asUser(u, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>(
      `select staff_reschedule($1, ((($2::date + $3::time) at time zone (select timezone from clinics cl join appointments a on a.clinic_id = cl.id where a.id = $1))), $4::uuid) r`, [id, day, at, doc])).rows[0].r);
    if (!r.ok) throw new R.UserError(RES[r.error!] ?? 'ما زبط النقل');
    return 'انتقل الموعد';
  });
}
export async function drawerWaitlist(fd: FormData) {
  await run(fd, async (u, id) => {
    const a = await asUser(u, async (c) => (await c.query<{ clinic_id: string; doctor_id: string; day: string; full_name: string; phone: string }>(
      `select a.clinic_id, a.doctor_id, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day, p.full_name, p.phone
         from appointments a join patients p on p.id = a.patient_id join clinics cl on cl.id = a.clinic_id where a.id = $1`, [id])).rows[0]);
    if (!a) throw new R.UserError('ما لقيت الموعد');
    await R.addWaiting(u, a.clinic_id, a.doctor_id, a.day, a.full_name, a.phone);
    return 'انضاف لقائمة الانتظار لنفس اليوم';
  });
}

/** نقل بالسحب من التقويم: بيرجع نتيجة بدل redirect */
export async function dragMove(id: string, startIso: string, doctorId: string): Promise<{ ok: boolean; error?: string }> {
  const m = await requireRole([...FRONT]);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(doctorId) || isNaN(Date.parse(startIso))) return { ok: false, error: 'طلب غلط' };
  const r = await asUser(m.uid, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select staff_reschedule($1, $2::timestamptz, $3::uuid) r', [id, startIso, doctorId])).rows[0].r);
  if (r.ok) revalidatePath('/', 'layout');
  return r.ok ? { ok: true } : { ok: false, error: RES[r.error!] ?? 'ما زبط النقل' };
}
