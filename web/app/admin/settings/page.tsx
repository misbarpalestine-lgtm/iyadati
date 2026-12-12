import AppShell from '@/app/ui/AppShell';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { randomBytes } from 'node:crypto';
import { requireRole } from '@/lib/auth';
import { clinicSettings, saveSettings, aiStatus, saveAi, currentLogo, setLogo } from '@/lib/manage';
import { UserError } from '@/lib/reception';
import { putFile, delFile } from '@/lib/storage';
import AdminHeader from '../AdminHeader';

export const dynamic = 'force-dynamic';

async function saveLogoAction(fd: FormData) {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  const f = fd.get('logo') as File | null;
  if (!f || f.size === 0) redirect('/admin/settings?err=' + encodeURIComponent('اختار صورة الشعار'));
  if (f.size > 2 * 1024 * 1024) redirect('/admin/settings?err=' + encodeURIComponent('الصورة أكبر من ٢ ميغا'));
  const b = Buffer.from(await f.arrayBuffer());
  const ext = b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(1, 4).toString() === 'PNG' ? 'png' : b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
  if (!ext) redirect('/admin/settings?err=' + encodeURIComponent('الصورة لازم تكون JPG أو PNG أو WEBP'));
  const rel = `${m.clinicId}/logo/${randomBytes(12).toString('hex')}.${ext}`;
  await putFile(rel, b, ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
  const old = await currentLogo(m.uid, m.clinicId);
  await setLogo(m.uid, m.clinicId, rel);
  if (old) await delFile(old);
  revalidatePath('/admin/settings');
  redirect('/admin/settings?msg=' + encodeURIComponent('انحفظ الشعار'));
}

async function removeLogoAction() {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  const old = await currentLogo(m.uid, m.clinicId);
  await setLogo(m.uid, m.clinicId, null);
  if (old) await delFile(old);
  revalidatePath('/admin/settings');
  redirect('/admin/settings?msg=' + encodeURIComponent('انشال الشعار'));
}

async function save(fd: FormData) {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  try { await saveSettings(m.uid, m.clinicId, String(fd.get('name') || ''), Number(fd.get('offer') || 0)); }
  catch (e) { if (e instanceof UserError) redirect('/admin/settings?err=' + encodeURIComponent(e.message)); throw e; }
  revalidatePath('/admin/settings');
  redirect('/admin/settings?msg=' + encodeURIComponent('انحفظت الإعدادات'));
}

async function saveAiAction(fd: FormData) {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  const provider = String(fd.get('provider') || 'gemini');
  const mode = String(fd.get('keymode') || 'keep');
  const raw = mode === 'clear' ? '' : mode === 'set' ? String(fd.get('apikey') || '') : null;
  try { await saveAi(m.uid, m.clinicId, provider, raw); }
  catch (e) { if (e instanceof UserError) redirect('/admin/settings?err=' + encodeURIComponent(e.message)); throw e; }
  revalidatePath('/admin/settings');
  redirect('/admin/settings?msg=' + encodeURIComponent('انحفظت إعدادات الذكاء الاصطناعي'));
}

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const c = await clinicSettings(m.uid, m.clinicId);
  const ai = await aiStatus(m.uid, m.clinicId);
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

        <form action={saveLogoAction} className="card" style={{ padding: 18, marginTop: 16, display: 'grid', gap: 14 }} encType="multipart/form-data">
          <h2 style={{ margin: 0, fontSize: 17 }}>شعار المستوصف</h2>
          <p className="muted" style={{ margin: 0 }}>بيظهر بقوالب الطباعة والتقارير الإدارية.</p>
          {c.logo_path && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img src="/clinic-logo" alt="الشعار الحالي" style={{ maxHeight: 60, maxWidth: 160, objectFit: 'contain', border: '1px solid var(--line2)', borderRadius: 6, padding: 4 }} />
              <button formAction={removeLogoAction} className="btn ghost sm">احذف الشعار</button>
            </div>
          )}
          <div><input name="logo" type="file" accept="image/jpeg,image/png,image/webp" /></div>
          <button className="btn">ارفع الشعار</button>
        </form>

        <form action={saveAiAction} className="card" style={{ padding: 18, marginTop: 16, display: 'grid', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>الذكاء الاصطناعي (شرح التقارير)</h2>
          <p className="muted" style={{ margin: 0 }}>
            بينشرح معنى الفحوصات بس. التصنيف (ضمن النطاق / أعلى / أقل / حرجة) بيطلع من النطاقات اللي بيعتمدها أخصائي المختبر، مش من الذكاء الاصطناعي.
            وما بينطلق إشي للمريض قبل اعتماد الطبيب.
          </p>
          <div>
            <label htmlFor="ai-p">المزوّد</label>
            <select id="ai-p" name="provider" defaultValue={ai.provider}>
              <option value="gemini">Gemini — بيقرأ صورة التقرير</option>
              <option value="deepseek">DeepSeek — نص بس (ما بيقرأ صور)</option>
              <option value="both">الثنتين — Gemini يقرأ الصورة وDeepSeek يكتب الشرح</option>
            </select>
          </div>
          <div>
            <label htmlFor="ai-k">مفتاح DeepSeek</label>
            {ai.hint
              ? <div className="muted" style={{ marginBottom: 6 }}>محفوظ حاليًا: <span dir="ltr">{ai.hint}</span></div>
              : <div className="muted" style={{ marginBottom: 6 }}>ما في مفتاح محفوظ.</div>}
            <input id="ai-k" name="apikey" type="password" autoComplete="off" placeholder="sk-..." dir="ltr" />
            <div style={{ display: 'flex', gap: 14, marginTop: 8, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 400 }}><input type="radio" name="keymode" value="keep" defaultChecked /> خلّي المفتاح زي ما هو</label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 400 }}><input type="radio" name="keymode" value="set" /> احفظ المفتاح الجديد</label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 400 }}><input type="radio" name="keymode" value="clear" /> امسح المفتاح</label>
            </div>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            المفتاح بينحفظ مشفّر، وما بينعرض كامل بعد الحفظ. بيانات المرضى ما بتنبعت لـ DeepSeek: بس أسماء الفحوصات ووحداتها.
          </p>
          <button className="btn">حفظ المفتاح</button>
        </form>
      </main>
    </AppShell>
  );
}
