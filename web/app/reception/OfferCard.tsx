'use client';
import { useEffect, useState, useTransition } from 'react';
import { prepareWhatsapp, markSentAction } from './actions';

type O = { id: string; status: 'draft' | 'pending'; expires_at: string | null; patient_name: string; doctor_name: string; time: string; day: string };

function left(exp: string | null) {
  if (!exp) return 0;
  return Math.max(0, Math.floor((new Date(exp).getTime() - Date.now()) / 1000));
}

export default function OfferCard({ o, doctor, day, back }: { o: O; doctor: string; day: string; back?: string }) {
  const [opened, setOpened] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // الثواني بتنحسب من expires_at مباشرة بكل رسم؛ المؤقّت بس بيجبر إعادة الرسم.
  const [, tick] = useState(0);
  useEffect(() => {
    if (o.status !== 'pending') return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [o.status, o.expires_at]);
  const sec = left(o.expires_at);

  const open = () => start(async () => {
    setErr(null);
    const r = await prepareWhatsapp(o.id);
    if (r.error || !r.url) { setErr(r.error || 'صار خطأ'); return; }
    window.open(r.url, '_blank', 'noopener');
    setOpened(true);
  });

  return (
    <div className="offer">
      <div style={{ fontWeight: 700, fontSize: 14 }}>موعد {o.time} · {new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(o.day + 'T00:00:00Z'))} · {o.doctor_name}</div>
      <div className="muted" style={{ margin: '2px 0 10px' }}>معروض على: <b style={{ color: 'var(--navy)' }}>{o.patient_name}</b></div>
      {o.status === 'draft' ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn dark sm" onClick={open} disabled={pending}>{pending ? '…' : '١. افتح واتساب'}</button>
          <form action={markSentAction}>
            <input type="hidden" name="id" value={o.id} /><input type="hidden" name="doctor" value={doctor} /><input type="hidden" name="day" value={day} />{back && <input type="hidden" name="back" value={back} />}
            <button className="btn sm" disabled={!opened} title={opened ? '' : 'افتح واتساب وابعت أول'}>٢. انبعت — ابدأ المهلة</button>
          </form>
        </div>
      ) : (
        <div style={{ fontWeight: 600 }} aria-live="polite">
          {sec > 0 ? <>بانتظار الرد · باقي <span dir="ltr">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span></> : 'انتهت المهلة — بينتقل للي بعده'}
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </div>
  );
}
