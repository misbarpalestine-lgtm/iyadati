import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { pendingNotices } from '@/lib/manage';
import { getOpenOffers } from '@/lib/reception';
import { waLink } from '@/lib/phone';
import { refOf } from '@/lib/search';
import AppShell from '@/app/ui/AppShell';
import { PageHead, Empty, ar } from '@/app/ui/parts';
import CopyText from '@/app/ui/CopyText';
import CopyLink from '@/app/ui/CopyLink';
import { noticeSentAction } from '@/app/reception/actions';

export const dynamic = 'force-dynamic';

export default async function CommsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin', 'reception']);
  const sp = await searchParams;
  const which = sp.when === 'today' ? 0 : 1;
  const q = (sp.q ?? '').trim();
  const [notices, offers, appts, clinic] = await Promise.all([
    pendingNotices(m.uid, m.clinicId), getOpenOffers(m.uid, m.clinicId),
    asUser(m.uid, async (c) => (await c.query<{ id: string; patient: string; phone: string; doctor: string; at: string; status: string }>(
      `select a.id, p.full_name patient, p.phone, d.full_name doctor, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') as at, a.status
         from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id
        where a.clinic_id = $1 and a.status = 'booked' and (a.starts_at at time zone cl.timezone)::date = (now() at time zone cl.timezone)::date + $2::int
          and ($3 = '' or ar_norm(p.full_name) like '%' || ar_norm($3) || '%' or p.phone like '%' || $3 || '%')
        order by a.starts_at`, [m.clinicId, which, q])).rows),
    asUser(m.uid, async (c) => (await c.query<{ name: string }>('select name from clinics where id = $1', [m.clinicId])).rows[0]),
  ]);
  return (
    <AppShell me={m}>
      <PageHead title="مركز التواصل" sub="رسائل جاهزة للمرضى عبر واتساب (يدوي). فتح واتساب ما بيعني إنه الرسالة انبعتت أو وصلت." />
      {sp.err && <div className="err" role="alert">{sp.err}</div>}
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(360px,1fr))', gap: 16, marginTop: 12, alignItems: 'start' }}>
        <section className="panel" aria-label="لازم تبلّغ">
          <div className="panel-h"><h2 className="spacer">لازم تبلّغ (نقل/إلغاء)</h2><span className="pill t-primary">{ar(notices.length)}</span></div>
          {notices.length === 0 ? <Empty>ما في حدا لازم ينبلّغ.</Empty> : notices.map((n) => (
            <div key={n.id} className="row">
              <span className="spacer">{n.patient_name} · {n.kind === 'moved' ? <>انتقل لـ{n.to_name}</> : 'انلغى'}</span>
              <a className="btn dark sm" href={`/reception/wa?id=${n.id}`} target="_blank" rel="noopener" aria-label={`واتساب لـ ${n.patient_name}`}>واتساب</a>
              <form action={noticeSentAction}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value="/comms" /><button className="btn sm" aria-label={`انبعت لـ ${n.patient_name}`}>انبعت</button></form>
            </div>
          ))}
        </section>
        <section className="panel" aria-label="عروض الاستعادة">
          <div className="panel-h"><h2 className="spacer">عروض الاستعادة</h2><Link className="btn ghost sm" href="/recovery">مركز الاستعادة</Link></div>
          {offers.length === 0 ? <Empty>ما في عروض مفتوحة.</Empty> : offers.map((o) => (
            <div key={o.id} className="row"><span className="spacer">{o.patient_name} · {o.doctor_name} <span dir="ltr">{o.day} {o.time}</span></span><span className="pill s-offer">{o.status === 'draft' ? 'لسا ما انبعت' : 'بانتظار الرد'}</span></div>
          ))}
          <p className="muted" style={{ padding: '0 16px 12px' }}>رسالة العرض بتنفتح من مركز الاستعادة لأنها بتحتاج رابط بمؤقت.</p>
        </section>
      </div>
      <section className="panel" style={{ marginTop: 16 }} aria-label="تأكيد وتذكير">
        <div className="panel-h" style={{ flexWrap: 'wrap' }}><h2 className="spacer">تأكيد وتذكير المواعيد</h2>
          <Link className={`tab${which === 0 ? ' on' : ''}`} href="/comms?when=today">اليوم</Link><Link className={`tab${which === 1 ? ' on' : ''}`} href="/comms?when=tomorrow">بكرا</Link>
          <form action="/comms" style={{ display: 'flex', gap: 6 }}><input type="hidden" name="when" value={which ? 'tomorrow' : 'today'} /><input name="q" defaultValue={q} placeholder="اسم أو رقم" aria-label="بحث" style={{ minHeight: 36 }} /><button className="btn sm">دوّر</button></form>
        </div>
        {appts.length === 0 ? <Empty>ما في مواعيد.</Empty> : (
          <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>المريض</th><th>الطبيب</th><th>الموعد</th><th>إجراءات</th></tr></thead><tbody>
            {appts.map((a) => {
              const confirm = `${clinic.name}: مرحبا ${a.patient}، تأكيد موعدك عند ${a.doctor} يوم ${a.at}. رقم الحجز #${refOf(a.id)}.`;
              const remind = `${clinic.name}: مرحبا ${a.patient}، تذكير بموعدك ${which ? 'بكرا' : 'اليوم'} عند ${a.doctor} الساعة ${a.at.slice(11)}. إذا ما بتقدر تيجي بلّغنا ليستفيد غيرك.`;
              return (
                <tr key={a.id}><td><b>{a.patient}</b><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{a.phone}</div></td><td>{a.doctor}</td><td dir="ltr" style={{ textAlign: 'start' }}>{a.at}</td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <a className="btn ghost sm" href={waLink(a.phone, remind)} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} />تذكير</a>
                    <CopyText text={confirm} label="نسخ التأكيد" /><CopyText text={remind} label="نسخ التذكير" /><CopyLink id={a.id} />
                  </td></tr>
              );
            })}
          </tbody></table></div>
        )}
      </section>
    </AppShell>
  );
}
