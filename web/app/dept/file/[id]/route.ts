import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { staffFile, DIR } from '@/lib/reports';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await me();
  if (!u || u.mustChange) return new NextResponse('unauthorized', { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('bad id', { status: 400 });
  const f = await staffFile(u.uid, id);
  if (!f?.file_path) return new NextResponse('not found', { status: 404 });
  const full = path.resolve(DIR, f.file_path);
  if (!full.startsWith(DIR + path.sep)) return new NextResponse('bad path', { status: 400 });
  return new NextResponse(new Uint8Array(await readFile(full)), {
    headers: { 'content-type': f.file_mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' },
  });
}
