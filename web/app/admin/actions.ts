'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as A from '@/lib/admin';
import { UserError } from '@/lib/reception';

async function run(fn: (m: Awaited<ReturnType<typeof requireRole>>) => Promise<string>) {
  const m = await requireRole(['owner', 'admin']);
  let msg: string;
  try { msg = await fn(m); }
  catch (e) { if (e instanceof UserError) redirect('/admin?err=' + encodeURIComponent(e.message)); throw e; }
  revalidatePath('/admin');
  redirect('/admin?msg=' + encodeURIComponent(msg));
}
const s = (fd: FormData, k: string) => String(fd.get(k) || '');

export async function createAction(fd: FormData) {
  await run(async (m) => { await A.createAccount(m.uid, m.clinicId, s(fd, 'username'), s(fd, 'password'), s(fd, 'role'), s(fd, 'doctor') || null); return `انعمل حساب ${s(fd, 'username').toLowerCase()} — كلمة السر مؤقتة`; });
}
export async function resetAction(fd: FormData) {
  await run(async (m) => { await A.resetPassword(m.uid, m.clinicId, s(fd, 'user'), s(fd, 'password')); return 'تغيّرت كلمة السر (مؤقتة: صاحب الحساب لازم يغيّرها أول دخول)'; });
}
export async function activeAction(fd: FormData) {
  await run(async (m) => { const on = s(fd, 'active') === '1'; await A.setActive(m.uid, m.clinicId, s(fd, 'user'), on); return on ? 'تفعّل الحساب' : 'تعطّل الحساب'; });
}
