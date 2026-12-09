'use client';
import { useState, useTransition } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import type { CalData } from '@/lib/calendar';
import { dragMove } from '@/app/ui/apptActions';

const PX = 48; // ارتفاع خانة الـ slot
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const TONE: Record<string, [string, string]> = { booked: ['var(--c-primary-soft)', 'var(--c-primary)'], arrived: ['var(--c-mint-soft)', 'var(--c-mint-text)'], in_room: ['var(--c-cyan-soft)', 'var(--c-cyan-text)'],
  done: ['var(--c-gray-soft)', 'var(--c-muted)'], no_show: ['var(--c-coral-soft)', 'var(--c-coral-text)'], late: ['var(--c-orange-soft)', 'var(--c-orange-text)'] };
const ST: Record<string, string> = { booked: 'محجوز', arrived: 'واصل', in_room: 'جوّا', done: 'خلص', no_show: 'ما إجا' };

export default function CalGrid({ data, weekLabels }: { data: CalData; weekLabels?: Record<string, string> }) {
  const router = useRouter(); const path = usePathname(); const sp = useSearchParams();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pending, start] = useTransition();
  const scale = PX / data.slot;
  const H = (data.to - data.from) * scale;
  const y = (m: number) => (m - data.from) * scale;
  const hours: number[] = []; for (let t = data.from; t < data.to; t += 60) hours.push(t);
  const withQ = (k: Record<string, string>) => { const q = new URLSearchParams(sp.toString()); Object.entries(k).forEach(([a, b]) => q.set(a, b)); return `${path}?${q}`; };
  const drop = (doctor: string, iso: string) => {
    const id = drag; setDrag(null); setOver(null); if (!id) return;
    start(async () => {
      const r = await dragMove(id, iso, doctor);
      setMsg(r.ok ? { ok: true, t: 'انتقل الموعد وانحفظ' } : { ok: false, t: `ما انتقل: ${r.error}. الموعد رجع لمكانه.` });
      if (r.ok) router.refresh();
    });
  };
  return (
    <>
      {msg && <div className={msg.ok ? 'ok' : 'err'} role={msg.ok ? 'status' : 'alert'} style={{ marginTop: 0, marginBottom: 8 }}>{msg.t}</div>}
      {pending && <div className="muted" role="status">عم ينقل…</div>}
      <div className="cal" aria-label="التقويم">
        <div className="cal-grid" style={{ gridTemplateColumns: `64px repeat(${data.cols.length}, minmax(190px, 1fr))` }}>
          <div className="cal-hd" style={{ minWidth: 64, insetInlineStart: 0, zIndex: 6 }} />
          {data.cols.map((c) => <div key={c.key} className="cal-hd">{weekLabels ? weekLabels[c.day] : c.title}<small>{weekLabels ? '' : c.sub}{c.startMin === null ? ' · ما في دوام' : ''}</small></div>)}
          <div className="cal-tm" style={{ height: H, position: 'sticky' }}>
            {hours.map((t) => <div key={t} style={{ position: 'absolute', top: y(t), insetInline: 0 }} dir="ltr">{hm(t)}</div>)}
          </div>
          {data.cols.map((c) => (
            <div key={c.key} className="cal-col" style={{ height: H, ['--slot-h' as string]: `${PX}px` }} aria-label={`عمود ${c.title} ${c.day}`}>
              {c.startMin !== null && <div style={{ position: 'absolute', insetInline: 0, top: 0, height: y(c.startMin), background: 'var(--c-line2)', opacity: .6 }} aria-hidden="true" />}
              {c.endMin !== null && <div style={{ position: 'absolute', insetInline: 0, top: y(c.endMin), bottom: 0, background: 'var(--c-line2)', opacity: .6 }} aria-hidden="true" />}
              {c.off.map((o, i) => <div key={i} className="cal-off" style={{ top: y(o.from), height: (o.to - o.from) * scale }}>{o.reason || 'إجازة / مغادرة'}</div>)}
              {c.offers.map((o, i) => <div key={'o' + i} className="cal-ev s-offer" style={{ top: y(o.min) + 2, height: c.slot * scale - 4, pointerEvents: 'none', borderColor: '#C9A400' }}>عرض استعادة {o.status === 'draft' ? '(مسودة)' : 'معلّق'}</div>)}
              {c.free.map((f) => (
                <a key={f.start} className={`cal-free${over === c.key + f.start ? ' drop' : ''}`} style={{ top: y(f.min) + 2, height: c.slot * scale - 4 }}
                  href={withQ({ book: '1', doctor: c.doctor_id, slotday: c.day, at: f.start })} aria-label={`احجز ${c.title} الساعة ${hm(f.min)}`}
                  onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(c.key + f.start); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); drop(c.doctor_id, f.start); }}>
                  + {hm(f.min)}
                </a>
              ))}
              {c.events.map((e) => {
                const k = e.late ? 'late' : e.status; const [bg, fg] = TONE[k] ?? TONE.booked;
                return (
                  <a key={e.id} className="cal-ev" href={withQ({ appt: e.id })} draggable={e.status === 'booked'}
                    onDragStart={(ev) => { setDrag(e.id); ev.dataTransfer.setData('text/plain', e.id); ev.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDrag(null); setOver(null); }}
                    style={{ top: y(e.min) + 2, height: e.dur * scale - 4, background: bg, color: fg, opacity: drag === e.id ? .5 : 1 }}
                    aria-label={`${e.patient} ${hm(e.min)} ${ST[e.status]}${e.late ? ' متأخر' : ''}`}>
                    <span style={{ color: 'var(--c-text)' }}>{e.patient}</span><br /><span dir="ltr">{hm(e.min)}</span> · {e.late ? 'متأخر' : ST[e.status]}{e.queue_no ? ` · دور ${e.queue_no}` : ''}
                  </a>
                );
              })}
              {data.nowMin !== null && c.day === data.today && data.nowMin >= data.from && data.nowMin <= data.to && <div className="now-line" style={{ top: y(data.nowMin) }} aria-label="الوقت الحالي" />}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
