'use server';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomBytes } from 'crypto';
import { bookPublic } from '@/lib/public';

const UUID = /^[0-9a-f-]{36}$/i;

export async function publicBook(fd: FormData) {
  const slug = String(fd.get('slug') || '');
  const doctor = String(fd.get('doctor') || '');
  const t = String(fd.get('t') || '');
  const day = String(fd.get('day') || '');
  const back = (e: string) => redirect(`/c/${encodeURIComponent(slug)}?day=${day}&doctor=${doctor}&t=${encodeURIComponent(t)}&e=${encodeURIComponent(e)}`);
  if (!UUID.test(doctor) || isNaN(Date.parse(t))) back('not a valid slot');

  // مفتاح جهاز عشوائي بكوكي (للحد من المحاولات)، و IP من الوكيل (Vercel/proxy)
  const jar = await cookies();
  let dev = jar.get('iy_dev')?.value;
  if (!dev || dev.length < 16) {
    dev = randomBytes(16).toString('hex');
    jar.set('iy_dev', dev, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 365, secure: process.env.COOKIE_SECURE === '1' });
  }
  const h = await headers();
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || null;

  let r;
  try { r = await bookPublic(slug, doctor, t, String(fd.get('name') || ''), String(fd.get('phone') || ''), dev, ip); }
  catch { back('unknown'); }
  if (!r!.ok) back(r!.error || 'unknown');
  const linkQ = r!.link_token ? `&link=${encodeURIComponent(r!.link_token)}` : '';
  redirect(`/c/${encodeURIComponent(slug)}/done?doctor=${doctor}&t=${encodeURIComponent(t)}&day=${day}${linkQ}`);
}
