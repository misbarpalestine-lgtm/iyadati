# اختبار الإشعارات + شاشة البداية (تثبيت + تفعيل).
# خدمات الإشعارات الحقيقية (Google/Apple) مش متاحة ببيئة الاختبار، فمنشغّل «خادم إشعارات» وهمي HTTPS محلي
# ومنتأكد إنه كل إشعار بيوصل للجهاز الصح، مشفّر وموقّع (VAPID). الوصول لتلفون حقيقي: لازم ينجرّب يدويًا.
import sys, os, subprocess, re, json, threading, ssl, http.server, time
sys.path.insert(0, os.path.dirname(__file__))
from harness import patch_browser
from playwright.sync_api import sync_playwright
BASE = "http://localhost:3000"
WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
results = []
def check(name, ok, extra=""):
    results.append(ok); print(("PASS" if ok else "FAIL") + ": " + name + (f" ({extra})" if extra and not ok else ""))
def sql(q):
    return subprocess.run(["psql", "-h", "/tmp", "-U", "postgres", "-d", "iyadati_dev", "-tAc", q], capture_output=True, text=True).stdout.strip()
def act(page, click):
    prev = page.url; click()
    page.wait_for_function("p => location.href !== p", arg=prev, timeout=15000); page.wait_for_load_state()
def login(page, u, pw):
    page.context.clear_cookies(); page.goto(BASE + "/login"); page.fill("#username", u); page.fill("#password", pw)
    act(page, lambda: page.click("button[type=submit]"))

# ---- خادم إشعارات وهمي ----
RECEIVED = []
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("content-length", 0)); body = self.rfile.read(n)
        RECEIVED.append({"path": self.path, "auth": self.headers.get("authorization", ""), "enc": self.headers.get("content-encoding", ""), "len": len(body), "ttl": self.headers.get("ttl")})
        self.send_response(410 if "gone" in self.path else 201); self.end_headers()
    def log_message(self, *a): pass
