'use client';
import { useEffect, useState, useCallback } from 'react';

// شاشة أول دخول: تثبيت التطبيق على الشاشة الرئيسية + تفعيل الإشعارات.
// الموظفين: إجباري (ما بتنسكّر قبل التفعيل) — إلا إذا الجهاز ما بيدعم.
// المرضى: بتطلع أول ما يفتحوا الرابط، مع «مش هلّق» عشان ما ينقفلوا برّا.

type Mode = { kind: 'staff' } | { kind: 'family'; token: string };
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type Platform = 'ios' | 'android' | 'desktop';

function b64ToU8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}
const inApp = () => /FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export default function Onboarding({ mode, vapid }: { mode: Mode; vapid: string }) {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [plat, setPlat] = useState<Platform>('desktop');
  const [installed, setInstalled] = useState(false);
  const [bip, setBip] = useState<BIP | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const staff = mode.kind === 'staff';
  const pushSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator && !!(window as unknown as { PushManager?: unknown }).PushManager && 'Notification' in window;

  const save = useCallback(async (sub: PushSubscription) => {
    const body = mode.kind === 'staff' ? sub.toJSON() : { token: mode.token, subscription: sub.toJSON() };
    const r = await fetch(mode.kind === 'staff' ? '/api/push/staff' : '/api/push/family', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok;
  }, [mode]);

  useEffect(() => {
    const p = platform(); setPlat(p);
    setInstalled(standalone());
    const onBip = (e: Event) => { e.preventDefault(); setBip(e as BIP); };
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', () => setInstalled(true));
    (async () => {
      if (!pushSupported) { setPerm('unsupported'); }
      else {
        setPerm(Notification.permission);
        try {
          const reg = await navigator.serviceWorker.register('/sw.js');
          if (mode.kind === 'family') {
            await navigator.serviceWorker.ready;
            (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: 'family-url', path: location.pathname.replace(/\/move$/, '') });
          }
          const existing = await reg.pushManager.getSubscription();
          if (existing && Notification.permission === 'granted' && (await save(existing))) setSubscribed(true);
        } catch { /* بيطلع بالشاشة */ }
      }
      setReady(true);
    })();
    return () => window.removeEventListener('beforeinstallprompt', onBip);
  }, [pushSupported, mode, save]);

  useEffect(() => {
    if (!ready) return;
    const doneAll = subscribed && (staff || installed || plat === 'desktop');
    const dismissed = !staff && sessionStorage.getItem('iy-onb-later') === '1';
    setOpen(!doneAll && !dismissed && !(staff && sessionStorage.getItem('iy-onb-unsupported') === '1'));
  }, [ready, subscribed, installed, plat, staff, perm]);

  const enable = async () => {
    setErr(null); setBusy(true);
    // مفتاح VAPID ناقص عالخادم → الاشتراك بيفشل برسالة عامة. منوضّح السبب بدل ما نحيّر المستخدم.
    if (!vapid) { setErr('الإشعارات مش مضبوطة على الخادم (مفتاح VAPID ناقص). احكي مع المدير.'); setBusy(false); return; }
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== 'granted') { setBusy(false); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(vapid) }));
      if (await save(sub)) setSubscribed(true); else setErr('ما قدرنا نحفظ الاشتراك. جرّب مرة ثانية.');
    } catch {
      setErr('ما قدرنا نفعّل الإشعارات على هالجهاز. تأكد إنك فاتح من المتصفح نفسه (مش من جوّا واتساب) وجرّب مرة ثانية.');
    }
    setBusy(false);
  };

  if (!open) return null;
  const iosNeedsInstall = plat === 'ios' && !installed;   // على الآيفون الإشعارات بتشتغل بس من التطبيق المثبّت [استنتاج]
  const showInstall = !installed && plat !== 'desktop';

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="onb-title" style={{ position: 'fixed', inset: 0, background: 'rgba(15,39,66,.72)', zIndex: 50, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div style={{ background: 'var(--ivory)', width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', borderRadius: '18px 18px 0 0', padding: '20px 18px 24px' }}>
        <h2 id="onb-title" style={{ margin: 0, fontSize: 21 }}>{staff ? 'قبل ما تبلّش: فعّل الإشعارات' : 'خلّي مواعيدك قريبة منك'}</h2>
        <p className="muted" style={{ margin: '6px 0 14px', fontSize: 14 }}>
          {staff ? 'عشان توصلك الحجوزات الجديدة، والعروض، ووصول المرضى لحظة بلحظة.' : 'ثبّت التطبيق على شاشتك، وفعّل الإشعارات عشان يوصلك «قرب دورك» و«صار في موعد أقرب».'}
        </p>

        {showInstall && (
          <section className="card" style={{ padding: 14, marginBottom: 12 }} aria-label="تثبيت التطبيق">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>١. حطّه على الشاشة الرئيسية</div>
            {inApp() && (
              <div className="err" style={{ marginTop: 0, marginBottom: 8, fontSize: 14 }}>
                إنت فاتح من جوّا تطبيق ثاني (مثل واتساب). أول إشي: {plat === 'ios' ? 'كبس «⋯» أو أيقونة البوصلة ← «فتح في Safari».' : 'كبس «⋮» فوق ← «فتح في Chrome».'}
              </div>
            )}
            {bip ? (
              <button className="btn" style={{ width: '100%', justifyContent: 'center', minHeight: 50 }} onClick={async () => { await bip.prompt(); const c = await bip.userChoice; if (c.outcome === 'accepted') setInstalled(true); setBip(null); }}>ثبّت التطبيق</button>
            ) : plat === 'ios' ? (
              <ol style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2, fontSize: 15 }}>
                <li>افتح هالصفحة بـ <b>Safari</b>.</li>
                <li>كبس زر <b>المشاركة</b> (المربع اللي طالع منه سهم لفوق) — تحت الشاشة أو فوقها.</li>
                <li>انزل واختار <b>«إضافة إلى الشاشة الرئيسية»</b>، وبعدين <b>«إضافة»</b>.</li>
                <li>سكّر Safari وافتح <b>عيادتي</b> من الأيقونة الجديدة.</li>
              </ol>
            ) : (
              <ol style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2, fontSize: 15 }}>
                <li>افتح هالصفحة بـ <b>Chrome</b>.</li>
                <li>كبس <b>«⋮»</b> فوق بالزاوية.</li>
                <li>اختار <b>«إضافة إلى الشاشة الرئيسية»</b> أو <b>«تثبيت التطبيق»</b>، وبعدين <b>«تثبيت»</b>.</li>
                <li>افتح <b>عيادتي</b> من الأيقونة الجديدة.</li>
              </ol>
            )}
          </section>
        )}

        <section className="card" style={{ padding: 14 }} aria-label="تفعيل الإشعارات">
          <div style={{ fontWeight: 700, marginBottom: 6 }}>{showInstall ? '٢. ' : ''}فعّل الإشعارات</div>
          {subscribed ? (
            <div className="ok" style={{ marginTop: 0 }}>✓ الإشعارات مفعّلة على هالجهاز</div>
          ) : !vapid ? (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8 }}>
              الإشعارات مش مضبوطة على الخادم بعد (مفتاح VAPID ناقص). احكي مع المدير — باقي البرنامج بيشتغل عادي.
            </p>
          ) : perm === 'unsupported' || iosNeedsInstall ? (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8 }}>
              {iosNeedsInstall ? 'على الآيفون الإشعارات بتشتغل بس من التطبيق المثبّت. ثبّته (الخطوة ١)، افتحه من الأيقونة، وبتطلعلك هالشاشة لتفعّل.' : 'هالمتصفح ما بيدعم الإشعارات. جرّب Chrome أو Edge أو Safari حديث.'}
            </p>
          ) : perm === 'denied' ? (
            <>
              <p style={{ margin: '0 0 6px', fontSize: 15 }}>الإشعارات مرفوضة على هالجهاز. لترجعها:</p>
              {plat === 'ios' ? (
                <ol style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2, fontSize: 15 }}>
                  <li>افتح <b>الإعدادات</b> بالآيفون ← <b>الإشعارات</b>.</li>
                  <li>اختار <b>عيادتي</b> وشغّل <b>«السماح بالإشعارات»</b>.</li>
                  <li>ارجع للتطبيق وكبس «جرّب مرة ثانية».</li>
                </ol>
              ) : plat === 'android' ? (
                <ol style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2, fontSize: 15 }}>
                  <li>كبس على <b>القفل 🔒</b> جنب الرابط فوق (أو «⋮» ← <b>معلومات</b> إذا مثبّت).</li>
                  <li>اختار <b>الأذونات</b> ← <b>الإشعارات</b> ← <b>سماح</b>.</li>
                  <li>ارجع وكبس «جرّب مرة ثانية».</li>
                </ol>
              ) : (
                <ol style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2, fontSize: 15 }}>
                  <li>كبس على <b>القفل 🔒</b> جنب الرابط بالمتصفح.</li>
                  <li>عند <b>الإشعارات</b> اختار <b>سماح</b>.</li>
                  <li>حدّث الصفحة وكبس «جرّب مرة ثانية».</li>
                </ol>
              )}
              <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => location.reload()}>جرّب مرة ثانية</button>
            </>
          ) : (
            <>
              <p className="muted" style={{ margin: '0 0 10px', fontSize: 14 }}>رح يطلعلك سؤال من المتصفح — اختار <b>«سماح» / «Allow»</b>.</p>
              <button className="btn" style={{ width: '100%', justifyContent: 'center', minHeight: 50 }} onClick={enable} disabled={busy}>{busy ? '…' : 'فعّل الإشعارات'}</button>
            </>
          )}
          {err && <div className="err" role="alert">{err}</div>}
        </section>

        <div style={{ textAlign: 'center', marginTop: 14 }}>
          {subscribed ? (
            <button className="btn" onClick={() => { if (!staff) sessionStorage.setItem('iy-onb-later', '1'); setOpen(false); }}>تمام، كمّل</button>
          ) : !staff ? (
            <button className="btn ghost sm" onClick={() => { sessionStorage.setItem('iy-onb-later', '1'); setOpen(false); }}>مش هلّق</button>
          ) : (perm === 'unsupported' || err) ? (
            <button className="btn ghost sm" onClick={() => { sessionStorage.setItem('iy-onb-unsupported', '1'); setOpen(false); }}>{perm === 'unsupported' ? 'كمّل بدون إشعارات (الجهاز ما بيدعم)' : 'كمّل هلّق بدون إشعارات'}</button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
