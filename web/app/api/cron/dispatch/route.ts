import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
// @ts-expect-error — ملف .mjs بدون أنواع، بس شغال تمام من جوا Next (Node runtime)
import { dispatchOnce } from '@/lib/dispatch.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// بديل سكربت sweeper.mjs اللي ما بينفع يضل شغال بشكل دائم على Vercel serverless.
// بينادى كل دقيقة من: (أ) Vercel Cron (vercel.json)، أو (ب) خدمة بينغ خارجية مجانية
// إذا الخطة الحالية بـ Vercel ما بتدعم cron كل دقيقة.
function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // ما في سر معرّف بعد → مفتوح مؤقتًا (وثّقنا هيك بالتقرير)
  const h = req.headers.get('authorization');
  if (h === `Bearer ${secret}`) return true;
  const url = new URL(req.url);
  return url.searchParams.get('key') === secret;
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  let swept = 0;
  try { swept = (await pool.query('select sweep_offers() n')).rows[0].n ?? 0; } catch (e) { console.error('sweep failed', e); }
  let reminders = 0;
  try { reminders = (await pool.query('select sweep_appointment_reminders() n')).rows[0].n ?? 0; } catch (e) { console.error('reminders failed', e); }
  let push;
  try { push = await dispatchOnce(pool); } catch (e) { console.error('push failed', e); push = { error: String(e) }; }
  return NextResponse.json({ ok: true, swept, reminders, push }, { headers: { 'cache-control': 'no-store' } });
}
