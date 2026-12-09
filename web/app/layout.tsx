import './globals.css';
import type { ReactNode } from 'react';
import type { Viewport } from 'next';

export const metadata = {
  title: 'عيادتي',
  applicationName: 'عيادتي',
  icons: { apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'عيادتي', statusBarStyle: 'default' as const },
};
export const viewport: Viewport = { themeColor: '#102A43', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" />
        {/* الوضع الليلي قبل الرسم (بدون وميض) */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('iy-theme');if(t)document.documentElement.dataset.theme=t;}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
