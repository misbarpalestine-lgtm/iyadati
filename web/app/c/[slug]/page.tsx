import { LogoMark } from '@/app/ui/Logo';
import { notFound } from 'next/navigation';
import { clinicInfo, daySchedule, errorText } from '@/lib/public';
import { publicBook } from './actions';

export const dynamic = 'force-dynamic';
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const dayName = (d: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ar-PS', { ...opts, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = await clinicInfo((await params).slug);
  const slug = (await params).slug;
  return { title: c ? `${c.name} — المواعيد` : 'عيادتي', manifest: `/c/${encodeURIComponent(slug)}/manifest.webmanifest`, appleWebApp: { capable: true, title: c?.name ?? 'عيادتي' } };
}

export default async function PublicPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const clinic = await clinicInfo(slug);
  if (!clinic) notFound();
  const days = Array.from({ length: 7 }, (_, i) => addDays(clinic.today, i));
  const day = days.includes(sp.day || '') ? sp.day! : clinic.today;
  const allDoctors = await daySchedule(slug, day);
  const deps = [...new Map(allDoctors.filter((d) => d.dep).map((d) => [d.dep!.id, d.dep!])).values()];
  const dep = deps.find((x) => x.id === sp.dep);
  const doctors = dep ? allDoctors.filter((d) => d.dep?.id === dep.id) : allDoctors;
  // أقرب المواعيد بالقسم (أي دكتور فيه)
  const merged = dep ? doctors.flatMap((d) => d.slots.filter((x) => x.free).map((x) => ({ ...x, doctor: d }))).sort((a, b) => a.iso.localeCompare(b.iso)) : [];
  const sel = sp.doctor && sp.t ? allDoctors.find((d) => d.id === sp.doctor) : undefined;
  const selSlot = sel?.slots.find((s) => s.iso === sp.t);
  const href = (q: Record<string, string>) => `/c/${encodeURIComponent(slug)}?${new URLSearchParams(dep && !('dep' in q) ? { ...q, dep: dep.id } : q)}`;

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <header className="top" style={{ borderRadius: '0 0 16px 16px' }}>
        <LogoMark size={36} />
        <div className="spacer">
          <h1 style={{ fontSize: 19, margin: 0 }}>{clinic.name}</h1>
          <div className="sub">مين مداوم، والمواعيد الفاضية</div>
        </div>
      </header>

      <main style={{ padding: '14px 14px 40px' }}>
        <nav className="tabs" aria-label="الأيام" style={{ paddingTop: 0 }}>
          {days.map((d, i) => (
            <a key={d} className="tab" href={href({ day: d })} aria-current={d === day ? 'page' : undefined}>
              {i === 0 ? 'اليوم' : i === 1 ? 'بكرا' : dayName(d, { weekday: 'long' })} · {dayName(d, { day: 'numeric', month: 'numeric' })}
            </a>
          ))}
        </nav>

        {deps.length > 0 && (
          <nav className="tabs" aria-label="الأقسام">
            <a className="tab" href={`/c/${encodeURIComponent(slug)}?day=${day}`} aria-current={!dep ? 'page' : undefined}>كل الأقسام</a>
            {deps.map((x) => <a key={x.id} className="tab" href={`/c/${encodeURIComponent(slug)}?day=${day}&dep=${x.id}`} aria-current={dep?.id === x.id ? 'page' : undefined}>{x.name}</a>)}
          </nav>
        )}

        {sp.e && !selSlot && <div className="err" role="alert">{errorText(sp.e)}</div>}

        {sel && selSlot && (
          <section className="card" style={{ marginTop: 14, borderColor: 'var(--teal)' }} aria-label="تأكيد الحجز" id="book">
            <div className="card-h" style={{ background: 'var(--c-primary-soft)' }}>
              <h2 className="spacer">حجز عند {sel.name}</h2>
              <a href={href({ day })} className="btn ghost sm">إلغاء</a>
            </div>
            <div style={{ padding: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 17 }}>
                {dayName(day, { weekday: 'long', day: 'numeric', month: 'long' })} · الساعة <span dir="ltr">{selSlot.time}</span>
              </div>
              {sel.specialty && <div className="muted">{sel.specialty}</div>}
              {!selSlot.free ? <div className="err">هالوقت انحجز. ارجع واختار وقت ثاني.</div> : (
                <form action={publicBook} style={{ display: 'grid', gap: 12, marginTop: 14 }}>
                  <input type="hidden" name="slug" value={slug} /><input type="hidden" name="doctor" value={sel.id} />
                  <input type="hidden" name="t" value={selSlot.iso} /><input type="hidden" name="day" value={day} />
                  <div><label htmlFor="name">الاسم الرباعي</label><input id="name" name="name" required minLength={7} autoComplete="name" /></div>
                  <div><label htmlFor="phone">رقم الواتس</label><input id="phone" name="phone" required inputMode="tel" dir="ltr" placeholder="059xxxxxxx" autoComplete="tel" /></div>
                  {sp.e && <div className="err" role="alert" style={{ marginTop: 0 }}>{errorText(sp.e)}</div>}
                  <button className="btn" type="submit" style={{ minHeight: 52, fontSize: 16, justifyContent: 'center' }}>احجز الموعد</button>
                  <p className="muted" style={{ margin: 0 }}>بنستعمل رقمك بس عشان المستوصف يتواصل معك بخصوص مواعيدك.</p>
                </form>
              )}
            </div>
          </section>
        )}

        {doctors.length === 0 && <div className="card" style={{ marginTop: 14, padding: 18 }}>ما في دوام أو مواعيد فاضية بهاليوم.</div>}

        {dep && merged.length > 0 && (
          <section className="card" style={{ marginTop: 14, borderColor: 'var(--teal)' }} aria-label={`أقرب مواعيد ${dep.name}`}>
            <div className="card-h" style={{ background: 'var(--c-primary-soft)' }}><h2 className="spacer">أقرب المواعيد — {dep.name}</h2><span className="muted">عند أي دكتور</span></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 14 }}>
              {merged.slice(0, 12).map((x) => (
                <a key={x.doctor.id + x.iso} href={href({ day, doctor: x.doctor.id, t: x.iso }) + '#book'} className="tab" aria-label={`احجز الساعة ${x.time} عند ${x.doctor.name}`}>
                  <span dir="ltr">{x.time}</span>&nbsp;· {x.doctor.name}
                </a>
              ))}
            </div>
          </section>
        )}

        {doctors.map((d, i) => {
          const free = d.slots.filter((s) => s.free);
          const groupHead = !dep && deps.length > 0 && (i === 0 || doctors[i - 1].dep?.id !== d.dep?.id);
          return (
            <div key={d.id}>
            {groupHead && <div style={{ marginTop: 18, fontWeight: 700, color: 'var(--teal)' }}>{d.dep?.name ?? 'عيادات ثانية'}</div>}
            <section className="card" style={{ marginTop: 14 }} aria-label={d.name}>
              <div className="card-h">
                <h2 className="spacer">{d.name}{d.specialty ? <span className="muted" style={{ fontWeight: 400 }}> · {d.specialty}</span> : null}</h2>
                {d.state !== 'available' && <span className="pill" style={{ background: 'var(--c-orange-soft)', color: 'var(--c-orange-text)' }}>{d.state === 'late' ? 'متأخر شوي' : 'استراحة'}</span>}
                <span className="muted">{free.length ? `${ar(free.length)} فاضي` : 'مليان'}</span>
              </div>
              {free.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 14 }}>
                  {free.map((s) => (
                    <a key={s.iso} href={href({ day, doctor: d.id, t: s.iso }) + '#book'} className="tab" dir="ltr"
                       aria-current={sel?.id === d.id && sp.t === s.iso ? 'page' : undefined} aria-label={`احجز الساعة ${s.time}`}>{s.time}</a>
                  ))}
                </div>
              )}
            </section>
            </div>
          );
        })}
        <p className="muted" style={{ textAlign: 'center', marginTop: 20 }}>بدك تلغي أو تغيّر موعد؟ تواصل مع الاستقبال.</p>
      </main>
    </div>
  );
}
