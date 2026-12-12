import 'server-only';
import { asAnon } from './db';

export type PubSlot = { doctor_id: string; doctor_name: string; specialty: string | null; state: string; slot_start: Date; is_free: boolean; department_id: string | null; department_name: string | null };
export type PubDoctor = { id: string; name: string; specialty: string | null; state: string; dep: { id: string; name: string } | null; slots: { iso: string; time: string; free: boolean }[] };

const ERR: Record<string, string> = {
  'slot taken': 'هالوقت انحجز قبل شوي. اختار وقت ثاني.',
  'already booked with doctor': 'عندك موعد عند هالدكتور من قبل.',
  'phone limit reached': 'هالرقم إله ٣ مواعيد جاية. ما بيصير أكثر من هيك.',
  'too many attempts': 'محاولات كثيرة. جرّب بعد ساعة، أو اتصل بالاستقبال.',
  'invalid name or phone': 'تأكد إنه الاسم رباعي ورقم الواتس صحيح.',
  'not a valid slot': 'هالوقت مش متاح.',
  'doctor off': 'الدكتور مش موجود بهالوقت. اختار وقت ثاني.',
  'slot in past': 'هالوقت فات.',
  'doctor not found': 'الدكتور مش متاح.',
  'clinic not found': 'الصفحة مش موجودة.',
  'bad device': 'صار خطأ. حدّث الصفحة وجرّب مرة ثانية.',
};
export const errorText = (code: string) => ERR[code] ?? 'صار خطأ. جرّب مرة ثانية.';

export async function clinicInfo(slug: string) {
  return asAnon(async (c) => (await c.query<{ name: string; today: string }>(
    "select name, to_char(today, 'YYYY-MM-DD') today from public_clinic($1)", [slug])).rows[0] ?? null);
}

export async function daySchedule(slug: string, day: string, tz = 'Asia/Hebron'): Promise<PubDoctor[]> {
  const rows = await asAnon(async (c) => (await c.query<PubSlot>('select * from public_schedule($1, $2::date)', [slug, day])).rows);
  const fmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const map = new Map<string, PubDoctor>();
  for (const r of rows) {
    if (!map.has(r.doctor_id)) map.set(r.doctor_id, { id: r.doctor_id, name: r.doctor_name, specialty: r.specialty, state: r.state, dep: r.department_id ? { id: r.department_id, name: r.department_name! } : null, slots: [] });
    map.get(r.doctor_id)!.slots.push({ iso: new Date(r.slot_start).toISOString(), time: fmt.format(new Date(r.slot_start)), free: r.is_free });
  }
  return [...map.values()];
}

export async function bookPublic(slug: string, doctor: string, startIso: string, name: string, phone: string, device: string, ip: string | null) {
  return asAnon(async (c) => (await c.query<{ r: { ok: boolean; appointment_id?: string; link_token?: string | null; error?: string } }>(
    'select book_public($1, $2::uuid, $3::timestamptz, $4, $5, $6, $7) r', [slug, doctor, startIso, name, phone, device, ip])).rows[0].r);
}
