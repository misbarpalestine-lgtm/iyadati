import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { calendar, monthCounts } from '@/lib/calendar';
import AppShell from '@/app/ui/AppShell';
import AppointmentDrawer from '@/app/ui/AppointmentDrawer';
import { PageHead, ar } from '@/app/ui/parts';
import CalGrid from './CalGrid';

export const dynamic = 'force-dynamic';
const TZ = 'Asia/Hebron';
const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const wd = (d: string) => new Intl.DateTimeFormat('ar-PS', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? '') ? sp.day! : today;
  const view = ['day', 'week', 'month'].includes(sp.view ?? '') ? sp.view! : 'day';
  const docs = await asUser(m.uid, async (c) => (await c.query<{ id: string; full_name: string; specialty: string | null; dep: string | null }>(
    'select d.id, d.full_name, d.specialty, dp.name dep from doctors d left join departments dp on dp.id = d.department_id where d.clinic_id = $1 and d.active order by dp.name nulls last, d.full_name', [m.clinicId])).rows);
  const specs = [...new Set(docs.map((d) => d.specialty).filter(Boolean))] as string[];
  const deps = [...new Set(docs.map((d) => d.dep).filter(Boolean))] as string[];
  let chosen = docs;
  if (sp.doctor) chosen = docs.filter((d) => sp.doctor!.split(',').includes(d.id));
  else if (sp.spec) chosen = docs.filter((d) => d.specialty === sp.spec);
  else if (sp.dep) chosen = docs.filter((d) => d.dep === sp.dep);
  const q = (k: Record<string, string | undefined>) => { const u = new URLSearchParams(); Object.entries({ view, day, doctor: sp.doctor, spec: sp.spec, dep: sp.dep, ...k }).forEach(([a, b]) => b && u.set(a, b)); return `/calendar?${u}`; };
  const weekStart = addDays(day, -new Date(day + 'T12:00:00Z').getUTCDay()); // الأحد
  const one = chosen[0];
  const data = view === 'day' ? await calendar(m.uid, m.clinicId, chosen.map((d) => ({ doctor: d.id, day })))
    : view === 'week' && one ? await calendar(m.uid, m.clinicId, Array.from({ length: 7 }, (_, i) => ({ doctor: one.id, day: addDays(weekStart, i) }))) : null;
  const month = day.slice(0, 7);
  const counts = view === 'month' ? await monthCounts(m.uid, m.clinicId, month, sp.doctor || sp.spec || sp.dep ? chosen.map((d) => d.id) : []) : [];
  const first = `${month}-01`; const lead = new Date(first + 'T12:00:00Z').getUTCDay();
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i - lead));
  const closeHref = q({}); const back = q({ appt: sp.appt });
  const shiftBy = view === 'day' ? 1 : view === 'week' ? 7 : 30;
  return (
    <AppShell me={m} day={day}>
      <PageHead title="تقويم المواعيد" sub={view === 'month' ? new Intl.DateTimeFormat('ar-PS', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(first + 'T12:00:00Z')) : wd(day)}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Link className="btn ghost sm" href={q({ day: addDays(day, -shiftBy) })} aria-label="السابق">→</Link>
          <Link className="btn ghost sm" href={q({ day: today })}>اليوم</Link>
          <Link className="btn ghost sm" href={q({ day: addDays(day, shiftBy) })} aria-label="التالي">←</Link>
          {(['day', 'week', 'month'] as const).map((v) => <Link key={v} className={`tab${view === v ? ' on' : ''}`} href={q({ view: v })} aria-current={view === v ? 'page' : undefined}>{v === 'day' ? 'يوم' : v === 'week' ? 'أسبوع' : 'شهر'}</Link>)}
        </div>
      </PageHead>
      <form className="filters" action="/calendar" aria-label="تصفية">
        <input type="hidden" name="view" value={view} /><input type="hidden" name="day" value={day} />
        <div><label htmlFor="f-doc">الطبيب</label><select id="f-doc" name="doctor" defaultValue={sp.doctor && !sp.doctor.includes(',') ? sp.doctor : ''}><option value="">{view === 'week' ? 'اختار طبيب' : 'كل الأطباء'}</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></div>
        <div><label htmlFor="f-spec">التخصص</label><select id="f-spec" name="spec" defaultValue={sp.spec ?? ''}><option value="">الكل</option>{specs.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="f-dep">القسم</label><select id="f-dep" name="dep" defaultValue={sp.dep ?? ''}><option value="">الكل</option>{deps.map((s) => <option key={s}>{s}</option>)}</select></div>
        <button className="btn sm">اعرض</button>
        {(sp.doctor || sp.spec || sp.dep) && <Link className="btn ghost sm" href={`/calendar?view=${view}&day=${day}`}>مسح</Link>}
      </form>
      <div className="cal-legend" aria-label="دليل الألوان">
        <span><i className="sw" style={{ background: 'var(--c-primary-soft)', border: '1px solid var(--c-primary)' }} />محجوز</span>
        <span><i className="sw" style={{ background: 'var(--c-mint-soft)', border: '1px solid var(--c-mint-text)' }} />حضر</span>
        <span><i className="sw" style={{ background: 'var(--c-cyan-soft)', border: '1px solid var(--c-cyan-text)' }} />داخل المعاينة</span>
        <span><i className="sw" style={{ background: 'var(--c-gray-soft)', border: '1px solid var(--c-muted)' }} />مكتمل</span>
        <span><i className="sw" style={{ background: 'var(--c-orange-soft)', border: '1px solid var(--c-orange-text)' }} />متأخر</span>
        <span><i className="sw" style={{ background: 'var(--c-coral-soft)', border: '1px solid var(--c-coral-text)' }} />ما إجا</span>
        <span><i className="sw" style={{ background: '#FFF8DB', border: '1px solid #C9A400' }} />عرض استعادة معلّق</span>
        <span><i className="sw" style={{ background: 'var(--c-card)', border: '1px dashed var(--c-primary)' }} />وقت متاح (اضغط للحجز)</span>
        <span><i className="sw s-off" style={{ border: '1px solid var(--c-line)' }} />إجازة/استراحة/مغادرة</span>
        <span>· الملغي ما بيظهر بالتقويم (وقته بيرجع متاح). اسحب موعد محجوز لوقت فاضي لنقله.</span>
      </div>
      {view === 'week' && !one && <div className="empty">اختار طبيب لعرض أسبوعه.</div>}
      {data && (data.cols.length ? <CalGrid data={data} weekLabels={view === 'week' ? Object.fromEntries(data.cols.map((c) => [c.day, wd(c.day)])) : undefined} /> : <div className="empty">ما في أطباء بهالتصفية.</div>)}
      {view === 'month' && (
        <>
          <div className="month" style={{ marginBottom: 4 }}>{['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map((d) => <b key={d} style={{ textAlign: 'center', fontSize: 13 }}>{d}</b>)}</div>
          <div className="month">
            {cells.map((d) => { const c = counts.find((x) => x.d === d); return (
              <Link key={d} href={q({ view: 'day', day: d })} className={`${d === today ? 'today' : ''} ${d.slice(0, 7) !== month ? 'out' : ''}`} aria-label={`${d}: ${c?.total ?? 0} موعد`}>
                <b>{ar(+d.slice(8))}</b>
                {c && c.total > 0 && <span className="pill s-booked" style={{ alignSelf: 'flex-start' }}>{ar(c.total)} موعد</span>}
                {c && c.cancelled > 0 && <span className="pill s-cancelled" style={{ alignSelf: 'flex-start' }}>{ar(c.cancelled)} ملغي</span>}
              </Link>); })}
          </div>
        </>
      )}
      {sp.appt && <AppointmentDrawer uid={m.uid} id={sp.appt} closeHref={closeHref} back={back} />}
    </AppShell>
  );
}
