'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
/** الدور بيتحدّث لما الاستقبال يسجّل وصول — منحدّث الشاشة كل 15 ثانية. */
export default function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const r = useRouter();
  useEffect(() => { const t = setInterval(() => r.refresh(), seconds * 1000); return () => clearInterval(t); }, [r, seconds]);
  return null;
}
