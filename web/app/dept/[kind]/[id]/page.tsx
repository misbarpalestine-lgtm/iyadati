import AppShell from '@/app/ui/AppShell';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import * as Rp from '@/lib/reports';
import { translateAction, saveAction, approveAction, revokeAction } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { kind, id } = await params; const sp = await searchParams;
  if (!['lab', 'imaging', 'er'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const k = kind as Rp.Kind;
  const m = await requireRole([k, 'owner', 'admin']);
  const r = await Rp.get(m.uid, id);
  if (!r || r.kind !== k) notFound();
  const t = r.translation;
  const draft = r.status === 'draft';
  const H = ({ v }: { v: Record<string, string> }) => <>{Object.entries(v).map(([a, b]) => <input key={a} type="hidden" name={a} value={b} />)}</>;
  const base = { kind: k, id: r.id };
  const wa = sp.wa && sp.wa.startsWith('https://wa.me/') ? sp.wa : null;

  return (
    <AppShell me={m}>
      <main style={{ maxWidth: 1280 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}
        {wa && (
          <div className="offer" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="spacer">الرابط جاهز. ابعته للمريض هلّق، لأنه ما بيطلع مرة ثانية. إذا ضاع، اكبس «اعتمد وابعت» كمان مرة وبيطلع رابط جديد والقديم بيبطل.</span>
            <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">ابعت واتساب</a>
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '14px 0', flexWrap: 'wrap' }}>
          <h1 className="spacer" style={{ fontSize: 22, margin: 0 }}>{r.title} · {r.patient_name}</h1>
          <span className="pill">{draft ? 'مسودة' : r.status === 'approved' ? 'انعتمد' : 'ملغي'}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 16, alignItems: 'start' }}>
          <section className="card" aria-label="التقرير الأصلي" style={{ overflow: 'hidden' }}>
            <div className="card-h"><h2 className="spacer">الأصل</h2><a className="btn ghost sm" href={`/dept/file/${r.id}`} target="_blank">افتح</a></div>
            {r.file_mime === 'application/pdf'
              ? <iframe title="التقرير الأصلي" src={`/dept/file/${r.id}`} style={{ width: '100%', height: 720, border: 0 }} />
              : <img alt="التقرير الأصلي" src={`/dept/file/${r.id}`} style={{ width: '100%', display: 'block' }} />}
          </section>

          <section className="card" aria-label="الترجمة">
            <div className="card-h"><h2 className="spacer">الترجمة للمريض</h2>
              {draft && <form action={translateAction}><H v={base} /><button className="btn sm">{t ? 'ترجم من جديد' : 'ترجم'}</button></form>}
            </div>
            <div className="muted" style={{ padding: '10px 16px', fontSize: 13.5, background: '#FFF8EC' }}>
              ⚠ الترجمة بتعملها خدمة ذكاء اصطناعي وممكن تغلط. قارن كل رقم بالأصل. ممنوع تضيف حكم على النتيجة (طبيعي/مرتفع)، أو نصيحة، أو دوا.
            </div>
            {!t && <div className="row muted">لسا ما انترجم.</div>}
            {t && (
              <form action={saveAction} style={{ padding: 16, display: 'grid', gap: 12 }}>
                <H v={{ ...base, n: String(t.items.length) }} />
                <div><label htmlFor="intro">مقدمة (شو نوع التقرير)</label><textarea id="intro" name="intro" defaultValue={t.intro} rows={2} disabled={!draft} /></div>
                {t.items.map((it, i) => (
                  <fieldset key={i} style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }} disabled={!draft}>
                    <legend style={{ fontWeight: 700, padding: '0 6px' }}>فحص {i + 1}</legend>
                    <div><label htmlFor={`name_ar_${i}`}>الاسم بالعربي</label><input id={`name_ar_${i}`} name={`name_ar_${i}`} defaultValue={it.name_ar} /></div>
                    <div><label htmlFor={`name_orig_${i}`}>الاسم الأصلي</label><input id={`name_orig_${i}`} name={`name_orig_${i}`} defaultValue={it.name_orig} dir="ltr" /></div>
                    <div><label htmlFor={`value_${i}`}>النتيجة</label><input id={`value_${i}`} name={`value_${i}`} defaultValue={it.value} dir="ltr" /></div>
                    <div><label htmlFor={`unit_${i}`}>الوحدة</label><input id={`unit_${i}`} name={`unit_${i}`} defaultValue={it.unit} dir="ltr" /></div>
                    <div style={{ gridColumn: '1 / -1' }}><label htmlFor={`range_${i}`}>المعدل المكتوب بالتقرير</label><input id={`range_${i}`} name={`range_${i}`} defaultValue={it.range} dir="ltr" /></div>
                    <div style={{ gridColumn: '1 / -1' }}><label htmlFor={`meaning_${i}`}>شو بيقيس هالفحص</label><textarea id={`meaning_${i}`} name={`meaning_${i}`} defaultValue={it.meaning} rows={2} /></div>
                    {draft && <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}><input type="checkbox" name={`del_${i}`} value="1" style={{ width: 'auto' }} /> احذف هالسطر</label>}
                  </fieldset>
                ))}
                {draft && (
                  <details><summary className="btn ghost sm" style={{ display: 'inline-flex' }}>+ أضف فحص</summary>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                      <input name="name_ar_new" placeholder="الاسم بالعربي" aria-label="اسم الفحص الجديد بالعربي" /><input name="name_orig_new" placeholder="الاسم الأصلي" dir="ltr" aria-label="الاسم الأصلي للفحص الجديد" />
                      <input name="value_new" placeholder="النتيجة" dir="ltr" aria-label="نتيجة الفحص الجديد" /><input name="unit_new" placeholder="الوحدة" dir="ltr" aria-label="وحدة الفحص الجديد" />
                      <input name="range_new" placeholder="المعدل" dir="ltr" aria-label="معدل الفحص الجديد" /><input name="meaning_new" placeholder="شو بيقيس" aria-label="شرح الفحص الجديد" />
                    </div>
                  </details>
                )}
                <div><label htmlFor="notes">ملاحظات مكتوبة بالتقرير (ترجمة)</label><textarea id="notes" name="notes" defaultValue={t.notes} rows={3} disabled={!draft} /></div>
                {draft && <button className="btn ghost">احفظ التعديلات</button>}
              </form>
            )}
            <div style={{ padding: '0 16px 16px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {r.status !== 'revoked' && t && (
                <form action={approveAction}><H v={base} /><button className="btn">{draft ? 'راجعت — اعتمد وابعت' : 'رابط جديد'}</button></form>
              )}
              {r.status === 'approved' && <form action={revokeAction}><H v={base} /><button className="btn danger">ألغي الرابط</button></form>}
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