srv = http.server.HTTPServer(("localhost", 9443), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain("/tmp/fakepush/cert.pem", "/tmp/fakepush/key.pem")
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
threading.Thread(target=srv.serve_forever, daemon=True).start()
EP = "https://localhost:9443/"

def dispatch():
    env = dict(os.environ, NODE_TLS_REJECT_UNAUTHORIZED="0", DATABASE_URL="postgres://postgres@localhost/iyadati_dev?host=/tmp")
    for line in open(os.path.join(WEB, ".env.local")):
        if line.startswith("VAPID_"): k, v = line.strip().split("=", 1); env[k] = v
    out = subprocess.run(["node", "--input-type=module", "-e",
        "import pg from 'pg'; import {dispatchOnce} from './lib/dispatch.mjs'; const p=new pg.Pool({connectionString:process.env.DATABASE_URL}); console.log(JSON.stringify(await dispatchOnce(p))); await p.end();"],
        cwd=WEB, env=env, capture_output=True, text=True)
    return json.loads(out.stdout.strip().splitlines()[-1]) if out.returncode == 0 else {"error": out.stderr[-300:]}

IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
WA_ANDROID = ANDROID + " WhatsApp/2.24"

with sync_playwright() as p:
    launch = p.chromium.launch
    def browser(**kw): return patch_browser(launch(), onboarding=True, **kw)

    # ===== الموظف: إجباري =====
    b1 = browser(perm="default", answer="granted", endpoint=EP + "front-")
    rec = b1.new_context(viewport={"width": 1360, "height": 900}).new_page()
    login(rec, "reception", "Recep-2026!")
    dlg = rec.locator("[role=dialog]")
    dlg.wait_for()
    check("الاستقبال: شاشة التفعيل بتطلع أول دخول", dlg.count() == 1 and "فعّل الإشعارات" in dlg.inner_text())
    check("الموظف ما عنده «مش هلّق» ولا «كمّل بدون»", dlg.get_by_role("button", name="مش هلّق").count() == 0 and dlg.get_by_text("كمّل بدون").count() == 0)
    check("الشاشة بتغطي الصفحة (ما بتقدر تكبس تحتها)", rec.evaluate("document.elementFromPoint(400, 300).closest('[role=dialog]') !== null"))
    dlg.get_by_role("button", name="فعّل الإشعارات").click()
    rec.locator("[role=dialog]").wait_for(state="detached")
    check("بعد التفعيل: الشاشة بتتسكّر لحالها والاشتراك انحفظ للموظف", sql("select count(*) from push_subscriptions s join staff_accounts a on a.user_id=s.user_id where a.username='reception' and s.endpoint like 'https://localhost:9443/front-%'") == "1")
    rec.reload(); rec.wait_for_timeout(1500)
    check("بعد التحديث ما بترجع (مشترك)", rec.locator("[role=dialog]").count() == 0)
    rec.screenshot(path="/tmp/push_reception.png")
    b1.close()

    b2 = browser(perm="default", answer="denied")
    d2 = b2.new_context().new_page(); login(d2, "admin", "Admin-2026!")
    d2.locator("[role=dialog]").wait_for()
    d2.get_by_role("button", name="فعّل الإشعارات").click()
    d2.get_by_text("الإشعارات مرفوضة").wait_for()
    check("رفض الإشعارات → خطوات ترجيعها (كمبيوتر: القفل 🔒)", "القفل 🔒" in d2.locator("[role=dialog]").inner_text())
    check("الموظف لسا ما بيقدر يكمّل بعد الرفض", d2.locator("[role=dialog]").get_by_text("كمّل بدون").count() == 0)
    b2.close()

    b3 = browser(nopush=True)
    d3 = b3.new_context().new_page(); login(d3, "admin", "Admin-2026!")
    d3.locator("[role=dialog]").wait_for()
    check("جهاز ما بيدعم → رسالة + «كمّل بدون إشعارات»", d3.get_by_text("ما بيدعم الإشعارات").count() == 1 and d3.get_by_role("button", name=re.compile("كمّل بدون إشعارات")).count() == 1)
    d3.get_by_role("button", name=re.compile("كمّل بدون إشعارات")).click()
    check("بيكمّل لشاشته", d3.locator("[role=dialog]").count() == 0)
    b3.close()

    # الدكتور (موبايل) بيفعّل
    b4 = browser(perm="default", answer="granted", endpoint=EP + "doctor-")
    doc = b4.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, user_agent=ANDROID).new_page()
    login(doc, "dr.samer", "Samer-2026!")
    doc.locator("[role=dialog]").wait_for()
    check("الدكتور على أندرويد: خطوات التثبيت (Chrome ⋮)", "«⋮»" in doc.locator("[role=dialog]").inner_text())
    doc.get_by_role("button", name="فعّل الإشعارات").click(); doc.locator("[role=dialog]").wait_for(state="detached")
    check("الدكتور مشترك", sql("select count(*) from push_subscriptions s join staff_accounts a on a.user_id=s.user_id where a.username='dr.samer'") == "1")

    # ===== المريض =====
    tok = sql("set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a1'; select issue_patient_link('10000000-0000-0000-0000-000000000001','0599100001')").splitlines()[-1]   # هدى (بقائمة الانتظار)
    b5 = browser(perm="default", answer="granted", endpoint=EP + "family-")
    ip = b5.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, user_agent=IPHONE).new_page()
    ip.goto(f"{BASE}/p/{tok}")
    ip.locator("[role=dialog]").wait_for()
    t = ip.locator("[role=dialog]").inner_text()
    check("آيفون: خطوات Safari ← مشاركة ← إضافة للشاشة الرئيسية", "Safari" in t and "المشاركة" in t and "إضافة إلى الشاشة الرئيسية" in t)
    check("آيفون بدون تثبيت: بيشرح إنه الإشعارات بعد التثبيت", "بس من التطبيق المثبّت" in t and ip.get_by_role("button", name="فعّل الإشعارات").count() == 0)
    check("المريض عنده «مش هلّق»", ip.get_by_role("button", name="مش هلّق").count() == 1)
    ip.screenshot(path="/tmp/push_iphone.png")
    ip.get_by_role("button", name="مش هلّق").click()
    check("«مش هلّق» بيسكّرها والصفحة شغّالة", ip.locator("[role=dialog]").count() == 0 and ip.locator("section[aria-label='مواعيد العيلة']").count() == 1)

    wa = b5.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, user_agent=WA_ANDROID).new_page()
    wa.goto(f"{BASE}/p/{tok}"); wa.locator("[role=dialog]").wait_for()
    check("فاتح من جوّا واتساب → «فتح في Chrome»", "فتح في Chrome" in wa.locator("[role=dialog]").inner_text())

    an = b5.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, user_agent=ANDROID).new_page()
    an.goto(f"{BASE}/p/{tok}"); an.locator("[role=dialog]").wait_for()
    an.get_by_role("button", name="فعّل الإشعارات").click(); an.get_by_text("الإشعارات مفعّلة").wait_for()
    check("المريض فعّل: الاشتراك مربوط برابط العيلة", sql("select count(*) from push_subscriptions s join patient_links l on l.id=s.link_id where l.phone='0599100001' and s.endpoint like 'https://localhost:9443/family-%'") == "1")
    stored = an.evaluate("caches.open('iyadati-family').then(c => c.match('/__family')).then(r => r ? r.text() : null)")
    check("رابط العيلة محفوظ على الجهاز بس (للفتح من الإشعار)", stored == f"/p/{tok}", str(stored))
    check("التوكن مش مخزّن على الخادم", sql(f"select count(*) from push_subscriptions where endpoint like '%{tok}%'") == "0")
    an.screenshot(path="/tmp/push_android.png")

    # ===== التوزيع =====
    RECEIVED.clear(); sql("update notification_queue set sent_at = now() where sent_at is null")
    SAMER = sql("select id from doctors where full_name='د. سامر'")
    TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
    # حجز من الصفحة → الاستقبال
    pub = b5.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    pub.goto(f"{BASE}/c/demo?day={TOM}")
    act(pub, lambda: pub.locator("section.card", has=pub.get_by_role("heading", name=re.compile("د. سامر"))).get_by_role("link", name="احجز الساعة 08:00").click())
    pub.fill("#name", "زائر جديد من الصفحة هون"); pub.fill("#phone", "0599088001")
    act(pub, lambda: pub.get_by_role("button", name="احجز الموعد").click())
    r1 = dispatch()
    check("حجز الصفحة → إشعار للاستقبال بس", [x["path"].split("-")[0] for x in RECEIVED] == ["/front"], str([x["path"] for x in RECEIVED]) + str(r1))
    check("الإشعار مشفّر (aes128gcm) وموقّع (VAPID)", RECEIVED and RECEIVED[0]["enc"] == "aes128gcm" and RECEIVED[0]["auth"].startswith("vapid t="))
    # عرض لهدى → إشعار لعيلتها
    RECEIVED.clear()
    b6 = patch_browser(launch())
    r2 = b6.new_context(viewport={"width": 1360, "height": 900}).new_page(); login(r2, "reception", "Recep-2026!")
    r2.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    act(r2, lambda: r2.locator(".row", has_text="رنا سامي عبد الله حسن").get_by_role("button", name="إلغاء").click())
    r2.evaluate("window.open = () => null")
    card = r2.locator(".offers-side .offer").first
    card.get_by_role("button", name=re.compile("افتح واتساب")).click(); r2.wait_for_timeout(800)
    act(r2, lambda: card.get_by_role("button", name=re.compile("انبعت")).click())
    dispatch()
    check("عرض موعد أقرب → إشعار لعيلة هدى", any(x["path"].startswith("/family-") for x in RECEIVED), str([x["path"] for x in RECEIVED]))
    check("المهلة بالإشعار محدودة (TTL)", all(x["ttl"] == "600" for x in RECEIVED))
    # وصول → الدكتور
    RECEIVED.clear()
    TODAY = sql("select ((now() at time zone 'Asia/Hebron')::date)::text")
    sql(f"""update appointments a set starts_at = date_trunc('minute', now()) + (rn * interval '15 min'), ends_at = date_trunc('minute', now()) + (rn * interval '15 min') + interval '15 min'
           from (select id, row_number() over (order by starts_at) rn from appointments where doctor_id='{SAMER}' and (starts_at at time zone 'Asia/Hebron')::date = '{TODAY}') x where a.id = x.id""")
    r2.goto(f"{BASE}/reception?doctor={SAMER}")
    act(r2, lambda: r2.locator(".row", has=r2.get_by_role("button", name="وصل")).first.get_by_role("button", name="وصل").click())
    dispatch()
    check("وصول مريض → إشعار للدكتور سامر بس", [x["path"].split("-")[0] for x in RECEIVED] == ["/doctor"], str([x["path"] for x in RECEIVED]))
    # اشتراك منتهي (410) بينمسح
    sql("insert into push_subscriptions (endpoint, p256dh, auth, clinic_id, user_id) select 'https://localhost:9443/gone-1', p256dh, auth, clinic_id, user_id from push_subscriptions where endpoint like 'https://localhost:9443/front-%'")
    RECEIVED.clear()
    sql("insert into notification_queue (clinic_id, audience, kind, title, body) values ('10000000-0000-0000-0000-000000000001', 'front', 'test', 'تجربة', 'تجربة')")
    r3 = dispatch()
    check("اشتراك انتهى (410) بينمسح لحاله", sql("select count(*) from push_subscriptions where endpoint like '%gone%'") == "0" and r3.get("gone") == 1, str(r3))
    check("عيادة ثانية ما بتوصلها إشعاراتنا", sql("select count(*) from push_subscriptions where clinic_id='20000000-0000-0000-0000-000000000002'") == "0" and not any("other" in x["path"] for x in RECEIVED))
    check("كل الطابور انبعت", sql("select count(*) from notification_queue where sent_at is null") == "0")
    # جهاز ما بيرد (خطأ شبكة) → ما بيعيد الإشعار للباقين، وبعد 5 مرات بينمسح
    sql("insert into push_subscriptions (endpoint, p256dh, auth, clinic_id, user_id) select 'https://localhost:9/dead-1', p256dh, auth, clinic_id, user_id from push_subscriptions where endpoint like 'https://localhost:9443/front-%' limit 1")
    for i in range(5):
        RECEIVED.clear()
        sql("insert into notification_queue (clinic_id, audience, kind, title, body) values ('10000000-0000-0000-0000-000000000001', 'front', 'test', 'تجربة', 'تجربة')")
        dispatch()
        if i == 0: check("جهاز معطّل ما بيسبب تكرار للباقين", len([x for x in RECEIVED if x['path'].startswith('/front-')]) == 1 and sql("select count(*) from notification_queue where sent_at is null") == "0")
    check("بعد 5 فشل متتالي الجهاز بينمسح", sql("select count(*) from push_subscriptions where endpoint like '%dead%'") == "0")
    for bb in (b4, b5, b6): bb.close()

srv.shutdown()
print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
