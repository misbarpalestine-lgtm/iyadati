import { me } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

// تصدير CSV (نسخة احتياطية بسيطة) — مالك/مدير بس، وبيانات عيادتهم بس (RLS أصلاً بيحميها كمان).
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const m = await me();
  if (!m || m.mustChange || !['owner', 'admin'].includes(m.role)) return Response.json({ ok: false }, { status: 401 });
  const { kind } = await params;

  if (kind === 'patients') {
    const rows = await asUser(m.uid, async (c) => (await c.query<{ name: string; phone: string; created: string }>(
      `select full_name as name, phone, to_char(created_at, 'YYYY-MM-DD HH24:MI') as created
         from patients where clinic_id = $1 order by created_at`, [m.clinicId])).rows);
    const csv = toCsv(['الاسم', 'رقم الواتس', 'تاريخ الإضافة'], rows.map((r) => [r.name, r.phone, r.created]));
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="patients.csv"` } });
  }

  if (kind === 'appointments') {
    const rows = await asUser(m.uid, async (c) => (await c.query<{ patient: string; doctor: string; at: string; status: string; source: string; rating: number | null }>(
      `select p.full_name as patient, d.full_name as doctor, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') as at,
              a.status, a.source, a.rating
         from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id
        where a.clinic_id = $1 order by a.starts_at`, [m.clinicId])).rows);
    const csv = toCsv(['المريض', 'الطبيب', 'الموعد', 'الحالة', 'المصدر', 'التقييم'], rows.map((r) => [r.patient, r.doctor, r.at, r.status, r.source, r.rating]));
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="appointments.csv"` } });
  }

  return Response.json({ ok: false, error: 'unknown export' }, { status: 400 });
}
