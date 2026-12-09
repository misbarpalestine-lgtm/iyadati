import Link from 'next/link';
import { CalendarX, Sparkles, Send, RefreshCcw, ThumbsDown, TimerOff, Percent } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getOpenOffers } from '@/lib/reception';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Kpi, Empty, ar } from '@/app/ui/parts';
import OfferCard from '@/app/reception/OfferCard';
import AutoRefresh from '@/app/doctor/AutoRefresh';

export const dynamic = 'force-dynamic';
const ST: Record<string, [string, string]> = { draft: ['مسودة', 's-offer'], pending: ['معلّق', 's-offer'], accepted: ['انقبل', 't-mint'], declined: ['انرفض', 't-coral'], expired: ['انتهت المهلة', 't-gray'], lost: ['راح لغيره', 't-gray'] };

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const data = await asUser(m.uid, async (c) => {
    const tz = (await c.query<{ timezone: string }>('select timezone from clinics where id = $1', [m.clinicId])).rows[0].timezone;
    const k = (await c.query(
      `select (select count(*)::int from appointments where clinic_id = $1 and status = 'cancelled' and (starts_at at time zone $2)::date = (now() at time zone $2)::date) cancelled_today,
              count(*) filter (where status = 'draft')::int drafts, count(*) filter (where status = 'pending')::int pending,
              count(*) filter (where status = 'accepted' and (offered_at at time zone $2)::date = (now() at time zone $2)::date)::int accepted_today,
              count(*) filter (where status = 'declined' and (offered_at at time zone $2)::date = (now() at time zone $2)::date)::int declined_today,
              count(*) filter (where status = 'expired' and (offered_at at time zone $2)::date = (now() at time zone $2)::date)::int expired_today,
              count(*) filter (where status = 'accepted')::int acc_all, count(*) filter (where status in ('accepted','declined','expired','lost'))::int resolved_all
         from slot_offers where clinic_id = $1`, [m.clinicId, tz])).rows[0];
    const recent = (await c.query<{ id: string; status: string; patient: string; doctor: string; at: string; offered: string }>(
      `select o.id, o.status, p.full_name patient, d.full_name doctor, to_char(a.starts_at at time zone $2, 'MM-DD HH24:MI') as at, to_char(o.offered_at at time zone $2, 'MM-DD HH24:MI') offered
         from slot_offers o join waiting_list w on w.id = o.waiting_id join patients p on p.id = w.patient_id join appointments a on a.id = o.cancelled_appointment_id join doctors d on d.id = a.doctor_id
        where o.clinic_id = $1 and o.status not in ('draft','pending') order by o.offered_at desc limit 30`, [m.clinicId, tz])).rows;
    // فرص بدون عرض: مواعيد ملغاة جاية ما إلها عرض مفتوح، مع عدد المنتظرين لنفس الطبيب ونفس اليوم
    const gaps = (await c.query<{ id: string; doctor: string; at: string; mins: number; eligible: number }>(
      `select a.id, d.full_name doctor, to_char(a.starts_at at time zone $2, 'YYYY-MM-DD HH24:MI') as at, (extract(epoch from a.ends_at - a.starts_at)/60)::int mins,
              (select count(*)::int from waiting_list w where w.doctor_id = a.doctor_id and w.wanted_date = (a.starts_at at time zone $2)::date and w.status = 'waiting') eligible
         from appointments a join doctors d on d.id = a.doctor_id
        where a.clinic_id = $1 and a.status = 'cancelled' and a.starts_at > now()
          and not exists (select 1 from slot_offers o where o.cancelled_appointment_id = a.id and o.status in ('draft','pending','accepted'))
          and not exists (select 1 from appointments b where b.doctor_id = a.doctor_id and b.status <> 'cancelled' and tstzrange(b.starts_at,b.ends_at) && tstzrange(a.starts_at,a.ends_at))
        order by a.starts_at limit 20`, [m.clinicId, tz])).rows;
    return { k, recent, gaps };
  });
  const offers = await getOpenOffers(m.uid, m.clinicId);
  const k = data.k;
  const rate = k.resolved_all >= 5 ? Math.round((k.acc_all / k.resolved_all) * 100) : null;
  return (
    <AppShell me={m}>
      <AutoRefresh seconds={15} />
      <PageHead title="مركز استعادة المواعيد" sub="موعد انلغى ← بينعرض على أول منتظر ← ١٠ دقايق للرد ← أول قبول بياخده" />
      {sp.err && <div className="err" role="alert">{sp.err}</div>}
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      <section className="kpis" aria-label="أرقام الاستعادة" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>
        <Kpi label="ملغاة اليوم" value={k.cancelled_today} icon={<CalendarX size={22} />} tone="coral" />
        <Kpi label="فرص جاهزة (مسودة)" value={k.drafts} icon={<Sparkles size={22} />} tone="primary" />
        <Kpi label="عروض نشطة" value={k.pending} icon={<Send size={22} />} tone="orange" />
        <Kpi hl label="مستعادة اليوم" value={k.accepted_today} icon={<RefreshCcw size={22} />} />
        <Kpi label="مرفوضة اليوم" value={k.declined_today} icon={<ThumbsDown size={22} />} tone="coral" />
        <Kpi label="منتهية اليوم" value={k.expired_today} icon={<TimerOff size={22} />} tone="gray" />
        <Kpi label="نسبة النجاح" value={rate === null ? null : `${ar(rate)}٪`} icon={<Percent size={22} />} tone="mint" sub={rate === null ? 'بدها ٥ عروض منتهية على الأقل' : `${ar(k.acc_all)} من ${ar(k.resolved_all)} عرض`} />
      </section>
      <p className="muted">المؤشرات المالية (قيمة المواعيد المستعادة) مش معروضة: ما في نظام مالي بالمشروع لهلّق.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))', gap: 16, marginTop: 12, alignItems: 'start' }}>
        <section className="panel" aria-label="العروض المفتوحة">
          <div className="panel-h"><h2>العروض المفتوحة</h2></div>
          <div className="panel-b">
            {offers.length === 0 ? <Empty>ما في عروض مفتوحة هلّق.</Empty> : offers.map((o) => (
              <OfferCard key={o.id} o={{ ...o, expires_at: o.expires_at ? new Date(o.expires_at).toISOString() : null }} doctor="" day={o.day} back="/recovery" />
            ))}
            <p className="muted">المؤقت محسوب من وقت الانتهاء المخزّن بالخادم — بيبلش بس بعد «انبعت»، وما بيرجع من الأول لما تحدّث الصفحة.</p>
          </div>
        </section>
        <section className="panel" aria-label="مواعيد شاغرة بدون عرض">
          <div className="panel-h"><h2>مواعيد شاغرة بدون عرض</h2></div>
          {data.gaps.length === 0 ? <Empty>ما في.</Empty> : data.gaps.map((g) => (
            <div key={g.id} className="row"><span dir="ltr">{g.at}</span><span className="spacer">{g.doctor} · {ar(g.mins)} د</span>
              <span className={`pill ${g.eligible ? 't-orange' : 't-gray'}`}>{g.eligible ? `${ar(g.eligible)} منتظر مؤهل` : 'ما في منتظرين'}</span></div>
          ))}
          <p className="muted" style={{ padding: '0 16px 12px' }}>المحرك بيجهّز العرض لحاله لما في منتظر لنفس الطبيب ونفس اليوم. ضيف منتظرين من <Link href="/waitlist">قائمة الانتظار</Link>.</p>
        </section>
        <section className="panel" aria-label="سجل العروض">
          <div className="panel-h"><h2>آخر العروض</h2></div>
          {data.recent.length === 0 ? <Empty>ما في سجل.</Empty> : (
            <table className="tbl"><thead><tr><th>الموعد</th><th>الطبيب</th><th>المريض</th><th>النتيجة</th></tr></thead><tbody>
              {data.recent.map((r) => <tr key={r.id}><td dir="ltr" style={{ textAlign: 'start' }}>{r.at}</td><td>{r.doctor}</td><td>{r.patient}</td><td><span className={`pill ${ST[r.status][1]}`}>{ST[r.status][0]}</span></td></tr>)}
            </tbody></table>
          )}
        </section>
      </div>
    </AppShell>
  );
}
