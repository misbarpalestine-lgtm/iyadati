'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as M from '@/lib/manage';
import { addTimeOff, deleteTimeOff } from '@/lib/reception';
import { UserError } from '@/lib/reception';

const s = (fd: FormData, k: string) => String(fd.get(k) || '');
async function run(back: string, fn: (m: Awaited<ReturnType<typeof requireRole>>) => Promise<string>) {
  const m = await requireRole(['owner', 'admin']);
  let msg: string;
  try { msg = await fn(m); }
  catch (e) { if (e instanceof UserError) redirect(`${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent(e.message)}`); throw e; }
  revalidatePath('/admin/doctors');
  redirect(`${back}${back.includes('?') ? '&' : '?'}msg=${encodeURIComponent(msg)}`);
}
export async function addDoctorAction(fd: FormData) {
  const m = await requireRole(['owner', 'admin']);
  let id: string;
  try { id = await M.addDoctor(m.uid, m.clinicId, s(fd, 'name'), s(fd, 'specialty')); }
  catch (e) { if (e instanceof UserError) redirect(`/admin/doctors?err=${encodeURIComponent(e.message)}`); throw e; }
  revalidatePath('/admin/doctors');
  redirect(`/admin/doctors?d=${id}&msg=${encodeURIComponent('انضاف الدكتور. ضيف أوقات دوامه.')}`);
}
export async function updateDoctorAction(fd: FormData) {
  const id = s(fd, 'id');
  await run(`/admin/doctors?d=${id}`, async (m) => { await M.updateDoctor(m.uid, id, s(fd, 'name'), s(fd, 'specialty'), s(fd, 'department') || null); return 'انحفظ'; });
}
export async function activeAction(fd: FormData) {
  const id = s(fd, 'id'), on = s(fd, 'active') === '1';
  await run(`/admin/doctors?d=${id}`, async (m) => { await M.setDoctorActive(m.uid, id, on); return on ? 'رجع الدكتور فعّال' : 'تعطّل الدكتور. ما عاد بيظهر بالصفحة العامة ولا بالاستقبال.'; });
}
export async function addBlockAction(fd: FormData) {
  const id = s(fd, 'doctor');
  await run(`/admin/doctors?d=${id}`, async (m) => { await M.addBlock(m.uid, m.clinicId, id, Number(s(fd, 'weekday')), s(fd, 'start'), s(fd, 'end'), Number(s(fd, 'slot'))); return 'انضافت فترة الدوام'; });
}
export async function deleteBlockAction(fd: FormData) {
  const id = s(fd, 'doctor');
  await run(`/admin/doctors?d=${id}`, async (m) => { await M.deleteBlock(m.uid, s(fd, 'block')); return 'انشالت فترة الدوام'; });
}
export async function addDeptAction(fd: FormData) {
  await run('/admin/doctors', async (m) => { await M.addDepartment(m.uid, m.clinicId, s(fd, 'name')); return 'انضاف القسم. اختار لكل دكتور قسمه من تفاصيله.'; });
}
export async function deleteDeptAction(fd: FormData) {
  await run('/admin/doctors', async (m) => { await M.deleteDepartment(m.uid, s(fd, 'id')); return 'انشال القسم (الدكاترة ضلّوا، بلا قسم)'; });
}
export async function addOffAction(fd: FormData) {
  const id = s(fd, 'doctor'); const full = s(fd, 'full') === '1';
  await run(`/admin/doctors?d=${id}`, async (m) => { await addTimeOff(m.uid, m.clinicId, id, s(fd, 'day'), full ? null : s(fd, 'from'), full ? null : s(fd, 'to'), full ? (s(fd, 'until') || null) : null, s(fd, 'reason')); return 'تسكّر الوقت'; });
}
export async function deleteOffAction(fd: FormData) {
  const id = s(fd, 'doctor');
  await run(`/admin/doctors?d=${id}`, async (m) => { await deleteTimeOff(m.uid, s(fd, 'id')); return 'انفتح الوقت من جديد'; });
}

// الغرفة والصورة (تعديل ٢٠٢٦-١٢-٠٩)
import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import nodePath from 'node:path';
import { asUser as asUserX } from '@/lib/db';
import { requireRole as requireRoleX } from '@/lib/auth';
import { redirect as redirectX } from 'next/navigation';
import { DIR as DIRX } from '@/lib/reports';
export async function extraAction(fd: FormData) {
  const m = await requireRoleX(['owner', 'admin']);
  const id = String(fd.get('id') ?? ''); const room = String(fd.get('room') ?? '').slice(0, 20);
  const f = fd.get('photo') as File | null;
  let rel: string | null = null;
  if (f && f.size > 0) {
    if (f.size > 2 * 1024 * 1024) redirectX(`/admin/doctors?d=${id}&err=${encodeURIComponent('الصورة أكبر من ٢ ميغا')}`);
    const b = Buffer.from(await f.arrayBuffer());
    const ext = b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(1, 4).toString() === 'PNG' ? 'png' : b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) redirectX(`/admin/doctors?d=${id}&err=${encodeURIComponent('الصورة لازم تكون JPG أو PNG أو WEBP')}`);
    rel = `${m.clinicId}/doctors/${randomBytes(12).toString('hex')}.${ext}`;
    await mkdir(nodePath.join(DIRX, m.clinicId, 'doctors'), { recursive: true });
    await writeFile(nodePath.join(DIRX, rel), b);
  }
  await asUserX(m.uid, (c) => c.query('select admin_doctor_extra($1,$2,$3,$4)', [id, room, rel, rel !== null]));
  redirectX(`/admin/doctors?d=${id}&msg=${encodeURIComponent('انحفظت الغرفة/الصورة')}`);
}
