import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/**
 * تشفير الأسرار اللي بتنحفظ بالقاعدة (مثل مفتاح مزوّد الذكاء الاصطناعي).
 * المفتاح الحقيقي للتشفير جاي من متغير البيئة SETTINGS_SECRET — مش من القاعدة.
 * يعني لو حدا وصل لنسخة من القاعدة، النص المشفّر ما بينفعه.
 */
const SECRET = process.env.SETTINGS_SECRET || '';

export class SecretError extends Error {}

function key(): Buffer {
  if (SECRET.length < 16) throw new SecretError('SETTINGS_SECRET مش مضبوط عالخادم');
  return scryptSync(SECRET, 'iyadati.settings.v1', 32);
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${enc.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}

export function open(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const p = sealed.split('.');
  if (p.length !== 4 || p[0] !== 'v1') return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(p[1], 'base64url'));
    d.setAuthTag(Buffer.from(p[3], 'base64url'));
    return Buffer.concat([d.update(Buffer.from(p[2], 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}

/** آخر ٤ خانات بس — للعرض بالشاشة */
export const hint = (k: string) => (k.length > 4 ? '••••' + k.slice(-4) : '••••');
