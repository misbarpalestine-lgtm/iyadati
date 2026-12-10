import 'server-only';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';

/**
 * تخزين ملفات التقارير وصور الأطباء.
 * - محليًا: على القرص تحت storage/reports (السلوك القديم، ما تغيّر إشي).
 * - على Vercel: القرص مش دائم، فبنستعمل Supabase Storage (bucket خاص، مش عام).
 * بينختار لحاله حسب متغيرات البيئة. المفتاح السري بيضل عالخادم بس.
 */
// مسار ثابت تحت مجلد المشروع. لازم يكون ثابت: لو كان جاي من متغير بيئة،
// Next بيحسب إنه ممكن يقرأ أي مكان، فبيحشر كل ملفات المشروع بنسخة النشر.
export const DIR = path.join(process.cwd(), 'storage', 'reports');

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'reports';
export const remote = Boolean(URL_ && KEY);

/** بيمنع الخروج من المجلد (../) بأي مسار جاي من القاعدة */
function safe(rel: string): string {
  const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!/^[0-9a-zA-Z/_.-]+$/.test(clean) || clean.includes('..')) throw new Error('bad path');
  return clean;
}

function api(rel: string) {
  return `${URL_}/storage/v1/object/${BUCKET}/${safe(rel)}`;
}
const auth = () => ({ Authorization: `Bearer ${KEY}`, apikey: KEY });

export async function putFile(rel: string, buf: Buffer, mime: string): Promise<void> {
  if (remote) {
    const r = await fetch(api(rel), {
      method: 'POST',
      headers: { ...auth(), 'content-type': mime, 'x-upsert': 'false', 'cache-control': 'no-store' },
      body: new Uint8Array(buf),
    });
    if (!r.ok) throw new Error(`storage upload ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  const full = path.resolve(DIR, safe(rel));
  if (!full.startsWith(DIR + path.sep)) throw new Error('bad path');
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, new Uint8Array(buf), { flag: 'wx' });
}

export async function getFile(rel: string): Promise<Buffer> {
  if (remote) {
    const r = await fetch(api(rel), { headers: auth(), cache: 'no-store' });
    if (!r.ok) throw new Error(`storage download ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  const full = path.resolve(DIR, safe(rel));
  if (!full.startsWith(DIR + path.sep)) throw new Error('bad path');
  return readFile(full);
}

export async function delFile(rel: string): Promise<void> {
  try {
    if (remote) { await fetch(api(rel), { method: 'DELETE', headers: auth() }); return; }
    const full = path.resolve(DIR, safe(rel));
    if (full.startsWith(DIR + path.sep)) await unlink(full);
  } catch { /* الحذف محاولة تنظيف بس */ }
}

/** للترجمة: بتحتاج ملف على القرص. بنزّله مؤقتًا بـ /tmp لما يكون بعيد. */
export async function localCopy(rel: string): Promise<{ file: string; cleanup: () => Promise<void> }> {
  if (!remote) {
    const full = path.resolve(DIR, safe(rel));
    if (!full.startsWith(DIR + path.sep)) throw new Error('bad path');
    return { file: full, cleanup: async () => {} };
  }
  const buf = await getFile(rel);
  const tmp = path.join('/tmp', `rep-${Date.now()}-${path.basename(safe(rel))}`);
  await writeFile(tmp, new Uint8Array(buf));
  return { file: tmp, cleanup: async () => { await unlink(tmp).catch(() => {}); } };
}
