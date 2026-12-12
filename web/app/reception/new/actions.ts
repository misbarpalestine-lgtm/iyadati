'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import * as R from '@/lib/reception';

export async function markSeen(fd: FormData) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  await R.markBookingSeen(m.uid, String(fd.get('id') ?? ''));
  revalidatePath('/', 'layout');
  redirect('/reception/new');
}
