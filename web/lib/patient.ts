import 'server-only';
import { asAnon } from './db';

export type FamAppt = {
  appointment_id: string; doctor_id: string; patient_name: string; doctor_name: string; specialty: string | null; clinic_name: string; clinic_slug: string;
  starts_at: Date; status: 'booked' | 'arrived' | 'in_room'; queue_no: number | null; ahead: number | null; doctor_busy: boolean; slot_minutes: number | null; is_today: boolean;
};
export type FamOffer = { offer_id: string; status: string; expires_at: Date | null; patient_name: string; doctor_name: string; specialty: string | null; starts_at: Date };

const TOKEN = /^[0-9a-f]{48}$/;
export const validToken = (t: string) => TOKEN.test(t);

export async function family(token: string) {
  if (!validToken(token)) return null;
  return asAnon(async (c) => {
    const label = (await c.query<{ l: string | null }>('select family_label($1) l', [token])).rows[0].l;
    if (!label) return null;
    const appts = (await c.query<FamAppt>('select * from family_view($1)', [token])).rows;
    const earlier = new Set((await c.query<{ appointment_id: string }>('select * from family_waiting($1)', [token])).rows.map((r) => r.appointment_id));
    const moves = new Map((await c.query<{ appointment_id: string; from_name: string; to_name: string }>('select * from family_moves($1)', [token])).rows.map((r) => [r.appointment_id, r]));
    return { label, appts, earlier, moves };
  });
}

export async function offer(token: string, offerId: string) {
  if (!validToken(token) || !/^[0-9a-f-]{36}$/i.test(offerId)) return null;
  return asAnon(async (c) => (await c.query<FamOffer>('select * from family_offer($1, $2::uuid)', [token, offerId])).rows[0] ?? null);
}

export async function cancelOwn(token: string, appointmentId: string) {
  return asAnon(async (c) => (await c.query<{ r: { ok: boolean; error?: string; offer_drafted?: boolean } }>(
    'select patient_cancel($1, $2::uuid) r', [token, appointmentId])).rows[0].r);
}

/** القبول والرفض بيرموا استثناء بالقاعدة — منرجّع رمز خطأ بداله */
export async function respond(token: string, offerId: string, accept: boolean): Promise<string | null> {
  try {
    await asAnon((c) => c.query(accept ? 'select accept_offer($1::uuid, $2)' : 'select decline_offer($1::uuid, $2)', [offerId, token]));
    return null;
  } catch (e) {
    const m = (e as { message?: string }).message || '';
    if (m === 'offer expired') return 'expired';
    if (m.startsWith('offer is')) return m.replace('offer is ', '');
    if (m === 'not allowed') return 'not allowed';
    if (m === 'doctor off') return 'doctor off';
    return 'error';
  }
}

export async function reschedule(token: string, appointmentId: string, newStart: string) {
  return asAnon(async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>(
    'select patient_reschedule($1, $2::uuid, $3::timestamptz) r', [token, appointmentId, newStart])).rows[0].r);
}

export async function wantEarlier(token: string, appointmentId: string, on: boolean) {
  return asAnon(async (c) => (await c.query<{ r: { ok: boolean; error?: string; days?: number } }>(
    'select patient_want_earlier($1, $2::uuid, $3) r', [token, appointmentId, on])).rows[0].r);
}

export async function ackMove(token: string, appointmentId: string) {
  return asAnon(async (c) => (await c.query<{ r: { ok: boolean; error?: string } }>('select patient_ack_move($1, $2::uuid) r', [token, appointmentId])).rows[0].r);
}

export type Visit = { appointment_id: string; patient_name: string; doctor_name: string; specialty: string | null; starts_at: Date; rating: number | null; rating_comment: string | null };

/** آخر الزيارات اللي خلصت (آخر ٣٠ يوم) — لعرضها وتقييمها من رابط المريض */
export async function recentVisits(token: string) {
  if (!validToken(token)) return [];
  return asAnon(async (c) => (await c.query<Visit>('select * from family_recent_visits($1)', [token])).rows);
}

/** تقييم بسيط ١-٥ لزيارة خلصت، مرة وحدة لكل زيارة */
export async function rate(token: string, appointmentId: string, rating: number, comment: string | null) {
  return asAnon(async (c) => {
    try {
      await c.query('select rate_appointment($1, $2::uuid, $3, $4)', [token, appointmentId, rating, comment]);
      return { ok: true };
    } catch (e) {
      const m = (e as { message?: string }).message || 'error';
      return { ok: false, error: m };
    }
  });
}
