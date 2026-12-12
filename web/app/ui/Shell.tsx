'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Menu, ChevronsRight, ChevronsLeft, Bell, Sun, Moon, Wifi, WifiOff, Plus, ChevronRight, ChevronLeft, CalendarDays, KeyRound, LogOut, ChevronDown, QrCode, X } from 'lucide-react';
import Logo from './Logo';
import Icon from './Icon';
import GlobalSearch from './GlobalSearch';
import BookingModal from './BookingModal';
import type { NavGroup } from '@/lib/nav';

type Alert = { kind: string; text: string; href: string; tone: string };
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

export default function Shell({ nav, badges, alerts, user, clinicName, tz, canBook, day, children }:
  { nav: NavGroup[]; badges: Record<string, number>; alerts: Alert[]; user: { name: string; role: string }; clinicName: string; tz: string; canBook: boolean; day?: string; children: ReactNode }) {
  const path = usePathname(); const sp = useSearchParams(); const router = useRouter();
  const [mini, setMini] = useState(false);
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [online, setOnline] = useState(true);
  const [menu, setMenu] = useState<'' | 'bell' | 'user'>('');
  const [book, setBook] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qr, setQr] = useState<{ name: string; url: string; svg: string } | null>(null);
  const [qrErr, setQrErr] = useState('');
  const openQr = async () => {
    setQrOpen(true);
    if (qr) return;
    try {
      const r = await fetch('/api/qr'); const j = await r.json();
      if (j.ok) setQr(j); else setQrErr('ما قدرنا نجيب الكود');
    } catch { setQrErr('صار خطأ بالشبكة'); }
  };
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState('');
  const testNotif = async () => {
    setTesting(true); setTestMsg('');
    try {
      const r = await fetch('/api/push/test/staff', { method: 'POST' });
      const j = await r.json();
      setTestMsg(!j.ok ? 'صار خطأ، جرّب كمان مرة' : j.sent ? `انبعت لـ ${ar(j.sent)} جهاز مشترك` : 'ما في جهاز مشترك إشعارات هون — فعّلها الأول');
    } catch { setTestMsg('صار خطأ بالشبكة'); }
    setTesting(false);
  };
  useEffect(() => {
    try { setMini(localStorage.getItem('iy-side') === 'mini'); setDark(document.documentElement.dataset.theme === 'dark'); } catch {}
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(''); };
    addEventListener('keydown', k);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); removeEventListener('keydown', k); };
  }, []);
  useEffect(() => { setOpen(false); setMenu(''); }, [path]);
  useEffect(() => { if (sp.get('book') === '1' && canBook) setBook(true); }, [sp, canBook]);
  const toggleMini = () => { const v = !mini; setMini(v); try { localStorage.setItem('iy-side', v ? 'mini' : 'full'); } catch {} };
  const toggleTheme = () => { const v = !dark; setDark(v); document.documentElement.dataset.theme = v ? 'dark' : 'light'; try { localStorage.setItem('iy-theme', v ? 'dark' : 'light'); } catch {} };

  // التاريخ: من الرابط (?day=) إذا الصفحة بتدعمه، وإلا اليوم
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const cur = day || sp.get('day') || today;
  const shift = (n: number) => { const d = new Date(cur + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); const q = new URLSearchParams(sp.toString()); q.set('day', d.toISOString().slice(0, 10)); router.push(`${path}?${q}`); };
  const dateLabel = new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(cur + 'T12:00:00Z'));
  const dayAware = ['/dashboard', '/reception', '/calendar', '/queue'].some((p) => path.startsWith(p));
  const active = (href: string) => path === href || (href !== '/admin' && path.startsWith(href + '/')) ;

  return (
    <div className={`shell${mini ? ' mini' : ''}${open ? ' open' : ''}`}>
      <div className="scrim" onClick={() => setOpen(false)} />
      <aside className="side" aria-label="القائمة الرئيسية">
        <Link href={nav[0]?.items[0]?.href ?? '/'} className="side-brand" aria-label="عيادتي — الرئيسية"><Logo variant="dark" size={mini ? 40 : 44} clinicName={mini ? undefined : clinicName} /></Link>
        <nav>
          {nav.map((g, i) => (
            <div key={i}>
              {g.title && <div className="grp">{g.title}</div>}
              {g.items.map((it) => {
                const n = it.badge ? badges[it.badge] ?? 0 : 0;
                return (
                  <Link key={it.href} href={it.href} className="nav-a" aria-current={active(it.href) ? 'page' : undefined} title={it.label}>
                    <Icon name={it.icon} /><span className="lbl">{it.label}</span>
                    {n > 0 && <span className="badge" aria-label={`${n} عنصر`}>{ar(n)}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button type="button" className="side-toggle desk-only" onClick={toggleMini} aria-label={mini ? 'وسّع القائمة' : 'صغّر القائمة'}>
            {mini ? <ChevronsLeft size={18} /> : <ChevronsRight size={18} />}<span className="lbl">صغّر القائمة</span>
          </button>
          <form action="/logout" method="post"><button className="side-toggle"><LogOut size={18} /><span className="lbl">تسجيل الخروج</span></button></form>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn mob-only" onClick={() => setOpen(true)} aria-label="افتح القائمة"><Menu size={20} /></button>
          {dayAware ? (
            <div className="date desk-only" aria-label="التاريخ">
              <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="اليوم السابق"><ChevronRight size={18} /></button>
              <CalendarDays size={18} style={{ color: 'var(--c-primary)' }} /><span>{dateLabel}</span>
              <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="اليوم التالي"><ChevronLeft size={18} /></button>
              {cur !== today && <button type="button" className="btn ghost sm" onClick={() => { const q = new URLSearchParams(sp.toString()); q.set('day', today); router.push(`${path}?${q}`); }}>اليوم</button>}
            </div>
          ) : <div className="date desk-only"><CalendarDays size={18} style={{ color: 'var(--c-primary)' }} />{dateLabel}</div>}
          {canBook && <GlobalSearch onBook={() => setBook(true)} />}
          <span className="spacer" />
          {canBook && <button type="button" className="btn" onClick={() => setBook(true)} aria-label="حجز موعد جديد"><Plus size={18} /><span className="desk-only">حجز موعد جديد</span></button>}
          <span className={`net ${online ? 'on' : 'off'} desk-only`} role="status" aria-live="polite">{online ? <Wifi size={14} /> : <WifiOff size={14} />}{online ? 'متصل' : 'مقطوع'}</span>
          <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={dark ? 'الوضع النهاري' : 'الوضع الليلي'}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button type="button" className="icon-btn" onClick={openQr} aria-label="كود المستوصف — صوّر المريض"><QrCode size={18} /></button>
          <div style={{ position: 'relative' }}>
            <button type="button" className="icon-btn" onClick={() => setMenu(menu === 'bell' ? '' : 'bell')} aria-label={`الإشعارات (${alerts.length})`} aria-expanded={menu === 'bell'}>
              <Bell size={18} />{alerts.length > 0 && <span className="badge">{ar(alerts.length)}</span>}
            </button>
            {menu === 'bell' && (
              <div className="menu" role="menu" style={{ minWidth: 320 }}>
                <div style={{ padding: '6px 10px', fontWeight: 800 }}>تنبيهات</div>
                {alerts.length === 0 && <div className="empty">ما في تنبيهات هلّق</div>}
                {alerts.map((a, i) => <Link key={i} href={a.href} role="menuitem" className={`t-${a.tone}`} style={{ marginBottom: 4 }}>{a.text}</Link>)}
              </div>
            )}
          </div>
          <div style={{ position: 'relative' }}>
            <button type="button" className="user-chip" onClick={() => setMenu(menu === 'user' ? '' : 'user')} aria-expanded={menu === 'user'} aria-label="قائمة الحساب">
              <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
              <span className="desk-only" style={{ textAlign: 'start', lineHeight: 1.2 }}><b style={{ display: 'block', fontSize: 13.5 }}>{user.name}</b><span className="muted">{user.role} · {clinicName}</span></span>
              <ChevronDown size={16} className="desk-only" />
            </button>
            {menu === 'user' && (
              <div className="menu" role="menu">
                <button type="button" role="menuitem" onClick={testNotif} disabled={testing}><Bell size={16} />{testing ? 'عم يبعت…' : 'فحص الإشعارات'}</button>
                {testMsg && <div className="muted" style={{ padding: '2px 10px 6px', fontSize: 12.5 }}>{testMsg}</div>}
                <Link href="/change-password" role="menuitem"><KeyRound size={16} />كلمة السر</Link>
                <form action="/logout" method="post"><button role="menuitem"><LogOut size={16} />خروج</button></form>
              </div>
            )}
          </div>
        </header>
        {!online && <div className="err" role="alert" style={{ margin: '10px 20px 0' }}>الاتصال مقطوع. اللي على الشاشة ممكن يكون قديم، وأي عملية رح تفشل لحد ما يرجع النت.</div>}
        <div className="content">{children}</div>
      </div>
      {book && <BookingModal onClose={() => { setBook(false); if (sp.get('book')) { const q = new URLSearchParams(sp.toString()); q.delete('book'); router.replace(`${path}?${q}`); } }} />}
      {qrOpen && (
        <>
          <div className="overlay" onClick={() => setQrOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="qr-title">
            <div className="drawer-h"><h2 id="qr-title" style={{ margin: 0, fontSize: 18 }} className="spacer">كود الحجز — صوّر المريض</h2><button type="button" className="icon-btn" onClick={() => setQrOpen(false)} aria-label="سكّر"><X size={18} /></button></div>
            <div className="drawer-b" style={{ textAlign: 'center' }}>
              {qrErr ? <div className="err">{qrErr}</div> : !qr ? <div className="muted">عم يجيب الكود…</div> : (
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
    </div>
  );
}
