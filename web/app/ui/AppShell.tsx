import type { ReactNode } from 'react';
import type { Me } from '@/lib/auth';
import { navFor, ROLE_AR } from '@/lib/nav';
import { shellData } from '@/lib/shell';
import { vapidPublic } from '@/lib/push';
import Onboarding from '@/app/Onboarding';
import Shell from './Shell';

// الهيكل الموحد: قائمة جانبية يمين + شريط علوي ثابت + مساحة عمل
export default async function AppShell({ me, children, day }: { me: Me; children: ReactNode; day?: string }) {
  const d = await shellData(me);
  const front = ['owner', 'admin', 'reception'].includes(me.role);
  return (
    <>
      <Onboarding mode={{ kind: 'staff' }} vapid={vapidPublic()} />
      <Shell nav={navFor(me.role)} badges={d.badges} alerts={d.alerts} user={{ name: me.username, role: ROLE_AR[me.role] ?? me.role }}
             clinicName={d.clinicName} tz={d.tz} canBook={front} day={day}>
        {children}
      </Shell>
    </>
  );
}
