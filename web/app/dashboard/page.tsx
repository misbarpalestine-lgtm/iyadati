import Link from 'next/link';
import { CalendarCheck, UserCheck, Hourglass, Stethoscope, CalendarX, RefreshCcw, CheckCircle2, Users, Timer, Gauge, CalendarClock, Bell, Zap, CalendarPlus, UserPlus, ListOrdered, Clock, CalendarDays } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { dashboard, listByStatus } from '@/lib/dashboard';
import { shellData } from '@/lib/shell';
import AppShell from '@/app/ui/AppShell';
import { Kpi, Donut, DoctorCard, PageHead, Empty, ar } from '@/app/ui/parts';
import { frontStateAction } from './actions';
import AutoRefresh from '@/app/doctor/AutoRefresh';

export const dynamic = 'force-dynamic';
const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا' };
const LIST_T: Record<string, string> = { total: 'كل مواعيد اليوم', attended: 'اللي حضروا', waiting: 'بانتظار الطبيب', in_room: 'داخل المعاينة', cancelled: 'الملغاة', done: 'المكتملة', remaining: 'المتبقية', no_show: 'ما إجوا' };

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const tzToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date());
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? '') ? sp.day! : tzToday;
  const [d, sh, list] = await Promise.all([dashboard(m.uid, m.clinicId, day), shellData(m), sp.list ? listByStatus(m.uid, m.clinicId, day, sp.list) : Promise.resolve(null)]);
  const q = (k: string) => `/dashboard?day=${day}&list=${k}#list`;
  const k = d.k;
  return (
    <AppShell me={m} day={day}>
      <AutoRefresh />
      <PageHead title={sh.clinicName || 'نظرة عامة على المركز الطبي'} sub="متابعة المواعيد والأطباء وحركة المرضى لحظة بلحظة">
        <span className={`pill ${d.docsAvail > 0 ? 't-mint' : 't-gray'}`} style={{ fontSize: 14, padding: '8px 14px' }}>● {d.isToday ? (d.docsAvail > 0 ? 'المركز يعمل' : 'ما في أطباء متاحين هلّق') : 'يوم غير اليوم'}</span>
      </PageHead>
      <div className="dash">
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <section className="kpis" aria-label="الأرقام الرئيسية">
            <Kpi hl label="مواعيد اليوم" value={k.total} icon={<CalendarCheck size={22} />} href={q('total')} delta={d.y ? { now: k.total, prev: d.y.total } : null} />
            <Kpi label="حضروا اليوم" value={k.attended} icon={<UserCheck size={22} />} tone="mint" href={q('attended')} delta={d.y ? { now: k.attended, prev: d.y.attended } : null} />
            <Kpi label="بانتظار الطبيب" value={k.waiting} icon={<Hourglass size={22} />} tone="orange" href={q('waiting')} />
            <Kpi label="داخل المعاينة" value={k.in_room} icon={<Stethoscope size={22} />} tone="cyan" href={q('in_room')} />
            <Kpi label="مواعيد ملغاة" value={k.cancelled} icon={<CalendarX size={22} />} tone="coral" href={q('cancelled')} delta={d.y ? { now: k.cancelled, prev: d.y.cancelled } : null} />
            <Kpi label="مواعيد مستعادة" value={k.recovered} icon={<RefreshCcw size={22} />} tone="mint" href="/recovery" delta={d.y ? { now: k.recovered, prev: d.y.recovered } : null} />
          </section>
          <section className="kpis k5" aria-label="أرقام إضافية">
            <Kpi label="مواعيد مكتملة" value={k.done} icon={<CheckCircle2 size={22} />} tone="mint" href={q('done')} />
            <Kpi label="الأطباء المتاحون" value={`${ar(d.docsAvail)} من ${ar(d.docsOnDuty)}`} icon={<Users size={22} />} tone="primary" sub="داومين اليوم ومش بإجازة" />
            <Kpi label="متوسط وقت الانتظار" value={d.avgWait === null ? null : `${ar(d.avgWait)} د`} icon={<Timer size={22} />} tone="orange" sub={d.avgWait === null ? 'بدها وصول ودخول مسجّلين' : `من ${ar(d.avgWaitN)} مريض`} />
            <Kpi label="نسبة إشغال المواعيد" value={d.occupancy === null ? null : `${ar(d.occupancy)}٪`} icon={<Gauge size={22} />} tone="cyan" sub={d.capacity ? `${ar(d.booked)} من ${ar(d.capacity)} خانة` : 'ما في دوام'} />
            <Kpi label="المواعيد المتبقية" value={k.remaining} icon={<CalendarClock size={22} />} tone="gray" href={q('remaining')} />
          </section>
          {list && (
            <section className="panel" id="list" aria-label={LIST_T[sp.list!] ?? 'قائمة'}>
              <div className="panel-h"><h2 className="spacer">{LIST_T[sp.list!]}</h2><Link className="btn ghost sm" href={`/dashboard?day=${day}`}>سكّر</Link></div>
              {list.length === 0 ? <Empty>ما في مواعيد.</Empty> : (
                <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>الوقت</th><th>المريض</th><th>الطبيب</th><th>الحالة</th><th>الدور</th><th /></tr></thead><tbody>
                  {list.map((a) => <tr key={a.id}><td dir="ltr" style={{ textAlign: 'start' }}>{a.time}</td><td>{a.patient}</td><td>{a.doctor}</td><td><span className={`pill s-${a.status}`}>{ST[a.status]}</span></td><td>{a.queue_no ? ar(a.queue_no) : '—'}</td>
                    <td><Link className="btn ghost sm" href={`/reception?doctor=${a.doctor_id}&day=${day}&appt=${a.id}`}>التفاصيل</Link></td></tr>)}
                </tbody></table></div>
              )}
            </section>
          )}
          <section className="panel" aria-label="حالة الأطباء اليوم">
            <div className="panel-h"><Stethoscope size={20} style={{ color: 'var(--c-primary)' }} /><div className="spacer"><h2>حالة الأطباء اليوم</h2><div className="muted">مواعيد وأحمال العمل الحالية لكل طبيب</div></div>
              <Link className="btn ghost sm" href={`/calendar?day=${day}`}><CalendarDays size={16} />عرض الجدول الكامل</Link></div>
            <div className="panel-b"><div className="docs">
              {d.doctors.map((doc) => (
                <DoctorCard key={doc.id} d={doc} day={day} actions={d.isToday ? (
                  <>
                    <Link href={`/reception?doctor=${doc.id}&day=${day}`}>يوم الطبيب بالاستقبال</Link>
                    <Link href={`/queue?doctor=${doc.id}`}>إدارة دوره</Link>
                    {(['late', 'break', 'available'] as const).map((s) => (
                      <form key={s} action={frontStateAction}><input type="hidden" name="doctor" value={doc.id} /><input type="hidden" name="state" value={s} />{s !== 'available' && <input type="hidden" name="minutes" value={s === 'late' ? '15' : '20'} />}
                        <button>{s === 'late' ? 'سجّل تأخير ١٥ د' : s === 'break' ? 'استراحة ٢٠ د' : 'رجع متاح'}</button></form>
                    ))}
                  </>) : undefined} />
              ))}
              {d.doctors.length === 0 && <Empty>ما في أطباء مضافين.</Empty>}
            </div></div>
          </section>
        </div>
        <aside style={{ display: 'grid', gap: 16 }}>
          <section className="panel" aria-label="جدول اليوم">
            <div className="panel-h"><CalendarDays size={20} style={{ color: 'var(--c-primary)' }} /><h2>جدول اليوم</h2></div>
            <div className="panel-b">
              <Donut total={k.total + k.cancelled} label="موعد" parts={[
                { key: 'done', label: 'خلصوا', value: k.done, color: '#6FCF97', href: q('done') },
                { key: 'in_room', label: 'داخل المعاينة', value: k.in_room, color: '#2F80ED', href: q('in_room') },
                { key: 'waiting', label: 'بالانتظار', value: k.waiting, color: '#F2994A', href: q('waiting') },
                { key: 'remaining', label: 'متبقية', value: k.remaining, color: '#56CCF2', href: q('remaining') },
                { key: 'cancelled', label: 'ملغاة', value: k.cancelled, color: '#EB5757', href: q('cancelled') },
                { key: 'no_show', label: 'ما إجوا', value: k.no_show, color: '#9AA8B8', href: q('no_show') },
              ]} />
              <p className="muted" style={{ margin: '8px 0 0' }}>كل موعد محسوب بفئة وحدة بس.</p>
            </div>
          </section>
          <section className="panel" aria-label="تنبيهات اليوم">
            <div className="panel-h"><Bell size={20} style={{ color: 'var(--c-orange)' }} /><h2>تنبيهات اليوم</h2></div>
            <div className="panel-b">
              {sh.alerts.length === 0 ? <Empty>ما في تنبيهات هلّق.</Empty> : sh.alerts.map((a, i) => <Link key={i} href={a.href} className={`alert-i t-${a.tone}`}>{a.text}<span style={{ marginInlineStart: 'auto' }}>‹</span></Link>)}
            </div>
          </section>
          <section className="panel" aria-label="إجراءات سريعة">
            <div className="panel-h"><Zap size={20} style={{ color: 'var(--c-primary)' }} /><h2>إجراءات سريعة</h2></div>
            <div className="panel-b qa">
              <Link className="main-a" href={`/dashboard?day=${day}&book=1`}><CalendarPlus size={26} />حجز موعد</Link>
              <Link href="/patients?new=1"><UserPlus size={26} />إضافة مريض</Link>
              <Link href="/waitlist"><Clock size={26} />قائمة الانتظار</Link>
              <Link href="/queue"><ListOrdered size={26} />إدارة الدور</Link>
            </div>
          </section>
        </aside>
      </div>
    </AppShell>
  );
}
