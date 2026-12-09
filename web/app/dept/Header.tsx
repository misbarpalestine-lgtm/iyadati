import Link from 'next/link';
import { KIND_AR, type Kind } from '@/lib/reports';
import Onboarding from '@/app/Onboarding';
import { vapidPublic } from '@/lib/push';

export default function DeptHeader({ kind, user }: { kind: Kind; user: string }) {
  return (
    <>
    <Onboarding mode={{ kind: 'staff' }} vapid={vapidPublic()} />
    <header className="top">
      <div className="logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FAF8F3" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h4l2-6 4 12 2-6h6" /></svg></div>
      <div className="spacer"><div style={{ fontWeight: 700 }}>عيادتي</div><div className="sub">{KIND_AR[kind]} · {user}</div></div>
      <nav style={{ display: 'flex', gap: 8 }}>
        <Link className="btn ghost sm" href={`/dept/${kind}`}>التقارير</Link>
        {kind === 'er' && <Link className="btn ghost sm" href="/dept/er/refer">تحويل لدكتور</Link>}
        <a className="btn ghost sm" href="/change-password">كلمة السر</a>
        <form action="/logout" method="post"><button className="btn ghost sm">خروج</button></form>
      </nav>
    </header>
    </>
  );
}
