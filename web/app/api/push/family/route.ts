import { saveFamilySub } from '@/lib/push';
export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const ok = b ? await saveFamilySub(String(b.token || ''), b.subscription) : false;
  return Response.json({ ok }, { status: ok ? 200 : 400 });
}
