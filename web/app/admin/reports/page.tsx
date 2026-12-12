import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import { clinicSettings } from '@/lib/manage';
import { listAppointmentsReport, listPatientsReport, listDoctorsReport, doctorOptions } from '@/lib/reports-admin';
import AdminHeader from '../AdminHeader';
import PrintButton from '../qr/PrintButton';
import ShareButtons from './ShareButtons';

export const dynamic = 'force-dynamic';

const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا' };
const SRC: Record<string, string> = { public: 'عام', reception: 'استقبال' };
type Type = 'appts' | 'patients' | 'doctors';
const TYPE_AR: Record<Type, string> = { appts: 'المواعيد', patients: 'المرضى', doctors: 'الأطباء' };

function todayStr() { return new Date().toISOString().slice(0, 10); }
function monthAgoStr() { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 10); }

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const type = (['appts', 'patients', 'doctors'].includes(sp.type || '') ? sp.type : 'appts') as Type;
  const from = sp.from || monthAgoStr();
  const to = sp.to || todayStr();
  const doctorId = sp.doctor || '';
  const status = sp.status || '';
  const q = sp.q || '';

  const c = await clinicSettings(m.uid, m.clinicId);
  const docs = await doctorOptions(m.uid, m.clinicId);

  let rows: { cells: (string | number)[] }[] = [];
  let headers: string[] = [];
  let count = 0;

  if (type === 'appts') {
    const r = await listAppointmentsReport(m.uid, m.clinicId, { from, to, doctorId, status, q });
    headers = ['التاريخ', 'الوقت', 'المريض', 'الهاتف', 'الدكتور', 'الحالة', 'المصدر'];
    rows = r.map((a) => ({ cells: [a.day, a.time, a.patient_name, a.phone, a.doctor_name, ST[a.status] ?? a.status, SRC[a.source] ?? a.source] }));
    count = r.length;
  } else if (type === 'patients') {
    const r = await listPatientsReport(m.uid, m.clinicId, from, to, q);
    headers = ['الاسم', 'الهاتف', 'تاريخ التسجيل', 'عدد الزيارات', 'آخر زيارة'];
    rows = r.map((p) => ({ cells: [p.full_name, p.phone, new Date(p.created_at).toLocaleDateString('en-CA'), p.visits, p.last_visit ? new Date(p.last_visit).toLocaleDateString('en-CA') : '—'] }));
    count = r.length;
  } else {
    const r = await listDoctorsReport(m.uid, m.clinicId, from, to);
    headers = ['الدكتور', 'التخصص', 'الإجمالي', 'خلص', 'ملغي', 'ما إجا', 'متوسط التقييم'];
    rows = r.map((d) => ({ cells: [d.full_name, d.specialty ?? '—', d.total, d.done, d.cancelled, d.no_show, d.avg_rating ?? '—'] }));
    count = r.length;
  }

  const qs = (over: Record<string, string>) => {
    const p = new URLSearchParams({ type, from, to, doctor: doctorId, status, q, ...over });
    return '?' + p.toString();
  };

  const summary = `تقرير ${TYPE_AR[type]} — ${c.name}\nمن ${from} إلى ${to}\nالعدد: ${count}`;

  return (
    <AppShell me={m}>
      <AdminHeader current="reports" />
      <main>
        <nav aria-label="نوع التقرير" className="tabs no-print" style={{ paddingTop: 0 }}>
          {(['appts', 'patients', 'doctors'] as Type[]).map((t) => (
            <a key={t} href={qs({ type: t })} className="tab" aria-current={t === type ? 'page' : undefined}>{TYPE_AR[t]}</a>
          ))}
        </nav>

        <form method="get" className="card no-print" style={{ padding: 14, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 10 }}>
          <input type="hidden" name="type" value={type} />
          <div><label htmlFor="f">من</label><input id="f" type="date" name="from" defaultValue={from} /></div>
          <div><label htmlFor="t">إلى</label><input id="t" type="date" name="to" defaultValue={to} /></div>
          {type === 'appts' && (
            <>
              <div>
                <label htmlFor="d">الدكتور</label>
                <select id="d" name="doctor" defaultValue={doctorId}>
                  <option value="">الكل</option>
                  {docs.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="s">الحالة</label>
                <select id="s" name="status" defaultValue={status}>
                  <option value="">الكل</option>
                  {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </>
          )}
          {(type === 'appts' || type === 'patients') && (
            <div><label htmlFor="q">بحث (اسم/هاتف)</label><input id="q" name="q" defaultValue={q} placeholder="…" /></div>
          )}
          <button className="btn">فلترة</button>
        </form>

        <div className="card" style={{ padding: 16, marginTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--line2)', paddingBottom: 10, marginBottom: 10 }}>
            {c.logo_path && <img src="/clinic-logo" alt="" style={{ maxHeight: 48, maxWidth: 140, objectFit: 'contain' }} />}
            <div className="spacer">
              <h1 style={{ margin: 0, fontSize: 18 }}>{c.name} — تقرير {TYPE_AR[type]}</h1>
              <div className="muted" style={{ fontSize: 13 }}>من {from} إلى {to} · العدد: {count} · طُبع بتاريخ {todayStr()}</div>
            </div>
            <div className="no-print" style={{ display: 'flex', gap: 8 }}>
              <PrintButton />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead><tr>{headers.map((h) => <th key={h} style={{ textAlign: 'start', borderBottom: '2px solid var(--line2)', padding: '6px 8px' }}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={headers.length} className="muted" style={{ padding: 10 }}>ما في نتائج.</td></tr>}
                {rows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--line2)' }}>
                    {r.cells.map((cell, j) => <td key={j} style={{ padding: '6px 8px' }}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <ShareButtons summary={summary} />
      </main>
    </AppShell>
  );
}
