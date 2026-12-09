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
export default async function TvAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const has = await asUser(m.uid, async (c) => (await c.query<{ h: boolean }>('select tv_token_hash is not null h from clinics where id = $1', [m.clinicId])).rows[0].h);
  const url = sp.new && /^[0-9a-f]{48}$/.test(sp.new) ? `${process.env.BASE_URL}/tv/${sp.new}` : null;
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
          ) : <p style={{ margin: 0 }}>{has ? 'في رابط شغّال للشاشة. لأمان أكثر الرابط ما بينعرض مرة ثانية.' : 'لسا ما في رابط للشاشة.'}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <form action={issue}><button className="btn">{has ? 'اعمل رابط جديد (القديم بيبطل)' : 'اعمل رابط للشاشة'}</button></form>
            {has && <form action={revoke}><button className="btn danger">ألغي الرابط</button></form>}
          </div>
          <p className="muted" style={{ margin: 0 }}>أرقام الغرف بتنحط من «الدكاترة والدوام».</p>
        </div>
      </section>
    </AppShell>
  );
}
