import type { MetadataRoute } from 'next';

// تطبيق الموظفين (استقبال، دكتور، مدير): بيفتح على الدخول/الشاشة حسب الدور
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'عيادتي — الموظفين',
    short_name: 'عيادتي',
    description: 'نظام مواعيد العيادات',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    dir: 'rtl',
    lang: 'ar',
    background_color: '#F7F9FC',
    theme_color: '#102A43',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
