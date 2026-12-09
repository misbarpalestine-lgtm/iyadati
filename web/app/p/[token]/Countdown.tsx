'use client';
import { useEffect, useState } from 'react';
export default function Countdown({ until }: { until: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, Math.floor((new Date(until).getTime() - Date.now()) / 1000));
  return <span dir="ltr" aria-live="polite">{sec > 0 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '0:00'}</span>;
}
