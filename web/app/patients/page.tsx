import Link from 'next/link';
import { UserPlus, MessageCircle, CalendarPlus, Users } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { waLink } from '@/lib/phone';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import CopyLink from '@/app/ui/CopyLink';
import PatientSearchBox from './SearchBox';
import { patientAdd, patientEdit, patientRotateLinks } from './actions';

export const dynamic = 'force-dynamic';
const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا' };

export default async function PatientsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const q = (sp.q ?? '').trim();
  const digits = q.replace(/\D/g, '').replace(/^(970|972)/, '').replace(/^0/, '');
  const data = await asUser(m.uid, async (c) => {
    const list = (await c.query<{ id: string; full_name: string; phone: string; upcoming: number; total: number; fam: number }>(
      `select p.id, p.full_name, p.phone,
              (select count(*)::int from appointments a where a.patient_id = p.id and a.status = 'booked' and a.starts_at > now()) upcoming,
              (select count(*)::int from appointments a where a.patient_id = p.id) total,
              (select count(*)::int - 1 from patients x where x.clinic_id = p.clinic_id and x.phone = p.phone) fam
         from patients p where p.clinic_id = $1 and ($2 = '' or ar_norm(p.full_name) like '%' || ar_norm($2) || '%' or ($3 <> '' and p.phone like '%' || $3 || '%'))
        order by p.created_at desc limit 100`, [m.clinicId, q, digits])).rows;
    let detail = null;
    if (sp.id && /^[0-9a-f-]{36}$/i.test(sp.id)) {
      const p = (await c.query<{ id: string; full_name: string; phone: string; created: string }>(`select id, full_name, phone, to_char(created_at, 'YYYY-MM-DD') created from patients where id = $1 and clinic_id = $2`, [sp.id, m.clinicId])).rows[0];
      if (p) {
        const appts = (await c.query<{ id: string; at: string; day: string; doctor: string; doctor_id: string; status: string; future: boolean; note: string | null; rating: number | null }>(
          `select a.id, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') as at, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day, d.full_name doctor, d.id doctor_id, a.status, a.starts_at > now() future, a.doctor_note as note, a.rating as rating
             from appointments a join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id where a.patient_id = $1 order by a.starts_at desc`, [p.id])).rows;
        const fam = (await c.query<{ id: string; full_name: string }>('select id, full_name from patients where clinic_id = $1 and phone = $2 and id <> $3 order by full_name', [m.clinicId, p.phone, p.id])).rows;
        const wl = (await c.query<{ id: string; doctor: string; wanted: string; status: string }>(
          `select w.id, d.full_name doctor, w.wanted_date::text wanted, w.status from waiting_list w join doctors d on d.id = w.doctor_id where w.patient_id = $1 and w.status in ('waiting','offered')`, [p.id])).rows;
        detail = { p, appts, fam, wl };
      }
    }
    return { list, detail };
  });
  const d = data.detail;
  const up = d?.appts.filter((a) => a.future && a.status === 'booked') ?? [];
  return (
    <AppShell me={m}>
      <PageHead title="المرضى والعائلات" sub="بيانات إدارية بس (بدون ملف طبي). رقم الواتس ممكن يجمع أكثر من مريض، وكل مريض إله سجل مستقل.">
        <Link className="btn" href="/patients?new=1"><UserPlus size={18} />إضافة مريض</Link>
      </PageHead>
      {sp.err && <div className="err" role="alert">{sp.err}</div>}
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: d || sp.new ? 'minmax(0,1fr) minmax(0,1.2fr)' : '1fr', gap: 16, alignItems: 'start', marginTop: 12 }} className="wl">
        <section className="panel" aria-label="قائمة المرضى">
          <form className="filters" style={{ padding: 12, margin: 0 }} action="/patients"><PatientSearchBox q={q} /><button className="btn sm">دوّر</button></form>
          {data.list.length === 0 ? <Empty>ما في مرضى.</Empty> : (
            <table className="tbl"><thead><tr><th>المريض</th><th>الرقم</th><th>جاي</th><th>العيلة</th></tr></thead><tbody>
              {data.list.map((p) => <tr key={p.id} style={sp.id === p.id ? { background: 'var(--c-primary-soft)' } : undefined}>
                <td><Link href={`/patients?id=${p.id}${q ? `&q=${encodeURIComponent(q)}` : ''}`} style={{ fontWeight: 700, color: 'var(--c-text)' }}>{p.full_name}</Link></td>
                <td dir="ltr" style={{ textAlign: 'start' }}>{p.phone}</td><td>{ar(p.upcoming)}</td><td>{p.fam > 0 ? <span className="pill t-primary"><Users size={12} />{ar(p.fam)}</span> : '—'}</td></tr>)}
            </tbody></table>
          )}
        </section>
        {sp.new && !d && (
          <section className="panel" aria-label="مريض جديد">
            <div className="panel-h"><h2>مريض جديد</h2></div>
            <form action={patientAdd} className="panel-b" style={{ display: 'grid', gap: 8 }}>
              <div><label htmlFor="nn">الاسم الرباعي</label><input id="nn" name="name" required minLength={7} /></div>
              <div><label htmlFor="np">رقم الواتس</label><input id="np" name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" /></div>
              <button className="btn">أضف</button>
            </form>
          </section>
        )}
        {d && (
          <section className="panel" aria-label="تفاصيل المريض">
            <div className="panel-h"><div className="spacer"><h2>{d.p.full_name}</h2><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{d.p.phone}</div></div>
              <a className="btn ghost sm" href={waLink(d.p.phone, `مرحبا ${d.p.full_name}`)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />واتساب</a>
              <Link className="btn sm" href={`/patients?id=${d.p.id}&book=1&name=${encodeURIComponent(d.p.full_name)}&phone=${encodeURIComponent(d.p.phone)}`}><CalendarPlus size={15} />موعد جديد</Link></div>
            <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
              <div className="kpis" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
                {[['جاية', up.length], ['سابقة', d.appts.filter((a) => !a.future && ['done', 'arrived', 'in_room'].includes(a.status)).length], ['ملغاة', d.appts.filter((a) => a.status === 'cancelled').length], ['ما إجا', d.appts.filter((a) => a.status === 'no_show').length]].map(([l, v]) =>
                  <div key={l as string} className="kpi" style={{ padding: 10 }}><span className="k">{l}</span><span className="v" style={{ fontSize: 22 }}>{ar(v as number)}</span></div>)}
              </div>
              <div><h3 style={{ fontSize: 15, margin: '0 0 6px' }}>المواعيد</h3>
                {d.appts.length === 0 ? <div className="muted">ما في مواعيد.</div> : d.appts.map((a) => (
                  <div key={a.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--line2)' }}>
                    <Link href={`/reception?doctor=${a.doctor_id}&day=${a.day}&appt=${a.id}`} className="row" style={{ padding: 0, border: 0, color: 'inherit', textDecoration: 'none' }}>
                      <span dir="ltr">{a.at}</span><span className="spacer">{a.doctor}</span><span className={`pill s-${a.status}`}>{ST[a.status]}</span></Link>
                    {a.note && <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>📝 {a.note}</div>}
                    {a.rating != null && <div className="muted" style={{ fontSize: 13 }}>تقييم المريض: {'★'.repeat(a.rating)}{'☆'.repeat(5 - a.rating)}</div>}
                  </div>))}
              </div>
              <div><h3 style={{ fontSize: 15, margin: '0 0 6px' }}>قائمة الانتظار</h3>
                {d.wl.length === 0 ? <div className="muted">مش بالقائمة.</div> : d.wl.map((w) => <Link key={w.id} href={`/waitlist?id=${w.id}`} className="row" style={{ padding: '6px 0' }}>{w.doctor} · {w.wanted}</Link>)}
              </div>
              <div><h3 style={{ fontSize: 15, margin: '0 0 6px' }}>العيلة على نفس الرقم</h3>
                {d.fam.length === 0 ? <div className="muted">ما في غيره.</div> : d.fam.map((f) => <Link key={f.id} href={`/patients?id=${f.id}`} className="pill t-primary" style={{ marginInlineEnd: 6 }}>{f.full_name}</Link>)}
                <p className="muted" style={{ margin: '6px 0 0' }}>مشاركة الرقم مش تفويض تلقائي: الرابط بيوري مواعيد كل اللي على الرقم، فما تبعته إلا لصاحب الرقم.</p>
              </div>
              <div><h3 style={{ fontSize: 15, margin: '0 0 6px' }}>روابط العيلة</h3>
                <div className="muted" style={{ marginBottom: 6 }}>جدول الروابط محمي ومش مقروء من الواجهة؛ بتقدر تعمل رابط جديد أو تلغي القديمة.</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {up[0] && <CopyLink id={up[0].id} />}
                  <form action={patientRotateLinks}><input type="hidden" name="id" value={d.p.id} /><button className="btn danger sm">ألغي كل الروابط القديمة</button></form>
                </div>
                {!up[0] && <p className="muted">لعمل رابط جديد لازم يكون إله موعد جاي.</p>}
              </div>
              <details><summary className="btn ghost sm" style={{ display: 'inline-flex' }}>تعديل بيانات التواصل</summary>
                <form action={patientEdit} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                  <input type="hidden" name="id" value={d.p.id} />
                  <div><label htmlFor="en">الاسم الرباعي</label><input id="en" name="name" defaultValue={d.p.full_name} required /></div>
                  <div><label htmlFor="ep">رقم الواتس</label><input id="ep" name="phone" defaultValue={d.p.phone} required dir="ltr" /></div>
                  <p className="muted" style={{ margin: 0 }}>تغيير الرقم بينقل المريض لعيلة الرقم الجديد. الروابط القديمة على الرقم القديم بتضل لأصحابها.</p>
                  <button className="btn sm" style={{ justifySelf: 'start' }}>احفظ</button>
                </form>
              </details>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
