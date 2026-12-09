import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { DIR } from '@/lib/reports';
// صورة الطبيب: للموظفين بس (مش عامة)
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await me(); if (!u) return new NextResponse('unauthorized', { status: 401 });
  const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('bad', { status: 400 });
  const p = await asUser(u.uid, async (c) => (await c.query<{ photo_path: string | null }>('select photo_path from doctors where id = $1', [id])).rows[0]?.photo_path);
  if (!p) return new NextResponse('not found', { status: 404 });
  const full = path.resolve(DIR, p); if (!full.startsWith(DIR + path.sep)) return new NextResponse('bad', { status: 400 });
  const mime = p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return new NextResponse(new Uint8Array(await readFile(full)), { headers: { 'content-type': mime, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
}
