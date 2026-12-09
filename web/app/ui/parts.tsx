import type { ReactNode } from 'react';
import Link from 'next/link';
import { CalendarDays, MoreHorizontal } from 'lucide-react';
import type { DocCard } from '@/lib/dashboard';

export const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

/** بطاقة رقم. value=null يعني «البيانات مش متاحة» (مختلف عن صفر) */
export function Kpi({ label, value, icon, tone = 'primary', href, hl, delta, sub }: { label: string; value: number | string | null; icon: ReactNode; tone?: string; href?: string; hl?: boolean; delta?: { now: number; prev: number } | null; sub?: string }) {
  const body = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className={`ic t-${tone}`}>{icon}</span>
        <span className="k spacer">{label}</span>
      </div>
      {value === null ? <span className="v na" title="ما في بيانات كافية لهالحساب">غير متاح</span> : <span className={`v${typeof value === 'string' ? ' s' : ''}`}>{typeof value === 'number' ? ar(value) : value}</span>}
      {sub && <span className="muted" style={hl ? { color: '#DCEBFF' } : undefined}>{sub}</span>}
      {delta && <Delta {...delta} hl={hl} />}
    </>
  );
  return href ? <Link href={href} className={`kpi${hl ? ' hl' : ''}`}>{body}</Link> : <div className={`kpi${hl ? ' hl' : ''}`}>{body}</div>;
}
function Delta({ now, prev, hl }: { now: number; prev: number; hl?: boolean }) {
  if (prev === 0) return <span className="d t-gray" style={hl ? { background: 'rgba(255,255,255,.18)', color: '#fff' } : undefined}>أمس: {ar(0)}</span>;
  const p = Math.round(((now - prev) / prev) * 100);
  const up = p >= 0;
  return <span className={`d ${up ? 't-mint' : 't-coral'}`} style={hl ? { background: 'rgba(255,255,255,.18)', color: '#fff' } : undefined}>{up ? '↑' : '↓'} {ar(Math.abs(p))}٪ عن أمس</span>;
}

export function Donut({ parts, total, label }: { parts: { key: string; label: string; value: number; color: string; href: string }[]; total: number; label: string }) {
  const sum = parts.reduce((a, b) => a + b.value, 0);
  let acc = 0; const R = 42, C = 2 * Math.PI * R;
  return (
    <div className="donut-wrap">
      <svg width="140" height="140" viewBox="0 0 100 100" role="img" aria-label={`${label}: ${total}`} style={{ flex: 'none' }}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--c-line2)" strokeWidth="12" />
        {sum > 0 && parts.filter((p) => p.value > 0).map((p) => {
          const len = (p.value / sum) * C; const off = acc; acc += len;
          return <circle key={p.key} cx="50" cy="50" r={R} fill="none" stroke={p.color} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 50 50)" />;
        })}
        <text x="50" y="49" textAnchor="middle" fontSize="20" fontWeight="800" fill="var(--c-text)">{ar(total)}</text>
        <text x="50" y="63" textAnchor="middle" fontSize="8" fill="var(--c-muted)">{label}</text>
      </svg>
      <ul className="legend">
        {parts.map((p) => <li key={p.key}><Link href={p.href}><span className="sw" style={{ background: p.color }} />{p.label}<b>{ar(p.value)}</b></Link></li>)}
      </ul>
    </div>
  );
}

export const DOC_ST: Record<DocCard['status'], [string, string]> = {
  available: ['متاح', 't-mint'], in_room: ['يعاين الآن', 't-primary'], late: ['متأخر', 't-orange'], break: ['استراحة', 't-gray'], off: ['مش داوم اليوم', 't-coral'], leave: ['إجازة/مغادرة', 't-coral'],
};
export function StatusPill({ status, late }: { status: DocCard['status']; late?: number | null }) {
  const [t, c] = DOC_ST[status];
  const dot = { available: '●', in_room: '◉', late: '◷', break: '❚❚', off: '✕', leave: '⌂' }[status];
  return <span className={`pill ${c}`}><span aria-hidden="true">{dot}</span>{t}{status === 'late' && late ? ` ${ar(late)} د` : ''}</span>;
}

export function DoctorCard({ d, day, actions }: { d: DocCard; day: string; actions?: ReactNode }) {
  const occ = d.capacity ? Math.round((d.booked / d.capacity) * 100) : null;
  return (
    <article className={`dcard st-${d.status}`} aria-label={`بطاقة ${d.name}`}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span className="avatar" style={{ width: 44, height: 44 }}>{d.photo ? <img src={`/doctor-photo/${d.id}`} alt="" /> : d.name.replace('د. ', '').slice(0, 1)}</span>
        <div className="spacer" style={{ minWidth: 0 }}>
          <div className="nm">{d.name}</div>
          <div className="muted">{d.specialty ?? ''}{d.department ? ` · ${d.department}` : ''}{d.room ? ` · غرفة ${d.room}` : ''}</div>
        </div>
        {actions && <details style={{ position: 'relative' }}><summary className="icon-btn" aria-label={`إجراءات ${d.name}`}><MoreHorizontal size={18} /></summary><div className="menu">{actions}</div></details>}
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <StatusPill status={d.status} late={d.late_min} />
        <span className="muted" dir="ltr">{d.hours ?? '—'}</span>
      </div>
      <div className="dmini">
        <div><b>{ar(d.waiting)}</b><span>المنتظرون</span></div>
        <div><b>{ar(d.done)}</b><span>المكتملة</span></div>
        <div><b>{ar(d.remaining)}</b><span>المتبقية</span></div>
      </div>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}><span className="muted">إشغال الجدول</span><b>{occ === null ? '—' : `${ar(occ)}٪`}</b></div>
        <div className="bar" role="progressbar" aria-valuenow={occ ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={`إشغال جدول ${d.name}`}><i style={{ width: `${Math.min(occ ?? 0, 100)}%` }} /></div>
      </div>
      <Link className="btn ghost sm" style={{ justifyContent: 'center' }} href={`/calendar?doctor=${d.id}&day=${day}`}><CalendarDays size={16} />فتح جدول الطبيب</Link>
    </article>
  );
}

export function Empty({ children, icon }: { children: ReactNode; icon?: ReactNode }) { return <div className="empty">{icon}<div>{children}</div></div>; }
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return <div className="page-h"><div className="spacer"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</div>;
}
