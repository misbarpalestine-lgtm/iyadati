import { NextResponse } from 'next/server';
import { asAnon } from '@/lib/db';
// بيانات الشاشة: رقم الدور + الاسم الأول بس. ما في اسم عيلة ولا هاتف.
export async function GET(_r: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{48}$/.test(token)) return NextResponse.json({ error: 'bad' }, { status: 404 });
  const { name, rows } = await asAnon(async (c) => ({ name: (await c.query('select tv_clinic($1) n', [token])).rows[0].n as string | null, rows: (await c.query('select v.*, n.current_first, n.next_firsts from tv_view($1) v left join tv_names($1) n on n.doctor_id = v.doctor_id', [token])).rows }));
  if (!name) return NextResponse.json({ error: 'invalid' }, { status: 404, headers: { 'cache-control': 'no-store' } });
  return NextResponse.json({ clinic: name, doctors: rows.map((r) => ({ id: r.doctor_id, name: r.doctor_name, specialty: r.specialty, room: r.room, state: r.state, now: r.current_no, since: r.current_since, next: r.next_nos, nowName: r.current_first ?? null, nextNames: r.next_firsts ?? [] })) },
    { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
