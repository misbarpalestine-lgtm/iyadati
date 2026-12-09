'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';

export async function frontStateAction(fd: FormData) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const st = String(fd.get('state')); const doc = String(fd.get('doctor'));
  if (!['available', 'late', 'break'].includes(st) || !/^[0-9a-f-]{36}$/i.test(doc)) return;
  const min = fd.get('minutes') ? Number(fd.get('minutes')) : null;
  await asUser(m.uid, (c) => c.query('select front_set_doctor_state($1,$2,$3)', [doc, st, min]));
  revalidatePath('/dashboard'); revalidatePath('/queue');
}
