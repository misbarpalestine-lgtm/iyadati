import QRCode from 'qrcode';
import { me } from '@/lib/auth';
import { asUser } from '@/lib/db';

// كود QR لصفحة الحجز العامة — أي موظف بالمستوصف فيه يطلّعه بسرعة من أي صفحة
// (رسبشن أو دكتور) لو ما كان في ورقة مطبوعة، والمريض يصوّره من الشاشة مباشرة.
export async function GET() {
  const m = await me();
  if (!m || m.mustChange) return Response.json({ ok: false }, { status: 401 });
  const c = await asUser(m.uid, async (db) => (await db.query<{ name: string; slug: string }>('select name, slug from clinics where id = $1', [m.clinicId])).rows[0]);
  if (!c) return Response.json({ ok: false }, { status: 404 });
  const url = `${(process.env.BASE_URL || '').replace(/\/$/, '')}/c/${encodeURIComponent(c.slug)}`;
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#102A43', light: '#FFFFFF' } });
  return Response.json({ ok: true, name: c.name, url, svg });
}
