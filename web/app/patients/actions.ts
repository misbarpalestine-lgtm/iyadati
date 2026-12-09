'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const ERR: Record<string, string> = { 'bad input': 'تأكد: الاسم رباعي والرقم صحيح', duplicate: 'في مريض بنفس الاسم ونفس الرقم', 'not allowed': 'ما عندك صلاحية' };
export async function patientAdd(fd: FormData) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  let id = '';
  try {
    id = await asUser(m.uid, async (c) => (await c.query('insert into patients (clinic_id, full_name, phone) values ($1, regexp_replace($2, \'\\s+\', \' \', \'g\'), $3) returning id', [m.clinicId, s(fd, 'name'), s(fd, 'phone').replace(/[\s-]/g, '')])).rows[0].id);
  } catch (e) {
    const code = (e as { code?: string }).code;
    redirect(`/patients?new=1&err=${encodeURIComponent(code === '23514' ? ERR['bad input'] : code === '23505' ? ERR.duplicate : 'ما زبط')}`);
  }
  revalidatePath('/patients'); redirect(`/patients?id=${id}&msg=${encodeURIComponent('انضاف المريض')}`);
}
export async function patientEdit(fd: FormData) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const id = s(fd, 'id');
  const r = await asUser(m.uid, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select patient_update($1,$2,$3) r', [id, s(fd, 'name'), s(fd, 'phone').replace(/[\s-]/g, '')])).rows[0].r);
  revalidatePath('/patients');
  redirect(`/patients?id=${id}&${r.ok ? 'msg=' + encodeURIComponent('انحفظ') : 'err=' + encodeURIComponent(ERR[r.error!] ?? 'ما زبط')}`);
}
export async function patientRotateLinks(fd: FormData) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const id = s(fd, 'id');
  await asUser(m.uid, async (c) => { const p = (await c.query('select phone from patients where id = $1 and clinic_id = $2', [id, m.clinicId])).rows[0]; if (p) await c.query('select issue_patient_link($1,$2,true)', [m.clinicId, p.phone]); });
  redirect(`/patients?id=${id}&msg=${encodeURIComponent('انلغت كل روابط العيلة القديمة. اعمل رابط جديد وابعته.')}`);
}
