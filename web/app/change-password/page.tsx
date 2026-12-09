import { redirect } from 'next/navigation';
import { me, changeOwnPassword, homeFor } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function change(fd: FormData) {
  'use server';
  const m = await me();
  if (!m) redirect('/login');
  const err = await changeOwnPassword(m.uid, String(fd.get('current') || ''), String(fd.get('next') || ''), String(fd.get('confirm') || ''));
  if (err) redirect('/change-password?e=' + encodeURIComponent(err));
  redirect(homeFor(m.role) + '?msg=' + encodeURIComponent('تغيّرت كلمة السر'));
}

export default async function ChangePassword({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const m = await me();
  if (!m) redirect('/login');
  const sp = await searchParams;
  return (
    <main className="wrap" style={{ maxWidth: 420, paddingTop: 56 }}>
      <h1 style={{ fontSize: 22, margin: '0 0 4px' }}>{m.mustChange ? 'لازم تغيّر كلمة السر' : 'تغيير كلمة السر'}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {m.mustChange ? 'كلمة السر اللي معك مؤقتة من مدير المستوصف. اختار وحدة جديدة ما حدا بيعرفها غيرك.' : <span dir="ltr">{m.username}</span>}
      </p>
      <form action={change} className="card" style={{ padding: 18, display: 'grid', gap: 14 }}>
        <div><label htmlFor="current">كلمة السر الحالية</label><input id="current" name="current" type="password" required autoComplete="current-password" dir="ltr" /></div>
        <div><label htmlFor="next">كلمة السر الجديدة (8 خانات على الأقل)</label><input id="next" name="next" type="password" required minLength={8} autoComplete="new-password" dir="ltr" /></div>
        <div><label htmlFor="confirm">أعد كتابتها</label><input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" dir="ltr" /></div>
        <button className="btn" type="submit">حفظ</button>
        {sp.e && <div className="err" role="alert" style={{ marginTop: 0 }}>{sp.e}</div>}
      </form>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 12 }}>
        {!m.mustChange && <a className="btn ghost sm" href={homeFor(m.role)}>رجوع</a>}
        <form action="/logout" method="post"><button className="btn ghost sm">خروج</button></form>
      </div>
    </main>
  );
}
