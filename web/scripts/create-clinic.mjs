// إنشاء مستوصف حقيقي + حساب المالك (كلمة سر مؤقتة لازم تتغيّر أول دخول).
// الاستعمال:
//   node --env-file=.env.local scripts/create-clinic.mjs "اسم المستوصف" slug owner_username
// بيطبع كلمة السر المؤقتة مرة وحدة. ما بتنخزن غير كـ hash.
import pg from 'pg';
import { randomBytes } from 'crypto';
import { hashPassword } from '../lib/password.mjs';

const [name, slug, username] = process.argv.slice(2);
if (!name || !slug || !username) { console.error('الاستعمال: create-clinic.mjs "اسم المستوصف" slug owner_username'); process.exit(1); }
if (!/^[a-z0-9-]{3,40}$/.test(slug)) { console.error('slug: حروف إنجليزية صغيرة وأرقام و - (3–40)'); process.exit(1); }
if (!/^[a-z0-9._-]{3,32}$/.test(username.toLowerCase())) { console.error('اسم المستخدم: 3–32 حرف إنجليزي صغير أو رقم أو . _ -'); process.exit(1); }

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const temp = randomBytes(9).toString('base64url');
try {
  await db.query('begin');
  const c = (await db.query('insert into clinics (name, slug) values ($1, $2) returning id', [name, slug])).rows[0].id;
  const u = (await db.query(`insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id`, [username.toLowerCase() + '@staff.local'])).rows[0].id;
  await db.query('insert into staff_accounts (user_id, username, password_hash, must_change_password) values ($1, $2, $3, true)', [u, username.toLowerCase(), hashPassword(temp)]);
  await db.query(`insert into clinic_members (clinic_id, user_id, role) values ($1, $2, 'owner')`, [c, u]);
  await db.query(`insert into audit_logs (clinic_id, actor, action, entity, entity_id, data) values ($1, null, 'clinic_created', 'clinics', $1, $2)`, [c, { owner: username.toLowerCase(), via: 'create-clinic script' }]);
  await db.query('commit');
  console.log(`انعمل «${name}» — الصفحة العامة: /c/${slug}`);
  console.log(`المالك: ${username.toLowerCase()}   كلمة السر المؤقتة: ${temp}   (لازم تتغيّر أول دخول)`);
} catch (e) {
  await db.query('rollback');
  console.error('فشل:', e.message); process.exitCode = 1;
} finally { await db.end(); }
