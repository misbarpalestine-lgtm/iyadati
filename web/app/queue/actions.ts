'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import * as R from '@/lib/reception';
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const FRONT = ['owner', 'admin', 'reception'] as const;
const back = (doc: string, k: string, t: string): never => redirect(`/queue?doctor=${doc}&${k}=${encodeURIComponent(t)}`);
async function act(fd: FormData, f: (uid: string) => Promise<string>) {
  const m = await requireRole([...FRONT]); const doc = s(fd, 'doctor');
  let msg = '';
  try { msg = await f(m.uid); } catch (e) {
    const t = e instanceof R.UserError ? e.message : (e as Error).message === 'not allowed' ? 'ما عندك صلاحية' : null;
    if (t) back(doc, 'err', t); throw e;
  }
  revalidatePath('/', 'layout'); back(doc, 'msg', msg);
}
export async function qCallNext(fd: FormData) { await act(fd, async (u) => { const r = await asUser(u, async (c) => (await c.query('select * from front_call_next($1)', [s(fd, 'doctor')])).rows[0]); return r?.called_id ? 'انادى على اللي بعده' : r?.finished_id ? 'خلص المريض، وما في حدا بالدور' : 'ما في حدا بالدور'; }); }
export async function qArrive(fd: FormData) { await act(fd, async (u) => { const q = await R.arrive(u, s(fd, 'id')); return `انسجل الوصول. رقم الدور ${q}`; }); }
export async function qDone(fd: FormData) { await act(fd, async (u) => { await R.markDone(u, s(fd, 'id')); return 'انتهت المعاينة'; }); }
export async function qSwap(fd: FormData) {
  await act(fd, async (u) => {
    const r = await asUser(u, async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select queue_swap($1, $2) r', [s(fd, 'id'), +s(fd, 'dir')])).rows[0].r);
    if (!r.ok) throw new R.UserError(r.error === 'edge' ? 'ما في حدا قبله/بعده' : r.error === 'not in queue' ? 'المريض مش بالدور' : 'ما زبط');
    return 'تعدّل الترتيب (وانسجل بسجل التدقيق)';
  });
}
export async function qState(fd: FormData) {
  await act(fd, async (u) => {
    const st = s(fd, 'state'); if (!['available', 'late', 'break'].includes(st)) throw new R.UserError('حالة غلط');
    await asUser(u, (c) => c.query('select front_set_doctor_state($1,$2,$3)', [s(fd, 'doctor'), st, s(fd, 'minutes') ? +s(fd, 'minutes') : null]));
    return st === 'late' ? 'انسجل التأخير' : st === 'break' ? 'انسجلت الاستراحة' : 'رجع متاح';
  });
}
