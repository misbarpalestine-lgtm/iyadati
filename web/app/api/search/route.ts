import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { search } from '@/lib/search';

export async function GET(req: Request) {
  const u = await me();
  if (!u || u.mustChange) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!['owner', 'admin', 'reception'].includes(u.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const url = new URL(req.url);
  const q = url.searchParams.get('q') ?? '';
  if (q.trim().length < 2) return NextResponse.json({ patients: [], doctors: [], specialties: [], appointments: [], waitlist: [], more: {} });
  const limit = Math.min(Number(url.searchParams.get('limit')) || 6, 30);
  const r = await search(u.uid, u.clinicId, q, limit);
  // بيانات مرضى: ما بتنخزن بأي كاش مشترك
  return NextResponse.json(r, { headers: { 'cache-control': 'private, no-store' } });
}
