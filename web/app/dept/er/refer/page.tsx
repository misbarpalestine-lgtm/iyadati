import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import * as Rp from '@/lib/reports';
import { referAction } from '../../actions';

export const dynamic = 'force-dynamic';
const TZ = 'Asia/Hebron';
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(d);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

export default async function ReferPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const m = await requireRole(['er', 'owner', 'admin']);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day || '') ? sp.day : today();
  const slots = await Rp.freeSlots(m.uid, m.clinicId, day);
  const docs = [...new Map(slots.map((s) => [s.doctor_id, s])).values()];
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() + i * 864e5); return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); });
  const label = (d: string) => new Intl.DateTimeFormat('ar-PS', { weekday: 'short', day: 'numeric', timeZone: TZ }).format(new Date(d + 'T12:00:00Z'));
  return (
    <AppShell me={m}>
      <main style={{ maxWidth: 900 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
        <h1 style={{ fontSize: 22, margin: '16px 0 8px' }}>تحويل مريض لدكتور مختص</h1>
        <nav aria-label="الأيام" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {days.map((d) => <a key={d} className={`tab${d === day ? ' on' : ''}`} href={`?day=${d}`} aria-current={d === day ? 'page' : undefined}>{label(d)}</a>)}
        </nav>
        {docs.length === 0 && <div className="card row muted">ما في مواعيد فاضية بهاليوم.</div>}
        <form action={referAction} className="card" style={{ padding: 16, display: 'grid', gap: 12 }} aria-label="نموذج التحويل">
          <input type="hidden" name="day" value={day} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <div><label htmlFor="name">اسم المريض الرباعي</label><input id="name" name="name" required /></div>
            <div><label htmlFor="phone">رقم الواتس</label><input id="phone" name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" /></div>
          </div>
          <div><label htmlFor="note">سبب التحويل (بيشوفه الدكتور والاستقبال)</label><input id="note" name="note" maxLength={300} /></div>
          {docs.map((d) => (
            <fieldset key={d.doctor_id} style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12 }}>
              <legend style={{ fontWeight: 700, padding: '0 6px' }}>{d.doctor_name}{d.department_name ? ` · ${d.department_name}` : d.specialty ? ` · ${d.specialty}` : ''}</legend>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {slots.filter((s) => s.doctor_id === d.doctor_id).map((s) => (
                  <label key={String(s.slot_start)} className="tab" style={{ cursor: 'pointer' }}>
                    <input type="radio" name="slot" value={`${d.doctor_id}|${new Date(s.slot_start).toISOString()}`} required style={{ width: 'auto', marginInlineEnd: 4 }} aria-label={`${d.doctor_name} الساعة ${hm(new Date(s.slot_start))}`} />
                    <span dir="ltr">{hm(new Date(s.slot_start))}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          {docs.length > 0 && <button className="btn">حوّل واحجز</button>}
        </form>
      </main>
    </AppShell>
  );
}
