import { LogoMark } from '@/app/ui/Logo';
import type { Metadata } from 'next';
import { view } from '@/lib/reports';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'تقريري — عيادتي', robots: { index: false, follow: false }, referrer: 'no-referrer' };
const fmt = (d: Date) => new Intl.DateTimeFormat('ar-PS', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Hebron' }).format(d);

export default async function ReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await view(token);
  if (!r) return (
    <main className="wrap" style={{ maxWidth: 560, paddingTop: 40, textAlign: 'center' }}>
      <h1 style={{ fontSize: 22 }}>الرابط مش صالح</h1>
      <p className="muted">يمكن انتهت صلاحيته أو انلغى. تواصل مع المستوصف ليبعتولك رابط جديد.</p>
    </main>
  );
  const t = r.translation;
  return (
    <div style={{ maxWidth: 640, margin: '0 auto' }}>
      <header className="top" style={{ padding: '14px 16px' }}>
        <LogoMark size={36} />
        <div className="spacer"><div style={{ fontWeight: 700 }}>{r.clinic_name}</div><div className="sub">تقرير مترجم</div></div>
      </header>
      <main style={{ padding: 14, display: 'grid', gap: 12 }}>
        <section className="card" style={{ padding: 16 }}>
          <h1 style={{ fontSize: 21, margin: 0 }}>{r.title}</h1>
          <div className="muted" style={{ marginTop: 4 }}>{r.patient_name} · {fmt(new Date(r.approved_at))}</div>
          {t.intro && <p style={{ margin: '10px 0 0' }}>{t.intro}</p>}
          <a className="btn ghost" href={`/r/${token}/file`} target="_blank" style={{ marginTop: 12, width: '100%', justifyContent: 'center' }}>📄 افتح التقرير الأصلي</a>
        </section>

        <div role="note" style={{ background: '#FFF4E0', border: '1px solid #F2D29B', borderRadius: 14, padding: 12, fontSize: 14.5 }}>
          <b>انتبه:</b> هاي ترجمة وتوضيح لمعنى الفحوصات بس، <b>مش تشخيص ولا تقييم لنتيجتك</b>. التقرير الأصلي هو المرجع، ولأي سؤال عن النتيجة راجع دكتورك.
        </div>

        <section className="card" aria-label="الفحوصات">
          <div className="card-h"><h2 className="spacer">الفحوصات</h2><span className="muted">{t.items.length}</span></div>
          {t.items.map((it, i) => (
            <div key={i} style={{ padding: '12px 16px', borderBottom: '1px solid var(--line2)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b className="spacer">{it.name_ar}</b>
                {it.name_orig && <span className="muted" dir="ltr" style={{ fontSize: 13 }}>{it.name_orig}</span>}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 6, fontSize: 15 }}>
                <span>النتيجة: <b dir="ltr">{it.value} {it.unit}</b></span>
                {it.range && <span className="muted">المعدل المكتوب بالتقرير: <span dir="ltr">{it.range}</span></span>}
              </div>
              {it.meaning && <div style={{ marginTop: 6, fontSize: 14.5, color: 'var(--teal)' }}>{it.meaning}</div>}
            </div>
          ))}
        </section>

        {t.notes && (
          <section className="card" style={{ padding: 16 }} aria-label="ملاحظات التقرير">
            <h2 style={{ fontSize: 17, margin: '0 0 6px' }}>ملاحظات مكتوبة بالتقرير</h2>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{t.notes}</p>
          </section>
        )}
        <p className="muted" style={{ textAlign: 'center', fontSize: 13 }}>هالرابط خاص فيك. لا تبعته لحدا.</p>
      </main>
    </div>
  );
}
