import { asAnon } from '@/lib/db';

export const dynamic = 'force-dynamic';

const PIN = /^\d{4}$/;
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Row = { doctor_id: string; doctor_name: string; specialty: string | null; room: string | null; state: string; current_no: number | null; next_nos: number[] };

// راوت هاندلر خام (مش صفحة React) — HTML يدوي + ترويسة Refresh حقيقية، بدون أي جافاسكربت ولا React hydration.
// هاد يلي بيحل مشكلة التلفزيونات القديمة يلي متصفحها ما بيشغّل جافاسكربت الصفحة العادية /tv/[token].
export async function GET(req: Request) {
  const pin = new URL(req.url).searchParams.get('p') ?? '';
  const html = (body: string) =>
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5">` +
    `<title>شاشة الانتظار — عيادتي</title></head><body style="font-family:sans-serif;background:#0A1930;color:#fff;margin:0;padding:24px 16px">${body}</body></html>`;

  if (!PIN.test(pin)) {
    return new Response(html(`<h1>الرمز مش صحيح</h1><p><a href="/tv/pin" style="color:#9FC3E6">رجوع</a></p>`),
      { status: 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }

  const data = await asAnon(async (c) => {
    const name = (await c.query('select tv_clinic_by_pin($1) n', [pin])).rows[0].n as string | null;
    if (!name) return null;
    const rows = (await c.query<Row>('select * from tv_view_by_pin($1)', [pin])).rows;
    return { name, rows };
  });

  if (!data) {
    return new Response(html(`<h1>الرمز مش صحيح</h1><p><a href="/tv/pin" style="color:#9FC3E6">رجوع</a></p>`),
      { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }

  const cards = data.rows.map((d) => `
    <div style="background:rgba(255,255,255,.06);border-radius:16px;padding:16px">
      <div style="font-size:20px;font-weight:700">${esc(d.doctor_name)}${d.specialty ? ` — ${esc(d.specialty)}` : ''}${d.room ? ` (غرفة ${esc(d.room)})` : ''}</div>
      <div style="color:#9FC3E6;margin-top:6px">${d.current_no !== null ? 'الدور الحالي' : d.state === 'late' ? 'الطبيب متأخر' : d.state === 'break' ? 'استراحة' : 'بانتظار الاستدعاء'}</div>
      <div style="font-size:44px;font-weight:800">${d.current_no !== null ? ar(d.current_no) : '—'}</div>
      ${d.next_nos?.length ? `<div style="margin-top:8px"><div style="color:#9FC3E6;font-size:14px">الأدوار التالية</div><div style="font-size:18px">${d.next_nos.map(ar).join('  ·  ')}</div></div>` : ''}
    </div>`).join('');

  const body = `
    <h1 style="font-size:28px;margin:0 0 4px">${esc(data.name)}</h1>
    <div style="color:#9FC3E6;margin-bottom:20px">شاشة الدور</div>
    ${data.rows.length === 0 ? `<div style="font-size:22px;text-align:center;margin-top:40px">ما في دور هلّق</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(260px, 1fr));gap:16px">${cards}</div>`;

  return new Response(html(body), {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', refresh: '5' },
  });
}
