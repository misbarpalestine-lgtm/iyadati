import { asUser } from './db';
import { refOf } from './search';
export type ApptDetail = { id: string; ref: string; patient: string; patient_id: string; phone: string; doctor: string; doctor_id: string; specialty: string | null; at: string; day: string; time: string;
  minutes: number; status: string; queue_no: number | null; note: string | null; referral_note: string | null; created_at: string; source: string;
  log: { at: string; action: string }[]; history: { id: string; at: string; doctor: string; status: string }[] };
const ACT: Record<string, string> = { appointment_rescheduled_staff: 'انتقل الموعد', appointment_moved: 'انتقل لطبيب مناوب', appointment_note: 'ملاحظة', patient_cancelled: 'المريض ألغى',
  queue_reordered: 'تعديل ترتيب الدور', er_referral: 'تحويل طوارئ', patient_rescheduled: 'المريض أجّل', patient_notified: 'انبلّغ المريض', patient_accepted_move: 'المريض وافق على النقل' };
export async function apptDetail(uid: string, id: string): Promise<ApptDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return asUser(uid, async (c) => {
    const a = (await c.query(
      `select a.id, p.full_name patient, p.id patient_id, p.phone, d.full_name doctor, d.id doctor_id, d.specialty, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') as at,
              to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day, to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time,
              (extract(epoch from (a.ends_at - a.starts_at))/60)::int minutes, a.status, a.queue_no, a.admin_note note, a.referral_note, a.source,
              to_char(a.created_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') created_at
         from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id where a.id = $1`, [id])).rows[0];
    if (!a) return null;
    const log = (await c.query<{ at: string; action: string }>(
      `select to_char(l.at at time zone 'Asia/Hebron', 'MM-DD HH24:MI') as at, l.action from audit_logs l where l.entity_id = $1 order by l.at desc limit 20`, [id])).rows
      .map((l) => ({ at: l.at, action: ACT[l.action] ?? l.action }));
    const history = (await c.query<{ id: string; at: string; doctor: string; status: string }>(
      `select a.id, to_char(a.starts_at at time zone 'Asia/Hebron', 'YYYY-MM-DD HH24:MI') as at, d.full_name doctor, a.status from appointments a join doctors d on d.id = a.doctor_id
        where a.patient_id = $1 and a.id <> $2 order by a.starts_at desc limit 10`, [a.patient_id, id])).rows;
    return { ...a, ref: refOf(a.id), log, history };
  });
}
