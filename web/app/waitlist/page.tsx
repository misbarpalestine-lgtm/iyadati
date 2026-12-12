import Link from 'next/link';
import { MessageCircle, CalendarPlus } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getContext } from '@/lib/reception';
import { waLink } from '@/lib/phone';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import { wlAdd, wlRemove, wlRemoveGroup } from './actions';

export const dynamic = 'force-dynamic';
const ST: Record<string, [string, string]> = { waiting: ['بيستنى', 't-orange'], offered: ['انعرض عليه', 't-primary'] };

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const ctx = (await getContext(m.uid))!;
  const rows = await asUser(m.uid, async (c) => (await c.query<{ id: string; patient: string; phone: string; doctor: string; doctor_id: string; specialty: string | null; created: string; wanted: string; status: string; replaces: string | null; replaces_id: string | null; offer: string | null; offer_exp: Date | null }>(
    `select w.id, p.full_name patient, p.phone, d.full_name doctor, d.id doctor_id, d.specialty, to_char(w.created_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') created,
            w.wanted_date::text wanted, w.status, to_char(r.starts_at at time zone cl.timezone, 'MM-DD HH24:MI') replaces, w.replaces_appointment replaces_id,
            (select o.status from slot_offers o where o.waiting_id = w.id and o.status in ('draft','pending') limit 1) offer,
            (select o.expires_at from slot_offers o where o.waiting_id = w.id and o.status = 'pending' limit 1) offer_exp
       from waiting_list w join patients p on p.id = w.patient_id join doctors d on d.id = w.doctor_id join clinics cl on cl.id = w.clinic_id
       left join appointments r on r.id = w.replaces_appointment
      where w.clinic_id = $1 and w.status in ('waiting','offered') and ($2::uuid is null or w.doctor_id = $2) and ($3 = '' or ar_norm(p.full_name) like '%' || ar_norm($3) || '%' or p.phone like '%' || $3 || '%')
      order by w.wanted_date, d.full_name, w.created_at, w.id`, [m.clinicId, sp.doctor || null, (sp.q ?? '').trim()])).rows);
  const today = ctx.today;
  // صفوف "بدي أقرب" (نفس replaces_id) بتتجمّع بسطر واحد بدل صف لكل يوم بالمدى.
  type Row = (typeof rows)[number];
  const groups: Row[][] = [];
  const byKey = new Map<string, Row[]>();
  for (const r of rows) {
    const key = r.replaces_id ?? r.id;
    const g = byKey.get(key);
    if (g) g.push(r); else { const ng = [r]; byKey.set(key, ng); groups.push(ng); }
  }
  return (
    <AppShell me={m}>
      <PageHead title="قائمة الانتظار" sub="مرضى بدهم موعد عند طبيب بيوم معيّن — الترتيب حسب الأقدمية (نفس قواعد محرك الاستعادة)" />
      {sp.err && <div className="err" role="alert">{sp.err}</div>}
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 320px', gap: 16, alignItems: 'start' }} className="wl">
        <section className="panel">
          <form className="filters" style={{ padding: 12, margin: 0 }} action="/waitlist">
            <div><label htmlFor="wq">بحث</label><input id="wq" name="q" defaultValue={sp.q ?? ''} placeholder="اسم أو رقم" /></div>
            <div><label htmlFor="wd">الطبيب</label><select id="wd" name="doctor" defaultValue={sp.doctor ?? ''}><option value="">الكل</option>{ctx.doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></div>
            <button className="btn sm">اعرض</button>
          </form>
          {groups.length === 0 ? <Empty>القائمة فاضية.</Empty> : (
            <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>#</th><th>المريض</th><th>الطبيب</th><th>اليوم المطلوب</th><th>انضاف</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
              {groups.map((g, i) => {
                const r = g[0];
                const wantedMin = g.reduce((a, x) => (x.wanted < a ? x.wanted : a), r.wanted);
                const wantedMax = g.reduce((a, x) => (x.wanted > a ? x.wanted : a), r.wanted);
                const anyOffered = g.some((x) => x.status === 'offered');
                const offer = g.find((x) => x.offer)?.offer ?? null;
                const bookDay = wantedMin < today ? today : wantedMin;
                return (
                  <tr key={r.replaces_id ?? r.id} id={`w-${r.id}`} style={sp.id === r.id ? { outline: '2px solid var(--c-primary)' } : undefined}>
                    <td>{ar(i + 1)}</td>
                    <td><b>{r.patient}</b><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{r.phone}</div>{r.replaces && <div className="muted">بدو أقرب من موعده ({r.replaces})</div>}</td>
                    <td>{r.doctor}<div className="muted">{r.specialty ?? ''}</div></td>
                    <td dir="ltr" style={{ textAlign: 'start' }}>{wantedMin === wantedMax ? wantedMin : `${wantedMin} → ${wantedMax}`}{g.length > 1 && <div className="muted">({ar(g.length)} أيام)</div>}</td>
                    <td dir="ltr" style={{ textAlign: 'start' }} className="muted">{r.created}</td>
                    <td><span className={`pill ${ST[anyOffered ? 'offered' : 'waiting']?.[1] ?? 't-gray'}`}>{ST[anyOffered ? 'offered' : 'waiting']?.[0]}</span>{offer && <div><Link href="/recovery" className="pill s-offer" style={{ marginTop: 4 }}>عرض {offer === 'draft' ? 'مسودة' : 'معلّق'}</Link></div>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <a className="btn ghost sm" href={waLink(r.phone, `مرحبا ${r.patient}، معك المستوصف بخصوص طلبك لموعد عند ${r.doctor}.`)} target="_blank" rel="noopener noreferrer" aria-label={`واتساب ${r.patient}`}><MessageCircle size={15} /></a>{' '}
                      <Link className="btn ghost sm" href={`/waitlist?book=1&doctor=${r.doctor_id}&slotday=${bookDay}&name=${encodeURIComponent(r.patient)}&phone=${encodeURIComponent(r.phone)}&wl=${r.id}`} aria-label={`احجز لـ ${r.patient}`}><CalendarPlus size={15} />احجز</Link>{' '}
                      {r.replaces_id ? (
                        <form action={wlRemoveGroup} style={{ display: 'inline' }}><input type="hidden" name="replaces" value={r.replaces_id} /><button className="btn danger sm" aria-label={`شيل ${r.patient} من القائمة`}>شيل</button></form>
                      ) : (
                        <form action={wlRemove} style={{ display: 'inline' }}><input type="hidden" name="id" value={r.id} /><button className="btn danger sm" aria-label={`شيل ${r.patient} من القائمة`}>شيل</button></form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody></table></div>
          )}
          <p className="muted" style={{ padding: '0 16px 12px' }}>الحجز من زر «احجز» بيشيل المريض من القائمة لحاله. الأولوية اليدوية مش مفعّلة (قرار: ما في تغيير على قواعد المحرك).</p>
        </section>
        <section className="panel" aria-label="إضافة لقائمة الانتظار">
          <div className="panel-h"><h2>إضافة مريض</h2></div>
          <form action={wlAdd} className="panel-b" style={{ display: 'grid', gap: 8 }}>
            <div><label htmlFor="an">الاسم الرباعي</label><input id="an" name="name" required minLength={7} /></div>
            <div><label htmlFor="ap">رقم الواتس</label><input id="ap" name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" /></div>
            <div><label htmlFor="ad">الطبيب</label><select id="ad" name="doctor" required>{ctx.doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></div>
            <div><label htmlFor="ay">اليوم</label><input id="ay" name="day" type="date" min={today} defaultValue={today} required /></div>
            <button className="btn">أضف</button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
