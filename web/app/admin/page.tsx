import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import { listAccounts } from '@/lib/admin';
import { createAction, resetAction, activeAction } from './actions';
import RoleFields from './RoleFields';
import AdminHeader from './AdminHeader';

export const dynamic = 'force-dynamic';
const ROLE: Record<string, string> = { owner: 'مالك', admin: 'مدير', reception: 'استقبال', doctor: 'دكتور', lab: 'مختبر', imaging: 'تصوير', er: 'طوارئ' };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const { accounts, freeDoctors } = await listAccounts(m.uid, m.clinicId);
  return (
    <AppShell me={m}>
      <AdminHeader current="accounts" />
      <main style={{ maxWidth: 980 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}

        <section className="card" style={{ marginTop: 16 }} aria-label="حساب جديد">
          <div className="card-h"><h2>حساب جديد</h2><span className="muted">كل دكتور إله حساب واحد</span></div>
          <form action={createAction} style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, alignItems: 'end' }}>
            <RoleFields doctors={freeDoctors.map((d) => ({ id: d.id, label: d.full_name + (d.specialty ? ` · ${d.specialty}` : '') }))} />
            <div><label htmlFor="nu">اسم المستخدم</label><input id="nu" name="username" required pattern="[A-Za-z0-9._\-]{3,32}" dir="ltr" autoCapitalize="none" placeholder="dr.samer" /></div>
            <div><label htmlFor="np">كلمة السر</label><input id="np" name="password" type="text" required minLength={8} dir="ltr" autoComplete="new-password" /></div>
            <button className="btn" type="submit">إنشاء</button>
          </form>
        </section>

        <section className="card" style={{ marginTop: 16 }} aria-label="الحسابات">
          <div className="card-h"><h2>الحسابات</h2><span className="muted">{accounts.length}</span></div>
          {accounts.map((a) => (
            <div className="row" key={a.user_id} style={{ alignItems: 'flex-start' }}>
              <span className="spacer" style={{ minWidth: 200 }}>
                <span style={{ display: 'block', fontWeight: 700 }} dir="ltr">{a.username}</span>
                <span className="muted">{ROLE[a.role]}{a.doctor_name ? ` · ${a.doctor_name}` : ''}</span>
                {!a.active && <span className="pill s-cancelled" style={{ marginInlineStart: 8 }}>معطّل</span>}
                {a.locked && <span className="pill s-cancelled" style={{ marginInlineStart: 8 }}>مقفول مؤقتًا</span>}
              </span>
              {a.user_id !== m.uid && (
                <>
                  <form action={resetAction} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input type="hidden" name="user" value={a.user_id} />
                    <label className="sr-only" htmlFor={`r${a.user_id}`}>كلمة سر جديدة لـ {a.username}</label>
                    <input id={`r${a.user_id}`} name="password" type="text" required minLength={8} dir="ltr" placeholder="كلمة سر جديدة" style={{ width: 170, minHeight: 36 }} autoComplete="new-password" />
                    <button className="btn ghost sm">تغيير</button>
                  </form>
                  <form action={activeAction}>
                    <input type="hidden" name="user" value={a.user_id} /><input type="hidden" name="active" value={a.active ? '0' : '1'} />
                    <button className={a.active ? 'btn danger sm' : 'btn sm'} aria-label={(a.active ? 'تعطيل ' : 'تفعيل ') + a.username}>{a.active ? 'تعطيل' : 'تفعيل'}</button>
                  </form>
                </>
              )}
              {a.user_id === m.uid && <span className="muted">(أنت)</span>}
            </div>
          ))}
        </section>
      </main>
    </AppShell>
  );
}
