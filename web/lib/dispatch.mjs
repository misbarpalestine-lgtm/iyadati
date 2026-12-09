// موزّع الإشعارات: بياخد من notification_queue وبيبعت Web Push للمشتركين حسب الجمهور.
// بيشتغل من scripts/sweeper.mjs كل 10 ثواني. آمن للتشغيل المتوازي (FOR UPDATE SKIP LOCKED).
import webpush from 'web-push';

let configured = false;
function setup() {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: sub } = process.env;
  if (!pub || !priv || !sub) return false;
  webpush.setVapidDetails(sub, pub, priv);
  configured = true;
  return true;
}

// كل جمهور بمعاملاته بالزبط (pg بيرفض معاملات زيادة عن اللي بالاستعلام)
const AUDIENCE = {
  front: [`select s.* from push_subscriptions s join clinic_members m on m.user_id = s.user_id
           where m.clinic_id = $1 and m.role in ('owner','admin','reception') and s.clinic_id = $1`, (n) => [n.clinic_id]],
  doctor: [`select s.* from push_subscriptions s join clinic_members m on m.user_id = s.user_id
           where m.clinic_id = $1 and m.role = 'doctor' and m.doctor_id = $2 and s.clinic_id = $1`, (n) => [n.clinic_id, n.doctor_id]],
  family: [`select s.* from push_subscriptions s join patient_links l on l.id = s.link_id
           where l.clinic_id = $1 and l.phone = $2 and l.revoked_at is null and l.expires_at > now()`, (n) => [n.clinic_id, n.phone]],
};

/** @param {import('pg').Pool} pool */
export async function dispatchOnce(pool, { batch = 50 } = {}) {
  if (!setup()) return { sent: 0, skipped: 'no VAPID keys' };
  const c = await pool.connect();
  let sent = 0, failed = 0, gone = 0;
  try {
    await c.query('begin');
    const q = await c.query(
      `select * from notification_queue where sent_at is null and attempts < 5 order by id limit $1 for update skip locked`, [batch]);
    for (const n of q.rows) {
      const [q2, args] = AUDIENCE[n.audience];
      const subs = (await c.query(q2, args(n))).rows;
      const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, kind: n.kind, audience: n.audience, offer_id: n.offer_id, tag: `${n.kind}-${n.id}` });
      // ما منعيد الإرسال للإشعار كله (عشان اللي وصلهم ما ياخدوه مرتين)؛
      // الجهاز اللي بيفشل بينعدّ فشله، وبعد 5 مرات متتالية بينمسح.
      for (const s of subs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: 'high' });
          sent++;
          if (s.fail_count) await c.query('update push_subscriptions set fail_count = 0 where id = $1', [s.id]);
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { await c.query('delete from push_subscriptions where id = $1', [s.id]); gone++; }
          else {
            failed++;
            await c.query('delete from push_subscriptions where id = $1 and fail_count >= 4', [s.id]);
            await c.query('update push_subscriptions set fail_count = fail_count + 1 where id = $1', [s.id]);
          }
        }
      }
      await c.query('update notification_queue set sent_at = now(), attempts = attempts + 1 where id = $1', [n.id]);
    }
    await c.query('commit');
    return { sent, failed, gone, processed: q.rowCount };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}
