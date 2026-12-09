import { asUser } from './db';
export type CalEvent = { id: string; doctor_id: string; start: string; end: string; patient: string; status: string; late: boolean; queue_no: number | null; source: string };
export type CalCol = { key: string; doctor_id: string; title: string; sub: string; day: string; startMin: number | null; endMin: number | null; slot: number;
  free: { start: string; min: number }[]; off: { from: number; to: number; reason: string | null }[]; offers: { min: number; status: string }[]; events: (CalEvent & { min: number; dur: number })[] };
export type CalData = { cols: CalCol[]; from: number; to: number; slot: number; tz: string; nowMin: number | null; today: string };

const minOf = (iso: Date, tz: string) => { const p = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(iso).split(':'); return +p[0] * 60 + +p[1]; };

/** أعمدة: (طبيب × يوم). عرض اليوم: كل الأطباء المختارين ليوم واحد. عرض الأسبوع: طبيب واحد × ٧ أيام */
export async function calendar(uid: string, clinicId: string, pairs: { doctor: string; day: string }[]): Promise<CalData> {
  return asUser(uid, async (c) => {
    const tz = (await c.query<{ timezone: string }>('select timezone from clinics where id = $1', [clinicId])).rows[0].timezone;
    const today = (await c.query<{ d: string }>("select to_char(now() at time zone $1, 'YYYY-MM-DD') d", [tz])).rows[0].d;
    const cols: CalCol[] = [];
    for (const { doctor, day } of pairs) {
      const d = (await c.query<{ full_name: string; specialty: string | null; room: string | null }>('select full_name, specialty, room from doctors where id = $1 and clinic_id = $2', [doctor, clinicId])).rows[0];
      if (!d) continue;
      const sc = (await c.query<{ s: number; e: number; m: number }>(
        `select extract(hour from start_time)*60 + extract(minute from start_time) s, extract(hour from end_time)*60 + extract(minute from end_time) e, slot_minutes m
           from schedules where doctor_id = $1 and weekday = extract(dow from $2::date) order by start_time`, [doctor, day])).rows.map((r) => ({ s: +r.s, e: +r.e, m: +r.m }));
      const ev = (await c.query<CalEvent & { starts_at: Date; ends_at: Date }>(
        `select a.id, a.doctor_id, a.starts_at, a.ends_at, p.full_name patient, a.status, a.queue_no, a.source,
                (a.status = 'booked' and a.starts_at < now() - interval '10 min') late
           from appointments a join patients p on p.id = a.patient_id
          where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and a.status <> 'cancelled' order by a.starts_at`, [doctor, tz, day])).rows;
      const offs = (await c.query<{ starts_at: Date; ends_at: Date; reason: string | null }>(
        `select greatest(starts_at, ($2::date::timestamp) at time zone $3) starts_at, least(ends_at, (($2::date + 1)::timestamp) at time zone $3) ends_at, reason from doctor_time_off
          where doctor_id = $1 and tstzrange(starts_at, ends_at) && tstzrange(($2::date::timestamp) at time zone $3, (($2::date + 1)::timestamp) at time zone $3)`, [doctor, day, tz])).rows;
      const offers = (await c.query<{ starts_at: Date; status: string }>(
        `select a.starts_at, o.status from slot_offers o join appointments a on a.id = o.cancelled_appointment_id
          where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = $3::date and o.status in ('draft','pending')`, [doctor, tz, day])).rows;
      const events = ev.map((e) => { const s = minOf(new Date(e.starts_at), tz); return { ...e, start: new Date(e.starts_at).toISOString(), end: new Date(e.ends_at).toISOString(), min: s, dur: Math.max(10, (new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime()) / 60000) }; });
      const offBlocks = offs.map((o) => ({ from: minOf(new Date(o.starts_at), tz), to: (new Date(o.ends_at).getTime() - new Date(o.starts_at).getTime()) / 60000 + minOf(new Date(o.starts_at), tz), reason: o.reason }));
      const free: CalCol['free'] = [];
      // بداية اليوم بتوقيت العيادة (استعلام واحد لكل عمود) — [استنتاج] يوم تغيير التوقيت الصيفي ممكن يزيح ساعة
      const mid = +(await c.query<{ e: string }>('select extract(epoch from (($1::date::timestamp) at time zone $2)) e', [day, tz])).rows[0].e * 1000;
      for (const b of sc) for (let t = b.s; t + b.m <= b.e; t += b.m) {
        const taken = events.some((e) => e.min < t + b.m && e.min + e.dur > t);
        const off = offBlocks.some((o) => o.from < t + b.m && o.to > t);
        const at = mid + t * 60000;
        if (!taken && !off && at > Date.now()) free.push({ start: new Date(at).toISOString(), min: t });
      }
      cols.push({ key: doctor + day, doctor_id: doctor, title: d.full_name, sub: (d.specialty ?? '') + (d.room ? ` · غرفة ${d.room}` : ''), day,
        startMin: sc.length ? Math.min(...sc.map((x) => x.s)) : null, endMin: sc.length ? Math.max(...sc.map((x) => x.e)) : null, slot: sc[0]?.m ?? 15,
        free, off: offBlocks, offers: offers.map((o) => ({ min: minOf(new Date(o.starts_at), tz), status: o.status })), events });
    }
    const starts = cols.map((c) => c.startMin).filter((x): x is number => x !== null).concat(cols.flatMap((c) => c.events.map((e) => e.min)));
    const ends = cols.map((c) => c.endMin).filter((x): x is number => x !== null).concat(cols.flatMap((c) => c.events.map((e) => e.min + e.dur)));
    const from = starts.length ? Math.floor(Math.min(...starts) / 60) * 60 : 8 * 60;
    const to = ends.length ? Math.ceil(Math.max(...ends) / 60) * 60 : 16 * 60;
    const slot = Math.min(...cols.map((c) => c.slot), 30) || 15;
    return { cols, from, to, slot, tz, nowMin: minOf(new Date(), tz), today };
  });
}

export async function monthCounts(uid: string, clinicId: string, month: string, doctorIds: string[]) {
  return asUser(uid, async (c) => (await c.query<{ d: string; total: number; cancelled: number }>(
    `select to_char((a.starts_at at time zone cl.timezone)::date, 'YYYY-MM-DD') d, count(*) filter (where a.status <> 'cancelled')::int total, count(*) filter (where a.status = 'cancelled')::int cancelled
       from appointments a join clinics cl on cl.id = a.clinic_id
      where a.clinic_id = $1 and to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM') = $2 and (cardinality($3::uuid[]) = 0 or a.doctor_id = any($3))
      group by 1`, [clinicId, month, doctorIds])).rows);
}
