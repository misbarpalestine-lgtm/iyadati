import { LogoMark } from '@/app/ui/Logo';
import type { Metadata } from 'next';
import { family, offer as getOffer, recentVisits } from '@/lib/patient';
import { cancelAction, respondAction, earlierAction, ackMoveAction } from './actions';
import Countdown from './Countdown';
import Onboarding from '@/app/Onboarding';
import TestNotify from './TestNotify';
import RateVisit from './RateVisit';
import { vapidPublic } from '@/lib/push';

export const dynamic = 'force-dynamic';
// الرابط سرّي: ما بينفهرس، وما بيطلع بالـ Referer
// manifest خاص بالتوكِن: لما يضيفها المريض عالشاشة الرئيسية ترجع لنفس رابطه، مش لتسجيل دخول الموظفين
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  return {
    title: 'مواعيدي — عيادتي',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
    manifest: `/p/${encodeURIComponent(token)}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: 'مواعيدي' },
  };
}

const TZ = 'Asia/Hebron';
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const fmtDay = (d: Date) => new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ }).format(d);
const fmtTime = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(d);

const MSG: Record<string, string> = {
  move_ok: 'تمام، موعدك ثابت عند الدكتور الجديد.',
  cancelled: 'انلغى الموعد. شكرًا إنك بلّغت، هيك مريض ثاني بيستفيد من الوقت.',
  accepted: 'تمام، الموعد صار إلك.',
  declined: 'تمام، بنعرضه على غيرك.',
  moved: 'تأجّل الموعد. موعدك القديم صار متاح لغيرك.',
  earlier_on: 'تمام. إذا فضي موعد أقرب عند نفس الدكتور، المستوصف بيبعتلك. إذا قبلته، موعدك الحالي بينلغى لحاله.',
  earlier_off: 'طلعت من قائمة الانتظار.',
  rated: 'شكرًا، وصلنا تقييمك.',
};
const ERR: Record<string, string> = {
  'not found': 'الموعد مش موجود.',
  'not cancellable': 'هالموعد ما بينلغى من هون (يمكن انلغى قبل، أو إنت واصل). تواصل مع الاستقبال.',
  'too late': 'وقت الموعد فات.',
  'slot taken': 'هالوقت انحجز قبل شوي. اختار وقت ثاني.',
  'not a valid slot': 'هالوقت مش متاح.',
  'same slot': 'هاد نفس موعدك الحالي.',
  'doctor off': 'الدكتور مش موجود بهالوقت.',
  expired: 'خلصت مهلة العرض، وانعرض على اللي بعدك.',
  accepted: 'هالعرض انقبل قبل.',
  declined: 'هالعرض انرفض قبل.',
  lost: 'حدا ثاني أخذ الموعد.',
  draft: 'العرض لسا مش فعّال.',
  'not allowed': 'هالعرض مش إلك.',
  error: 'صار خطأ. جرّب مرة ثانية أو تواصل مع الاستقبال.',
};

function Shell({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div style={{ maxWidth: 520, margin: '0 auto', minHeight: '100vh' }}>
      <header className="top" style={{ padding: '12px 16px' }}>
        <LogoMark size={36} />
        <span className="spacer" style={{ fontWeight: 700 }}>عيادتي</span>
        {label && <span className="sub" dir="ltr">{label}</span>}
      </header>
      <main style={{ padding: 14, display: 'grid', gap: 12 }}>{children}</main>
    </div>
  );
}

export default async function PatientPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const fam = await family(token);
  if (!fam) {
    return (
      <Shell>
        <div className="card" style={{ padding: 18 }}>
          <h1 style={{ fontSize: 19, margin: 0 }}>الرابط مش صالح أو انتهى</h1>
          <p className="muted">اطلب رابط جديد من استقبال المستوصف.</p>
        </div>
      </Shell>
    );
  }
  const off = sp.offer ? await getOffer(token, sp.offer) : null;
  const visits = await recentVisits(token);
  const unrated = visits.filter((v) => v.rating == null);
  const today = fam.appts.filter((a) => a.is_today && (a.status === 'arrived' || a.status === 'in_room'));
  const upcoming = fam.appts.filter((a) => !today.includes(a));
  const slug = fam.appts[0]?.clinic_slug;

  return (
    <Shell label={fam.label}>
      <Onboarding mode={{ kind: 'family', token }} vapid={vapidPublic()} />
      <TestNotify token={token} />
      {sp.msg && MSG[sp.msg] && <div className="ok" role="status" style={{ marginTop: 0 }}>{MSG[sp.msg]}</div>}
      {sp.err && <div className="err" role="alert" style={{ marginTop: 0 }}>{ERR[sp.err] ?? ERR.error}</div>}

      {off && (
        <section className="offer" style={{ margin: 0 }} aria-label="عرض موعد">
          <div style={{ fontSize: 15, fontWeight: 700 }}>صار في موعد فاضي</div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 6 }}>{off.doctor_name}{off.specialty ? ` — ${off.specialty}` : ''}</div>
          <div className="muted" style={{ fontSize: 14 }}>{fmtDay(new Date(off.starts_at))} · الساعة <span dir="ltr">{fmtTime(new Date(off.starts_at))}</span> · لـ {off.patient_name}</div>
          {off.status === 'pending' && off.expires_at ? (
            <>
              <div style={{ marginTop: 10, fontWeight: 600 }}>باقي للرد: <Countdown until={new Date(off.expires_at).toISOString()} /></div>
              <div style={{ display: 'flex', gap: 9, marginTop: 12 }}>
                <form action={respondAction} style={{ flex: 1 }}>
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="offer" value={off.offer_id} /><input type="hidden" name="answer" value="yes" />
                  <button className="btn" style={{ width: '100%', minHeight: 50, justifyContent: 'center' }}>آه، بدي إياه</button>
                </form>
                <form action={respondAction} style={{ flex: 1 }}>
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="offer" value={off.offer_id} /><input type="hidden" name="answer" value="no" />
                  <button className="btn ghost" style={{ width: '100%', minHeight: 50, justifyContent: 'center' }}>لأ، شكرًا</button>
                </form>
              </div>
              <p className="muted" style={{ margin: '10px 0 0' }}>أول واحد بيوافق بياخده. بدون رد، بينعرض على اللي بعدك.</p>
            </>
          ) : !sp.msg && <div style={{ marginTop: 10, fontWeight: 600 }}>{ERR[off.status] ?? (off.status === 'accepted' ? 'الموعد صار إلك.' : 'العرض مش فعّال.')}</div>}
        </section>
      )}

      {today.map((a) => (
        <section key={a.appointment_id} style={{ background: 'var(--teal)', color: '#fff', borderRadius: 15, padding: '17px 18px' }} aria-label={`دور ${a.patient_name}`}>
          <div style={{ fontSize: 12.5, color: '#D6E8FD' }}>{a.patient_name} · {a.doctor_name}</div>
          {a.status === 'in_room' ? (
            <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>دورك هلّق — تفضّل</div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, marginTop: 5 }}>
              <span style={{ fontSize: 52, fontWeight: 700, lineHeight: 1 }}>{a.queue_no != null ? ar(a.queue_no) : '—'}</span>
              <span style={{ fontSize: 14, paddingBottom: 8, lineHeight: 1.6 }}>
                {a.ahead === 0 ? 'إنت الجاي' : <>قدامك {ar(a.ahead ?? 0)} {a.ahead === 1 ? 'مريض' : 'مرضى'}</>}
                {(() => { const n = (a.ahead ?? 0) + (a.doctor_busy ? 1 : 0); return n && a.slot_minutes ? <><br />تقريبًا {ar(n * a.slot_minutes)} دقيقة</> : null; })()}
              </span>
            </div>
          )}
          <div style={{ fontSize: 12, color: '#D6E8FD', marginTop: 8 }}>حدّث الصفحة لتشوف آخر دور. الوقت تقدير، مش وعد.</div>
        </section>
      ))}

      {unrated.length > 0 && !sp.msg && (
        <section className="card" style={{ padding: 16 }} aria-label="تقييم آخر زيارة">
          <div style={{ fontWeight: 700 }}>{unrated[0].patient_name} · {unrated[0].doctor_name}{unrated[0].specialty ? ` — ${unrated[0].specialty}` : ''}</div>
          <div className="muted" style={{ fontSize: 13 }}>{fmtDay(new Date(unrated[0].starts_at))}</div>
          <RateVisit token={token} appointmentId={unrated[0].appointment_id} />
        </section>
      )}

      <section className="card" aria-label="مواعيد العيلة">
        <div className="card-h"><h2 className="spacer">مواعيد العيلة ع هالرقم</h2><span className="muted">{ar(upcoming.length)}</span></div>
        {upcoming.length === 0 && <div className="row muted">ما في مواعيد جاية.</div>}
        {upcoming.map((a) => (
          <div key={a.appointment_id} style={{ padding: '12px 16px', borderBottom: '1px solid var(--line2)' }}>
            <div style={{ fontWeight: 700 }}>{a.patient_name}</div>
            <div className="muted" style={{ fontSize: 14 }}>{a.doctor_name}{a.specialty ? ` · ${a.specialty}` : ''}</div>
            <div style={{ fontSize: 14, marginTop: 2 }}>{fmtDay(new Date(a.starts_at))} · <span dir="ltr">{fmtTime(new Date(a.starts_at))}</span></div>
            {fam.moves.has(a.appointment_id) && (() => { const m = fam.moves.get(a.appointment_id)!; return (
              <div role="alert" aria-label="تغيّر الدكتور" style={{ marginTop: 8, padding: 10, borderRadius: 10, background: '#FFF4E0', border: '1px solid #F2D29B' }}>
                <div style={{ fontWeight: 700 }}>⚠ تغيّر الدكتور</div>
                <div style={{ fontSize: 14 }}>{m.from_name} مش موجود بهالوقت، موعدك صار عند <b>{m.to_name}</b> بنفس الوقت. إذا ما ردّيت، بيضل الموعد عند {m.to_name}.</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  <form action={ackMoveAction}><input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={a.appointment_id} /><button className="btn sm">موافق</button></form>
                  <a className="btn ghost sm" href={`/p/${token}/move?a=${a.appointment_id}`}>أجّل</a>
                  <details><summary className="btn danger sm" style={{ display: 'inline-flex' }}>ألغي</summary>
                    <form action={cancelAction} style={{ marginTop: 6 }}><input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={a.appointment_id} /><button className="btn danger sm">آه، ألغي الموعد</button></form>
                  </details>
                </div>
              </div>); })()}
            {fam.earlier.has(a.appointment_id) && <div className="pill s-booked" style={{ display: 'inline-block', marginTop: 6 }}>بقائمة الانتظار لموعد أقرب</div>}
            {a.status === 'booked' && new Date(a.starts_at) > new Date() && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {!fam.moves.has(a.appointment_id) && <a className="btn ghost sm" href={`/p/${token}/move?a=${a.appointment_id}`}>تأجيل</a>}
                <form action={earlierAction}>
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={a.appointment_id} />
                  <input type="hidden" name="on" value={fam.earlier.has(a.appointment_id) ? '0' : '1'} />
                  <button className="btn ghost sm">{fam.earlier.has(a.appointment_id) ? 'اطلع من الانتظار' : 'بدي موعد أقرب'}</button>
                </form>
              </div>
            )}
            {a.status === 'booked' && new Date(a.starts_at) > new Date() && !fam.moves.has(a.appointment_id) && (
              <details style={{ marginTop: 8 }}>
                <summary className="btn danger sm" style={{ display: 'inline-flex' }}>إلغاء الموعد</summary>
                <form action={cancelAction} style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={a.appointment_id} />
                  <span style={{ fontSize: 14 }}>أكيد بدك تلغي موعد {a.patient_name}؟</span>
                  <button className="btn danger sm">آه، ألغيه</button>
                </form>
              </details>
            )}
          </div>
        ))}
      </section>

      {visits.length > 0 && (
        <section className="card" aria-label="زياراتكم السابقة">
          <div className="card-h"><h2 className="spacer">زياراتكم السابقة</h2></div>
          {visits.map((v) => (
            <div key={v.appointment_id} style={{ padding: '10px 16px', borderBottom: '1px solid var(--line2)' }}>
              <div style={{ fontWeight: 600 }}>{v.patient_name} · {v.doctor_name}</div>
              <div className="muted" style={{ fontSize: 13 }}>{fmtDay(new Date(v.starts_at))}</div>
              {v.rating != null && <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>تقييمك: {'★'.repeat(v.rating)}{'☆'.repeat(5 - v.rating)}</div>}
            </div>
          ))}
        </section>
      )}

      {slug && <a href={`/c/${encodeURIComponent(slug)}`} className="btn ghost" style={{ justifyContent: 'center' }}>شوف مين مداوم واحجز موعد</a>}
      <p className="muted" style={{ textAlign: 'center', margin: 0 }}>هالرابط خاص بعيلتك. لا تبعته لحدا.</p>
    </Shell>
  );
}
