import { asUser } from './db';
// البحث المركزي: كل الاستعلامات بصلاحية المستخدم (RLS) وعلى عيادته بس. ما في أي خدمة خارجية.
export type SearchResult = {
  patients: { id: string; name: string; phone: string; next: { id: string; at: string; doctor: string; status: string; doctor_id: string } | null; family: string[] }[];
  doctors: { id: string; name: string; specialty: string | null; department: string | null; state: string; hours: string | null; waiting: number; next_free: string | null; off: boolean }[];
  specialties: { name: string; kind: 'specialty' | 'department'; doctors: { id: string; name: string; next_free: string | null }[] }[];
  appointments: { id: string; ref: string; patient: string; doctor: string; doctor_id: string; at: string; day: string; status: string }[];
  waitlist: { id: string; patient: string; phone: string; doctor: string; wanted: string | null }[];
  more: Record<string, boolean>;
};
export const refOf = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();

export async function search(uid: string, clinicId: string, raw: string, limit = 6): Promise<SearchResult> {
  const q = raw.trim().slice(0, 60);
  const digits = q.replace(/\D/g, '').replace(/^(970|972)/, '').replace(/^0/, '');
  const refq = /^#?[0-9a-f]{4,8}$/i.test(q) ? q.replace('#', '').toLowerCase() : null;
  return asUser(uid, async (c) => {
    const tz = (await c.query<{ timezone: string; slug: string }>('select timezone, slug from clinics where id = $1', [clinicId])).rows[0];
    const L = limit + 1;
    const pat = (await c.query<{ id: string; full_name: string; phone: string }>(
      `select id, full_name, phone from patients
        where clinic_id = $1 and (ar_norm(full_name) like '%' || ar_norm($2) || '%' or ($3 <> '' and length($3) >= 3 and phone like '%' || $3 || '%'))
        order by (ar_norm(full_name) like ar_norm($2) || '%') desc, full_name limit $4`, [clinicId, q, digits, L])).rows;
    const patients: SearchResult['patients'] = [];
    for (const p of pat.slice(0, limit)) {
      const next = (await c.query(
        `select a.id, to_char(a.starts_at at time zone $2, 'YYYY-MM-DD HH24:MI') as at, d.full_name doctor, a.status, d.id doctor_id
           from appointments a join doctors d on d.id = a.doctor_id where a.patient_id = $1 and a.status in ('booked','arrived','in_room') and a.starts_at > now() - interval '12 hour'
          order by a.starts_at limit 1`, [p.id, tz.timezone])).rows[0] ?? null;
      const fam = (await c.query<{ full_name: string }>('select full_name from patients where clinic_id = $1 and phone = $2 and id <> $3 order by full_name limit 6', [clinicId, p.phone, p.id])).rows.map((r) => r.full_name);
      patients.push({ id: p.id, name: p.full_name, phone: p.phone, next, family: fam });
    }
    const docRows = (await c.query<{ id: string; full_name: string; specialty: string | null; dep: string | null; state: string }>(
      `select d.id, d.full_name, d.specialty, dp.name dep, d.state from doctors d left join departments dp on dp.id = d.department_id
        where d.clinic_id = $1 and d.active and ar_norm(d.full_name) like '%' || ar_norm($2) || '%' order by d.full_name limit $3`, [clinicId, q, L])).rows;
    const info = async (id: string) => {
      const r = (await c.query<{ hours: string | null; waiting: number; off: boolean }>(
        `select (select string_agg(to_char(start_time,'HH24:MI') || '–' || to_char(end_time,'HH24:MI'), '، ' order by start_time) from schedules
                  where doctor_id = $1 and weekday = extract(dow from (now() at time zone $2))) hours,
                (select count(*)::int from appointments where doctor_id = $1 and status = 'arrived') waiting,
                exists (select 1 from doctor_time_off t where t.doctor_id = $1 and now() between t.starts_at and t.ends_at) off`, [id, tz.timezone])).rows[0];
      // أقرب موعد فاضي: نفس قواعد الصفحة العامة (دوام، إجازة، بلا تداخل) — لحد ٧ أيام
      const nf = (await c.query<{ t: string | null }>(
        `select (select to_char(s.slot_start at time zone $3, 'YYYY-MM-DD HH24:MI') from generate_series(0, 6) g
                   cross join lateral public_schedule($2, ((now() at time zone $3)::date + g)) s
                  where s.doctor_id = $1 and s.is_free and s.slot_start > now() order by s.slot_start limit 1) t`, [id, tz.slug, tz.timezone])).rows[0].t;
      return { ...r, next_free: nf };
    };
    const doctors: SearchResult['doctors'] = [];
    for (const d of docRows.slice(0, limit)) doctors.push({ id: d.id, name: d.full_name, specialty: d.specialty, department: d.dep, state: d.state, ...(await info(d.id)) });
    const specs = (await c.query<{ name: string; kind: 'specialty' | 'department' }>(
      `select distinct name, kind from (
          select specialty name, 'specialty' kind from doctors where clinic_id = $1 and active and specialty is not null and ar_norm(specialty) like '%' || ar_norm($2) || '%'
          union all select name, 'department' from departments where clinic_id = $1 and ar_norm(name) like '%' || ar_norm($2) || '%') x limit 4`, [clinicId, q])).rows;
    const specialties: SearchResult['specialties'] = [];
    for (const s of specs) {
      const ds = (await c.query<{ id: string; full_name: string }>(
        s.kind === 'specialty' ? 'select id, full_name from doctors where clinic_id = $1 and active and specialty = $2 order by full_name limit 6'
          : 'select d.id, d.full_name from doctors d join departments dp on dp.id = d.department_id where d.clinic_id = $1 and d.active and dp.name = $2 order by d.full_name limit 6', [clinicId, s.name])).rows;
      const list = [];
      for (const d of ds) list.push({ id: d.id, name: d.full_name, next_free: (await info(d.id)).next_free });
      specialties.push({ ...s, doctors: list });
    }
    const appts = (await c.query<{ id: string; patient: string; doctor: string; doctor_id: string; at: string; day: string; status: string }>(
      `select a.id, p.full_name patient, d.full_name doctor, d.id doctor_id, to_char(a.starts_at at time zone $3, 'YYYY-MM-DD HH24:MI') as at,
              to_char(a.starts_at at time zone $3, 'YYYY-MM-DD') as day, a.status
         from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id
        where a.clinic_id = $1 and ( ($4::text is not null and replace(a.id::text, '-', '') like $4 || '%')
               or ar_norm(p.full_name) like '%' || ar_norm($2) || '%' or ($5 <> '' and length($5) >= 3 and p.phone like '%' || $5 || '%') )
        order by (a.starts_at >= now()) desc, abs(extract(epoch from (a.starts_at - now()))) limit $6`, [clinicId, q, tz.timezone, refq, digits, L])).rows;
    const wl = (await c.query<{ id: string; patient: string; phone: string; doctor: string; wanted: string | null }>(
      `select w.id, p.full_name patient, p.phone, d.full_name doctor, w.wanted_date::text wanted
         from waiting_list w join patients p on p.id = w.patient_id join doctors d on d.id = w.doctor_id
        where w.clinic_id = $1 and w.status = 'waiting' and (ar_norm(p.full_name) like '%' || ar_norm($2) || '%' or ($3 <> '' and length($3) >= 3 and p.phone like '%' || $3 || '%'))
        order by w.created_at limit $4`, [clinicId, q, digits, L])).rows;
    return {
      patients, doctors, specialties,
      appointments: appts.slice(0, limit).map((a) => ({ ...a, ref: refOf(a.id) })),
      waitlist: wl.slice(0, limit),
      more: { patients: pat.length > limit, doctors: docRows.length > limit, appointments: appts.length > limit, waitlist: wl.length > limit },
    };
  });
}
