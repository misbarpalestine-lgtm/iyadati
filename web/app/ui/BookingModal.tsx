'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { X, CheckCircle2, Copy, MessageCircle, Plus, Loader2 } from 'lucide-react';
import { bookingDoctors, bookingSlots, bookingCreate, patientLink, type BookDoctor, type BookResult } from './bookActions';

type P = { id: string; name: string; phone: string; family: string[] };

export default function BookingModal({ onClose }: { onClose: () => void }) {
  const router = useRouter(); const sp = useSearchParams();
  const [docs, setDocs] = useState<BookDoctor[]>([]);
  const [spec, setSpec] = useState('');
  const [doctor, setDoctor] = useState(sp.get('doctor') ?? '');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date());
  const [day, setDay] = useState(sp.get('slotday') ?? sp.get('day') ?? today);
  const [slots, setSlots] = useState<{ starts_at: string; time: string }[] | null>(null);
  const [slot, setSlot] = useState(sp.get('at') ?? '');
  const [name, setName] = useState(sp.get('name') ?? '');
  const [phone, setPhone] = useState(sp.get('phone') ?? '');
  const [note, setNote] = useState('');
  const [pq, setPq] = useState('');
  const [found, setFound] = useState<P[]>([]);
  const [res, setRes] = useState<BookResult | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [pending, start] = useTransition();

  useEffect(() => { bookingDoctors().then(setDocs); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => {
    if (!doctor || !day) { setSlots(null); return; }
    let live = true; setSlots(null);
    bookingSlots(doctor, day).then((s) => { if (live) { setSlots(s); if (!s.some((x) => x.starts_at === slot)) setSlot(''); } });
    return () => { live = false; };
  }, [doctor, day]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pq.trim().length < 2) { setFound([]); return; }
    const c = new AbortController();
    const t = setTimeout(() => fetch(`/api/search?q=${encodeURIComponent(pq)}&limit=6`, { signal: c.signal }).then((r) => r.json()).then((j) => setFound(j.patients ?? [])).catch(() => {}), 250);
    return () => { clearTimeout(t); c.abort(); };
  }, [pq]);

  const specs = useMemo(() => [...new Set(docs.map((d) => d.department ?? d.specialty).filter(Boolean))] as string[], [docs]);
  const shown = docs.filter((d) => !spec || d.department === spec || d.specialty === spec);
  const submit = () => start(async () => {
    const r = await bookingCreate({ doctorId: doctor, startsAt: slot, name, phone, note, waitId: sp.get('wl') ?? undefined });
    setRes(r);
    if (r.ok) router.refresh();
  });
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); setCopied(what); } catch { setCopied('') } };
  const again = () => { setRes(null); setLink(null); setSlot(''); setName(''); setPhone(''); setNote(''); setPq(''); setCopied(''); bookingSlots(doctor, day).then(setSlots); };

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bk-title">
        <div className="drawer-h"><h2 id="bk-title" style={{ margin: 0, fontSize: 18 }} className="spacer">حجز موعد جديد</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="سكّر"><X size={18} /></button></div>
        <div className="drawer-b">
          {res?.ok ? (
            <div style={{ display: 'grid', gap: 12 }} role="status">
              <div className="ok" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><CheckCircle2 size={20} /> انحجز الموعد وانحفظ بالقاعدة</div>
              <dl className="kv"><dt>المريض</dt><dd>{res.patient}</dd><dt>الطبيب</dt><dd>{res.doctor}</dd><dt>الموعد</dt><dd dir="ltr" style={{ textAlign: 'start' }}>{res.when}</dd><dt>رقم الحجز</dt><dd dir="ltr" style={{ textAlign: 'start' }}>#{res.ref}</dd></dl>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a className="btn" href={res.wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />فتح واتساب</a>
                <button type="button" className="btn ghost" onClick={async () => { const l = link ?? await patientLink(res.id); if (l) { setLink(l); copy(l, 'link'); } }}><Copy size={16} />{copied === 'link' ? 'انسخ ✓' : 'نسخ رابط المريض'}</button>
                <a className="btn ghost" href={`/reception?doctor=${res.doctorId}&day=${res.day}&appt=${res.id}`}>تفاصيل الموعد</a>
                <button type="button" className="btn ghost" onClick={again}><Plus size={16} />حجز آخر</button>
              </div>
              {link && <input readOnly value={link} dir="ltr" aria-label="رابط المريض" onFocus={(e) => e.target.select()} />}
              <p className="muted" style={{ margin: 0 }}>فتح واتساب ما بيعني إنه الرسالة انبعتت. تأكد من الإرسال بنفسك.</p>
            </div>
          ) : (
            <>
              <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                <legend style={{ fontWeight: 800, marginBottom: 6 }}>المريض</legend>
                <div style={{ position: 'relative' }}>
                  <label htmlFor="bk-q">دوّر على مريض موجود (اسم أو رقم)</label>
                  <input id="bk-q" value={pq} onChange={(e) => setPq(e.target.value)} placeholder="مثلًا: أحمد أو 0599" autoComplete="off" />
                  {found.length > 0 && (
                    <div className="sres" style={{ position: 'static', marginTop: 6, boxShadow: 'none' }}>
                      {found.map((p) => (
                        <div key={p.id} className="sitem" role="button" tabIndex={0} onClick={() => { setName(p.name); setPhone(p.phone); setPq(''); setFound([]); }} onKeyDown={(e) => { if (e.key === 'Enter') { setName(p.name); setPhone(p.phone); setPq(''); setFound([]); } }}>
                          <div><b>{p.name}</b> <span className="muted" dir="ltr">{p.phone}</span>{p.family.length > 0 && <div className="muted">نفس الرقم: {p.family.join('، ')}</div>}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 8 }}>
                  <div><label htmlFor="bk-name">الاسم الرباعي</label><input id="bk-name" value={name} onChange={(e) => setName(e.target.value)} required /></div>
                  <div><label htmlFor="bk-phone">رقم الواتس</label><input id="bk-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" placeholder="059xxxxxxx" required /></div>
                </div>
                <p className="muted" style={{ margin: 0 }}>مريض جديد؟ اكتب اسمه ورقمه وبينضاف لحاله.</p>
              </fieldset>
              <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
                <legend style={{ fontWeight: 800, marginBottom: 6 }}>الموعد</legend>
                <div><label htmlFor="bk-spec">التخصص / القسم</label><select id="bk-spec" value={spec} onChange={(e) => setSpec(e.target.value)}><option value="">الكل</option>{specs.map((s) => <option key={s}>{s}</option>)}</select></div>
                <div><label htmlFor="bk-doc">الطبيب</label><select id="bk-doc" value={doctor} onChange={(e) => setDoctor(e.target.value)} required><option value="">اختار</option>{shown.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialty ? ` · ${d.specialty}` : ''}</option>)}</select></div>
                <div><label htmlFor="bk-day">التاريخ</label><input id="bk-day" type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} /></div>
              </fieldset>
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>الأوقات الفاضية <span className="muted">(المدة حسب دوام الطبيب)</span></div>
                {!doctor && <div className="muted">اختار الطبيب أول.</div>}
                {doctor && slots === null && <div className="skel" style={{ height: 40 }} />}
                {slots && slots.length === 0 && <div className="muted">ما في أوقات فاضية بهاليوم.</div>}
                {slots && slots.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="radiogroup" aria-label="الأوقات الفاضية">
                    {slots.map((s) => <button type="button" key={s.starts_at} role="radio" aria-checked={slot === s.starts_at} className={`tab${slot === s.starts_at ? ' on' : ''}`} onClick={() => setSlot(s.starts_at)} dir="ltr">{s.time}</button>)}
                  </div>
                )}
              </div>
              <div><label htmlFor="bk-note">ملاحظة إدارية (اختياري)</label><textarea id="bk-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} /></div>
              {res && !res.ok && <div className="err" role="alert" style={{ margin: 0 }}>{res.error}</div>}
              <button type="button" className="btn" style={{ justifyContent: 'center' }} disabled={pending || !doctor || !slot || !name.trim() || !phone.trim()} onClick={submit}>
                {pending ? <><Loader2 size={16} />عم يحجز…</> : 'تأكيد الحجز'}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
