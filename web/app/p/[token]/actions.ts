'use server';
import { redirect } from 'next/navigation';
import { cancelOwn, respond, validToken, reschedule, wantEarlier, ackMove, rate } from '@/lib/patient';

const s = (fd: FormData, k: string) => String(fd.get(k) || '');
const UUID = /^[0-9a-f-]{36}$/i;

export async function cancelAction(fd: FormData) {
  const t = s(fd, 'token'), id = s(fd, 'id');
  if (!validToken(t) || !UUID.test(id)) redirect('/');
  const r = await cancelOwn(t, id);
  redirect(`/p/${t}?${r.ok ? 'msg=cancelled' : 'err=' + encodeURIComponent(r.error || 'error')}`);
}

export async function respondAction(fd: FormData) {
  const t = s(fd, 'token'), o = s(fd, 'offer'), accept = s(fd, 'answer') === 'yes';
  if (!validToken(t) || !UUID.test(o)) redirect('/');
  const err = await respond(t, o, accept);
  redirect(`/p/${t}?offer=${o}&${err ? 'err=' + encodeURIComponent(err) : 'msg=' + (accept ? 'accepted' : 'declined')}`);
}

export async function earlierAction(fd: FormData) {
  const t = s(fd, 'token'), id = s(fd, 'id'), on = s(fd, 'on') === '1';
  if (!validToken(t) || !UUID.test(id)) redirect('/');
  const r = await wantEarlier(t, id, on);
  redirect(`/p/${t}?${r.ok ? 'msg=' + (on ? 'earlier_on' : 'earlier_off') : 'err=' + encodeURIComponent(r.error || 'error')}`);
}

export async function moveAction(fd: FormData) {
  const t = s(fd, 'token'), id = s(fd, 'id'), at = s(fd, 't'), day = s(fd, 'day');
  if (!validToken(t) || !UUID.test(id) || isNaN(Date.parse(at))) redirect('/');
  const r = await reschedule(t, id, at);
  if (r.ok) redirect(`/p/${t}?msg=moved`);
  redirect(`/p/${t}/move?a=${id}&day=${day}&err=${encodeURIComponent(r.error || 'error')}`);
}

export async function ackMoveAction(fd: FormData) {
  const t = s(fd, 'token'), id = s(fd, 'id');
  if (!validToken(t) || !UUID.test(id)) redirect('/');
  const r = await ackMove(t, id);
  redirect(`/p/${t}?${r.ok ? 'msg=move_ok' : 'err=' + encodeURIComponent(r.error || 'error')}`);
}

export async function rateAction(fd: FormData) {
  const t = s(fd, 'token'), id = s(fd, 'id'), rating = Number(s(fd, 'rating'));
  const comment = s(fd, 'comment').slice(0, 500);
  if (!validToken(t) || !UUID.test(id) || !Number.isInteger(rating) || rating < 1 || rating > 5) redirect('/');
  await rate(t, id, rating, comment || null);
  redirect(`/p/${t}?msg=rated`);
}
