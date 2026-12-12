import { asUser } from './db';
import type { Me } from './auth';
// أرقام حقيقية للقائمة والإشعارات — من القاعدة مباشرة وبصلاحية المستخدم (RLS)
export type ShellData = { badges: Record<string, number>; alerts: { kind: string; text: string; href: string; tone: string }[]; clinicName: string; tz: string };
export async function shellData(m: Me): Promise<ShellData> {
  const front = ['owner', 'admin', 'reception'].includes(m.role);
  return asUser(m.uid, async (c) => {
    const cl = (await c.query<{ name: string; timezone: string }>('select name, timezone from clinics where id = $1', [m.clinicId])).rows[0];
    if (!front) return { badges: {}, alerts: [], clinicName: cl?.name ?? '', tz: cl?.timezone ?? 'Asia/Hebron' };
    // استعلام واحد لكل الأرقام (كان ٩ استعلامات متتالية)
    const r = (await c.query(
      `select
        (select count(*)::int from appointments a where a.clinic_id = $1 and a.status = 'arrived' and (a.starts_at at time zone $2)::date = (now() at time zone $2)::date) queue,
        (select count(*)::int from waiting_list w where w.clinic_id = $1 and w.status = 'waiting') waitlist,
        (select count(*)::int from slot_offers o where o.clinic_id = $1 and o.status in ('draft','pending')) offers,
        (select count(*)::int from appointment_notices n where n.clinic_id = $1 and n.notified_at is null) notices,
        (select count(*)::int from appointments a where a.clinic_id = $1 and a.source = 'public' and a.seen_at is null and a.status <> 'cancelled') newbk,
        (select count(*)::int from slot_offers where clinic_id = $1 and status = 'draft') drafts,
        (select count(*)::int from slot_offers where clinic_id = $1 and status = 'pending' and expires_at < now() + interval '3 min') soon,
        (select count(*)::int from appointments where clinic_id = $1 and status = 'arrived' and arrived_at < now() - interval '45 min') long_wait,
        (select count(*)::int from audit_logs where clinic_id = $1 and action = 'patient_cancelled' and at > now() - interval '1 hour') cancelled,
        (select coalesce(json_agg(json_build_object('id', id, 'name', full_name, 'mins', ceil(extract(epoch from (state_until - now()))/60)::int)), '[]') from doctors where clinic_id = $1 and active and state = 'late') late,
        (select coalesce(json_agg(distinct jsonb_build_object('id', d.id, 'name', d.full_name)), '[]') from doctor_time_off t join doctors d on d.id = t.doctor_id where t.clinic_id = $1 and now() between t.starts_at and t.ends_at) off`,
      [m.clinicId, cl.timezone])).rows[0];
    const b = { queue: r.queue, waitlist: r.waitlist, offers: r.offers, notices: r.notices, newbk: r.newbk };
    const alerts: ShellData['alerts'] = [];
    if (r.drafts) alerts.push({ kind: 'offer', text: `${r.drafts} موعد شاغر جاهز للاستعادة — لازم ينبعت العرض`, href: '/recovery', tone: 'primary' });
    if (r.soon) alerts.push({ kind: 'expiring', text: `${r.soon} عرض استعادة مهلته قربت تخلص`, href: '/recovery', tone: 'orange' });
    for (const d of r.late as { id: string; name: string; mins: number | null }[]) alerts.push({ kind: 'late', text: `${d.name} متأخر${d.mins && d.mins > 0 ? ` (${d.mins} دقيقة)` : ''}`, href: `/queue?doctor=${d.id}`, tone: 'orange' });
    if (r.long_wait) alerts.push({ kind: 'wait', text: `${r.long_wait} مريض بيستنى أكثر من ٤٥ دقيقة`, href: '/queue', tone: 'coral' });
    for (const d of r.off as { id: string; name: string }[]) alerts.push({ kind: 'off', text: `${d.name} بإجازة/مغادرة هلّق`, href: `/calendar?doctor=${d.id}`, tone: 'gray' });
    const orph = (await c.query<{ n: number }>('select count(*)::int n from admin_orphan_appointments($1)', [m.clinicId])).rows[0]?.n ?? 0;
    if (orph) alerts.push({ kind: 'conflict', text: `${orph} موعد صار برّا دوام الدكتور — لازم نقل أو إلغاء`, href: '/reception', tone: 'coral' });
    if (b.notices) alerts.push({ kind: 'notices', text: `${b.notices} مريض لازم ينبلّغ بتغيير موعده`, href: '/comms', tone: 'primary' });
    if (b.newbk) alerts.push({ kind: 'newbk', text: `${b.newbk} حجز جديد من الصفحة لسا ما انشاف`, href: '/reception/new', tone: 'primary' });
    if (r.cancelled) alerts.push({ kind: 'cancel', text: `${r.cancelled} موعد انلغى بآخر ساعة`, href: '/recovery', tone: 'coral' });
    return { badges: b, alerts, clinicName: cl.name, tz: cl.timezone };
  });
}
