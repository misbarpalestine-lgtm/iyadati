import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'شاشة الانتظار — عيادتي', robots: { index: false, follow: false }, referrer: 'no-referrer' };

// نموذج إدخال الرمز بس — صفحة React عادية (الراوت هاندلر /tv/pin/view هو يلي بيعرض الدور
// وما بيمر على React/الـ layout خالص، عشان يشتغل حتى على متصفحات قديمة بلا جافاسكربت).
export default async function TvPinEntry({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const bad = sp.p && !/^\d{4}$/.test(sp.p);
  return (
    <main dir="rtl" style={{ fontFamily: 'sans-serif', maxWidth: 420, margin: '60px auto', padding: 24, textAlign: 'center' }}>
      <h1 style={{ fontSize: 22 }}>شاشة الانتظار — عيادتي</h1>
      <form method="GET" action="/tv/pin/view" style={{ marginTop: 24, display: 'grid', gap: 12, justifyItems: 'center' }}>
        <label htmlFor="p" style={{ fontSize: 16 }}>أدخل رمز العيادة (٤ أرقام)</label>
        <input id="p" name="p" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required
          style={{ fontSize: 28, letterSpacing: 8, textAlign: 'center', width: 160, padding: '8px 0' }} />
        <button type="submit" style={{ fontSize: 18, padding: '10px 28px' }}>عرض الدور</button>
      </form>
      {bad && <p style={{ color: '#b00020', marginTop: 16 }}>الرمز لازم يكون ٤ أرقام.</p>}
    </main>
  );
}
