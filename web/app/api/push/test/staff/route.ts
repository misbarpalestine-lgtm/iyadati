import { me } from '@/lib/auth';
import { testNotifyFront, testNotifyDoctor } from '@/lib/push';

export async function POST() {
  const m = await me();
  if (!m || m.mustChange) return Response.json({ ok: false }, { status: 401 });
  try {
    const r = m.role === 'doctor' && m.doctorId
      ? await testNotifyDoctor(m.uid, m.clinicId, m.doctorId)
      : await testNotifyFront(m.uid, m.clinicId);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 400 });
  }
}
