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

export type MAppt = { id: string; day: string; time: string; name: string; status: string; note: string | null; rating: number | null };

/** مواعيد الدكتور لشهر كامل (افتراضيًا الشهر الحالي) — للمراجعة، مش للعمل اليومي. */
export async function doctorMonth(uid: string, month?: string) {
  return asUser(uid, async (c) => {
    const d = await c.query(
      `select d.id, d.full_name, d.specialty, cl.timezone, cl.name clinic
         from clinic_members m join doctors d on d.id = m.doctor_id join clinics cl on cl.id = m.clinic_id
        where m.user_id = auth.uid() and m.role = 'doctor' limit 1`);
    if (!d.rowCount) return null;
    const doc = d.rows[0];
    // الشهر المطلوب (YYYY-MM) أو الحالي، محسوب بتوقيت العيادة — نتحقق من الصيغة هون قبل ما يدخل بالاستعلام
    const validMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
    const m = await c.query<{ start: string; label: string }>(
      `select date_trunc('month', coalesce(to_date($2, 'YYYY-MM'), (now() at time zone $1)::date))::date::text as start,
              to_char(coalesce(to_date($2, 'YYYY-MM'), (now() at time zone $1)::date), 'TMMonth YYYY') as label`,
      [doc.timezone, validMonth]);
    const start = m.rows[0].start;
    const ap = await c.query<MAppt>(
      `select a.id, to_char(a.starts_at at time zone $2, 'YYYY-MM-DD') as day, to_char(a.starts_at at time zone $2, 'HH24:MI') as time,
              p.full_name as name, a.status, a.doctor_note as note, a.rating as rating
         from appointments a join patients p on p.id = a.patient_id
        where a.doctor_id = $1 and a.status <> 'cancelled'
          and (a.starts_at at time zone $2) >= $3::date and (a.starts_at at time zone $2) < ($3::date + interval '1 month')
        order by a.starts_at`, [doc.id, doc.timezone, start]);
    return { doctor: doc, month: start, label: m.rows[0].label, appts: ap.rows };
  });
}

export async function callNext(uid: string) {
  return asUser(uid, async (c) => (await c.query('select * from doctor_call_next()')).rows[0] as { called_id: string | null; finished_id: string | null });
}
export async function setState(uid: string, state: 'available' | 'late' | 'break', minutes: number | null) {
  await asUser(uid, (c) => c.query('select doctor_set_state($1, $2)', [state, minutes]));
}

/** ملاحظة بسيطة للدكتور على زيارة خلصت (سجل مريض) */
export async function setNote(uid: string, apptId: string, note: string) {
  await asUser(uid, (c) => c.query('select doctor_set_note($1, $2)', [apptId, note]));
}
