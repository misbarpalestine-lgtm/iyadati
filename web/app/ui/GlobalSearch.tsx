'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Loader2, User, Stethoscope, Tags, CalendarClock, Clock } from 'lucide-react';
import type { SearchResult } from '@/lib/search';

const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', cancelled: 'ملغي', no_show: 'ما إجا', available: 'متاح', late: 'متأخر', break: 'استراحة' };
const wa = (p: string) => `https://wa.me/${p.replace(/\D/g, '').replace(/^0/, '970')}`;
type Item = { href: string; key: string };

export default function GlobalSearch({ onBook }: { onBook: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [limit, setLimit] = useState(6);
  const inp = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inp.current?.focus(); setOpen(true); } };
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    addEventListener('keydown', k); addEventListener('mousedown', click);
    return () => { removeEventListener('keydown', k); removeEventListener('mousedown', click); };
  }, []);

  // Debounce + إلغاء الطلب القديم: ما بتظهر نتيجة عبارة قديمة بعد ما تغيّرت
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { ctl.current?.abort(); setRes(null); setLoading(false); return; }
    setLoading(true); setErr(false);
    const t = setTimeout(async () => {
      ctl.current?.abort();
      const c = new AbortController(); ctl.current = c;
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(term)}&limit=${limit}`, { signal: c.signal, cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (!c.signal.aborted) { setRes(j); setSel(0); setLoading(false); }
      } catch (e) { if ((e as Error).name !== 'AbortError') { setErr(true); setLoading(false); } }
    }, 250);
    return () => clearTimeout(t);
  }, [q, limit]);

  const items: Item[] = [];
  if (res) {
    res.patients.forEach((p) => items.push({ key: 'p' + p.id, href: `/patients?id=${p.id}` }));
    res.doctors.forEach((d) => items.push({ key: 'd' + d.id, href: `/calendar?doctor=${d.id}` }));
    res.specialties.forEach((s) => s.doctors.forEach((d) => items.push({ key: 's' + s.name + d.id, href: `/calendar?doctor=${d.id}` })));
    res.appointments.forEach((a) => items.push({ key: 'a' + a.id, href: `/reception?doctor=${a.doctor_id}&day=${a.day}&appt=${a.id}` }));
    res.waitlist.forEach((w) => items.push({ key: 'w' + w.id, href: `/waitlist?id=${w.id}` }));
  }
  const idx = (key: string) => items.findIndex((i) => i.key === key);
  const go = (href: string) => { setOpen(false); router.push(href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); inp.current?.blur(); return; }
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => (s + 1) % items.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => (s - 1 + items.length) % items.length); }
    if (e.key === 'Enter') { e.preventDefault(); go(items[sel].href); }
  };
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const empty = res && !items.length;

  return (
    <div className="gsearch" ref={box} role="search">
      <Search size={18} className="ic" />
      <input ref={inp} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setLimit(6); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
        placeholder="ابحث عن مريض، طبيب، تخصص أو موعد..." aria-label="البحث المركزي" role="combobox" aria-expanded={open && q.trim().length >= 2} aria-controls="gs-res" autoComplete="off" />
      <kbd>Ctrl K</kbd>
      {open && q.trim().length >= 2 && (
        <div className="sres" id="gs-res" role="listbox" aria-label="نتائج البحث" aria-busy={loading}>
          {loading && !res && <div className="empty"><Loader2 size={20} className="spin" /> عم يدوّر…</div>}
          {err && <div className="err" role="alert" style={{ margin: 6 }}>ما زبط البحث. تأكد من الاتصال وجرّب مرة ثانية.</div>}
          {empty && !loading && <div className="empty">ما في نتائج لـ «{q.trim()}»</div>}
          {loading && res && <div className="muted" style={{ padding: '2px 10px' }}>عم يحدّث…</div>}
          {res && res.patients.length > 0 && <h3><User size={12} /> المرضى</h3>}
          {res?.patients.map((p) => (
            <div key={p.id} className="sitem" role="option" aria-selected={sel === idx('p' + p.id)} onMouseEnter={() => setSel(idx('p' + p.id))} onClick={() => go(`/patients?id=${p.id}`)}>
              <div style={{ flex: 1 }}>
                <b>{p.name}</b> <span className="muted" dir="ltr">{p.phone}</span>
                <div className="muted">{p.next ? <>الموعد الجاي: {p.next.doctor} · <span dir="ltr">{p.next.at}</span> · {ST[p.next.status]}</> : 'ما إله موعد جاي'}{p.family.length > 0 && <> · العيلة: {p.family.join('، ')}</>}</div>
                <div className="acts" onClick={(e) => e.stopPropagation()}>
                  <Link href={`/patients?id=${p.id}`} onClick={() => setOpen(false)}>الحجوزات</Link>
                  <a href="#" onClick={(e) => { e.preventDefault(); setOpen(false); router.push(`?book=1&name=${encodeURIComponent(p.name)}&phone=${encodeURIComponent(p.phone)}`); onBook(); }}>حجز موعد</a>
                  {p.next && <Link href={`/reception?doctor=${p.next.doctor_id}&day=${p.next.at.slice(0, 10)}&appt=${p.next.id}`} onClick={() => setOpen(false)}>تفاصيل الموعد</Link>}
                  <a href={wa(p.phone)} target="_blank" rel="noopener noreferrer">واتساب</a>
                </div>
              </div>
            </div>
          ))}
          {res && res.doctors.length > 0 && <h3><Stethoscope size={12} /> الأطباء</h3>}
          {res?.doctors.map((d) => (
            <div key={d.id} className="sitem" role="option" aria-selected={sel === idx('d' + d.id)} onMouseEnter={() => setSel(idx('d' + d.id))} onClick={() => go(`/calendar?doctor=${d.id}`)}>
              <div style={{ flex: 1 }}>
                <b>{d.name}</b> <span className="muted">{d.specialty ?? ''}{d.department ? ` · ${d.department}` : ''}</span>
                <div className="muted">{d.off ? 'بإجازة هلّق' : ST[d.state]} · الدوام اليوم: {d.hours ?? 'ما في'} · بيستنوا: {d.waiting} · أقرب فاضي: <span dir="ltr">{d.next_free ?? 'ما في بأسبوع'}</span></div>
                <div className="acts" onClick={(e) => e.stopPropagation()}>
                  <Link href={`/calendar?doctor=${d.id}`} onClick={() => setOpen(false)}>جدول الطبيب</Link>
                  <a href="#" onClick={(e) => { e.preventDefault(); setOpen(false); router.push(`?book=1&doctor=${d.id}`); onBook(); }}>حجز عنده</a>
                </div>
              </div>
            </div>
          ))}
          {res && res.specialties.length > 0 && <h3><Tags size={12} /> التخصصات والأقسام</h3>}
          {res?.specialties.map((s) => (
            <div key={s.kind + s.name} style={{ padding: '4px 10px' }}>
              <b>{s.name}</b> <span className="muted">{s.kind === 'department' ? 'قسم' : 'تخصص'} · {s.doctors.length} طبيب</span>
              {s.doctors.map((d) => (
                <div key={d.id} className="sitem" role="option" aria-selected={sel === idx('s' + s.name + d.id)} onMouseEnter={() => setSel(idx('s' + s.name + d.id))} onClick={() => go(`/calendar?doctor=${d.id}`)}>
                  {d.name} <span className="muted" style={{ marginInlineStart: 'auto' }}>أقرب فاضي: <span dir="ltr">{d.next_free ?? '—'}</span></span>
                </div>
              ))}
            </div>
          ))}
          {res && res.appointments.length > 0 && <h3><CalendarClock size={12} /> المواعيد</h3>}
          {res?.appointments.map((a) => (
            <div key={a.id} className="sitem" role="option" aria-selected={sel === idx('a' + a.id)} onMouseEnter={() => setSel(idx('a' + a.id))} onClick={() => go(`/reception?doctor=${a.doctor_id}&day=${a.day}&appt=${a.id}`)}>
              <div style={{ flex: 1 }}><b>{a.patient}</b> · {a.doctor}<div className="muted"><span dir="ltr">{a.at}</span> · {ST[a.status]} · رقم الحجز <span dir="ltr">#{a.ref}</span></div></div>
            </div>
          ))}
          {res && res.waitlist.length > 0 && <h3><Clock size={12} /> قائمة الانتظار</h3>}
          {res?.waitlist.map((w) => (
            <div key={w.id} className="sitem" role="option" aria-selected={sel === idx('w' + w.id)} onMouseEnter={() => setSel(idx('w' + w.id))} onClick={() => go(`/waitlist?id=${w.id}`)}>
              <div style={{ flex: 1 }}><b>{w.patient}</b> · بدو {w.doctor}<div className="muted">{w.wanted ? `لتاريخ ${w.wanted}` : ''}</div></div>
            </div>
          ))}
          {res && Object.values(res.more).some(Boolean) && limit < 30 && (
            <button type="button" className="btn ghost sm" style={{ width: '100%', justifyContent: 'center', margin: '6px 0' }} onClick={() => setLimit(30)}>عرض المزيد</button>
          )}
        </div>
      )}
    </div>
  );
}
