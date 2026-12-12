'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as D from '@/lib/doctor';

export async function setNoteAction(fd: FormData) {
  const m = await requireRole(['doctor']);
  const id = String(fd.get('id') || '');
  const note = String(fd.get('note') || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await D.setNote(m.uid, id, note);
  revalidatePath('/doctor/month');
}
