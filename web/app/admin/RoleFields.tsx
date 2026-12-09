'use client';
import { useState } from 'react';
export default function RoleFields({ doctors }: { doctors: { id: string; label: string }[] }) {
  const [role, setRole] = useState('doctor');
  return (
    <>
      <div><label htmlFor="nr">الدور</label>
        <select id="nr" name="role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="doctor">دكتور</option><option value="reception">استقبال</option><option value="admin">مدير</option><option value="lab">مختبر</option><option value="imaging">تصوير</option><option value="er">طوارئ</option>
        </select></div>
      {role === 'doctor' && (
        <div><label htmlFor="nd">الدكتور</label>
          <select id="nd" name="doctor" required>
            {doctors.length === 0 && <option value="">كل الدكاترة إلهم حسابات</option>}
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select></div>
      )}
    </>
  );
}
