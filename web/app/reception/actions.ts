'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as R from '@/lib/reception';
import * as M from '@/lib/manage';

async function uid() { return (await requireRole(['owner', 'admin', 'reception'])).uid; }
const back = (fd: FormData, k: 'msg' | 'err', v: string) => {
  // صفحات ثانية (مثل مركز الاستعادة) بتبعت back؛ بنقبل مسارات داخلية بس
  const b = String(fd.get('back') || '');
  if (b.startsWith('/') && !b.startsWith('//')) redirect(`${b}${b.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(v)}`);
  const q = new URLSearchParams({ doctor: String(fd.get('doctor') || ''), day: String(fd.get('day') || ''), [k]: v });
  redirect(`/reception?${q}`);
};
async function run(fd: FormData, fn: () => Promise<string>) {
  let msg: string;
  try { msg = await fn(); }
  catch (e) { if (e instanceof R.UserError) back(fd, 'err', e.message); throw e; }
  revalidatePath('/', 'layout');
  back(fd, 'msg', msg);
}
const s = (fd: FormData, k: string) => String(fd.get(k) || '');

export async function bookAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.book(u, s(fd, 'clinic'), s(fd, 'doctor'), s(fd, 'starts_at'), s(fd, 'name'), s(fd, 'phone')); return 'انحجز الموعد'; });
}
export async function cancelAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => (await R.cancel(u, s(fd, 'id'))) ? 'انلغى الموعد، وانجهّز عرض لأول منتظر' : 'انلغى الموعد. ما في منتظرين لهاليوم');
}
export async function arriveAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => `تسجّل الوصول — رقم الدور ${await R.arrive(u, s(fd, 'id'))}`);
}
export async function addWaitingAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.addWaiting(u, s(fd, 'clinic'), s(fd, 'doctor'), s(fd, 'day'), s(fd, 'name'), s(fd, 'phone')); return 'انضاف لقائمة الانتظار'; });
}
export async function removeWaitingAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.removeWaiting(u, s(fd, 'id')); return 'انشال من القائمة'; });
}
export async function markSentAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.markSent(u, s(fd, 'id')); return 'بلّشت مهلة العرض'; });
}
/** بيرجّع رابط wa.me للعميل (ما بيعمل redirect). */
export async function prepareWhatsapp(offerId: string): Promise<{ url?: string; error?: string }> {
  const u = await uid();
  try { return { url: await R.offerWhatsapp(u, offerId, process.env.BASE_URL || '') }; }
  catch (e) { if (e instanceof R.UserError) return { error: e.message }; throw e; }
}
export async function doneAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.markDone(u, s(fd, 'id')); return 'خلص الموعد'; });
}
export async function noShowAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.markNoShow(u, s(fd, 'id')); return 'تسجّل: ما إجا'; });
}
export async function addTimeOffAction(fd: FormData) {
  const u = await uid();
  const full = s(fd, 'full') === '1';
  await run(fd, async () => { await R.addTimeOff(u, s(fd, 'clinic'), s(fd, 'doctor'), s(fd, 'day'), full ? null : s(fd, 'from'), full ? null : s(fd, 'to'), full ? (s(fd, 'until') || null) : null, s(fd, 'reason')); return 'تسكّر الوقت. ما رح ينحجز فيه، والمواعيد اللي فيه بتطلع بالتحذير.'; });
}
export async function deleteTimeOffAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await R.deleteTimeOff(u, s(fd, 'id')); return 'انفتح الوقت من جديد'; });
}
export async function moveAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await M.moveAppointment(u, s(fd, 'id'), s(fd, 'to')); return 'انتقل الموعد. ابعت للمريض من «لازم تبلّغ».'; });
}
export async function moveAllAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => {
    const ids = s(fd, 'ids').split(',').filter(Boolean);
    let ok = 0; const fails: string[] = [];
    for (const id of ids) {
      try { await M.moveAppointment(u, id, s(fd, 'to')); ok++; }
      catch (e) { if (e instanceof R.UserError) fails.push(e.message); else throw e; }
    }
    return `انتقل ${ok} من ${ids.length}` + (fails.length ? ` — الباقي ضلّ بالقائمة (${[...new Set(fails)].join('، ')})` : '') + '. ابعت للمرضى من «لازم تبلّغ».';
  });
}
export async function clinicCancelAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await M.clinicCancel(u, s(fd, 'id')); return 'انلغى الموعد. ابعت للمريض من «لازم تبلّغ».'; });
}
export async function noticeSentAction(fd: FormData) {
  const u = await uid();
  await run(fd, async () => { await M.markNotice(u, s(fd, 'id')); return 'تمام، انشال من «لازم تبلّغ»'; });
}
