import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { listNewBookings } from '@/lib/reception';
import { waLink } from '@/lib/phone';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import { markSeen } from './actions';

export const dynamic = 'force-dynamic';

export default async function NewBookingsPage() {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const rows = await listNewBookings(m.uid, m.clinicId);
  return (
    <AppShell me={m}>
      <PageHead title="الحجوزات الجديدة" sub="حجوزات صارت من الصفحة العامة (المريض حجز لحاله) ولسا ما انشافت" />
      {rows.length === 0 ? <Empty>ما في حجوزات جديدة.</Empty> : (
        <section className="panel">
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl"><thead><tr><th>#</th><th>المريض</th><th>الطبيب</th><th>موعده</th><th>انحجز</th><th>إجراءات</th></tr></thead><tbody>
              {rows.map((r, i) => (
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
      )}
    </AppShell>
  );
}
