// تطبيق المريض: Add to Home Screen بيرجع عالرابط الخاص فيه مباشرة، مش عتسجيل دخول الموظفين.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const base = `/p/${encodeURIComponent(token)}`;
  const body = {
    id: base,
    name: 'مواعيدي — عيادتي',
    short_name: 'مواعيدي',
    description: 'رابطك الخاص لمتابعة موعدك',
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
