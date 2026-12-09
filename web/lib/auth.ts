import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createHmac, timingSafeEqual } from 'crypto';
import { pool } from './db';
import { verifyPassword, hashPassword, passwordProblem } from './password.mjs';

const COOKIE = 'iy_session';
const MAX_FAILS = 5, LOCK_MIN = 15;
const sign = (v: string) => createHmac('sha256', process.env.SESSION_SECRET!).update(v).digest('hex');
const DUMMY = hashPassword('dummy-password-for-timing');

export type Role = 'owner' | 'admin' | 'reception' | 'doctor' | 'lab' | 'imaging' | 'er';
export type Me = { uid: string; username: string; role: Role; clinicId: string; doctorId: string | null; mustChange: boolean };

/** دخول باسم وكلمة سر. قفل 15 دقيقة بعد 5 محاولات غلط. */
export async function login(username: string, password: string): Promise<{ ok: true; role: Role; mustChange: boolean } | { ok: false; error: string }> {
  const u = (username || '').trim().toLowerCase();
  const r = await pool.query(
    `select s.user_id, s.password_hash, s.active, s.must_change_password, s.locked_until > now() as locked, s.session_version, m.role
       from staff_accounts s join clinic_members m on m.user_id = s.user_id where s.username = $1 limit 1`, [u]);
  const row = r.rows[0];
  if (!row) { verifyPassword(password || '', DUMMY); return { ok: false, error: 'الاسم أو كلمة السر غلط' }; }
  if (row.locked) return { ok: false, error: `الحساب مقفول مؤقتًا بعد محاولات كثيرة. جرّب بعد ${LOCK_MIN} دقيقة` };
  if (!verifyPassword(password || '', row.password_hash) || !row.active) {
    if (row.active) await pool.query(
      `update staff_accounts s set failed_count = x.n,
              locked_until = case when x.n >= $2 then now() + make_interval(mins => $3) end
         from (select user_id, case when locked_until is not null then 1 else failed_count + 1 end n
                 from staff_accounts where user_id = $1) x
        where s.user_id = x.user_id`, [row.user_id, MAX_FAILS, LOCK_MIN]);
    return { ok: false, error: row.active ? 'الاسم أو كلمة السر غلط' : 'الحساب معطّل. راجع مدير المستوصف' };
  }
  await pool.query('update staff_accounts set failed_count = 0, locked_until = null where user_id = $1', [row.user_id]);
  await setCookie(row.user_id, row.session_version);
  return { ok: true, role: row.role, mustChange: row.must_change_password };
}

async function setCookie(uid: string, ver: number) {
  const v = `${uid}.${ver}`;
  (await cookies()).set(COOKIE, `${v}.${sign(v)}`, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 12, secure: process.env.COOKIE_SECURE === '1',
  });
}

/** الموظف بيغيّر كلمة سره. بيتحقق من القديمة، وبيبطّل كل الجلسات الثانية، وبيعطي جلسة جديدة. */
export async function changeOwnPassword(uid: string, current: string, next: string, confirm: string): Promise<string | null> {
  const prob = passwordProblem(next); if (prob) return prob;
  if (next !== confirm) return 'التأكيد مش مطابق لكلمة السر الجديدة';
  if (next === current) return 'كلمة السر الجديدة لازم تختلف عن الحالية';
  const r = await pool.query('select password_hash from staff_accounts where user_id = $1 and active', [uid]);
  if (!r.rowCount || !verifyPassword(current, r.rows[0].password_hash)) return 'كلمة السر الحالية غلط';
  const u = await pool.query(
    `update staff_accounts set password_hash = $2, must_change_password = false, session_version = session_version + 1,
            failed_count = 0, locked_until = null where user_id = $1 returning session_version`, [uid, hashPassword(next)]);
  await pool.query(`insert into audit_logs (clinic_id, actor, action, entity, entity_id)
                    select clinic_id, $1, 'password_changed_by_self', 'staff_accounts', $1 from clinic_members where user_id = $1`, [uid]);
  await setCookie(uid, u.rows[0].session_version);
  return null;
}

export async function logout() { (await cookies()).delete(COOKIE); }

/** الجلسة صالحة بس إذا التوقيع صح، والحساب فعّال، ونسخة الجلسة ما تغيّرت (تغيير كلمة السر بيبطّلها). */
export async function me(): Promise<Me | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [uid, ver, sig] = raw.split('.');
  if (!uid || !ver || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(sign(`${uid}.${ver}`));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const r = await pool.query(
    `select s.username, s.must_change_password, m.role, m.clinic_id, m.doctor_id from staff_accounts s join clinic_members m on m.user_id = s.user_id
      where s.user_id = $1 and s.active and s.session_version = $2 limit 1`, [uid, +ver]);
  if (!r.rowCount) return null;
  const x = r.rows[0];
  return { uid, username: x.username, role: x.role, clinicId: x.clinic_id, doctorId: x.doctor_id, mustChange: x.must_change_password };
}

export async function requireRole(roles: Role[]): Promise<Me> {
  const m = await me();
  if (!m) redirect('/login');
  if (m.mustChange) redirect('/change-password');
  if (!roles.includes(m.role)) redirect(homeFor(m.role));
  return m;
}

export function homeFor(role: Role) { return role === 'doctor' ? '/doctor' : role === 'lab' || role === 'imaging' || role === 'er' ? `/dept/${role}` : '/reception'; }
