'use client';
import { useState } from 'react';

const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

export default function TestNotify({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const run = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/push/test/family', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      const j = await r.json();
      setMsg(!j.ok ? 'صار خطأ، جرّب كمان مرة' : j.sent ? `انبعت الإشعار ✅ (${ar(j.sent)})` : 'ما في جهاز مفعّل إشعارات هون — فعّلها الأول من فوق');
    } catch { setMsg('صار خطأ بالشبكة'); }
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className="btn ghost sm" onClick={run} disabled={busy}>{busy ? 'عم يبعت…' : 'فحص الإشعارات'}</button>
      {msg && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{msg}</div>}
    </div>
  );
}
