import Link from 'next/link';
import { X, MessageCircle } from 'lucide-react';
import { apptDetail } from '@/lib/appt';
import { waLink } from '@/lib/phone';
import { drawerArrive, drawerCancel, drawerDone, drawerNoShow, drawerNote, drawerMove, drawerWaitlist } from './apptActions';
import CopyLink from './CopyLink';
import { ar } from './parts';

const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'داخل المعاينة', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا' };
const SRC: Record<string, string> = { reception: 'الاستقبال', public: 'صفحة الحجز', recovery: 'استعادة', er_referral: 'تحويل طوارئ' };

/** لوحة تفاصيل الموعد: بتنفتح جنب الصفحة بدون ما تنتقل. closeHref = نفس الصفحة بدون ?appt */
export default async function AppointmentDrawer({ uid, id, closeHref, back }: { uid: string; id: string; closeHref: string; back: string }) {
  const a = await apptDetail(uid, id);
  if (!a) return null;
  const H = ({ extra }: { extra?: Record<string, string> }) => <><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value={back} />{extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
  const future = new Date(a.at.replace(' ', 'T') + ':00+02:00').getTime() > Date.now() - 12 * 3600e3;
  const text = `مرحبا ${a.patient}، تذكير بموعدك عند ${a.doctor} يوم ${a.at}. رقم الحجز #${a.ref}.`;
  return (
    <>
      <Link href={closeHref} className="overlay" aria-label="سكّر التفاصيل" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="ad-title">
        <div className="drawer-h"><h2 id="ad-title" className="spacer" style={{ margin: 0, fontSize: 18 }}>تفاصيل الموعد</h2><Link className="icon-btn" href={closeHref} aria-label="سكّر"><X size={18} /></Link></div>
        <div className="drawer-b">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="spacer"><div style={{ fontSize: 19, fontWeight: 800 }}>{a.patient}</div><div className="muted" dir="ltr" style={{ textAlign: 'start' }}>{a.phone}</div></div>
            <span className={`pill s-${a.status}`}>{ST[a.status]}</span>
          </div>
          <dl className="kv">
            <dt>الطبيب</dt><dd>{a.doctor}{a.specialty ? ` · ${a.specialty}` : ''}</dd>
            <dt>الموعد</dt><dd dir="ltr" style={{ textAlign: 'start' }}>{a.at}</dd>
            <dt>المدة</dt><dd>{ar(a.minutes)} دقيقة</dd>
            <dt>رقم الدور</dt><dd>{a.queue_no ? ar(a.queue_no) : '—'}</dd>
            <dt>رقم الحجز</dt><dd dir="ltr" style={{ textAlign: 'start' }}>#{a.ref}</dd>
            <dt>من وين</dt><dd>{SRC[a.source] ?? a.source}</dd>
            <dt>انحجز</dt><dd dir="ltr" style={{ textAlign: 'start' }}>{a.created_at}</dd>
            {a.referral_note && <><dt>سبب التحويل</dt><dd>{a.referral_note}</dd></>}
          </dl>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {a.status === 'booked' && <form action={drawerArrive}><H /><button className="btn sm">تسجيل وصول</button></form>}
            {(a.status === 'arrived' || a.status === 'in_room') && <form action={drawerDone}><H /><button className="btn sm">خلص</button></form>}
            {a.status === 'booked' && <form action={drawerNoShow}><H /><button className="btn ghost sm">ما إجا</button></form>}
            <a className="btn ghost sm" href={waLink(a.phone, text)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />واتساب</a>
            <CopyLink id={a.id} />
            {future && <form action={drawerWaitlist}><H /><button className="btn ghost sm">ضيفه لقائمة الانتظار</button></form>}
          </div>
          {a.status === 'booked' && (
            <details className="panel" style={{ padding: 12, flexShrink: 0, overflow: "visible" }}>
              <summary style={{ fontWeight: 800 }}>تأجيل / نقل الموعد</summary>
              <form action={drawerMove} style={{ display: 'grid', gap: 8, marginTop: 8, gridTemplateColumns: '1fr 1fr' }}>
                <H />
                <div><label htmlFor="mv-day">اليوم</label><input id="mv-day" name="day" type="date" defaultValue={a.day} required /></div>
                <div><label htmlFor="mv-at">الساعة</label><input id="mv-at" name="at" type="time" defaultValue={a.time} required /></div>
                <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>بنفس قواعد الحجز: الدوام، الإجازات، وبدون تداخل. لنقله لطبيب ثاني استعمل التقويم (اسحب الموعد).</p>
                <button className="btn sm" style={{ gridColumn: '1/-1', justifyContent: 'center' }}>انقل</button>
              </form>
            </details>
          )}
          <form action={drawerNote} style={{ display: 'grid', gap: 6 }}>
            <H /><label htmlFor="ad-note">ملاحظة إدارية</label>
            <textarea id="ad-note" name="note" defaultValue={a.note ?? ''} maxLength={500} rows={2} />
            <button className="btn ghost sm" style={{ justifySelf: 'start' }}>احفظ الملاحظة</button>
          </form>
          {a.status === 'booked' && (
            <details><summary className="btn danger sm" style={{ display: 'inline-flex' }}>إلغاء الموعد</summary>
              <form action={drawerCancel} style={{ marginTop: 8 }}><H /><span style={{ fontSize: 14 }}>أكيد؟ الوقت رح ينعرض على المنتظرين.</span> <button className="btn danger sm">آه، ألغيه</button></form>
            </details>
          )}
          <section><h3 style={{ fontSize: 14, margin: '6px 0' }}>سجل الموعد</h3>
            {a.log.length === 0 ? <div className="muted">ما في عمليات مسجلة.</div> : <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 13.5 }}>{a.log.map((l, i) => <li key={i}><span dir="ltr">{l.at}</span> — {l.action}</li>)}</ul>}
          </section>
          <section><h3 style={{ fontSize: 14, margin: '6px 0' }}>حجوزات ثانية للمريض</h3>
            {a.history.length === 0 ? <div className="muted">ما في.</div> : a.history.map((h) => <Link key={h.id} className="row" style={{ padding: '6px 0' }} href={`${closeHref}${closeHref.includes('?') ? '&' : '?'}appt=${h.id}`}><span dir="ltr">{h.at}</span><span className="spacer">{h.doctor}</span><span className={`pill s-${h.status}`}>{ST[h.status]}</span></Link>)}
            <Link href={`/patients?id=${a.patient_id}`} className="btn ghost sm" style={{ marginTop: 6 }}>ملف المريض والعائلة</Link>
          </section>
        </div>
      </aside>
    </>
  );
}
