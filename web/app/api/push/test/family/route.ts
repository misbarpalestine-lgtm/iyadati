import { testNotifyFamily } from '@/lib/push';

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const token = String(b?.token || '');
  if (!token) return Response.json({ ok: false }, { status: 400 });
  try {
    const r = await testNotifyFamily(token);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 400 });
  }
}
