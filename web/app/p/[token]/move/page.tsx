import type { Metadata } from 'next';
import { family, validToken } from '@/lib/patient';
import { daySchedule } from '@/lib/public';
import { moveAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'تأجيل موعد — عيادتي', robots: { index: false, follow: false }, referrer: 'no-referrer' };
const TZ = 'Asia/Hebron';
const dayName = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ar-PS', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ERR: Record<string, string> = { 'doctor off': 'الدكتور مش موجود بهالوقت. اختار وقت ثاني.', 'slot taken': 'هالوقت انحجز قبل شوي. اختار وقت ثاني.', 'not a valid slot': 'هالوقت مش متاح.', 'same slot': 'هاد نفس موعدك الحالي.', 'not cancellable': 'هالموعد ما بيتأجّل من هون. تواصل مع الاستقبال.', 'not found': 'الموعد مش موجود.' };

export default async function Move({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const fam = validToken(token) ? await family(token) : null;
  const a = fam?.appts.find((x) => x.appointment_id === sp.a && x.status === 'booked');
  if (!fam || !a) return <main className="wrap" style={{ maxWidth: 520 }}><div className="card" style={{ padding: 18 }}>الموعد مش متاح للتأجيل. <a href={validToken(token) ? `/p/${token}` : '/'}>رجوع</a></div></main>;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const day = days.includes(sp.day || '') ? sp.day! : today;
  const doc = (await daySchedule(a.clinic_slug, day)).find((d) => d.id === a.doctor_id);
  const free = doc?.slots.filter((s) => s.free) ?? [];
  const cur = new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).format(new Date(a.starts_at));
  const base = `/p/${token}/move?a=${a.appointment_id}`;
  return (
    <div style={{ maxWidth: 520, margin: '0 auto' }}>
      <header className="top" style={{ padding: '12px 16px' }}>
        <a href={`/p/${token}`} className="btn ghost sm">← رجوع</a>
        <span className="spacer" style={{ fontWeight: 700 }}>تأجيل موعد</span>
      </header>
      <main style={{ padding: 14, display: 'grid', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontWeight: 700 }}>{a.patient_name}</div>
          <div className="muted">{a.doctor_name} · موعدك الحالي: {cur}</div>
          <div className="muted" style={{ marginTop: 4 }}>اختار وقت جديد. لما ينحجز، موعدك الحالي بينلغى.</div>
        </div>
        {sp.err && <div className="err" role="alert" style={{ marginTop: 0 }}>{ERR[sp.err] ?? 'صار خطأ.'}</div>}
        <nav className="tabs" aria-label="الأيام" style={{ paddingTop: 0 }}>
          {days.map((d, i) => <a key={d} className="tab" href={`${base}&day=${d}`} aria-current={d === day ? 'page' : undefined}>{i === 0 ? 'اليوم' : i === 1 ? 'بكرا' : dayName(d, { weekday: 'long' })} · {dayName(d, { day: 'numeric', month: 'numeric' })}</a>)}
        </nav>
        <section className="card" aria-label="الأوقات الفاضية">
          {free.length === 0 && <div className="row muted">ما في أوقات فاضية عند {a.doctor_name} بهاليوم.</div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: free.length ? 14 : 0 }}>
            {free.map((s) => (
              <form key={s.iso} action={moveAction}>
                <input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={a.appointment_id} />
                <input type="hidden" name="t" value={s.iso} /><input type="hidden" name="day" value={day} />
                <button className="tab" dir="ltr" aria-label={`أجّل للساعة ${s.time}`}>{s.time}</button>
              </form>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
