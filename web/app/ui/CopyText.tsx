'use client';
import { useState } from 'react';
import { Copy } from 'lucide-react';
export default function CopyText({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn ghost sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 2000); } catch {} }} aria-label={label}><Copy size={14} />{ok ? 'انسخ ✓' : label}</button>;
}
