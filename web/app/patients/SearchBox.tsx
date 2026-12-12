'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type P = { id: string; name: string; phone: string };

// خانة بحث المرضى: بتطلّع خيارات وإنت عم تكتب (بدل ما تضطر تدوس «دوّر» وتستنى تحميل الصفحة).
export default function PatientSearchBox({ q }: { q: string }) {
  const router = useRouter();
  const [val, setVal] = useState(q);
  const [found, setFound] = useState<P[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', click);
    return () => removeEventListener('mousedown', click);
  }, []);

  useEffect(() => {
    const term = val.trim();
    if (term.length < 2) { setFound([]); return; }
    const c = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}&limit=8`, { signal: c.signal })
        .then((r) => r.json()).then((j) => setFound(j.patients ?? [])).catch(() => {});
    }, 250);
    return () => { clearTimeout(t); c.abort(); };
  }, [val]);

  return (
    <div style={{ position: 'relative', flex: 1 }} ref={box}>
      <label htmlFor="pq">بحث بالاسم أو الرقم</label>
      <input id="pq" name="q" value={val} autoComplete="off" onChange={(e) => { setVal(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} />
      {open && val.trim().length >= 2 && found.length > 0 && (
        <div className="sres" role="listbox" aria-label="خيارات المرضى" style={{ position: 'absolute', insetInlineStart: 0, insetInlineEnd: 0, top: '100%', zIndex: 5 }}>
          {found.map((p) => (
            <div key={p.id} className="sitem" role="option" aria-selected={false}
              onClick={() => { setOpen(false); router.push(`/patients?id=${p.id}`); }}>
              <div style={{ flex: 1 }}><b>{p.name}</b> <span className="muted" dir="ltr">{p.phone}</span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
