import { me } from '@/lib/auth';
import { saveStaffSub } from '@/lib/push';
export async function POST(req: Request) {
  const m = await me();
  if (!m || m.mustChange) return Response.json({ ok: false }, { status: 401 });
  const ok = await saveStaffSub(m.uid, m.clinicId, await req.json().catch(() => null));
  return Response.json({ ok }, { status: ok ? 200 : 400 });
}
