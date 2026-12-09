import AppShell from '@/app/ui/AppShell';
import QRCode from 'qrcode';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import PrintButton from './PrintButton';
import AdminHeader from '../AdminHeader';

export const dynamic = 'force-dynamic';

export default async function QrPage() {
  const m = await requireRole(['owner', 'admin']);
  const c = await asUser(m.uid, async (db) => (await db.query<{ name: string; slug: string }>('select name, slug from clinics where id = $1', [m.clinicId])).rows[0]);
  const url = `${(process.env.BASE_URL || '').replace(/\/$/, '')}/c/${encodeURIComponent(c.slug)}`;
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#102A43', light: '#FFFFFF' } });
  return (
    <AppShell me={m}>
    <AdminHeader current="qr" />
    <main style={{ maxWidth: 640 }}>
      <div className="no-print" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '16px 0' }}>
        <span className="spacer" />
        <PrintButton />
      </div>
      <section className="poster" aria-label="كود المستوصف">
        <div className="poster-top">
          <div className="poster-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l2.5-6 5 12 2.5-6H21" /></svg>
          </div>
          <h1>{c.name}</h1>
          <p>احجز موعدك من تلفونك 📱</p>
        </div>
        <div className="poster-body">
          <div className="poster-qr">
            <div role="img" aria-label={`كود QR بيفتح ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="poster-scan">صوّرني 📷</div>
          </div>
          <ol className="poster-steps">
            <li><b>١</b><span>صوّر الكود بكاميرا التلفون</span></li>
            <li><b>٢</b><span>شوف مين الدكتور المداوم</span></li>
            <li><b>٣</b><span>اختار الوقت واحجز</span></li>
          </ol>
          <div className="poster-tags"><span>✓ وفّر وقت الانتظار</span><span>✓ بدون حساب</span><span>✓ مجاني</span></div>
        </div>
      </section>
      {url.includes('localhost') && <div className="err no-print">⚠️ الرابط حاليًا localhost — بيشتغل بس على نفس الجهاز. لازم ننشر قبل ما تطبعه للمرضى.</div>}
    </main>
    </AppShell>
  );
}
