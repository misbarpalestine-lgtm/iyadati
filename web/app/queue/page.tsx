import Link from 'next/link';
import { ArrowUp, ArrowDown, PhoneCall, CheckCircle2, UserCheck } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { getContext } from '@/lib/reception';
import { queueFor } from '@/lib/queue';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import AutoRefresh from '@/app/doctor/AutoRefresh';
import { qCallNext, qArrive, qDone, qSwap, qState } from './actions';

export const dynamic = 'force-dynamic';
const STATE: Record<string, string> = { available: 'متاح', late: 'متأخر', break: 'استراحة' };

export default async function QueuePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const ctx = (await getContext(m.uid))!;
  const docId = ctx.doctors.find((d) => d.id === sp.doctor)?.id ?? ctx.doctors[0]?.id;
  const q = docId ? await queueFor(m.uid, m.clinicId, docId) : null;
  const H = ({ id }: { id?: string }) => <><input type="hidden" name="doctor" value={docId} />{id && <input type="hidden" name="id" value={id} />}</>;
  return (
    <AppShell me={m}>
      <AutoRefresh seconds={20} />
      <PageHead title="إدارة الدور" sub="المريض الحالي، اللي بعده، والمنتظرين — لكل طبيب" />
      <nav className="tabs" aria-label="أطباء الدور" style={{ paddingTop: 0, marginBottom: 12 }}>
        {ctx.doctors.map((d) => <Link key={d.id} href={`/queue?doctor=${d.id}`} className="tab" aria-current={d.id === docId ? 'page' : undefined}>{d.full_name}</Link>)}
      </nav>
      {sp.err && <div className="err" role="alert">{sp.err}</div>}
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      {!q ? <Empty>ما في أطباء.</Empty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 16, marginTop: 12, alignItems: 'start' }}>
          <section className="panel" aria-label="المريض الحالي">
            <div className="panel-h"><h2 className="spacer">{q.doc.full_name}{q.doc.room ? ` · غرفة ${q.doc.room}` : ''}</h2><span className={`pill ${q.doc.state === 'available' ? 't-mint' : 't-orange'}`}>{STATE[q.doc.state]}</span></div>
            <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
              <div style={{ background: 'var(--c-cyan-soft)', borderRadius: 14, padding: 16 }}>
                <div className="muted">جوّا هلّق</div>
                {q.current ? <>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>{q.current.patient}</div>
                  <div>رقم الدور <b style={{ fontSize: 26 }}>{q.current.queue_no ? ar(q.current.queue_no) : '—'}</b> · دخل <span dir="ltr">{q.current.called ?? '—'}</span>{q.current.room_min !== null && <> · من {ar(q.current.room_min)} د</>}</div>
                </> : <div style={{ fontWeight: 700 }}>ما في حدا جوّا</div>}
              </div>
              <div className="muted">اللي بعده: <b style={{ color: 'var(--c-text)' }}>{q.waiting[0] ? `${q.waiting[0].patient} (دور ${ar(q.waiting[0].queue_no ?? 0)})` : '—'}</b></div>
              <form action={qCallNext}><H /><button className="btn" style={{ width: '100%', justifyContent: 'center', minHeight: 52 }} disabled={!q.current && !q.waiting.length}><PhoneCall size={18} />{q.current ? (q.waiting.length ? 'خلص — نادي اللي بعده' : 'خلص') : 'نادي أول واحد'}</button></form>
              {q.current && <form action={qDone}><H id={q.current.id} /><button className="btn ghost sm"><CheckCircle2 size={16} />إنهاء المعاينة بدون مناداة</button></form>}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[['late', '15', 'سجّل تأخير ١٥ د'], ['break', '20', 'استراحة ٢٠ د'], ['available', '', 'رجع متاح']].map(([st, mi, lb]) => (
                  <form key={st} action={qState}><H /><input type="hidden" name="state" value={st} />{mi && <input type="hidden" name="minutes" value={mi} />}<button className="btn ghost sm">{lb}</button></form>
                ))}
              </div>
              <div className="muted">خلص اليوم: {ar(q.done.length)}</div>
            </div>
          </section>
          <section className="panel" aria-label="المنتظرون">
            <div className="panel-h"><h2 className="spacer">بالدور</h2><span className="pill t-orange">{ar(q.waiting.length)}</span></div>
            {q.waiting.length === 0 ? <Empty>ما في حدا واصل.</Empty> : (
              <table className="tbl"><thead><tr><th>الدور</th><th>المريض</th><th>وصل</th><th>بيستنى</th><th>الترتيب</th></tr></thead><tbody>
                {q.waiting.map((w, i) => (
                  <tr key={w.id}><td><b style={{ fontSize: 18 }}>{w.queue_no ? ar(w.queue_no) : '—'}</b></td><td>{w.patient}</td><td dir="ltr" style={{ textAlign: 'start' }}>{w.arrived ?? '—'}</td>
                    <td>{w.wait_min !== null ? <span className={w.wait_min > 45 ? 'pill t-coral' : ''}>{ar(w.wait_min)} د</span> : '—'}</td>
                    <td style={{ display: 'flex', gap: 4 }}>
                      <form action={qSwap}><H id={w.id} /><input type="hidden" name="dir" value="-1" /><button className="icon-btn" disabled={i === 0} aria-label={`قدّم ${w.patient}`}><ArrowUp size={16} /></button></form>
                      <form action={qSwap}><H id={w.id} /><input type="hidden" name="dir" value="1" /><button className="icon-btn" disabled={i === q.waiting.length - 1} aria-label={`أخّر ${w.patient}`}><ArrowDown size={16} /></button></form>
                    </td></tr>
                ))}
              </tbody></table>
            )}
            <p className="muted" style={{ padding: '0 16px' }}>تعديل الترتيب بيبدّل رقمين متجاورين بس، وكل تعديل بينسجل.</p>
          </section>
          <section className="panel" aria-label="المتأخرون والجايين">
            <div className="panel-h"><h2 className="spacer">لسا ما وصلوا</h2></div>
            {q.late.length + q.upcoming.length === 0 ? <Empty>ما في.</Empty> : [...q.late, ...q.upcoming].map((a) => (
              <div key={a.id} className="row">
                <span dir="ltr" className="time">{a.time}</span><span className="spacer">{a.patient}</span>
                {q.late.includes(a) && <span className="pill t-orange">متأخر</span>}
                <form action={qArrive}><H id={a.id} /><button className="btn sm" aria-label={`سجّل وصول ${a.patient}`}><UserCheck size={15} />وصل</button></form>
              </div>
            ))}
          </section>
        </div>
      )}
    </AppShell>
  );
}
