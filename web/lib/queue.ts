import { asUser } from './db';
export type QItem = { id: string; patient: string; queue_no: number | null; time: string; arrived: string | null; wait_min: number | null; status: string; called: string | null; room_min: number | null };
export async function queueFor(uid: string, clinicId: string, doctorId: string) {
  return asUser(uid, async (c) => {
    const tz = (await c.query<{ timezone: string }>('select timezone from clinics where id = $1', [clinicId])).rows[0].timezone;
    const doc = (await c.query<{ id: string; full_name: string; specialty: string | null; room: string | null; state: string; state_until: Date | null }>(
      'select id, full_name, specialty, room, state, state_until from doctors where id = $1 and clinic_id = $2', [doctorId, clinicId])).rows[0];
    if (!doc) return null;
    const rows = (await c.query<QItem>(
      `select a.id, p.full_name patient, a.queue_no, to_char(a.starts_at at time zone $2, 'HH24:MI') as time,
              to_char(a.arrived_at at time zone $2, 'HH24:MI') arrived,
              case when a.status = 'arrived' and a.arrived_at is not null then (extract(epoch from now() - a.arrived_at)/60)::int end wait_min,
              a.status, to_char(a.called_at at time zone $2, 'HH24:MI') called,
              case when a.status = 'in_room' and a.called_at is not null then (extract(epoch from now() - a.called_at)/60)::int end room_min
         from appointments a join patients p on p.id = a.patient_id
        where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = (now() at time zone $2)::date and a.status <> 'cancelled'
        order by a.queue_no nulls last, a.starts_at`, [doctorId, tz])).rows;
    const lateRows = (await c.query<{ id: string }>(
      `select id from appointments where doctor_id = $1 and status = 'booked' and starts_at < now() - interval '10 min' and (starts_at at time zone $2)::date = (now() at time zone $2)::date`, [doctorId, tz])).rows.map((r) => r.id);
    return {
      doc, current: rows.find((r) => r.status === 'in_room') ?? null,
      waiting: rows.filter((r) => r.status === 'arrived'),
      late: rows.filter((r) => lateRows.includes(r.id)),
      upcoming: rows.filter((r) => r.status === 'booked' && !lateRows.includes(r.id)),
      done: rows.filter((r) => r.status === 'done'),
    };
  });
}
