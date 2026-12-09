// تشفير كلمات السر بـ scrypt (مدمج بـ Node). الصيغة: scrypt$N$r$p$salt$hash
import { scryptSync, randomBytes, timingSafeEqual } from 'crypto';
const N = 16384, R = 8, P = 1, LEN = 64;

/** @param {string} pw */
export function hashPassword(pw) {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, LEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

/** @param {string} pw @param {string} stored */
export function verifyPassword(pw, stored) {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64');
  const got = scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: +n, r: +r, p: +p });
  return got.length === want.length && timingSafeEqual(got, want);
}

/** قواعد كلمة السر: 8 خانات على الأقل */
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'كلمة السر لازم تكون 8 خانات على الأقل';
  if (pw.length > 128) return 'كلمة السر طويلة كثير';
  return null;
}
