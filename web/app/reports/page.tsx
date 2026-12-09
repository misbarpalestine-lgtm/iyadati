import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { stats } from '@/lib/reports_stats';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Kpi, Empty, ar } from '@/app/ui/parts';
import { CalendarCheck, UserCheck, CalendarX, RefreshCcw, Gauge, Timer, Clock, Smartphone } from 'lucide-react';

export const dynamic = 'force-dynamic';
const TZ = 'Asia/Hebron';
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const P = (v: number | null) => (v === null ? null : `${ar(v)}٪`);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const d0 = new Date(today + 'T12:00:00Z'); d0.setUTCDate(d0.getUTCDate() - 29);
  let from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : d0.toISOString().slice(0, 10);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to! : today;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 93) { const x = new Date(to + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 93); from = x.toISOString().slice(0, 10); }
  const group = (['day', 'week', 'month'] as const).find((g) => g === sp.group) ?? 'day';
  const status = ['booked', 'arrived', 'in_room', 'done', 'cancelled', 'no_show'].includes(sp.status ?? '') ? sp.status : undefined;
  const opts = await asUser(m.uid, async (c) => (await c.query<{ id: string; full_name: string; specialty: string | null; dep: string | null }>(
    'select d.id, d.full_name, d.specialty, dp.name dep from doctors d left join departments dp on dp.id = d.department_id where d.clinic_id = $1 order by d.full_name', [m.clinicId])).rows);
  const r = await stats(m.uid, m.clinicId, { from, to, doctor: sp.doctor || undefined, spec: sp.spec, dep: sp.dep, status, group });
  const t = r.tot;
  const attRate = pct(t.attended, t.attended + t.no_show);
  const occ = pct(r.booked, r.capacity);
  const resolved = r.offers.accepted + r.offers.declined + r.offers.expired + r.offers.lost;
  const maxS = Math.max(1, ...r.series.map((s) => s.total + s.cancelled));
  return (
    <AppShell me={m}>
      <PageHead title="التقارير والأداء" sub={`من ${from} لـ ${to} — كل الأرقام من القاعدة مباشرة`} />
      <form className="filters panel" style={{ padding: 12 }} action="/reports" aria-label="تصفية التقارير">
        <div><label htmlFor="rf">من</label><input id="rf" type="date" name="from" defaultValue={from} /></div>
        <div><label htmlFor="rt">لـ</label><input id="rt" type="date" name="to" defaultValue={to} /></div>
        <div><label htmlFor="rd">الطبيب</label><select id="rd" name="doctor" defaultValue={sp.doctor ?? ''}><option value="">الكل</option>{opts.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></div>
        <div><label htmlFor="rs">التخصص</label><select id="rs" name="spec" defaultValue={sp.spec ?? ''}><option value="">الكل</option>{[...new Set(opts.map((d) => d.specialty).filter(Boolean))].map((s) => <option key={s!}>{s}</option>)}</select></div>
        <div><label htmlFor="rp">القسم</label><select id="rp" name="dep" defaultValue={sp.dep ?? ''}><option value="">الكل</option>{[...new Set(opts.map((d) => d.dep).filter(Boolean))].map((s) => <option key={s!}>{s}</option>)}</select></div>
        <div><label htmlFor="rst">الحالة</label><select id="rst" name="status" defaultValue={status ?? ''}><option value="">الكل</option><option value="booked">محجوز</option><option value="done">خلص</option><option value="cancelled">ملغي</option><option value="no_show">ما إجا</option><option value="arrived">واصل</option></select></div>
        <div><label htmlFor="rg">التجميع</label><select id="rg" name="group" defaultValue={group}><option value="day">يومي</option><option value="week">أسبوعي</option><option value="month">شهري</option></select></div>
        <button className="btn sm">اعرض</button>
      </form>
      <section className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', marginTop: 12 }} aria-label="المؤشرات">
        <Kpi hl label="المواعيد" value={t.total} icon={<CalendarCheck size={22} />} sub="كل شي مش ملغي" />
        <Kpi label="نسبة الحضور" value={P(attRate)} icon={<UserCheck size={22} />} tone="mint" sub="حضروا ÷ (حضروا + ما إجوا)" />
        <Kpi label="الملغاة" value={t.cancelled} icon={<CalendarX size={22} />} tone="coral" />
        <Kpi label="المستعادة" value={t.recovered} icon={<RefreshCcw size={22} />} tone="mint" sub="انحجزت من عرض استعادة" />
        <Kpi label="نسبة الإشغال" value={P(occ)} icon={<Gauge size={22} />} tone="cyan" sub={r.capacity ? `${ar(r.booked)} من ${ar(r.capacity)} خانة دوام` : 'ما في دوام بالمدى'} />
        <Kpi label="متوسط الانتظار" value={t.wait_n ? `${ar(t.avg_wait)} د` : null} icon={<Timer size={22} />} tone="orange" sub={t.wait_n ? `من الوصول للدخول (${ar(t.wait_n)} مريض)` : 'ما في وصول ودخول مسجّلين'} />
        <Kpi label="بقائمة الانتظار هلّق" value={r.waiting} icon={<Clock size={22} />} tone="gray" />
        <Kpi label="حجوزات من التطبيق" value={t.src_public} icon={<Smartphone size={22} />} tone="primary" sub={`استقبال: ${ar(t.src_reception)} · طوارئ: ${ar(t.src_er)}`} />
      </section>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))', gap: 16, marginTop: 16, alignItems: 'start' }}>
        <section className="panel" aria-label="المواعيد عبر الزمن">
          <div className="panel-h"><h2>المواعيد عبر الزمن</h2></div>
          <div className="panel-b">
            {r.series.length === 0 ? <Empty>ما في بيانات.</Empty> : (
              <div role="img" aria-label="رسم المواعيد" style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 180, overflowX: 'auto', paddingBottom: 4 }}>
                {r.series.map((s) => (
                  <div key={s.k} title={`${s.k}: ${s.total} موعد، ${s.cancelled} ملغي`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, minWidth: 18 }}>
                    <div style={{ width: 14, height: (s.cancelled / maxS) * 150, background: 'var(--c-coral)', borderRadius: '4px 4px 0 0' }} />
                    <div style={{ width: 14, height: (s.total / maxS) * 150, background: 'var(--c-primary)', borderRadius: s.cancelled ? 0 : '4px 4px 0 0' }} />
                    <span style={{ fontSize: 9, color: 'var(--c-muted)' }} dir="ltr">{s.k.slice(5)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="cal-legend"><span><i className="sw" style={{ background: 'var(--c-primary)' }} />مواعيد</span><span><i className="sw" style={{ background: 'var(--c-coral)' }} />ملغاة</span></div>
          </div>
        </section>
        <section className="panel" aria-label="عروض الاستعادة">
          <div className="panel-h"><h2>عروض الاستعادة</h2></div>
          <div className="panel-b"><dl className="kv">
            <dt>انقبلت</dt><dd>{ar(r.offers.accepted)}</dd><dt>انرفضت</dt><dd>{ar(r.offers.declined)}</dd><dt>انتهت مهلتها</dt><dd>{ar(r.offers.expired)}</dd><dt>راحت لغيره</dt><dd>{ar(r.offers.lost)}</dd>
            <dt>نسبة النجاح</dt><dd>{resolved >= 5 ? P(pct(r.offers.accepted, resolved)) : 'بدها ٥ عروض منتهية على الأقل'}</dd>
          </dl></div>
        </section>
      </div>
      <section className="panel" style={{ marginTop: 16 }} aria-label="أداء جدول كل طبيب">
        <div className="panel-h"><h2>أداء جدول كل طبيب</h2></div>
        <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>الطبيب</th><th>مواعيد</th><th>حضروا</th><th>ما إجوا</th><th>ملغاة</th><th>مستعادة</th><th>الإشغال</th><th>الحضور</th></tr></thead><tbody>
          {r.per.map((d) => <tr key={d.id}><td>{d.name}</td><td>{ar(d.total)}</td><td>{ar(d.attended)}</td><td>{ar(d.no_show)}</td><td>{ar(d.cancelled)}</td><td>{ar(d.recovered)}</td><td>{P(pct(d.total, d.capacity)) ?? '—'}</td><td>{P(pct(d.attended, d.attended + d.no_show)) ?? '—'}</td></tr>)}
        </tbody></table></div>
      </section>
      <details className="panel" style={{ marginTop: 16, padding: 16 }}><summary style={{ fontWeight: 800 }}>طريقة حساب كل مؤشر</summary>
        <ul style={{ lineHeight: 1.9 }}>
          <li><b>المواعيد:</b> كل موعد بالمدى حالته مش «ملغي».</li>
          <li><b>نسبة الحضور:</b> (واصل + جوّا + خلص) ÷ (نفسهم + «ما إجا»). المواعيد الجاية ما بتدخل.</li>
          <li><b>نسبة الإشغال:</b> المواعيد ÷ عدد خانات الدوام بالمدى (حسب جدول كل طبيب، ناقص الإجازات والمغادرات).</li>
          <li><b>متوسط الانتظار:</b> من وقت تسجيل الوصول لوقت الدخول. بيبلش يتسجل من تحديث ٢٠٢٦-١٢-٠٩؛ القديم ما إله وقت وصول.</li>
          <li><b>المستعادة:</b> مواعيد مصدرها عرض استعادة انقبل.</li>
          <li><b>حجوزات من التطبيق:</b> مصدرها صفحة الحجز العامة (الكود).</li>
        </ul>
      </details>
    </AppShell>
  );
}
