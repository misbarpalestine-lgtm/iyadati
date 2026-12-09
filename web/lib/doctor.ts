import 'server-only';
import { asUser } from './db';

export type DAppt = { id: string; time: string; name: string; status: string; queue_no: number | null; called_at: string | null };

export async function doctorDay(uid: string) {
  return asUser(uid, async (c) => {
    const d = await c.query(
      `select d.id, d.full_name, d.specialty, d.state, d.state_until, cl.timezone, cl.name clinic
         from clinic_members m join doctors d on d.id = m.doctor_id join clinics cl on cl.id = m.clinic_id
        where m.user_id = auth.uid() and m.role = 'doctor' limit 1`);
    if (!d.rowCount) return null;
    const doc = d.rows[0];
    const ap = await c.query<DAppt>(
      `select a.id, to_char(a.starts_at at time zone $2, 'HH24:MI') as time, p.full_name as name, a.status, a.queue_no,
              to_char(a.called_at at time zone $2, 'HH24:MI') as called_at
         from appointments a join patients p on p.id = a.patient_id
        where a.doctor_id = $1 and (a.starts_at at time zone $2)::date = (now() at time zone $2)::date and a.status <> 'cancelled'
        order by a.starts_at`, [doc.id, doc.timezone]);
    return { doctor: doc, appts: ap.rows };
  });
}

export async function callNext(uid: string) {
  return asUser(uid, async (c) => (await c.query('select * from doctor_call_next()')).rows[0] as { called_id: string | null; finished_id: string | null });
}
export async function setState(uid: string, state: 'available' | 'late' | 'break', minutes: number | null) {
  await asUser(uid, (c) => c.query('select doctor_set_state($1, $2)', [state, minutes]));
}
