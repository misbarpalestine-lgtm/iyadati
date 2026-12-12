'use client';
import { useState } from 'react';
import { QrCode, X } from 'lucide-react';

// زر كيو آر مستقل (لصفحات إلها هيدر خاص مش عن طريق Shell، متل صفحات الدكتور)
export default function QrButton() {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<{ name: string; url: string; svg: string } | null>(null);
  const [err, setErr] = useState('');

  const load = async () => {
    setOpen(true);
    if (qr) return;
    try {
      const r = await fetch('/api/qr');
      const j = await r.json();
      if (j.ok) setQr(j); else setErr('ما قدرنا نجيب الكود');
    } catch { setErr('صار خطأ بالشبكة'); }
  };

  return (
    <>
      <button type="button" className="icon-btn" onClick={load} aria-label="كود المستوصف — صوّر المريض"><QrCode size={18} /></button>
      {open && (
        <>
          <div className="overlay" onClick={() => setOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="qr-title-doc">
            <div className="drawer-h"><h2 id="qr-title-doc" style={{ margin: 0, fontSize: 18 }} className="spacer">كود الحجز — صوّر المريض</h2><button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="سكّر"><X size={18} /></button></div>
            <div className="drawer-b" style={{ textAlign: 'center' }}>
              {err ? <div className="err">{err}</div> : !qr ? <div className="muted">عم يجيب الكود…</div> : (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 10 }}>{qr.name}</div>
                  <div style={{ background: '#fff', display: 'inline-block', padding: 16, borderRadius: 12 }} role="img" aria-label={`كود QR بيفتح ${qr.url}`} dangerouslySetInnerHTML={{ __html: qr.svg }} />
                  <p className="muted" style={{ marginTop: 10 }}>خلّي المريض يصوّر الكود بكاميرا تلفونه ليحجز موعده لحاله.</p>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
