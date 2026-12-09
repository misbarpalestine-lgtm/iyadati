import { clinicInfo } from '@/lib/public';

// تطبيق المرضى لكل مستوصف: بيفتح على صفحة مواعيده مباشرة
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = await clinicInfo(slug);
  if (!c) return new Response('not found', { status: 404 });
  const base = `/c/${encodeURIComponent(slug)}`;
  const body = {
    id: base,
    name: `${c.name} — المواعيد`,
    short_name: c.name.length > 12 ? 'المواعيد' : c.name,
    description: `مين مداوم واحجز موعدك — ${c.name}`,
    start_url: base,
    scope: base,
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
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
