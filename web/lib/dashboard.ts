import { asUser } from './db';
// مركز القيادة: كل رقم محسوب من القاعدة. التعريفات مكتوبة جنب كل حساب.
export type DocCard = { id: string; name: string; specialty: string | null; department: string | null; room: string | null; photo: boolean;
  status: 'available' | 'in_room' | 'late' | 'break' | 'off' | 'leave'; hours: string | null; waiting: number; done: number; remaining: number;
  booked: number; capacity: number; late_min: number | null };
export type Dash = {
  day: string; isToday: boolean;
  k: { total: number; attended: number; waiting: number; in_room: number; cancelled: number; recovered: number; done: number; remaining: number; no_show: number };
  y: { total: number; attended: number; cancelled: number; recovered: number } | null;
  docsAvail: number; docsOnDuty: number; avgWait: number | null; avgWaitN: number; occupancy: number | null; booked: number; capacity: number;
  doctors: DocCard[];
};

export async function dashboard(uid: string, clinicId: string, day: string): Promise<Dash> {
  return asUser(uid, async (c) => {
    const tz = (await c.query<{ timezone: string }>('select timezone from clinics where id = $1', [clinicId])).rows[0].timezone;
    const today = (await c.query<{ d: string }>("select to_char(now() at time zone $1, 'YYYY-MM-DD') d", [tz])).rows[0].d;
    const counts = async (d: string) => (await c.query(
      `select count(*) filter (where status <> 'cancelled')::int total,                       -- مواعيد اليوم = كل شي مش ملغي
              count(*) filter (where status in ('arrived','in_room','done'))::int attended,     -- حضروا = واصل/جوّا/خلص
              count(*) filter (where status = 'arrived')::int waiting,                          -- بانتظار الطبيب
              count(*) filter (where status = 'in_room')::int in_room,
              count(*) filter (where status = 'cancelled')::int cancelled,
              count(*) filter (where source = 'recovery' and status <> 'cancelled')::int recovered,
              count(*) filter (where status = 'done')::int done,
              count(*) filter (where status = 'booked')::int remaining,                         -- لسا ما وصلوا
              count(*) filter (where status = 'no_show')::int no_show
         from appointments where clinic_id = $1 and (starts_at at time zone $2)::date = $3::date`, [clinicId, tz, d])).rows[0];
    const k = await counts(day);
    const yd = (await c.query<{ d: string }>("select ($1::date - 1)::text d", [day])).rows[0].d;
    const yc = await counts(yd);
    // المقارنة بس إذا في بيانات أمس
    const y = (yc.total + yc.cancelled) > 0 ? { total: yc.total, attended: yc.attended, cancelled: yc.cancelled, recovered: yc.recovered } : null;
    // متوسط الانتظار: من وقت الوصول لوقت الدخول، للي إلهم الوقتين بس
    const w = (await c.query<{ avg: number | null; n: number }>(
      `select round(avg(extract(epoch from (called_at - arrived_at)) / 60))::int avg, count(*)::int n from appointments
        where clinic_id = $1 and (starts_at at time zone $2)::date = $3::date and arrived_at is not null and called_at is not null and called_at >= arrived_at`, [clinicId, tz, day])).rows[0];
    const docs = (await c.query<{ id: string; full_name: string; specialty: string | null; dep: string | null; room: string | null; photo: boolean; state: string; state_until: Date | null }>(
      `select d.id, d.full_name, d.specialty, dp.name dep, d.room, d.photo_path is not null photo, d.state, d.state_until
         from doctors d left join departments dp on dp.id = d.department_id where d.clinic_id = $1 and d.active order by dp.name nulls last, d.full_name`, [clinicId])).rows;
    const doctors: DocCard[] = [];
    let capacityAll = 0, bookedAll = 0;
    for (const d of docs) {
      const r = (await c.query(
        `select (select string_agg(to_char(start_time,'HH24:MI') || '–' || to_char(end_time,'HH24:MI'), '، ' order by start_time) from schedules where doctor_id = $1 and weekday = extract(dow from $3::date)) hours,
                -- السعة: عدد الخانات بالدوام ناقص اللي بالإجازة
                (select count(*)::int from schedules sc cross join lateral generate_series(($3::date + sc.start_time) at time zone $2, ($3::date + sc.end_time) at time zone $2 - make_interval(mins => sc.slot_minutes), make_interval(mins => sc.slot_minutes)) t
                   where sc.doctor_id = $1 and sc.weekday = extract(dow from $3::date)
                     and not exists (select 1 from doctor_time_off o where o.doctor_id = $1 and tstzrange(o.starts_at, o.ends_at) && tstzrange(t, t + interval '1 minute'))) capacity,
                (select count(*)::int from appointments a where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and a.status not in ('cancelled')) booked,
                (select count(*)::int from appointments a where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and a.status = 'arrived') waiting,
                (select count(*)::int from appointments a where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and a.status = 'done') done,
                (select count(*)::int from appointments a where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and a.status = 'booked') remaining,
                exists (select 1 from appointments a where a.doctor_id = $1 and a.status = 'in_room') in_room,
                exists (select 1 from doctor_time_off o where o.doctor_id = $1 and now() between o.starts_at and o.ends_at) off_now`, [d.id, tz, day])).rows[0];
      let status: DocCard['status'] = 'available';
      if (day === today && r.off_now) status = 'leave';
      else if (!r.hours) status = 'off';
      else if (day === today && r.in_room) status = 'in_room';
      else if (day === today && d.state === 'late') status = 'late';
      else if (day === today && d.state === 'break') status = 'break';
      const late = d.state === 'late' && d.state_until ? Math.max(0, Math.ceil((new Date(d.state_until).getTime() - Date.now()) / 60000)) : null;
      capacityAll += r.capacity; bookedAll += r.booked;
      doctors.push({ id: d.id, name: d.full_name, specialty: d.specialty, department: d.dep, room: d.room, photo: d.photo, status, hours: r.hours, waiting: r.waiting, done: r.done,
        remaining: r.remaining, booked: r.booked, capacity: r.capacity, late_min: late });
    }
    const onDuty = doctors.filter((d) => d.hours && d.status !== 'leave').length;
    const avail = doctors.filter((d) => d.status === 'available' || d.status === 'in_room').length;
    return { day, isToday: day === today, k, y, docsAvail: avail, docsOnDuty: onDuty, avgWait: w.n ? w.avg : null, avgWaitN: w.n,
      occupancy: capacityAll ? Math.round((bookedAll / capacityAll) * 100) : null, booked: bookedAll, capacity: capacityAll, doctors };
  });
}

export async function listByStatus(uid: string, clinicId: string, day: string, status: string) {
  const map: Record<string, string[]> = { waiting: ['arrived'], in_room: ['in_room'], done: ['done'], remaining: ['booked'], cancelled: ['cancelled'], no_show: ['no_show'],
    attended: ['arrived', 'in_room', 'done'], total: ['booked', 'arrived', 'in_room', 'done', 'no_show'] };
  const st = map[status]; if (!st) return [];
  return asUser(uid, async (c) => (await c.query<{ id: string; patient: string; phone: string; doctor: string; doctor_id: string; time: string; status: string; queue_no: number | null }>(
    `select a.id, p.full_name patient, p.phone, d.full_name doctor, d.id doctor_id, to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time, a.status, a.queue_no
       from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id
      where a.clinic_id = $1 and (a.starts_at at time zone cl.timezone)::date = $2::date and a.status = any($3) order by a.starts_at`, [clinicId, day, st])).rows);
}
