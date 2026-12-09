import AppShell from '@/app/ui/AppShell';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import * as Rp from '@/lib/reports';
import { prettyPhone } from '@/lib/phone';
import { createAction } from '../actions';

export const dynamic = 'force-dynamic';
const ST: Record<string, [string, string]> = { draft: ['مسودة', 's-booked'], approved: ['انعتمد', 's-done'], revoked: ['ملغي', 's-cancelled'] };
const fmt = (d: Date) => new Intl.DateTimeFormat('ar-PS', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Hebron' }).format(d);

export default async function DeptPage({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string>> }) {
  const { kind } = await params; const sp = await searchParams;
  if (!['lab', 'imaging', 'er'].includes(kind)) notFound();
  const k = kind as Rp.Kind;
  const m = await requireRole([k, 'owner', 'admin']);
  const list = await Rp.list(m.uid, m.clinicId, k);
  return (
    <AppShell me={m}>
      <main style={{ maxWidth: 980 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start', marginTop: 16 }}>
          <section className="card" aria-label="تقرير جديد">
            <div className="card-h"><h2 className="spacer">تقرير جديد</h2></div>
            <form action={createAction} style={{ padding: 16, display: 'grid', gap: 10 }}>
              <input type="hidden" name="kind" value={k} />
              <div><label htmlFor="name">اسم المريض الرباعي</label><input id="name" name="name" required /></div>
              <div><label htmlFor="phone">رقم الواتس</label><input id="phone" name="phone" required inputMode="tel" placeholder="059xxxxxxx" dir="ltr" /></div>
              <div><label htmlFor="title">اسم الفحص</label><input id="title" name="title" required placeholder={k === 'imaging' ? 'مثل: صورة صدر' : k === 'er' ? 'مثل: تقرير طوارئ' : 'مثل: فحص دم شامل'} /></div>
              <div><label htmlFor="file">ملف التقرير (PDF أو صورة، لحد ١٠ ميغا)</label><input id="file" name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" /></div>
              <button className="btn">ارفع</button>
            </form>
          </section>
          <section className="card" aria-label="التقارير">
            <div className="card-h"><h2 className="spacer">آخر التقارير</h2><span className="muted">{list.length}</span></div>
            {list.length === 0 && <div className="row muted">لسا ما في تقارير.</div>}
            {list.map((r) => (
              <Link key={r.id} href={`/dept/${k}/${r.id}`} className="row" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className="spacer"><b>{r.patient_name}</b> · {r.title}<br /><span className="muted" style={{ fontSize: 13 }}>{fmt(new Date(r.created_at))} · <span dir="ltr">{prettyPhone(r.phone)}</span>{r.viewed_at ? ' · المريض فتحه ✓' : ''}</span></span>
                <span className={`pill ${ST[r.status][1]}`}>{ST[r.status][0]}</span>
              </Link>
            ))}
          </section>
        </div>
      </main>
    </AppShell>
  );
}
