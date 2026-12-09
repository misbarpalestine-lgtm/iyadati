'use server';
import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import * as Rp from '@/lib/reports';
import { UserError } from '@/lib/reception';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');
const KINDS = ['lab', 'imaging', 'er'] as const;
function kindOf(fd: FormData): Rp.Kind { const k = s(fd, 'kind'); if (!(KINDS as readonly string[]).includes(k)) redirect('/'); return k as Rp.Kind; }
async function who(kind: Rp.Kind) { return requireRole([kind, 'owner', 'admin']); }
const back = (url: string, key: 'msg' | 'err', text: string) => redirect(`${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(text)}`);

async function guard(url: string, f: () => Promise<string | void>) {
  let msg: string | void;
  try { msg = await f(); } catch (e) { if (e instanceof UserError) back(url, 'err', e.message); throw e; }
  if (msg) back(url, 'msg', msg);
}

export async function createAction(fd: FormData) {
  const kind = kindOf(fd); const m = await who(kind);
  let id = '';
  await guard(`/dept/${kind}`, async () => { id = await Rp.create(m.uid, m.clinicId, kind, s(fd, 'name'), s(fd, 'phone'), s(fd, 'title'), fd.get('file') as File); });
  redirect(`/dept/${kind}/${id}?msg=${encodeURIComponent('انرفع التقرير. اكبس «ترجم» وراجع الترجمة.')}`);
}
export async function translateAction(fd: FormData) {
  const kind = kindOf(fd); const m = await who(kind); const id = s(fd, 'id');
  await guard(`/dept/${kind}/${id}`, async () => { await Rp.translate(m.uid, id); return 'انترجم. راجع كل سطر وعدّل إذا لزم، وبعدين احفظ واعتمد.'; });
}
export async function saveAction(fd: FormData) {
  const kind = kindOf(fd); const m = await who(kind); const id = s(fd, 'id');
  const n = Number(s(fd, 'n')) || 0;
  const items = Array.from({ length: n }, (_, i) => ({
    name_ar: s(fd, `name_ar_${i}`), name_orig: s(fd, `name_orig_${i}`), value: s(fd, `value_${i}`), unit: s(fd, `unit_${i}`),
    range: s(fd, `range_${i}`), meaning: s(fd, `meaning_${i}`),
  })).filter((_, i) => s(fd, `del_${i}`) !== '1');
  if (s(fd, 'name_ar_new') || s(fd, 'name_orig_new')) items.push({ name_ar: s(fd, 'name_ar_new'), name_orig: s(fd, 'name_orig_new'), value: s(fd, 'value_new'), unit: s(fd, 'unit_new'), range: s(fd, 'range_new'), meaning: s(fd, 'meaning_new') });
  await guard(`/dept/${kind}/${id}`, async () => { await Rp.saveEdits(m.uid, id, { intro: s(fd, 'intro'), notes: s(fd, 'notes'), items }); return 'انحفظ'; });
}
export async function approveAction(fd: FormData) {
  const kind = kindOf(fd); const m = await who(kind); const id = s(fd, 'id');
  let wa: string | undefined;
  await guard(`/dept/${kind}/${id}`, async () => { wa = await Rp.approve(m.uid, id); });
  redirect(`/dept/${kind}/${id}?msg=${encodeURIComponent('انعتمد. ابعت الرابط للمريض.')}&wa=${encodeURIComponent(wa!)}`);
}
export async function revokeAction(fd: FormData) {
  const kind = kindOf(fd); const m = await who(kind); const id = s(fd, 'id');
  await guard(`/dept/${kind}/${id}`, async () => { await Rp.revoke(m.uid, id); return 'انلغى الرابط. المريض ما بيقدر يفتحه.'; });
}
export async function referAction(fd: FormData) {
  const m = await who('er');
  const day = s(fd, 'day');
  await guard(`/dept/er/refer?day=${day}`, async () => {
    const [doc, start] = s(fd, 'slot').split('|');
    if (!doc || !start) throw new UserError('اختار الدكتور والوقت');
    await Rp.refer(m.uid, m.clinicId, doc, start, s(fd, 'name'), s(fd, 'phone'), s(fd, 'note'));
    return 'انحوّل المريض وانحجزله الموعد. الاستقبال بيشوفه بقائمة الدكتور.';
  });
}
