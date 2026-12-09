// الكنّاس + موزّع الإشعارات.
//   - كل دقيقة: sweep_offers() (ينهي العروض المنتهية ويجهّز للتالي)
//   - كل 10 ثواني: يبعت الإشعارات اللي بالطابور
// بالنشر: pg_cron للكنّاس، وهالسكربت (أو مهمة مجدولة) للإشعارات.
import pg from 'pg';
import { dispatchOnce } from '../lib/dispatch.mjs';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL || 'postgres://postgres@localhost/iyadati_dev?host=/tmp' });
const sweep = async () => {
  try { const r = await pool.query('select sweep_offers() n'); if (r.rows[0].n) console.log(new Date().toISOString(), 'expired', r.rows[0].n); }
  catch (e) { console.error('sweep failed', e.message); }
};
const push = async () => {
  try { const r = await dispatchOnce(pool); if (r.sent || r.failed || r.gone) console.log(new Date().toISOString(), 'push', r); }
  catch (e) { console.error('push failed', e.message); }
};
await sweep(); await push();
setInterval(sweep, 60_000);
setInterval(push, 10_000);
