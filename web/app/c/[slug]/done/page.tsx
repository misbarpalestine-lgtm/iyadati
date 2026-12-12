import { notFound } from 'next/navigation';
import { clinicInfo, daySchedule } from '@/lib/public';

export const dynamic = 'force-dynamic';

export default async function Done({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const clinic = await clinicInfo(slug);
  if (!clinic) notFound();
  // ما منعرض إلا اسم الدكتور والوقت — مش بيانات مريض
  const fmtDay = sp.day ? new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(sp.day + 'T00:00:00Z')) : '';
  const time = sp.t ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Hebron' }).format(new Date(sp.t)) : '';
  const docs = sp.day ? await daySchedule(slug, sp.day) : [];
  const doc = docs.find((d) => d.id === sp.doctor);
  return (
    <main className="wrap" style={{ maxWidth: 520, paddingTop: 48, textAlign: 'center' }}>
      <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--teal)', margin: '0 auto 14px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
      </div>
      <h1 style={{ fontSize: 24, margin: 0 }}>انحجز موعدك</h1>
      <div className="card" style={{ padding: 18, marginTop: 16, textAlign: 'right' }}>
        <div className="muted">{clinic.name}</div>
        {doc && <div style={{ fontWeight: 700, fontSize: 17, marginTop: 4 }}>{doc.name}{doc.specialty ? ` · ${doc.specialty}` : ''}</div>}
        <div style={{ fontWeight: 600, marginTop: 4 }}>{fmtDay} · الساعة <span dir="ltr">{time}</span></div>
      </div>
      {sp.link ? (
        <div className="card" style={{ padding: 16, marginTop: 14, textAlign: 'center' }}>
          <p style={{ margin: '0 0 10px', fontWeight: 600 }}>صفحتك الخاصة — فيها موعدك وفيها تقدر تلغي أو تطلب موعد أقرب</p>
          <a className="btn" href={`/p/${encodeURIComponent(sp.link)}`}>افتح صفحتي</a>
          <p className="muted" style={{ marginTop: 10, fontSize: 13 }}>احتفظ فيها — هيك ما بتحتاج تتواصل مع الاستقبال لأي تغيير بسيط.</p>
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 14 }}>صوّر هالشاشة عشان تتذكر الموعد. بدك تلغي أو تغيّر؟ تواصل مع الاستقبال.</p>
      )}
      <a className="btn ghost" href={`/c/${encodeURIComponent(slug)}`} style={{ marginTop: 6 }}>رجوع للمواعيد</a>
    </main>
  );
}
