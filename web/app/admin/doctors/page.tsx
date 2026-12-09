import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import { listDoctors, orphans, DAYS } from '@/lib/manage';
import AdminHeader from '../AdminHeader';
import { addDoctorAction, updateDoctorAction, activeAction, addBlockAction, deleteBlockAction, addDeptAction, deleteDeptAction, addOffAction, deleteOffAction, extraAction } from './actions';

export const dynamic = 'force-dynamic';
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const fmt = (d: Date) => new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Hebron' }).format(d);

export default async function DoctorsAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const m = await requireRole(['owner', 'admin']);
  const sp = await searchParams;
  const [{ doctors, blocks, departments, timeOff }, orph] = await Promise.all([listDoctors(m.uid, m.clinicId), orphans(m.uid, m.clinicId)]);
  const sel = doctors.find((d) => d.id === sp.d);
  const selBlocks = sel ? blocks.filter((b) => b.doctor_id === sel.id) : [];
  const selOff = sel ? timeOff.filter((t) => t.doctor_id === sel.id) : [];
  const depName = (id: string | null) => departments.find((x) => x.id === id)?.name;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(new Date());
  const summary = (id: string) => {
    const bs = blocks.filter((b) => b.doctor_id === id);
    if (!bs.length) return 'ما إله دوام';
    const days = [...new Set(bs.map((b) => b.weekday))].map((w) => DAYS[w]).join('، ');
    return days;
  };
  return (
    <AppShell me={m}>
      <AdminHeader current="doctors" />
      <main style={{ maxWidth: 1100 }}>
        {sp.err && <div className="err" role="alert">{sp.err}</div>}
        {sp.msg && <div className="ok" role="status">{sp.msg}</div>}

        {orph.length > 0 && (
          <section className="offer" style={{ marginTop: 16 }} aria-label="مواعيد برّا الدوام">
            <div style={{ fontWeight: 700 }}>⚠ {ar(orph.length)} {orph.length === 1 ? 'موعد جاي صار' : 'مواعيد جاية صارت'} برّا الدوام</div>
            <div className="muted" style={{ marginBottom: 6 }}>تغيّر الدوام أو تعطّل الدكتور. المواعيد ما انلغت لحالها — الاستقبال لازم يتواصل مع المرضى.</div>
            {orph.slice(0, 8).map((o) => (
              <div key={o.appointment_id} style={{ fontSize: 14 }}>{o.patient_name} · {o.doctor_name} · {fmt(new Date(o.starts_at))}</div>
            ))}
          </section>
        )}

        <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)' }}>
          <section className="card" aria-label="الدكاترة">
            <div className="card-h"><h2 className="spacer">الدكاترة</h2><span className="muted">{ar(doctors.filter((d) => d.active).length)} فعّال</span></div>
            {doctors.map((d) => (
              <a key={d.id} id={`d-${d.id}`} href={`/admin/doctors?d=${d.id}`} className="row" style={{ textDecoration: 'none', color: 'inherit', background: sel?.id === d.id ? 'var(--c-primary-soft)' : undefined }} aria-current={sel?.id === d.id ? 'true' : undefined}>
                <span className="spacer">
                  <span style={{ display: 'block', fontWeight: 700 }}>{d.full_name}{d.specialty ? <span className="muted" style={{ fontWeight: 400 }}> · {d.specialty}</span> : null}{depName(d.department_id) ? <span className="pill s-booked" style={{ marginInlineStart: 6, fontWeight: 600 }}>{depName(d.department_id)}</span> : null}</span>
                  <span className="muted">{summary(d.id)}</span>
                </span>
                {!d.active && <span className="pill s-cancelled">معطّل</span>}
              </a>
            ))}
            <div style={{ padding: '12px 14px', borderTop: '1px solid var(--line)' }} aria-label="الأقسام">
              <div style={{ fontWeight: 700, marginBottom: 6 }}>الأقسام</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {departments.length === 0 && <span className="muted">ما في أقسام. القسم بيجمع دكاترة نفس الاختصاص (مثل «أسنان») بالصفحة العامة.</span>}
                {departments.map((dp) => (
                  <form key={dp.id} action={deleteDeptAction} style={{ display: 'inline-flex' }}>
                    <input type="hidden" name="id" value={dp.id} />
                    <span className="pill s-booked" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{dp.name} · {ar(dp.doctors)}
                      <button aria-label={`شيل قسم ${dp.name}`} style={{ border: 0, background: 'none', cursor: 'pointer', color: 'var(--red)', fontWeight: 700 }}>×</button></span>
                  </form>
                ))}
              </div>
              <form action={addDeptAction} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <label htmlFor="dpn" className="sr-only">اسم القسم</label>
                <input id="dpn" name="name" required placeholder="قسم جديد (مثل: أسنان)" />
                <button className="btn ghost">أضف قسم</button>
              </form>
            </div>
            <form action={addDoctorAction} style={{ padding: 14, display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end', borderTop: '1px solid var(--line)' }}>
              <div><label htmlFor="dn">اسم الدكتور</label><input id="dn" name="name" required placeholder="د. …" /></div>
              <div><label htmlFor="ds">التخصص</label><input id="ds" name="specialty" /></div>
              <button className="btn">أضف</button>
            </form>
          </section>

          {sel ? (
            <section className="card" aria-label={`تفاصيل ${sel.full_name}`}>
              <div className="card-h"><h2 className="spacer">{sel.full_name}</h2>{!sel.active && <span className="pill s-cancelled">معطّل</span>}</div>
              <form action={updateDoctorAction} style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8, alignItems: 'end' }}>
                <input type="hidden" name="id" value={sel.id} />
                <div><label htmlFor="en">الاسم</label><input id="en" name="name" defaultValue={sel.full_name} required /></div>
                <div><label htmlFor="es">التخصص</label><input id="es" name="specialty" defaultValue={sel.specialty ?? ''} /></div>
                <div><label htmlFor="ed">القسم</label><select id="ed" name="department" defaultValue={sel.department_id ?? ''}><option value="">بدون قسم</option>{departments.map((dp) => <option key={dp.id} value={dp.id}>{dp.name}</option>)}</select></div>
                <button className="btn ghost">حفظ</button>
              </form>
              <form action={extraAction} style={{ padding: '0 14px 14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 8, alignItems: 'end' }}>
                <input type="hidden" name="id" value={sel.id} />
                <div><label htmlFor="er">رقم الغرفة (لشاشة الانتظار)</label><input id="er" name="room" defaultValue={(sel as { room?: string | null }).room ?? ''} maxLength={20} /></div>
                <div><label htmlFor="ep">صورة الطبيب (اختياري)</label><input id="ep" name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></div>
                <button className="btn ghost">ثبّت الغرفة والصورة</button>
              </form>

              <div style={{ padding: '0 14px 6px', fontWeight: 700 }}>أوقات الدوام</div>
              {selBlocks.length === 0 && <div className="row muted">ما في دوام. ضيف فترة تحت عشان يبيّن بالصفحة العامة والاستقبال.</div>}
              {selBlocks.map((b) => (
                <div className="row" key={b.id}>
                  <span style={{ width: 80, fontWeight: 600 }}>{DAYS[b.weekday]}</span>
                  <span className="spacer" dir="ltr" style={{ textAlign: 'right' }}>{b.start} – {b.end}</span>
                  <span className="muted">كل موعد {ar(b.slot_minutes)} د</span>
                  <form action={deleteBlockAction}><input type="hidden" name="doctor" value={sel.id} /><input type="hidden" name="block" value={b.id} />
                    <button className="btn danger sm" aria-label={`شيل دوام ${DAYS[b.weekday]} ${b.start}`}>شيل</button></form>
                </div>
              ))}
              <form action={addBlockAction} style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(110px,1fr))', gap: 8, alignItems: 'end', borderTop: '1px solid var(--line2)' }}>
                <input type="hidden" name="doctor" value={sel.id} />
                <div><label htmlFor="bw">اليوم</label><select id="bw" name="weekday">{DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}</select></div>
                <div><label htmlFor="bs">من</label><input id="bs" name="start" type="time" required defaultValue="08:00" /></div>
                <div><label htmlFor="be">لـ</label><input id="be" name="end" type="time" required defaultValue="14:00" /></div>
                <div><label htmlFor="bm">مدة الموعد (د)</label><input id="bm" name="slot" type="number" min={5} max={120} step={5} required defaultValue={15} /></div>
                <button className="btn">أضف فترة</button>
              </form>
              <p className="muted" style={{ padding: '0 14px' }}>تعديل الدوام ما بيلغي مواعيد محجوزة. إذا صار موعد برّا الدوام، بيطلع تحذير فوق وعند الاستقبال.</p>

              <div style={{ padding: '0 14px 6px', fontWeight: 700, borderTop: '1px solid var(--line)', paddingTop: 12 }}>إجازات ومغادرات جاية</div>
              {selOff.length === 0 && <div className="row muted">ما في.</div>}
              {selOff.map((t) => (
                <div className="row" key={t.id}>
                  <span className="spacer" dir="ltr" style={{ textAlign: 'right' }}>{t.label}</span>
                  {t.reason && <span className="muted">{t.reason}</span>}
                  <form action={deleteOffAction}><input type="hidden" name="doctor" value={sel.id} /><input type="hidden" name="id" value={t.id} /><button className="btn ghost sm" aria-label={`افتح ${t.label}`}>افتح</button></form>
                </div>
              ))}
              <form action={addOffAction} style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8, alignItems: 'end' }}>
                <input type="hidden" name="doctor" value={sel.id} />
                <div><label htmlFor="od">اليوم</label><input id="od" name="day" type="date" required min={today} defaultValue={today} /></div>
                <div><label htmlFor="of">من</label><input id="of" name="from" type="time" defaultValue="14:00" /></div>
                <div><label htmlFor="ot">لـ</label><input id="ot" name="to" type="time" defaultValue="16:00" /></div>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0, color: 'var(--navy)' }}><input type="checkbox" name="full" value="1" style={{ width: 20, minHeight: 20 }} /> اليوم كله</label>
                <div><label htmlFor="ou">لحد (مع «اليوم كله»)</label><input id="ou" name="until" type="date" min={today} /></div>
                <div><label htmlFor="or">السبب (داخلي)</label><input id="or" name="reason" maxLength={120} /></div>
                <button className="btn ghost">سكّر الوقت</button>
              </form>

              <div style={{ padding: 14, borderTop: '1px solid var(--line)' }}>
                {sel.active ? (
                  <details>
                    <summary className="btn danger sm" style={{ display: 'inline-flex' }}>تعطيل الدكتور</summary>
                    <form action={activeAction} style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input type="hidden" name="id" value={sel.id} /><input type="hidden" name="active" value="0" />
                      <span style={{ fontSize: 14 }}>{sel.future ? `عنده ${ar(sel.future)} مواعيد جاية — ما رح تنلغي لحالها، الاستقبال لازم يتواصل معهم.` : 'ما عنده مواعيد جاية.'} أكيد؟</span>
                      <button className="btn danger sm">آه، عطّله</button>
                    </form>
                  </details>
                ) : (
                  <form action={activeAction}><input type="hidden" name="id" value={sel.id} /><input type="hidden" name="active" value="1" /><button className="btn sm">رجّعه فعّال</button></form>
                )}
              </div>
            </section>
          ) : (
            <section className="card" style={{ padding: 18 }}><span className="muted">اختار دكتور من القائمة لتعدّل اسمه ودوامه، أو ضيف دكتور جديد.</span></section>
          )}
        </div>
      </main>
    </AppShell>
  );
}
