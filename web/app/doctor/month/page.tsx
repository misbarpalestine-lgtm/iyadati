import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { doctorMonth } from '@/lib/doctor';
import { LogoMark } from '@/app/ui/Logo';
import QrButton from '@/app/ui/QrButton';
import NoteBox from './NoteBox';

export const dynamic = 'force-dynamic';
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const ST: Record<string, string> = { booked: 'لسا', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', no_show: 'ما إجا' };
const fmtDay = (iso: string) => new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));

function shiftMonth(ym: string, by: number) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default async function DoctorMonth({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const m = await requireRole(['doctor']);
  const sp = await searchParams;
  const data = await doctorMonth(m.uid, sp.m);
  if (!data) return <main className="wrap"><div className="card" style={{ padding: 20, marginTop: 16 }}>الحساب مش مربوط بدكتور. احكي مع المدير.</div></main>;
  const { doctor, month, label, appts } = data;
  const byDay = new Map<string, typeof appts>();
  for (const a of appts) { if (!byDay.has(a.day)) byDay.set(a.day, []); byDay.get(a.day)!.push(a); }
  const days = [...byDay.keys()].sort();

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', minHeight: '100vh' }}>
      <header className="top" style={{ padding: '12px 16px', borderRadius: '0 0 18px 18px' }}>
        <LogoMark size={34} />
        <span className="spacer" style={{ lineHeight: 1.25 }}><b style={{ display: 'block' }}>{doctor.full_name}</b><span className="sub">مواعيد الشهر</span></span>
        <div className="top-actions">
          <QrButton />
          <Link className="btn ghost sm" href="/doctor" style={{ minHeight: 32 }}>رجوع لليوم</Link>
        </div>
      </header>
      <main style={{ padding: 14, display: 'grid', gap: 11 }}>
        <div className="card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link className="btn ghost sm" href={`/doctor/month?m=${shiftMonth(month.slice(0, 7), -1)}`}>السابق</Link>
          <span className="spacer" style={{ textAlign: 'center', fontWeight: 700 }}>{label}</span>
          <Link className="btn ghost sm" href={`/doctor/month?m=${shiftMonth(month.slice(0, 7), 1)}`}>التالي</Link>
        </div>
        <div className="card" style={{ padding: '10px 14px' }}><span className="muted">إجمالي المواعيد: </span><b>{ar(appts.length)}</b></div>

        {days.length === 0 && <div className="card muted" style={{ padding: 20, textAlign: 'center' }}>ما في مواعيد هالشهر.</div>}
        {days.map((day) => (
          <section key={day} className="card" aria-label={fmtDay(day)}>
            <div className="card-h"><h2 className="spacer" style={{ fontSize: 15 }}>{fmtDay(day)}</h2><span className="muted">{ar(byDay.get(day)!.length)}</span></div>
            {byDay.get(day)!.map((a) => (
              <div key={a.id} style={{ padding: '8px 16px', borderBottom: '1px solid var(--line2)' }}>
                <div className="row" style={{ padding: 0, border: 0 }}>
                  <span className="time" dir="ltr">{a.time}</span>
                  <span className="spacer">{a.name}</span>
                  <span className={`pill s-${a.status}`}>{ST[a.status] ?? a.status}</span>
                </div>
                {a.status === 'done' && <NoteBox id={a.id} note={a.note} rating={a.rating} />}
              </div>
            ))}
          </section>
        ))}
      </main>
    </div>
  );
}
