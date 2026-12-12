import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getFile } from '@/lib/storage';
// شعار المستوصف الحالي للمستخدم المسجّل (للموظفين، يستعمل بقوالب الطباعة والإعدادات)
export async function GET() {
  const u = await me(); if (!u) return new NextResponse('unauthorized', { status: 401 });
  const p = await asUser(u.uid, async (c) => (await c.query<{ logo_path: string | null }>('select logo_path from clinics where id = $1', [u.clinicId])).rows[0]?.logo_path);
  if (!p) return new NextResponse('not found', { status: 404 });
  const mime = p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  let body: Buffer;
  try { body = await getFile(p); } catch { return new NextResponse('not found', { status: 404 }); }
  return new NextResponse(new Uint8Array(body), { headers: { 'content-type': mime, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
}
