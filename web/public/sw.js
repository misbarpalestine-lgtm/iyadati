// عيادتي — service worker: إشعارات بس (بدون تخزين صفحات أوفلاين)
// رابط العيلة السري بيضل على الجهاز هون (Cache Storage)، والخادم ما بيعرفه.
const STORE = 'iyadati-family';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'family-url' && /^\/p\/[0-9a-f]{48}$/.test(e.data.path)) {
    e.waitUntil(caches.open(STORE).then((c) => c.put('/__family', new Response(e.data.path))));
  }
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'عيادتي', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'عيادتي', {
    body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', dir: 'rtl', lang: 'ar',
    tag: d.tag, data: d, requireInteraction: d.kind === 'offer',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  e.waitUntil((async () => {
    let target = d.url || '/';
    if (d.audience === 'family') {
      const c = await caches.open(STORE);
      const r = await c.match('/__family');
      const path = r ? await r.text() : null;
      target = path ? path + (d.offer_id ? '?offer=' + d.offer_id : '') : '/';
    }
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of all) { if (new URL(w.url).pathname === target.split('?')[0] && 'focus' in w) { await w.navigate(target).catch(() => {}); return w.focus(); } }
    return self.clients.openWindow(target);
  })());
});
