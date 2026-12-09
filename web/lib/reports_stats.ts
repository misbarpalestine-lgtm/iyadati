import { asUser } from './db';
// تقارير الأداء — كل مؤشر إله تعريف مكتوب بالصفحة. المدى محدود بـ ٩٣ يوم.
export type F = { from: string; to: string; doctor?: string; spec?: string; dep?: string; status?: string; group: 'day' | 'week' | 'month' };
export async function stats(uid: string, clinicId: string, f: F) {
  return asUser(uid, async (c) => {
    const tz = (await c.query<{ timezone: string }>('select timezone from clinics where id = $1', [clinicId])).rows[0].timezone;
    const docs = (await c.query<{ id: string }>(
      `select d.id from doctors d left join departments dp on dp.id = d.department_id where d.clinic_id = $1
         and ($2::uuid is null or d.id = $2) and ($3 = '' or d.specialty = $3) and ($4 = '' or dp.name = $4)`, [clinicId, f.doctor || null, f.spec ?? '', f.dep ?? ''])).rows.map((r) => r.id);
    const P = [clinicId, tz, f.from, f.to, docs, f.status || null];
    const W = `a.clinic_id = $1 and (a.starts_at at time zone $2)::date between $3::date and $4::date and a.doctor_id = any($5) and ($6::text is null or a.status = $6)`;
    const tot = (await c.query(
      `select count(*) filter (where a.status <> 'cancelled')::int total, count(*) filter (where a.status in ('arrived','in_room','done'))::int attended,
              count(*) filter (where a.status = 'no_show')::int no_show, count(*) filter (where a.status = 'cancelled')::int cancelled,
              count(*) filter (where a.source = 'recovery' and a.status <> 'cancelled')::int recovered,
              count(*) filter (where a.source = 'public' and a.status <> 'cancelled')::int src_public, count(*) filter (where a.source = 'reception' and a.status <> 'cancelled')::int src_reception,
              count(*) filter (where a.source = 'er_referral' and a.status <> 'cancelled')::int src_er,
              round(avg(extract(epoch from (a.called_at - a.arrived_at))/60) filter (where a.called_at >= a.arrived_at))::int avg_wait,
              count(*) filter (where a.called_at >= a.arrived_at)::int wait_n
         from appointments a where ${W}`, P)).rows[0];
    const series = (await c.query<{ k: string; total: number; attended: number; cancelled: number; no_show: number }>(
      `select to_char(date_trunc($7, (a.starts_at at time zone $2)::date), 'YYYY-MM-DD') k, count(*) filter (where a.status <> 'cancelled')::int total,
              count(*) filter (where a.status in ('arrived','in_room','done'))::int attended, count(*) filter (where a.status = 'cancelled')::int cancelled, count(*) filter (where a.status = 'no_show')::int no_show
         from appointments a where ${W} group by 1 order by 1`, [...P, f.group])).rows;
    // السعة: خانات الدوام بالمدى ناقص الإجازات
    const cap = (await c.query<{ doctor_id: string; capacity: number }>(
      `select sc.doctor_id, count(*)::int capacity from generate_series($3::date, $4::date, '1 day') g(d)
         join schedules sc on sc.weekday = extract(dow from g.d) and sc.doctor_id = any($5)
         cross join lateral generate_series((g.d::date + sc.start_time) at time zone $2, (g.d::date + sc.end_time) at time zone $2 - make_interval(mins => sc.slot_minutes), make_interval(mins => sc.slot_minutes)) t
        where sc.clinic_id = $1::uuid and not exists (select 1 from doctor_time_off o where o.doctor_id = sc.doctor_id and tstzrange(o.starts_at, o.ends_at) && tstzrange(t, t + interval '1 minute'))
        group by 1`, [clinicId, tz, f.from, f.to, docs])).rows;
    const per = (await c.query<{ id: string; name: string; total: number; attended: number; no_show: number; cancelled: number; recovered: number }>(
      `select d.id, d.full_name name, count(a.*) filter (where a.status <> 'cancelled')::int total, count(a.*) filter (where a.status in ('arrived','in_room','done'))::int attended,
              count(a.*) filter (where a.status = 'no_show')::int no_show, count(a.*) filter (where a.status = 'cancelled')::int cancelled, count(a.*) filter (where a.source = 'recovery' and a.status <> 'cancelled')::int recovered
         from doctors d left join appointments a on a.doctor_id = d.id and (a.starts_at at time zone $2)::date between $3::date and $4::date and ($6::text is null or a.status = $6)
        where d.clinic_id = $1 and d.id = any($5) group by d.id, d.full_name order by d.full_name`, P)).rows
      .map((r) => ({ ...r, capacity: cap.find((x) => x.doctor_id === r.id)?.capacity ?? 0 }));
    const offers = (await c.query(
      `select count(*) filter (where o.status = 'accepted')::int accepted, count(*) filter (where o.status = 'declined')::int declined,
              count(*) filter (where o.status = 'expired')::int expired, count(*) filter (where o.status = 'lost')::int lost
         from slot_offers o join appointments a on a.id = o.cancelled_appointment_id
        where o.clinic_id = $1 and (o.offered_at at time zone $2)::date between $3::date and $4::date and a.doctor_id = any($5)`, [clinicId, tz, f.from, f.to, docs])).rows[0];
    const waiting = (await c.query<{ n: number }>(`select count(*)::int n from waiting_list where clinic_id = $1 and status = 'waiting' and doctor_id = any($2)`, [clinicId, docs])).rows[0].n;
    const capacity = per.reduce((a, b) => a + b.capacity, 0);
    return { tot, series, per, offers, waiting, capacity, booked: per.reduce((a, b) => a + b.total, 0) };
  });
}
