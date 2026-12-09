'use server';
import { requireRole } from '@/lib/auth';
import { asUser } from '@/lib/db';
import * as R from '@/lib/reception';
import { waLink } from '@/lib/phone';
import { refOf } from '@/lib/search';

const FRONT = ['owner', 'admin', 'reception'] as const;
export type BookDoctor = { id: string; name: string; specialty: string | null; department: string | null };

export async function bookingDoctors(): Promise<BookDoctor[]> {
  const m = await requireRole([...FRONT]);
  return asUser(m.uid, async (c) => (await c.query<BookDoctor>(
    `select d.id, d.full_name name, d.specialty, dp.name department from doctors d left join departments dp on dp.id = d.department_id
      where d.clinic_id = $1 and d.active order by dp.name nulls last, d.full_name`, [m.clinicId])).rows);
}

export async function bookingSlots(doctorId: string, day: string): Promise<{ starts_at: string; time: string }[]> {
  const m = await requireRole([...FRONT]);
  if (!/^[0-9a-f-]{36}$/i.test(doctorId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const d = await R.getDay(m.uid, m.clinicId, doctorId, day);
  const now = Date.now();
  return d.slots.filter((s) => s.status === 'free' && new Date(s.starts_at).getTime() > now).map((s) => ({ starts_at: new Date(s.starts_at).toISOString(), time: s.time }));
}

export type BookResult = { ok: true; id: string; ref: string; when: string; doctor: string; patient: string; phone: string; wa: string; day: string; doctorId: string } | { ok: false; error: string };

export async function bookingCreate(input: { doctorId: string; startsAt: string; name: string; phone: string; note: string; waitId?: string }): Promise<BookResult> {
  const m = await requireRole([...FRONT]);
  try {
    const id = await R.book(m.uid, m.clinicId, input.doctorId, input.startsAt, input.name, input.phone);
    if (!id) return { ok: false, error: 'ما انحفظ الحجز' };
    if (input.note.trim()) await asUser(m.uid, (c) => c.query('select appt_set_note($1,$2)', [id, input.note.slice(0, 500)]));
    // نتأكد إنه انحفظ فعلًا قبل ما نقول «تم»
    const r = await asUser(m.uid, async (c) => (await c.query<{ doctor: string; patient: string; phone: string; at: string; day: string; doctor_id: string; clinic: string }>(
      `select d.full_name doctor, p.full_name patient, p.phone, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') as at,
              to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day, d.id doctor_id, cl.name clinic
         from appointments a join doctors d on d.id = a.doctor_id join patients p on p.id = a.patient_id join clinics cl on cl.id = a.clinic_id
        where a.id = $1 and a.status = 'booked'`, [id])).rows[0]);
    if (!r) return { ok: false, error: 'ما قدرنا نتأكد من الحجز بالقاعدة. حدّث الصفحة وتأكد.' };
    // انحجز من قائمة الانتظار → بنشيله منها (القاعدة بتتأكد إنه نفس المريض)
    if (input.waitId && /^[0-9a-f-]{36}$/i.test(input.waitId)) await asUser(m.uid, (c) => c.query('select waitlist_mark_booked($1,$2)', [input.waitId, id]));
    const text = `${r.clinic}: مرحبا ${r.patient}، انحجزلك موعد عند ${r.doctor} يوم ${r.at}. رقم الحجز #${refOf(id)}.`;
    return { ok: true, id, ref: refOf(id), when: r.at, doctor: r.doctor, patient: r.patient, phone: r.phone, wa: waLink(r.phone, text), day: r.day, doctorId: r.doctor_id };
  } catch (e) {
    if (e instanceof R.UserError) return { ok: false, error: e.message };
    throw e;
  }
}

/** رابط عيلة إضافي (ما بيلغي القديم) — بيرجع مرة وحدة للنسخ */
export async function patientLink(appointmentId: string): Promise<string | null> {
  const m = await requireRole([...FRONT]);
  if (!/^[0-9a-f-]{36}$/i.test(appointmentId)) return null;
  return asUser(m.uid, async (c) => {
    const p = (await c.query<{ phone: string }>('select p.phone from appointments a join patients p on p.id = a.patient_id where a.id = $1 and a.clinic_id = $2', [appointmentId, m.clinicId])).rows[0];
    if (!p) return null;
    const t = (await c.query('select issue_patient_link($1,$2,false) t', [m.clinicId, p.phone])).rows[0].t as string;
    return `${process.env.BASE_URL}/p/${t}`;
  });
}
