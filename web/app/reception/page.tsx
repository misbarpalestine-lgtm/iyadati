import Link from 'next/link';
import { CalendarCheck, UserCheck, CalendarX, RefreshCcw } from 'lucide-react';
import { Kpi } from '@/app/ui/parts';
import AppointmentDrawer from '@/app/ui/AppointmentDrawer';
import DocFilter from './DocFilter';
import { asUser } from '@/lib/db';
async function docCounts(uid: string, clinicId: string, day: string) {
  const rows = await asUser(uid, async (c) => (await c.query<{ id: string; w: number; b: number }>(
    `select a.doctor_id id, count(*) filter (where a.status = 'arrived')::int w, count(*) filter (where a.status <> 'cancelled')::int b
       from appointments a join clinics cl on cl.id = a.clinic_id where a.clinic_id = $1 and (a.starts_at at time zone cl.timezone)::date = $2::date group by 1`, [clinicId, day])).rows);
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}
import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import { getContext, getDay, getOpenOffers } from '@/lib/reception';
import { orphans, pendingNotices } from '@/lib/manage';
import { prettyPhone } from '@/lib/phone';
import { bookAction, cancelAction, arriveAction, addWaitingAction, removeWaitingAction, doneAction, noShowAction, addTimeOffAction, deleteTimeOffAction, moveAction, moveAllAction, clinicCancelAction, noticeSentAction } from './actions';
import OfferCard from './OfferCard';
import Onboarding from '@/app/Onboarding';
import { vapidPublic } from '@/lib/push';

export const dynamic = 'force-dynamic';

