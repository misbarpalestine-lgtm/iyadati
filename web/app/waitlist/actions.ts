'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as R from '@/lib/reception';
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');
async function act(fd: FormData, f: (uid: string, clinic: string) => Promise<string>) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  let msg = '';
  try { msg = await f(m.uid, m.clinicId); } catch (e) { if (e instanceof R.UserError) redirect(`/waitlist?err=${encodeURIComponent(e.message)}`); throw e; }
  revalidatePath('/', 'layout'); redirect(`/waitlist?msg=${encodeURIComponent(msg)}`);
}
export async function wlAdd(fd: FormData) { await act(fd, async (u, c) => { await R.addWaiting(u, c, s(fd, 'doctor'), s(fd, 'day'), s(fd, 'name'), s(fd, 'phone')); return 'انضاف لقائمة الانتظار'; }); }
export async function wlRemove(fd: FormData) { await act(fd, async (u) => { await R.removeWaiting(u, s(fd, 'id')); return 'انشال من القائمة'; }); }
export async function wlRemoveGroup(fd: FormData) { await act(fd, async (u) => { await R.removeWaitingGroup(u, s(fd, 'replaces')); return 'انشالوا من القائمة'; }); }
