import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import AppShell from '@/app/ui/AppShell';
import AdminHeader from '../AdminHeader';
import { PageHead } from '@/app/ui/parts';

export const dynamic = 'force-dynamic';
async function issue() {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  const t = await asUser(m.uid, async (c) => (await c.query('select tv_issue($1) t', [m.clinicId])).rows[0].t as string);
  redirect(`/admin/tv?new=${t}`);
}
async function revoke() {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  await asUser(m.uid, (c) => c.query('select tv_revoke($1)', [m.clinicId]));
  redirect('/admin/tv?msg=' + encodeURIComponent('انلغى رابط الشاشة'));
}
async function issuePin() {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  const pin = await asUser(m.uid, async (c) => (await c.query('select tv_set_pin($1) p', [m.clinicId])).rows[0].p as string);
  redirect(`/admin/tv?newpin=${pin}`);
}
async function revokePin() {
  'use server';
  const m = await requireRole(['owner', 'admin']);
  await asUser(m.uid, (c) => c.query('select tv_revoke_pin($1)', [m.clinicId]));
  redirect('/admin/tv?msg=' + encodeURIComponent('انلغى رمز الشاشة'));
}
export default async function TvAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const has = await asUser(m.uid, async (c) => (await c.query<{ h: boolean; p: boolean }>('select tv_token_hash is not null h, tv_pin_hash is not null p from clinics where id = $1', [m.clinicId])).rows[0]);
  const url = sp.new && /^[0-9a-f]{48}$/.test(sp.new) ? `${process.env.BASE_URL}/tv/${sp.new}` : null;
  const pin = sp.newpin && /^\d{4}$/.test(sp.newpin) ? sp.newpin : null;
  return (
    <AppShell me={m}>
      <AdminHeader current="tv" />
      <PageHead title="شاشة صالة الانتظار" sub="شاشة تلفزيون بتعرض أرقام الدور بس — بدون أسماء ولا أرقام هواتف ولا معلومات طبية" />
      {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
      <section className="panel" style={{ maxWidth: 720 }}>
        <div className="panel-b" style={{ display: 'grid', gap: 12, paddingTop: 16 }}>
          {url ? (
            <>
              <div className="ok" style={{ margin: 0 }}>الرابط جاهز. افتحه على متصفح التلفزيون واكبس «ملء الشاشة». ما بيطلع مرة ثانية — إذا ضاع اعمل واحد جديد.</div>
              <input readOnly value={url} dir="ltr" aria-label="رابط الشاشة" />
              <a className="btn" href={url} target="_blank" rel="noopener noreferrer" style={{ justifySelf: 'start' }}>افتح الشاشة</a>
            </>
          ) : <p style={{ margin: 0 }}>{has.h ? 'في رابط شغّال للشاشة. لأمان أكثر الرابط ما بينعرض مرة ثانية.' : 'لسا ما في رابط للشاشة.'}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <form action={issue}><button className="btn">{has.h ? 'اعمل رابط جديد (القديم بيبطل)' : 'اعمل رابط للشاشة'}</button></form>
            {has.h && <form action={revoke}><button className="btn danger">ألغي الرابط</button></form>}
          </div>
          <p className="muted" style={{ margin: 0 }}>أرقام الغرف بتنحط من «الدكاترة والدوام».</p>
        </div>
      </section>
      <section className="panel" style={{ maxWidth: 720, marginTop: 16 }}>
        <div className="panel-b" style={{ display: 'grid', gap: 12, paddingTop: 16 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>رمز قصير (PIN) — أسهل للتلفزيونات القديمة</h2>
          <p className="muted" style={{ margin: 0 }}>بدل كتابة رابط طويل، تفتح متصفح التلفزيون على <span dir="ltr">{process.env.BASE_URL}/tv/pin</span> وتدخل الرمز مرة وحدة. بعد ما يطلع الدور، خلي هاد الرابط (يلي فيه الرمز) هو الصفحة الرئيسية بالمتصفح عشان ما تحتاج تكتبه تاني. هاي الصفحة بتشتغل بدون جافاسكربت، مناسبة للتلفزيونات القديمة.</p>
          {pin ? (
            <>
              <div className="ok" style={{ margin: 0 }}>الرمز: <b dir="ltr" style={{ fontSize: 22, letterSpacing: 4 }}>{pin}</b> — ما بيطلع مرة ثانية، احتفظ فيه.</div>
            </>
          ) : <p style={{ margin: 0 }}>{has.p ? 'في رمز شغّال للشاشة. لأمان أكثر الرمز ما بينعرض مرة ثانية.' : 'لسا ما في رمز للشاشة.'}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <form action={issuePin}><button className="btn">{has.p ? 'اعمل رمز جديد (القديم بيبطل)' : 'اعمل رمز للشاشة'}</button></form>
            {has.p && <form action={revokePin}><button className="btn danger">ألغي الرمز</button></form>}
          </div>
        </div>
      </section>
    </AppShell>
  );
}
