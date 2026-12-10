import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * فحص سريع للاتصال بقاعدة البيانات — للتشخيص بعد النشر.
 * بيرجّع رمز الخطأ بس (زي 28P01)، بدون رابط القاعدة ولا كلمة السر ولا أي بيانات.
 */
export async function GET() {
  const env = {
    DATABASE_URL: Boolean(process.env.DATABASE_URL),
    SESSION_SECRET: Boolean(process.env.SESSION_SECRET),
    SETTINGS_SECRET: Boolean(process.env.SETTINGS_SECRET),
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
    SUPABASE_SERVICE_KEY: Boolean(process.env.SUPABASE_SERVICE_KEY),
    VAPID_PUBLIC_KEY: Boolean(process.env.VAPID_PUBLIC_KEY),
  };
  try {
    const r = await pool.query('select 1 as ok, current_user, (select count(*) from clinics) as clinics');
    return NextResponse.json({ db: 'ok', row: r.rows[0], env }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const x = e as { code?: string; name?: string; severity?: string };
    return NextResponse.json({ db: 'fail', code: x.code ?? null, name: x.name ?? null, env },
      { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
