# أداة للاختبارات: متصفح الاختبار ما بيوصل لخدمات الإشعارات الحقيقية (Google/Apple)،
# فمنحاكي اشتراك Push. الافتراضي: الجهاز «مشترك من قبل» عشان شاشة البداية تتسكّر لحالها
# وما تغطي على باقي الاختبارات. لاختبار شاشة البداية نفسها: patch_browser(b, onboarding=True).
STUB = r"""
(() => {
  const keys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
  const mk = (id) => ({ endpoint: (window.__iyEndpoint || 'https://push.invalid/') + id, toJSON() { return { endpoint: this.endpoint, keys }; }, unsubscribe: async () => true });
  // الاشتراك بيضل بين تحديثات الصفحة (زي المتصفح الحقيقي)
  const saved = localStorage.getItem('__iy_sub');
  let sub = saved ? mk(saved) : (window.__IY_PRESUB__ ? mk('pre-' + Math.random().toString(36).slice(2)) : null);
  if (window.__IY_NOPUSH__) { try { delete window.PushManager; } catch (e) {} window.PushManager = undefined; }
  else if (typeof PushManager !== 'undefined') {
    PushManager.prototype.getSubscription = async function () { return sub; };
    PushManager.prototype.subscribe = async function () { if (!sub) { const id = Math.random().toString(36).slice(2); localStorage.setItem('__iy_sub', id); sub = mk(id); } return sub; };
  }
  // المتصفح بدون واجهة بيرجّع «denied» دايمًا؛ منحاكي الإذن (window.__IY_PERM__ = 'default'|'granted'|'denied')
  if (typeof Notification !== 'undefined') {
    let perm = localStorage.getItem('__iy_perm') || window.__IY_PERM__ || 'granted';
    Object.defineProperty(Notification, 'permission', { get: () => perm, configurable: true });
    Notification.requestPermission = async () => { perm = window.__IY_ANSWER__ || 'granted'; localStorage.setItem('__iy_perm', perm); return perm; };
  }
  if (window.__IY_LATER__) { try { sessionStorage.setItem('iy-onb-later', '1'); } catch (e) {} }
})();
"""

def patch_browser(b, onboarding=False, endpoint=None, perm=None, answer=None, nopush=False):
    orig = b.new_context
    def new_context(*a, **kw):
        c = orig(*a, **kw)
        c.grant_permissions(["notifications"], origin="http://localhost:3000")
        flags = ""
        if not onboarding: flags += "window.__IY_PRESUB__ = true; window.__IY_LATER__ = true;"
        if endpoint: flags += f"window.__iyEndpoint = {endpoint!r};"
        if perm: flags += f"window.__IY_PERM__ = {perm!r};"
        if answer: flags += f"window.__IY_ANSWER__ = {answer!r};"
        if nopush: flags += "window.__IY_NOPUSH__ = true;"
        c.add_init_script(flags + STUB)
        return c
    b.new_context = new_context
    return b
