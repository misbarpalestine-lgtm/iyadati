import AppShell from '@/app/ui/AppShell';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth';
import { clinicSettings, saveSettings } from '@/lib/manage';
import { UserError } from '@/lib/reception';
import AdminHeader from '../AdminHeader';

export const dynamic = 'force-dynamic';

async function save(fd: FormData) {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  try { await saveSettings(m.uid, m.clinicId, String(fd.get('name') || ''), Number(fd.get('offer') || 0)); }
  catch (e) { if (e instanceof UserError) redirect('/admin/settings?err=' + encodeURIComponent(e.message)); throw e; }
  revalidatePath('/admin/settings');
  redirect('/admin/settings?msg=' + encodeURIComponent('انحفظت الإعدادات'));
}

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const c = await clinicSettings(m.uid, m.clinicId);
  return (
    <AppShell me={m}>
      <AdminHeader current="settings" />
      <main style={{ maxWidth: 640 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
        <form action={save} className="card" style={{ padding: 18, marginTop: 16, display: 'grid', gap: 14 }}>
          <div><label htmlFor="cn">اسم المستوصف (بيظهر بالصفحة العامة والرسائل)</label><input id="cn" name="name" required defaultValue={c.name} /></div>
          <div><label htmlFor="co">مهلة الرد على عرض موعد (دقايق، ٢–٦٠)</label><input id="co" name="offer" type="number" min={2} max={60} required defaultValue={c.offer_minutes} dir="ltr" /></div>
          <div className="muted">رابط الصفحة العامة: <span dir="ltr">/c/{c.slug}</span> (ثابت — تغييره بيخرّب الأكواد المطبوعة)</div>
          <button className="btn">حفظ</button>
        </form>
      </main>
    </AppShell>
  );
}
