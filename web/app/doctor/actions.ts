'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as D from '@/lib/doctor';

export async function callNextAction() {
  const m = await requireRole(['doctor']);
  await D.callNext(m.uid);
  revalidatePath('/doctor');
}
export async function stateAction(fd: FormData) {
  const m = await requireRole(['doctor']);
  const st = String(fd.get('state'));
  if (st !== 'available' && st !== 'late' && st !== 'break') return;
  const min = fd.get('minutes') ? Number(fd.get('minutes')) : null;
  await D.setState(m.uid, st, min);
  revalidatePath('/doctor');
}
