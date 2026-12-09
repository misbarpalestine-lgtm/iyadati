import 'server-only';
import { asUser } from './db';
import { hashPassword, passwordProblem } from './password.mjs';
import { UserError } from './reception';

export type Account = { user_id: string; username: string; role: string; doctor_id: string | null; doctor_name: string | null; active: boolean; locked: boolean };

function friendly(e: unknown): never {
  const err = e as { code?: string; message?: string; constraint?: string };
  if (err.code === '23505' && err.constraint === 'staff_accounts_username_key') throw new UserError('اسم المستخدم مأخوذ');
  if (err.code === '23505' && err.constraint === 'one_account_per_doctor') throw new UserError('هالدكتور إله حساب من قبل');
  if (err.code === '23505' && err.constraint === 'users_email_key') throw new UserError('اسم المستخدم مأخوذ');
  if (err.code === '23514') throw new UserError('اسم المستخدم: 3–32 حرف إنجليزي صغير أو رقم أو . _ -');
  if (err.message === 'not allowed') throw new UserError('ما عندك صلاحية');
  if (err.message === 'cannot disable self') throw new UserError('ما بتقدر تعطّل حسابك');
  if (err.message === 'doctor not in clinic') throw new UserError('الدكتور مش من عيادتك');
  throw e;
}

export async function listAccounts(uid: string, clinicId: string) {
  return asUser(uid, async (c) => {
    const a = await c.query<Account>('select * from admin_list_accounts($1)', [clinicId]);
    const d = await c.query<{ id: string; full_name: string; specialty: string | null }>(
      `select id, full_name, specialty from doctors d where clinic_id = $1 and active
         and not exists (select 1 from clinic_members m where m.doctor_id = d.id) order by full_name`, [clinicId]);
    return { accounts: a.rows, freeDoctors: d.rows };
  });
}

export async function createAccount(uid: string, clinicId: string, username: string, password: string, role: string, doctorId: string | null) {
  const p = passwordProblem(password); if (p) throw new UserError(p);
  if (!['admin', 'reception', 'doctor', 'lab', 'imaging', 'er'].includes(role)) throw new UserError('دور غلط');
  if (role === 'doctor' && !doctorId) throw new UserError('اختار الدكتور');
  try {
    await asUser(uid, (c) => c.query('select admin_create_account($1,$2,$3,$4,$5,$6)',
      [clinicId, username.trim().toLowerCase(), hashPassword(password), role, role === 'doctor' ? doctorId : null, username]));
  } catch (e) { friendly(e); }
}

export async function resetPassword(uid: string, clinicId: string, userId: string, password: string) {
  const p = passwordProblem(password); if (p) throw new UserError(p);
  try { await asUser(uid, (c) => c.query('select admin_reset_password($1,$2,$3)', [clinicId, userId, hashPassword(password)])); }
  catch (e) { friendly(e); }
}

export async function setActive(uid: string, clinicId: string, userId: string, active: boolean) {
  try { await asUser(uid, (c) => c.query('select admin_set_active($1,$2,$3)', [clinicId, userId, active])); }
  catch (e) { friendly(e); }
}
