import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { fileByToken, DIR } from '@/lib/reports';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const f = await fileByToken(token);
  if (!f?.file_path) return new NextResponse('الرابط مش صالح أو انتهى', { status: 404 });
  const full = path.resolve(DIR, f.file_path);
  if (!full.startsWith(DIR + path.sep)) return new NextResponse('bad path', { status: 400 });
  return new NextResponse(new Uint8Array(await readFile(full)), {
    headers: { 'content-type': f.file_mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' },
  });
}
