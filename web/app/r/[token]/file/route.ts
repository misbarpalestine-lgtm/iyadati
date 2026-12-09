import { NextResponse } from 'next/server';
import { fileByToken } from '@/lib/reports';
import { getFile } from '@/lib/storage';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const f = await fileByToken(token);
  if (!f?.file_path) return new NextResponse('الرابط مش صالح أو انتهى', { status: 404 });
  let body: Buffer;
  try { body = await getFile(f.file_path); } catch { return new NextResponse('الرابط مش صالح أو انتهى', { status: 404 }); }
  return new NextResponse(new Uint8Array(body), {
    headers: { 'content-type': f.file_mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' },
  });
}
