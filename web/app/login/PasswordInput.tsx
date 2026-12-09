'use client';
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
export default function PasswordInput() {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input id="password" name="password" type={show ? 'text' : 'password'} required autoComplete="current-password" dir="ltr" style={{ paddingInlineEnd: 44 }} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'خبّي كلمة السر' : 'أظهر كلمة السر'} aria-pressed={show}
        style={{ position: 'absolute', insetInlineEnd: 6, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 0, cursor: 'pointer', color: 'var(--c-muted)', padding: 6 }}>
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
