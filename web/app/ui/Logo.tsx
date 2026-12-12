// شعار عيادتي: قلب + نبض. variant=dark للخلفيات الغامقة، light للفاتحة.
export function LogoMark({ size = 40, variant = 'dark' }: { size?: number; variant?: 'dark' | 'light' }) {
  const heart = variant === 'dark' ? '#56CCF2' : '#2F80ED';
  const pulse = variant === 'dark' ? '#FFFFFF' : '#102A43';
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 41s-15-9.2-15-20.2C9 14.6 13.2 11 18 11c2.7 0 4.8 1.3 6 3.2C25.2 12.3 27.3 11 30 11c4.8 0 9 3.6 9 9.8C39 31.8 24 41 24 41z" fill="none" stroke={heart} strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M8 25h9l2.5-5 4 10 3-7 2 2H40" fill="none" stroke={pulse} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export default function Logo({ variant = 'dark', size = 40, tagline = true, clinicName }: { variant?: 'dark' | 'light'; size?: number; tagline?: boolean; clinicName?: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <LogoMark size={size} variant={variant} />
      <span className="txt">
        <span style={{ display: 'block', fontSize: size * 0.55, fontWeight: 800, lineHeight: 1.1, color: variant === 'dark' ? '#fff' : 'var(--c-text)' }}>عيادتي</span>
        {clinicName
          ? <span style={{ display: 'block', fontSize: Math.max(11, size * 0.28), color: variant === 'dark' ? '#8FB0CF' : 'var(--c-muted)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: size * 4 }}>{clinicName}</span>
          : tagline && <span style={{ display: 'block', fontSize: Math.max(11, size * 0.28), color: variant === 'dark' ? '#8FB0CF' : 'var(--c-muted)', fontWeight: 600 }}>الإدارة الطبية الذكية</span>}
      </span>
    </span>
  );
}
