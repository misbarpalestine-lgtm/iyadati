import { redirect } from 'next/navigation';
import { login, me, homeFor } from '@/lib/auth';
import Logo from '@/app/ui/Logo';
import PasswordInput from './PasswordInput';

async function doLogin(fd: FormData) {
  'use server';
  const r = await login(String(fd.get('username') || ''), String(fd.get('password') || ''));
  if (!r.ok) redirect('/login?e=' + encodeURIComponent(r.error) + '&u=' + encodeURIComponent(String(fd.get('username') || '')));
  redirect(r.mustChange ? '/change-password' : homeFor(r.role));
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string; u?: string }> }) {
  const m = await me();
  if (m) redirect(m.mustChange ? '/change-password' : homeFor(m.role));
  const sp = await searchParams;
  return (
    <main className="login">
      <svg className="login-bg" viewBox="0 0 1200 800" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 520 C 300 420, 520 640, 820 520 S 1200 420, 1200 420 L1200 800 L0 800Z" fill="rgba(86,204,242,.10)" />
        <path d="M0 600 C 260 520, 560 720, 860 600 S 1200 560, 1200 560 L1200 800 L0 800Z" fill="rgba(47,128,237,.14)" />
        <path className="pulse" d="M0 300 H380 l30 -60 l40 120 l30 -90 l25 30 H1200" fill="none" stroke="rgba(86,204,242,.35)" strokeWidth="3" />
      </svg>
      <div className="login-card">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}><Logo variant="light" size={56} /></div>
        <h1 style={{ fontSize: 20, margin: '0 0 4px', textAlign: 'center' }}>أهلًا فيك</h1>
        <p className="muted" style={{ textAlign: 'center', margin: '0 0 18px', fontSize: 14 }}>سجّل دخولك لتكمّل شغلك</p>
        <form action={doLogin} style={{ display: 'grid', gap: 14 }}>
          <div><label htmlFor="username">اسم المستخدم</label>
            <input id="username" name="username" required autoComplete="username" dir="ltr" defaultValue={sp.u || ''} autoCapitalize="none" /></div>
          <div><label htmlFor="password">كلمة السر</label><PasswordInput /></div>
          <button className="btn" type="submit" style={{ justifyContent: 'center', minHeight: 50, fontSize: 16 }}>دخول</button>
          {sp.e && <div className="err" role="alert" style={{ marginTop: 0 }}>{sp.e}</div>}
        </form>
        <p className="muted" style={{ textAlign: 'center', marginBottom: 0 }}>نسيت كلمة السر؟ راجع مدير المستوصف.</p>
      </div>
    </main>
  );
}

export async function generateMetadata() { return { title: 'دخول — عيادتي' }; }
export const dynamic = 'force-dynamic';
