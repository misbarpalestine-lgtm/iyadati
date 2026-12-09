'use client';
import { useEffect, useState } from 'react';
// تصفية قائمة الأطباء بالاسم أو التخصص (بالمتصفح، بدون طلب جديد)
export default function DocFilter({ specs }: { specs: string[] }) {
  const [q, setQ] = useState(''); const [sp, setSp] = useState('');
  useEffect(() => {
    const n = (t: string) => t.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
    document.querySelectorAll<HTMLAnchorElement>('nav[aria-label="الدكاترة"] a').forEach((a) => {
      const ok = (!q || n(a.dataset.name ?? '').includes(n(q))) && (!sp || a.dataset.spec === sp);
      a.style.display = ok ? '' : 'none';
    });
  }, [q, sp]);
  return (
    <div style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على طبيب" aria-label="دوّر على طبيب" />
      <select value={sp} onChange={(e) => setSp(e.target.value)} aria-label="التخصص"><option value="">كل التخصصات</option>{specs.map((s) => <option key={s}>{s}</option>)}</select>
    </div>
  );
}
