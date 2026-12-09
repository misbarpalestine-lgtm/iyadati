'use client';
import { useEffect, useRef, useState } from 'react';
import { Maximize } from 'lucide-react';
import { LogoMark } from '@/app/ui/Logo';

type D = { id: string; name: string; specialty: string | null; room: string | null; state: string; now: number | null; since: string | null; next: number[]; nowName: string | null; nextNames: string[] };
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

export default function Tv({ token }: { token: string }) {
  const [data, setData] = useState<{ clinic: string | null; doctors: D[] } | null>(null);
  const [bad, setBad] = useState(false);
  const [stale, setStale] = useState(false);
  const [flash, setFlash] = useState<Record<string, number>>({});
  const [clock, setClock] = useState(new Date());
  const prev = useRef<Record<string, number | null>>({});
  const [sound, setSound] = useState(false);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch(`/tv/${token}/data`, { cache: 'no-store' });
        if (r.status === 404) { setBad(true); return; }
        const j = await r.json(); if (!live) return;
        const changed: Record<string, number> = {};
        for (const d of j.doctors as D[]) if (d.now !== null && prev.current[d.id] !== undefined && prev.current[d.id] !== d.now) changed[d.id] = Date.now();
        prev.current = Object.fromEntries((j.doctors as D[]).map((d) => [d.id, d.now]));
        if (Object.keys(changed).length) { setFlash((f) => ({ ...f, ...changed })); if (sound) beep(); }
        setData(j); setStale(false);
      } catch { setStale(true); }
    };
    load(); const t = setInterval(load, 5000); const c = setInterval(() => setClock(new Date()), 1000);
    return () => { live = false; clearInterval(t); clearInterval(c); };
  }, [token, sound]);
  const beep = () => { try { const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.3, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .8); o.start(); o.stop(a.currentTime + .8); } catch {} };
  if (bad) return <div className="tv" style={{ justifyContent: 'center', alignItems: 'center' }}><h1>الرابط مش صالح</h1><p>اطلب رابط جديد من مدير المستوصف.</p></div>;
  return (
    <div className="tv">
      <header className="tv-h">
        <LogoMark size={64} />
        <div><div style={{ fontSize: 34, fontWeight: 800 }}>{data?.clinic ?? 'عيادتي'}</div><div style={{ color: '#9FC3E6', fontSize: 18 }}>شاشة الدور</div></div>
        <div className="tv-clock"><b dir="ltr">{new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Hebron' }).format(clock)}</b>
          <span style={{ fontSize: 18, color: '#9FC3E6' }}>{new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Hebron' }).format(clock)}</span></div>
        <button type="button" onClick={() => { document.documentElement.requestFullscreen?.(); setSound(true); }} style={{ background: 'rgba(255,255,255,.12)', border: 0, color: '#fff', borderRadius: 12, padding: '10px 14px', cursor: 'pointer', display: 'flex', gap: 6, alignItems: 'center' }}><Maximize size={18} />ملء الشاشة + صوت</button>
      </header>
      {stale && <div style={{ background: '#EB5757', padding: 10, borderRadius: 12, fontWeight: 700 }}>الاتصال مقطوع — الأرقام ممكن تكون قديمة</div>}
      {data && data.doctors.length === 0 && <div style={{ fontSize: 28, textAlign: 'center', marginTop: 60 }}>ما في دور هلّق</div>}
      <div className="tv-grid">
        {data?.doctors.map((d) => (
          <section key={d.id} className={`tv-card${flash[d.id] && Date.now() - flash[d.id] < 6000 ? ' flash' : ''}`} aria-label={`دور ${d.name}`}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><b style={{ fontSize: 26 }}>{d.name}</b><span style={{ color: '#9FC3E6' }}>{d.specialty ?? ''}</span><span style={{ marginInlineStart: 'auto', fontSize: 22 }}>{d.room ? `غرفة ${d.room}` : ''}</span></div>
            <div style={{ color: '#9FC3E6' }}>{d.now !== null ? 'الدور الحالي' : d.state === 'late' ? 'الطبيب متأخر' : d.state === 'break' ? 'استراحة' : 'بانتظار الاستدعاء'}</div>
            <div className="tv-now" aria-live="polite">{d.now !== null ? <>{d.nowName && <span className="tv-name">{d.nowName}</span>}{ar(d.now)}</> : '—'}</div>
            {d.next.length > 0 && <div><div style={{ color: '#9FC3E6', marginBottom: 6 }}>الأدوار التالية</div><div className="tv-next">{d.next.map((n, i) => <span key={n}>{d.nextNames[i] ? `${d.nextNames[i]} — ` : ''}{ar(n)}</span>)}</div></div>}
          </section>
        ))}
      </div>
    </div>
  );
}
