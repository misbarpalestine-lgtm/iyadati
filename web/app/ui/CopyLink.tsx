'use client';
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { patientLink } from './bookActions';
export default function CopyLink({ id }: { id: string }) {
  const [st, setSt] = useState<'' | 'busy' | 'ok' | 'err'>('');
  const [link, setLink] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn ghost sm" disabled={st === 'busy'} onClick={async () => {
        setSt('busy');
        try { const l = link ?? await patientLink(id); if (!l) throw 0; setLink(l); try { await navigator.clipboard.writeText(l); } catch {} setSt('ok'); } catch { setSt('err'); }
      }}><Copy size={15} />{st === 'ok' ? 'انسخ ✓' : 'نسخ رابط المريض'}</button>
      {link && <input readOnly value={link} dir="ltr" aria-label="رابط المريض" style={{ flexBasis: '100%' }} onFocus={(e) => e.target.select()} />}
      {st === 'err' && <span className="muted">ما زبط</span>}
    </>
  );
}
