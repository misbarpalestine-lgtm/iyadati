import 'server-only';
import { asUser } from './db';

/** تقارير إدارية مفصّلة (مواعيد/مرضى/أطباء) بفلاتر — عرض وطباعة فقط، ما بتغيّر إشي */

export type ApptRow = {
  id: string; patient_name: string; phone: string; doctor_name: string; day: string; time: string; status: string; source: string; rating: number | null;
};
export type Filters = { from: string; to: string; doctorId: string; status: string; q: string };

export async function listAppointmentsReport(uid: string, clinicId: string, f: Filters) {
  return asUser(uid, async (c) => (await c.query<ApptRow>(
    `select a.id, p.full_name patient_name, p.phone, d.full_name doctor_name,
            to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day,
            to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time,
            a.status, a.source, a.rating
       from appointments a
       join patients p on p.id = a.patient_id
       join doctors d on d.id = a.doctor_id
       join clinics cl on cl.id = a.clinic_id
      where a.clinic_id = $1
        and (a.starts_at at time zone cl.timezone)::date >= $2::date
        and (a.starts_at at time zone cl.timezone)::date <= $3::date
        and ($4::uuid is null or a.doctor_id = $4::uuid)
        and ($5 = '' or a.status = $5)
        and ($6 = '' or p.full_name ilike '%'||$6||'%' or p.phone ilike '%'||$6||'%')
      order by a.starts_at`,
    [clinicId, f.from, f.to, f.doctorId || null, f.status, f.q.trim()])).rows);
}

export type PatientRow = { id: string; full_name: string; phone: string; created_at: Date; visits: number; last_visit: Date | null };

export async function listPatientsReport(uid: string, clinicId: string, from: string, to: string, q: string) {
  return asUser(uid, async (c) => (await c.query<PatientRow>(
    `select p.id, p.full_name, p.phone, p.created_at,
            (select count(*)::int from appointments a where a.patient_id = p.id and a.status = 'done') visits,
            (select max(a.starts_at) from appointments a where a.patient_id = p.id and a.status = 'done') last_visit
       from patients p
      where p.clinic_id = $1
        and p.created_at::date >= $2::date and p.created_at::date <= $3::date
        and ($4 = '' or p.full_name ilike '%'||$4||'%' or p.phone ilike '%'||$4||'%')
      order by p.full_name`,
    [clinicId, from, to, q.trim()])).rows);
}

export type DoctorRow = { id: string; full_name: string; specialty: string | null; total: number; done: number; cancelled: number; no_show: number; avg_rating: string | null };

export async function listDoctorsReport(uid: string, clinicId: string, from: string, to: string) {
  return asUser(uid, async (c) => (await c.query<DoctorRow>(
    `select d.id, d.full_name, d.specialty,
            count(a.id)::int total,
            count(*) filter (where a.status = 'done')::int done,
            count(*) filter (where a.status = 'cancelled')::int cancelled,
            count(*) filter (where a.status = 'no_show')::int no_show,
            round(avg(a.rating) filter (where a.rating is not null), 2) avg_rating
       from doctors d
       left join appointments a on a.doctor_id = d.id and a.clinic_id = d.clinic_id
            and (a.starts_at at time zone (select timezone from clinics where id = $1))::date >= $2::date
            and (a.starts_at at time zone (select timezone from clinics where id = $1))::date <= $3::date
      where d.clinic_id = $1
      group by d.id, d.full_name, d.specialty
      order by d.full_name`,
    [clinicId, from, to])).rows);
}

export async function doctorOptions(uid: string, clinicId: string) {
  return asUser(uid, async (c) => (await c.query<{ id: string; full_name: string }>(
    'select id, full_name from doctors where clinic_id = $1 order by full_name', [clinicId])).rows);
}
