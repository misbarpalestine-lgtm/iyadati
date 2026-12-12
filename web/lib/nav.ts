import type { Role } from './auth';
// القائمة الجانبية حسب الصلاحية. كل رابط هون لازم يكون لصفحة موجودة فعلًا.
export type NavItem = { href: string; label: string; icon: string; badge?: string };
export type NavGroup = { title?: string; items: NavItem[] };
const FRONT: Role[] = ['owner', 'admin', 'reception'];
const MGR: Role[] = ['owner', 'admin'];
export function navFor(role: Role): NavGroup[] {
  const g: NavGroup[] = [];
  if (FRONT.includes(role)) {
    g.push({ items: [
      { href: '/dashboard', label: 'مركز القيادة', icon: 'home' },
      { href: '/reception', label: 'مركز الاستقبال', icon: 'headset' },
      { href: '/reception/new', label: 'الحجوزات الجديدة', icon: 'bell', badge: 'newbk' },
      { href: '/calendar', label: 'تقويم المواعيد', icon: 'calendar' },
      ...(MGR.includes(role) ? [{ href: '/admin/doctors', label: 'الأطباء والتخصصات', icon: 'stethoscope' }] : []),
      { href: '/patients', label: 'المرضى والعائلات', icon: 'users' },
      { href: '/queue', label: 'إدارة الدور', icon: 'list', badge: 'queue' },
      { href: '/waitlist', label: 'قائمة الانتظار', icon: 'clock', badge: 'waitlist' },
      { href: '/recovery', label: 'استعادة المواعيد', icon: 'refresh', badge: 'offers' },
      ...(MGR.includes(role) ? [{ href: '/admin/tv', label: 'شاشة صالة الانتظار', icon: 'monitor' }] : []),
      { href: '/comms', label: 'مركز التواصل', icon: 'message', badge: 'notices' },
      ...(MGR.includes(role) ? [{ href: '/reports', label: 'التقارير والأداء', icon: 'chart' }] : []),
    ] });
  }
  const dept: NavItem[] = [];
  if (role === 'lab' || MGR.includes(role)) dept.push({ href: '/dept/lab', label: 'المختبر', icon: 'flask' });
  if (role === 'imaging' || MGR.includes(role)) dept.push({ href: '/dept/imaging', label: 'التصوير', icon: 'scan' });
  if (role === 'er' || MGR.includes(role)) dept.push({ href: '/dept/er', label: 'الطوارئ', icon: 'siren' });
  if (role === 'er') dept.push({ href: '/dept/er/refer', label: 'تحويل لدكتور', icon: 'arrow' });
  if (dept.length) g.push({ title: 'الأقسام', items: dept });
  if (role === 'doctor') g.push({ items: [{ href: '/doctor', label: 'شاشتي', icon: 'stethoscope' }] });
  if (MGR.includes(role)) g.push({ title: 'الإدارة', items: [
    { href: '/admin', label: 'الحسابات والصلاحيات', icon: 'shield' },
    { href: '/admin/settings', label: 'الإعدادات', icon: 'settings' },
    { href: '/admin/qr', label: 'كود المستوصف', icon: 'qr' },
    { href: '/admin/reports', label: 'تقارير', icon: 'chart' },
    { href: '/admin/export', label: 'نسخة احتياطية', icon: 'download' },
  ] });
  return g;
}
export const ROLE_AR: Record<string, string> = { owner: 'مالك', admin: 'مدير', reception: 'استقبال', doctor: 'دكتور', lab: 'مختبر', imaging: 'تصوير', er: 'طوارئ' };
