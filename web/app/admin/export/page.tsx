import { Download } from 'lucide-react';
import AppShell from '@/app/ui/AppShell';
import { requireRole } from '@/lib/auth';
import AdminHeader from '../AdminHeader';

export const dynamic = 'force-dynamic';

export default async function ExportPage() {
  const m = await requireRole(['owner', 'admin']);
  return (
    <AppShell me={m}>
      <AdminHeader current="export" />
      <main style={{ maxWidth: 640 }}>
        <section className="panel">
          <div className="panel-h"><h2>نسخة احتياطية / تصدير بيانات</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <p className="muted" style={{ margin: 0 }}>ملفات CSV بتفتح بإكسل أو Google Sheets — احتفظ فيها عندك لحالك من وقت لوقت.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a className="btn" href="/api/export/patients"><Download size={16} />قائمة المرضى</a>
              <a className="btn" href="/api/export/appointments"><Download size={16} />كل المواعيد</a>
            </div>
          </div>
        </section>
      </main>
    </AppShell>
  );
}
