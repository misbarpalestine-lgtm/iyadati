import Link from 'next/link';
import { MessageCircle, CalendarDays } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { listNewBookings, listBookings } from '@/lib/reception';
import { waLink } from '@/lib/phone';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import { markSeen } from './actions';

export const dynamic = 'force-dynamic';
const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', no_show: 'ما إجا' };
const PERIOD_AR: Record<string, string> = { day: 'اليوم', week: 'الأسبوع', month: 'الشهر' };

export default async function NewBookingsPage({ searchParams }: { searchParams: Promise<{ view?: string; period?: string }> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const showAll = sp.view === 'all';
  const period = (['day', 'week', 'month'].includes(sp.period || '') ? sp.period : 'day') as 'day' | 'week' | 'month';

  const newRows = !showAll ? await listNewBookings(m.uid, m.clinicId) : null;
  const allRows = showAll ? await listBookings(m.uid, m.clinicId, period) : null;

  return (
    <AppShell me={m}>
      <PageHead title="الحجوزات الجديدة" sub={showAll ? 'كل الحجوزات (مش بس الجديدة)، مرتبطة بالفترة المختارة' : 'حجوزات صارت من الصفحة العامة (المريض حجز لحاله) ولسا ما انشافت'}>
        <Link className="btn ghost sm" href={showAll ? '/reception/new' : `/reception/new?view=all&period=${period}`} aria-label="كل الحجوزات"><CalendarDays size={15} />{showAll ? 'الجديدة بس' : 'كل الحجوزات'}</Link>
      </PageHead>

      {showAll && (
        <nav className="tabs" aria-label="الفترة" style={{ marginTop: 12 }}>
          {(['day', 'week', 'month'] as const).map((p) => (
            <Link key={p} className="tab" href={`/reception/new?view=all&period=${p}`} aria-current={period === p ? 'page' : undefined}>{PERIOD_AR[p]}</Link>
          ))}
        </nav>
      )}

      {!showAll && (newRows!.length === 0 ? <Empty>ما في حجوزات جديدة.</Empty> : (
        <section className="panel" style={{ marginTop: 12 }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl"><thead><tr><th>#</th><th>المريض</th><th>الطبيب</th><th>موعده</th><th>انحجز</th><th>إجراءات</th></tr></thead><tbody>
              {newRows!.map((r, i) => (
                <tr key={r.id}>
                  <td>{ar(i + 1)}</td>
                  <td><b>{r.patient_name}</b><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{r.phone}</div></td>
                  <td>{r.doctor_name}</td>
                  <td dir="ltr" style={{ textAlign: 'start' }}>{r.day} {r.time}</td>
                  <td dir="ltr" style={{ textAlign: 'start' }} className="muted">{r.created_at}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <a className="btn ghost sm" href={waLink(r.phone, `مرحبا ${r.patient_name}، تأكدنا موعدك عند ${r.doctor_name}.`)} target="_blank" rel="noopener noreferrer" aria-label={`واتساب ${r.patient_name}`}><MessageCircle size={15} /></a>{' '}
                    <Link className="btn ghost sm" href={`/reception?doctor=${r.doctor_id}&day=${r.day}`}>شوف بالاستقبال</Link>{' '}
                    <form action={markSeen} style={{ display: 'inline' }}><input type="hidden" name="id" value={r.id} /><button className="btn sm" aria-label={`شفت حجز ${r.patient_name}`}>شفتها</button></form>
                  </td>
                </tr>
              ))}
            </tbody></table>
          </div>
        </section>
      ))}

      {showAll && (allRows!.length === 0 ? <Empty>ما في حجوزات بهالفترة.</Empty> : (
        <section className="panel" style={{ marginTop: 12 }}>
          <div className="card-h"><h2 className="spacer">عدد الحجوزات</h2><span className="muted">{ar(allRows!.length)}</span></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl"><thead><tr><th>#</th><th>المريض</th><th>الطبيب</th><th>موعده</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
              {allRows!.map((r, i) => (
                <tr key={r.id}>
                  <td>{ar(i + 1)}</td>
                  <td><b>{r.patient_name}</b><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{r.phone}</div></td>
                  <td>{r.doctor_name}</td>
                  <td dir="ltr" style={{ textAlign: 'start' }}>{r.day} {r.time}</td>
                  <td><span className={`pill s-${r.status}`}>{ST[r.status] ?? r.status}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Link className="btn ghost sm" href={`/reception?doctor=${r.doctor_id}&day=${r.day}`}>شوف بالاستقبال</Link>
                  </td>
                </tr>
              ))}
            </tbody></table>
          </div>
        </section>
      ))}
    </AppShell>
  );
}
