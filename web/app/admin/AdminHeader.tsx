// تبويبات الإدارة داخل الهيكل الموحد (الشريط العلوي والقائمة صاروا بـ AppShell)
export default function AdminHeader({ current }: { current: 'accounts' | 'doctors' | 'settings' | 'qr' | 'tv' | 'export' | 'reports' }) {
  const links: [typeof current, string, string][] = [['doctors', '/admin/doctors', 'الدكاترة والدوام'], ['accounts', '/admin', 'الحسابات'], ['settings', '/admin/settings', 'الإعدادات'], ['qr', '/admin/qr', 'كود QR'], ['tv', '/admin/tv', 'شاشة الانتظار'], ['reports', '/admin/reports', 'تقارير'], ['export', '/admin/export', 'نسخة احتياطية']];
  return (
    <nav aria-label="الإدارة" className="tabs no-print" style={{ paddingTop: 0, marginBottom: 8 }}>
      {links.map(([k, href, label]) => <a key={k} href={href} className="tab" aria-current={k === current ? 'page' : undefined}>{label}</a>)}
    </nav>
  );
}
