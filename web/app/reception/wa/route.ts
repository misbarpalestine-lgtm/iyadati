import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { noticeWhatsapp } from '@/lib/manage';

// زر واتساب بيفتح بتاب جديد: بنطلع رابط عيلة جديد (ما بيلغي القديم) وبنحوّل على wa.me
export async function GET(req: Request) {
  const u = await me();
  if (!u || !['owner', 'admin', 'reception'].includes(u.role)) return NextResponse.redirect(new URL('/login', req.url));
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('bad id', { status: 400 });
  try { return NextResponse.redirect(await noticeWhatsapp(u.uid, id)); }
  catch { return new NextResponse('ما زبط', { status: 400 }); }
}
