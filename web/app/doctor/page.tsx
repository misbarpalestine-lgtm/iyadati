import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import { doctorDay } from '@/lib/doctor';
import { callNextAction, stateAction } from './actions';
import AutoRefresh from './AutoRefresh';
import Onboarding from '@/app/Onboarding';
import { vapidPublic } from '@/lib/push';
import { LogoMark } from '@/app/ui/Logo';
import QrButton from '@/app/ui/QrButton';

export const dynamic = 'force-dynamic';
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const ST: Record<string, [string, string, string]> = {
  booked: ['لسا', 'var(--c-line2)', 'var(--c-muted)'], arrived: ['واصل', 'var(--c-mint-soft)', 'var(--c-mint-text)'], in_room: ['جوّا', 'var(--c-night)', '#fff'],
  done: ['خلص', 'var(--c-primary-soft)', 'var(--c-primary)'], no_show: ['ما إجا', 'var(--c-coral-soft)', 'var(--c-coral-text)'],
};

export default async function DoctorPage() {
  const m = await requireRole(['doctor']);
  const data = await doctorDay(m.uid);
  if (!data) return <AppShell me={m}><main className="wrap"><div className="card" style={{ padding: 20, marginTop: 16 }}>الحساب مش مربوط بدكتور. احكي مع المدير.</div></main></AppShell>;
  const { doctor, appts } = data;
  const cur = appts.find((a) => a.status === 'in_room');
  const waiting = appts.filter((a) => a.status === 'arrived').sort((a, b) => (a.queue_no ?? 1e9) - (b.queue_no ?? 1e9));
  const next = waiting[0];
  const rest = appts.filter((a) => a.status === 'booked' || a.status === 'arrived').filter((a) => a.id !== next?.id);
  const done = appts.filter((a) => a.status === 'done').length;
  const until = doctor.state_until ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: doctor.timezone }).format(new Date(doctor.state_until)) : null;

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AutoRefresh />
      <Onboarding mode={{ kind: 'staff' }} vapid={vapidPublic()} />
      <header className="top" style={{ padding: '12px 16px', borderRadius: '0 0 18px 18px' }}>
        <LogoMark size={34} />
        <span className="spacer" style={{ lineHeight: 1.25 }}><b style={{ display: 'block' }}>{doctor.full_name}</b><span className="sub">{doctor.specialty ?? ''}{doctor.specialty ? ' · ' : ''}{doctor.clinic}</span></span>
        <div className="top-actions">
          <a className="btn ghost sm" href="/doctor/month" style={{ minHeight: 32 }}>مواعيد الشهر</a>
          <QrButton />
          <a className="btn ghost sm" href="/change-password" style={{ minHeight: 32 }}>كلمة السر</a>
          <form action="/logout" method="post"><button className="btn ghost sm" style={{ minHeight: 32 }}>خروج</button></form>
        </div>
      </header>

      <main style={{ padding: 14, display: 'grid', gap: 11 }}>
        <div className="kpis k3" aria-label="ملخص اليوم">
          <div className="kpi" style={{ padding: 10 }}><span className="k">بيستنوا</span><span className="v" style={{ fontSize: 24, color: 'var(--c-orange-text)' }}>{ar(waiting.length)}</span></div>
          <div className="kpi" style={{ padding: 10 }}><span className="k">باقي</span><span className="v" style={{ fontSize: 24 }}>{ar(appts.filter((a) => a.status === 'booked').length)}</span></div>
          <div className="kpi" style={{ padding: 10 }}><span className="k">خلصوا</span><span className="v" style={{ fontSize: 24, color: 'var(--c-mint-text)' }}>{ar(done)} من {ar(appts.length)}</span></div>
        </div>
        {doctor.state !== 'available' && (
          <div className="offer" style={{ margin: 0, fontWeight: 600 }} role="status">
            {doctor.state === 'late' ? 'معلَن للاستقبال: متأخر' : 'معلَن للاستقبال: استراحة'}{until ? ` لحد ${until}` : ''}
          </div>
        )}

        <section className="card" style={{ padding: '16px 17px' }} aria-label="المريض الحالي">
          <div style={{ fontSize: 12.5, color: 'var(--teal)', fontWeight: 700 }}>{cur ? 'جوّا عندك هلأ' : 'ما في حدا جوّا'}</div>
          {cur ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 5 }}>
                {cur.queue_no != null && <span style={{ fontSize: 34, fontWeight: 800, color: 'var(--c-primary)', minWidth: 54, textAlign: 'center', background: 'var(--c-primary-soft)', borderRadius: 14, padding: '2px 8px' }} aria-label="رقم الدور">{ar(cur.queue_no)}</span>}
                <div style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.35 }}>{cur.name}</div>
              </div>
              <div className="muted" style={{ fontSize: 13.5 }}>موعد <span dir="ltr">{cur.time}</span>{cur.called_at && <> · دخل <span dir="ltr">{cur.called_at}</span></>}</div>
            </>
          ) : <div className="muted" style={{ marginTop: 5 }}>{waiting.length ? `في ${ar(waiting.length)} واصلين بيستنوا` : 'ما في حدا واصل لهلّق'}</div>}
          <form action={callNextAction}>
            <button className="btn" style={{ width: '100%', minHeight: 64, marginTop: 14, fontSize: 18, justifyContent: 'center' }} disabled={!cur && !next}>
              {cur ? (next ? 'خلّصت — نادي اللي بعده' : 'خلّصت') : 'نادي أول واحد'}
            </button>
          </form>
        </section>

        <div style={{ display: 'flex', gap: 9 }}>
          {doctor.state === 'available' ? (
            <>
              <form action={stateAction} style={{ flex: 1 }}><input type="hidden" name="state" value="late" /><input type="hidden" name="minutes" value="10" />
                <button className="btn ghost" style={{ width: '100%', minHeight: 48, justifyContent: 'center' }}>متأخر ١٠ د</button></form>
              <form action={stateAction} style={{ flex: 1 }}><input type="hidden" name="state" value="break" />
                <button className="btn ghost" style={{ width: '100%', minHeight: 48, justifyContent: 'center' }}>استراحة</button></form>
            </>
          ) : (
            <form action={stateAction} style={{ flex: 1 }}><input type="hidden" name="state" value="available" />
              <button className="btn dark" style={{ width: '100%', minHeight: 48, justifyContent: 'center' }}>رجعت — متاح</button></form>
          )}
        </div>

        {next && (
          <section style={{ background: 'var(--c-primary-soft)', border: '1px solid #CFE3E3', borderRadius: 14, padding: '13px 15px', display: 'flex', alignItems: 'center', gap: 12 }} aria-label="التالي">
            <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--teal)', color: '#fff', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{next.queue_no != null ? ar(next.queue_no) : '—'}</span>
            <span>
              <span style={{ display: 'block', fontSize: 12.5, color: 'var(--teal)', fontWeight: 700 }}>الجاي</span>
              <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{next.name}</span>
              <span className="muted">واصل · موعده <span dir="ltr">{next.time}</span></span>
            </span>
          </section>
        )}

        <section className="card" aria-label="باقي اليوم">
          <div className="card-h"><h2 className="spacer">باقي اليوم</h2><span className="muted">{ar(rest.length)} مريض</span></div>
          {rest.length === 0 && <div className="row muted">ما في حدا.</div>}
          {rest.map((r) => (
            <div className="row" key={r.id} style={{ padding: '9px 15px' }}>
              <span className="time" dir="ltr" style={{ width: 44, fontSize: 13 }}>{r.time}</span>
              <span className="spacer" style={{ fontSize: 13.5 }}>{r.name}</span>
              <span className="pill" style={{ background: ST[r.status][1], color: ST[r.status][2] }}>{ST[r.status][0]}{r.queue_no != null ? ` · ${ar(r.queue_no)}` : ''}</span>
            </div>
          ))}
        </section>
        <p className="muted" style={{ textAlign: 'center', margin: 0 }}>الشاشة بتتحدّث لحالها كل ١٥ ثانية</p>
      </main>
    </div>
  );
}
