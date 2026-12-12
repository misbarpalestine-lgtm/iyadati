import 'server-only';
import { pool, asAnon, asUser } from './db';
import { dispatchOnce } from './dispatch.mjs';

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
export const vapidPublic = () => process.env.VAPID_PUBLIC_KEY || '';

function valid(s: Sub) {
  return s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000
    && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string';
}

/** اشتراك موظف — بعد التحقق من الجلسة بالـ route */
export async function saveStaffSub(uid: string, clinicId: string, s: Sub) {
  if (!valid(s)) return false;
  await pool.query(
    `insert into push_subscriptions (endpoint, p256dh, auth, clinic_id, user_id) values ($1,$2,$3,$4,$5)
     on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, clinic_id = excluded.clinic_id,
       user_id = excluded.user_id, link_id = null, created_at = now()`,
    [s.endpoint, s.keys.p256dh, s.keys.auth, clinicId, uid]);
  return true;
}

export async function hasStaffSub(uid: string) {
  return (await pool.query('select 1 from push_subscriptions where user_id = $1 limit 1', [uid])).rowCount! > 0;
}

/** اشتراك عيلة بالتوكن — الدالة بالقاعدة بتتحقق منه، والتوكن ما بينحفظ */
export async function saveFamilySub(token: string, s: Sub) {
  if (!valid(s) || !/^[0-9a-f]{48}$/.test(token)) return false;
  return asAnon(async (c) => (await c.query<{ ok: boolean }>('select family_subscribe($1,$2,$3,$4) ok', [token, s.endpoint, s.keys.p256dh, s.keys.auth])).rows[0].ok);
}

/** زر فحص الإشعارات: بيحط صف تجربة بالطابور وبيبعته فورًا (من غير ما يستنى الكرون). */
export async function testNotifyFront(uid: string, clinicId: string) {
  await asUser(uid, (c) => c.query('select test_notify_front($1)', [clinicId]));
  return dispatchNow();
}
export async function testNotifyDoctor(uid: string, clinicId: string, doctorId: string) {
  await asUser(uid, (c) => c.query('select test_notify_doctor($1,$2)', [clinicId, doctorId]));
  return dispatchNow();
}
export async function testNotifyFamily(token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return { sent: 0, error: 'bad token' };
  await asAnon((c) => c.query('select test_notify_family($1)', [token]));
  return dispatchNow();
}
async function dispatchNow() {
  return dispatchOnce(pool);
}
