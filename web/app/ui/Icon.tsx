import { Home, Headset, Calendar, Stethoscope, Users, ListOrdered, Clock, RefreshCw, Monitor, MessageCircle, BarChart3, FlaskConical, ScanLine, Siren,
  ArrowLeftRight, ShieldCheck, Settings, QrCode, Bell, Download, type LucideProps } from 'lucide-react';
const M = { home: Home, headset: Headset, calendar: Calendar, stethoscope: Stethoscope, users: Users, list: ListOrdered, clock: Clock, refresh: RefreshCw,
  monitor: Monitor, message: MessageCircle, chart: BarChart3, flask: FlaskConical, scan: ScanLine, siren: Siren, arrow: ArrowLeftRight, shield: ShieldCheck,
  settings: Settings, qr: QrCode, bell: Bell, download: Download } as const;
export default function Icon({ name, ...p }: { name: string } & LucideProps) {
  const C = (M as Record<string, typeof Home>)[name] ?? Home;
  return <C size={20} strokeWidth={2} aria-hidden="true" {...p} />;
}