const STATE: Record<string, string> = { off: 'مسكّر', free: 'فاضي', booked: 'محجوز', arrived: 'حضر', in_room: 'جوّا', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا' };
const DOT: Record<string, string> = { off: 'var(--c-line)', free: 'var(--c-input)', booked: 'var(--c-primary)', arrived: 'var(--c-mint-text)', in_room: 'var(--c-night)', done: 'var(--c-mint-text)', cancelled: 'var(--c-coral-text)', no_show: 'var(--c-coral-text)' };
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

function Hidden({ v }: { v: Record<string, string> }) {
  return <>{Object.entries(v).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}</>;
}

export default async function Reception({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const meUser = await requireRole(['owner', 'admin', 'reception']);
  const uid = meUser.uid;
  const ctx = await getContext(uid);
  if (!ctx) return <AppShell me={meUser}><main className="wrap"><div className="card" style={{ padding: 20, marginTop: 16 }}>حسابك مش مربوط بعيادة. احكي مع المدير.</div></main></AppShell>;
  const sp = await searchParams;
  const doctor = ctx.doctors.find((d) => d.id === sp.doctor) ?? ctx.doctors[0];
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day || '') ? sp.day! : ctx.today;
  if (!doctor) return (
    <AppShell me={meUser}>
      <main className="wrap" style={{ maxWidth: 560 }}>
        <div className="card" style={{ padding: 20, display: 'grid', gap: 10, marginTop: 16 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>ما في دكاترة بعد</h2>
          <p className="muted" style={{ margin: 0 }}>عشان تبلّش حجز، ضيف دكتور وحدّدله دوام.</p>
          {['owner', 'admin'].includes(meUser.role)
            ? <a className="btn" style={{ justifySelf: 'start' }} href="/admin/doctors">ضيف دكتور</a>
            : <p className="muted" style={{ margin: 0 }}>احكي مع المدير يضيف الدكاترة.</p>}
        </div>
      </main>
    </AppShell>
  );

  const counts = await docCounts(uid, ctx.clinic.id, day);
  const [d, offers, orph, notices] = await Promise.all([getDay(uid, ctx.clinic.id, doctor.id, day), getOpenOffers(uid, ctx.clinic.id), orphans(uid, ctx.clinic.id), pendingNotices(uid, ctx.clinic.id)]);
  const fmtWhen = (t: Date) => new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ctx.clinic.timezone }).format(t) + ' الساعة ' + new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ctx.clinic.timezone }).format(t);
  const subs = (o: { doctor_id: string; department_id: string | null }) => ctx.doctors.filter((x) => x.id !== o.doctor_id).sort((a, b) => Number(b.department_id === o.department_id) - Number(a.department_id === o.department_id));
  const groups = [...new Map(orph.map((o) => [o.doctor_id, orph.filter((x) => x.doctor_id === o.doctor_id)])).entries()];
  const base = { clinic: ctx.clinic.id, doctor: doctor.id, day };
  const dayLabel = new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
  const shift = (n: number) => { const x = new Date(day + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const link = (doc: string, dd: string) => `/reception?doctor=${doc}&day=${dd}`;
  const past = day < ctx.today;
  const now = new Date();

  return (
    <AppShell me={meUser}>

      <main>
        <div className="page-h"><div className="spacer"><h1>مركز الاستقبال</h1><p>{ctx.clinic.name} · {dayLabel}</p></div></div>
        <section className="kpis k4" aria-label="أرقام اليوم">
          <Kpi label="مواعيد اليوم" value={+d.stats.total} icon={<CalendarCheck size={22} />} href={`/dashboard?day=${day}&list=total#list`} />
          <Kpi label="حضروا" value={+d.stats.arrived} icon={<UserCheck size={22} />} tone="mint" href={`/dashboard?day=${day}&list=attended#list`} />
          <Kpi label="ملغي" value={+d.stats.cancelled} icon={<CalendarX size={22} />} tone="coral" href={`/dashboard?day=${day}&list=cancelled#list`} />
          <Kpi hl label="استُعيد" value={+d.stats.recovered} icon={<RefreshCcw size={22} />} href="/recovery" />
        </section>

        <div className="rx">
        <aside className="rx-docs" aria-label="الأطباء">
          <DocFilter specs={[...new Set(ctx.doctors.map((x) => x.specialty).filter(Boolean))] as string[]} />
        <nav className="tabs" aria-label="الدكاترة">
          {ctx.doctors.map((x) => (
            <a key={x.id} className="tab" href={link(x.id, day)} aria-current={x.id === doctor.id ? 'page' : undefined} data-spec={x.specialty ?? ''} data-name={x.full_name}>
              <span className="spacer">{x.full_name}{x.specialty ? ` · ${x.specialty}` : ''}</span>
              {(counts[x.id]?.w ?? 0) > 0 && <span className="pill t-orange" title="بيستنوا">{ar(counts[x.id].w)} ⏳</span>}
              <span className="pill t-gray" title="محجوز/الخانات">{ar(counts[x.id]?.b ?? 0)}</span>
              {x.state !== 'available' && <span className="pill" style={{ marginInlineStart: 6, background: 'var(--c-orange-soft)', color: 'var(--c-orange-text)' }}>{x.state === 'late' ? 'متأخر' : 'استراحة'}{x.state_until ? ` لـ ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ctx.clinic.timezone }).format(new Date(x.state_until))}` : ''}</span>}
            </a>
          ))}
        </nav>
        <Link className="btn ghost sm" href={`/calendar?day=${day}`} style={{ justifyContent: 'center', marginTop: 8 }}>كبّر التقويم (كل الأطباء)</Link>
        </aside>
        <div style={{ minWidth: 0 }}>

        {orph.length > 0 && (
          <details className="offer" style={{ marginTop: 12 }} open aria-label="مواعيد برّا الدوام">
            <summary style={{ fontWeight: 700, cursor: 'pointer' }}>⚠ {ar(orph.length)} {orph.length === 1 ? 'موعد صار' : 'مواعيد صارت'} برّا دوام الدكتور — انقلهم للمناوب أو ألغيهم وبلّغ</summary>
            {groups.map(([docId, list]) => (
              <div key={docId} style={{ marginTop: 10 }}>
                <form action={moveAllAction} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Hidden v={{ ...base, ids: list.map((o) => o.appointment_id).join(',') }} />
                  <b>{list[0].doctor_name}</b><span className="muted">({ar(list.length)})</span>
                  <label className="sr-only" htmlFor={`all-${docId}`}>انقل الكل لـ</label>
                  <select id={`all-${docId}`} name="to" style={{ width: 'auto', minHeight: 36 }}>{subs(list[0]).map((x) => <option key={x.id} value={x.id}>{x.full_name}{x.specialty ? ` · ${x.specialty}` : ''}</option>)}</select>
                  <button className="btn sm">انقل الكل</button>
                </form>
                {list.map((o) => (
                  <div key={o.appointment_id} className="row" style={{ padding: '8px 0', background: 'transparent' }}>
                    <span className="spacer">{o.patient_name}{o.reason === 'doctor_inactive' ? ' (الدكتور معطّل)' : o.reason === 'time_off' ? ' (إجازة/مغادرة)' : ''}<br /><span className="muted">{fmtWhen(new Date(o.starts_at))} · <span dir="ltr">{prettyPhone(o.phone)}</span></span></span>
                    <form action={moveAction} style={{ display: 'flex', gap: 6 }}>
                      <Hidden v={{ ...base, id: o.appointment_id }} />
                      <label className="sr-only" htmlFor={`mv-${o.appointment_id}`}>انقل {o.patient_name} لـ</label>
                      <select id={`mv-${o.appointment_id}`} name="to" style={{ width: 'auto', minHeight: 36 }}>{subs(o).map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select>
                      <button className="btn ghost sm" aria-label={`انقل ${o.patient_name}`}>انقل</button>
                    </form>
                    <form action={clinicCancelAction}><Hidden v={{ ...base, id: o.appointment_id }} /><button className="btn danger sm" aria-label={`ألغي موعد ${o.patient_name} وبلّغ`}>إلغاء وإبلاغ</button></form>
                  </div>
                ))}
              </div>
            ))}
          </details>
        )}
        {notices.length > 0 && (
          <section className="offer" style={{ marginTop: 12, background: 'var(--c-primary-soft)', borderColor: 'var(--c-line)' }} aria-label="لازم تبلّغ">
            <div style={{ fontWeight: 700 }}>📣 لازم تبلّغ ({ar(notices.length)})</div>
            <div className="muted" style={{ marginBottom: 4 }}>افتح واتساب وابعت الرسالة الجاهزة، وبعدين كبس «انبعت».</div>
            {notices.map((n) => (
                <div key={n.id} className="row" style={{ padding: '8px 0', background: 'transparent' }}>
                  <span className="spacer">{n.patient_name} · {n.kind === 'moved' ? <>انتقل لـ{n.to_name}</> : 'انلغى'}<br /><span className="muted">{fmtWhen(new Date(n.starts_at))}</span></span>
                  <a className="btn dark sm" href={`/reception/wa?id=${n.id}`} target="_blank" rel="noopener" aria-label={`واتساب لـ ${n.patient_name}`}>واتساب</a>
                  <form action={noticeSentAction}><Hidden v={{ ...base, id: n.id }} /><button className="btn sm" aria-label={`انبعت لـ ${n.patient_name}`}>انبعت</button></form>
                </div>
            ))}
          </section>
        )}
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}

        {offers.length > 0 && (
          <section className="offers-top" aria-label="عروض الاستعادة">
            {offers.map((o) => <OfferCard key={o.id} o={{ ...o, expires_at: o.expires_at ? new Date(o.expires_at).toISOString() : null }} doctor={doctor.id} day={day} />)}
          </section>
        )}
        <div className="grid">
          <section className="card" aria-label="جدول الدكتور">
            <div className="card-h">
              <h2>{doctor.full_name}{doctor.specialty ? ` — ${doctor.specialty}` : ''}</h2>
              <span className="muted">{d.schedule ? <><span dir="ltr">{d.schedule.s}–{d.schedule.e}</span> · كل موعد {ar(d.schedule.m)} دقيقة</> : 'ما في دوام بهاليوم'}</span>
            </div>
            {d.slots.length === 0 && <div className="row muted">ما في مواعيد.</div>}
            {d.slots.map((s) => { const iso = new Date(s.starts_at).toISOString(); return (
              <div className="row" key={iso}>
                <span className="time" dir="ltr">{s.time}</span>
                <span className="dot" style={{ background: DOT[s.status] }} aria-hidden="true" />
                {s.status === 'off' ? (
                  <span className="spacer muted">مسكّر — إجازة/مغادرة</span>
                ) : s.status === 'free' ? (
                  past ? <span className="spacer muted">—</span> : (
                    <details className="spacer">
                      <summary style={{ cursor: 'pointer', color: 'var(--teal)', fontWeight: 600 }}>+ احجز هالوقت</summary>
                      <form action={bookAction} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, marginTop: 8, alignItems: 'end' }}>
                        <Hidden v={{ ...base, starts_at: iso }} />
                        <div><label htmlFor={`n${s.time}`}>الاسم الرباعي</label><input id={`n${s.time}`} name="name" required minLength={7} /></div>
                        <div><label htmlFor={`p${s.time}`}>رقم الواتس</label><input id={`p${s.time}`} name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" /></div>
                        <button className="btn" type="submit">حجز</button>
                      </form>
                    </details>
                  )
                ) : (
                  <>
                    <span className="spacer" style={{ fontWeight: 600 }}>
                      <Link href={`${link(doctor.id, day)}&appt=${s.appointment_id}`} style={{ color: 'inherit' }}>{s.patient_name}</Link>
                      {s.source === 'public' && <span className="pill s-free" style={{ marginInlineStart: 8 }}>من الصفحة</span>}
                      {s.source === 'recovery' && <span className="pill s-booked" style={{ marginInlineStart: 8 }}>مُستعاد</span>}
                      {s.source === 'er_referral' && <span className="pill s-cancelled" style={{ marginInlineStart: 8 }} title={s.referral_note ?? ''}>تحويل طوارئ{s.referral_note ? `: ${s.referral_note}` : ''}</span>}
                    </span>
                    <span className="muted" dir="ltr">{s.phone ? prettyPhone(s.phone) : ''}</span>
                    {s.queue_no != null && <span className="pill s-arrived">دور {ar(s.queue_no)}</span>}
                    <span className={`pill s-${s.status}`}>{STATE[s.status]}</span>
                    {(s.status === 'booked' || s.status === 'arrived' || s.status === 'in_room') && (
                      <span style={{ display: 'flex', gap: 6 }}>
                        {s.status === 'booked' && !past && <form action={arriveAction}><Hidden v={{ ...base, id: s.appointment_id! }} /><button className="btn sm">وصل</button></form>}
                        {s.status === 'booked' && new Date(s.starts_at) <= now && <form action={noShowAction}><Hidden v={{ ...base, id: s.appointment_id! }} /><button className="btn ghost sm">ما إجا</button></form>}
                        {s.status === 'booked' && !past && <form action={cancelAction}><Hidden v={{ ...base, id: s.appointment_id! }} /><button className="btn danger sm">إلغاء</button></form>}
                        {(s.status === 'arrived' || s.status === 'in_room') && <form action={doneAction}><Hidden v={{ ...base, id: s.appointment_id! }} /><button className="btn ghost sm">خلص</button></form>}
                      </span>
                    )}
                  </>
                )}
              </div>
            ); })}
          </section>

          <div>
            {offers.length > 0 && (
              <section className="offers-side" aria-label="عروض الاستعادة">
                {offers.map((o) => <OfferCard key={o.id} o={{ ...o, expires_at: o.expires_at ? new Date(o.expires_at).toISOString() : null }} doctor={doctor.id} day={day} />)}
              </section>
            )}
            <section className="card" aria-label="إجازات ومغادرات" style={{ marginBottom: 16 }}>
              <div className="card-h" style={{ display: 'block' }}>
                <h2>إجازة / مغادرة</h2>
                <div className="muted">سكّر وقت لـ{doctor.full_name} بهاليوم (أو لأيام)</div>
              </div>
              {d.timeOff.map((t) => (
                <div className="row" key={t.id}>
                  <span className="spacer">{t.full_day ? 'اليوم كله' : <span dir="ltr">{t.from}–{t.to}</span>}{t.reason ? <span className="muted"> · {t.reason}</span> : null}</span>
                  <form action={deleteTimeOffAction}><Hidden v={{ ...base, id: t.id }} /><button className="btn ghost sm" aria-label="افتح الوقت من جديد">افتح</button></form>
                </div>
              ))}
              {!past && (
                <details style={{ padding: '10px 16px' }}>
                  <summary style={{ cursor: 'pointer', color: 'var(--teal)', fontWeight: 600 }}>+ سكّر وقت</summary>
                  <form action={addTimeOffAction} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8, alignItems: 'end' }}>
                    <Hidden v={base} />
                    <label style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, alignItems: 'center', margin: 0, color: 'var(--navy)' }}>
                      <input type="checkbox" name="full" value="1" style={{ width: 20, minHeight: 20 }} /> اليوم كله (إجازة)
                    </label>
                    <div><label htmlFor="tf">من</label><input id="tf" name="from" type="time" defaultValue="14:00" /></div>
                    <div><label htmlFor="tt">لـ</label><input id="tt" name="to" type="time" defaultValue="16:00" /></div>
                    <div style={{ gridColumn: '1 / -1' }}><label htmlFor="tu">إجازة لحد (اختياري، مع «اليوم كله»)</label><input id="tu" name="until" type="date" min={day} /></div>
                    <div style={{ gridColumn: '1 / -1' }}><label htmlFor="tr">السبب (داخلي)</label><input id="tr" name="reason" maxLength={120} placeholder="مغادرة، إجازة، مؤتمر…" /></div>
                    <button className="btn" style={{ gridColumn: '1 / -1' }}>سكّر</button>
                  </form>
                </details>
              )}
            </section>
            <section className="card" aria-label="قائمة الانتظار">
              <div className="card-h" style={{ display: 'block' }}>
                <h2>قائمة الانتظار</h2>
                <div className="muted">طالبين موعد عند {doctor.full_name} بهاليوم · الأقدم أولًا</div>
              </div>
              {d.waiting.length === 0 && <div className="row muted">فاضية.</div>}
              {d.waiting.map((w, i) => (
                <div className="row" key={w.id}>
                  <span className="num">{ar(i + 1)}</span>
                  <span className="spacer">
                    <span style={{ display: 'block', fontWeight: 600 }}>{w.patient_name}</span>
                    <span className="muted" dir="ltr">{prettyPhone(w.phone)}</span>
                    {w.has_appt && <span className="muted" style={{ display: 'block' }}>بدو أقرب من موعده (<span dir="ltr">{w.has_appt}</span>)</span>}
                  </span>
                  {w.status === 'offered' ? <span className="pill s-booked">معروض عليه</span> : (
                    <form action={removeWaitingAction}><Hidden v={{ ...base, id: w.id }} /><button className="btn ghost sm" aria-label={`شيل ${w.patient_name}`}>شيل</button></form>
                  )}
                </div>
              ))}
              {!past && (
                <form action={addWaitingAction} className="inline-form">
                  <Hidden v={base} />
                  <div><label htmlFor="wn">الاسم الرباعي</label><input id="wn" name="name" required minLength={7} /></div>
                  <div><label htmlFor="wp">رقم الواتس</label><input id="wp" name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" /></div>
                  <button className="btn" type="submit">أضف</button>
                </form>
              )}
            </section>
          </div>
        </div>
        </div>
        </div>
        {sp.appt && <AppointmentDrawer uid={uid} id={sp.appt} closeHref={link(doctor.id, day)} back={`${link(doctor.id, day)}&appt=${sp.appt}`} />}
      </main>
    </AppShell>
  );
}
