# اختبار وظيفي: أقسام (قسم أسنان بدكتورين: صباحي ومسائي بدوام مقسوم) + إجازات/مغادرات.
import sys, os, subprocess, re
sys.path.insert(0, os.path.dirname(__file__))
from harness import patch_browser
from playwright.sync_api import sync_playwright
BASE = "http://localhost:3000"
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

DAY = sql("select d::date::text from generate_series((now() at time zone 'Asia/Hebron')::date + 2, (now() at time zone 'Asia/Hebron')::date + 9, '1 day') d where extract(dow from d) <> 5 limit 1")
DOW = int(sql(f"select extract(dow from '{DAY}'::date)"))

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    adm = b.new_context(viewport={"width": 1360, "height": 1000}).new_page()
    login(adm, "admin", "Admin-2026!")
    adm.goto(BASE + "/admin/doctors")
    adm.fill("#dpn", "أسنان"); act(adm, lambda: adm.get_by_role("button", name="أضف قسم").click())
    check("إضافة قسم", "انضاف القسم" in (adm.locator(".ok").text_content() or ""))
    adm.fill("#dpn", "أسنان"); act(adm, lambda: adm.get_by_role("button", name="أضف قسم").click())
    check("قسم مكرر → مرفوض", "القسم موجود" in (adm.locator(".err").text_content() or ""))

    def new_doctor(name, blocks):
        adm.goto(BASE + "/admin/doctors")
        adm.fill("#dn", name); act(adm, lambda: adm.get_by_role("button", name="أضف", exact=True).click())
        adm.select_option("#ed", label="أسنان"); act(adm, lambda: adm.get_by_role("button", name="حفظ").click())
        did = re.search(r"d=([0-9a-f-]{36})", adm.url).group(1)
        for a, z in blocks:
            adm.goto(f"{BASE}/admin/doctors?d={did}")   # نفس الرسالة بتتكرر، فمنرجع للصفحة النظيفة
            adm.select_option("#bw", str(DOW)); adm.fill("#bs", a); adm.fill("#be", z); adm.fill("#bm", "30")
            act(adm, lambda: adm.get_by_role("button", name="أضف فترة").click())
    new_doctor("د. أسنان صباحي", [("08:00", "10:00")])
    new_doctor("د. أسنان مسائي", [("14:00", "15:00"), ("16:00", "17:00")])   # مغادرة 15–16
    check("الدكتورين بقسم أسنان", sql("select count(*) from doctors d join departments dp on dp.id=d.department_id where dp.name='أسنان'") == "2")
    check("الدوام المقسوم انحفظ (فترتين)", sql("select count(*) from schedules s join doctors d on d.id=s.doctor_id where d.full_name='د. أسنان مسائي'") == "2")

    pub = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    pub.goto(f"{BASE}/c/demo?day={DAY}")
    check("الصفحة العامة فيها تبويب «أسنان»", pub.locator("nav[aria-label='الأقسام'] a", has_text="أسنان").count() == 1)
    act(pub, lambda: pub.locator("nav[aria-label='الأقسام'] a", has_text="أسنان").click())
    merged = pub.locator("section[aria-label='أقرب مواعيد أسنان'] a.tab").all_text_contents()
    times = [re.sub(r"\s+", " ", t).strip() for t in merged]
    check("«أقرب المواعيد» بتجمع الدكتورين مرتبة حسب الوقت", times[:4] == ["08:00 · د. أسنان صباحي", "08:30 · د. أسنان صباحي", "09:00 · د. أسنان صباحي", "09:30 · د. أسنان صباحي"] and "14:00 · د. أسنان مسائي" in times, str(times))
    check("المغادرة 15–16 ما فيها خانات", not any(t.startswith("15:") for t in times))
    check("بتبويب القسم بيبيّن دكاترته بس", pub.locator("section.card[aria-label^='د. ']").count() == 2)
    pub.screenshot(path="/tmp/dept_public.png", full_page=True)
    act(pub, lambda: pub.get_by_role("link", name="احجز الساعة 16:00 عند د. أسنان مسائي").click())
    check("الحجز من «أقرب المواعيد» بيفتح النموذج للدكتور الصح", pub.get_by_role("heading", name="حجز عند د. أسنان مسائي").count() == 1)
    pub.fill("#name", "مريض أسنان بعد المغادرة"); pub.fill("#phone", "0599060601")
    act(pub, lambda: pub.get_by_role("button", name="احجز الموعد").click())
    check("انحجز", "/done" in pub.url)

    # ---- إجازة من الاستقبال ----
    rec = b.new_context(viewport={"width": 1360, "height": 1000}).new_page()
    login(rec, "reception", "Recep-2026!")
    evening = sql("select id from doctors where full_name='د. أسنان مسائي'")
    morning = sql("select id from doctors where full_name='د. أسنان صباحي'")
    rec.goto(f"{BASE}/reception?doctor={evening}&day={DAY}")
    rec.locator("summary", has_text="سكّر وقت").click()
    rec.check("input[name=full]"); rec.fill("#tr", "إجازة")
    act(rec, lambda: rec.get_by_role("button", name="سكّر", exact=True).click())
    check("الاستقبال سكّر اليوم كله", "تسكّر الوقت" in (rec.locator(".ok").text_content() or ""))
    check("خانات اليوم صارت «مسكّر»", rec.get_by_text("مسكّر — إجازة/مغادرة").count() >= 3)
    check("الموعد المحجوز بيطلع بالتحذير «(إجازة/مغادرة)»", "(إجازة/مغادرة)" in rec.content() and "مريض أسنان بعد المغادرة" in rec.content())
    pub.goto(f"{BASE}/c/demo?day={DAY}")
    check("المسائي اختفى من الصفحة العامة بيوم إجازته", pub.locator("section.card[aria-label='د. أسنان مسائي']").count() == 0)
    # مغادرة ساعة للصباحي
    rec.goto(f"{BASE}/reception?doctor={morning}&day={DAY}")
    rec.locator("summary", has_text="سكّر وقت").click()
    rec.fill("#tf", "09:00"); rec.fill("#tt", "10:00"); rec.fill("#tr", "مغادرة")
    act(rec, lambda: rec.get_by_role("button", name="سكّر", exact=True).click())
    check("مغادرة ساعة: 09:00 و09:30 مسكّرين، 08:00 فاضي", rec.locator(".row", has_text="09:00").get_by_text("مسكّر").count() == 1
          and rec.locator(".row", has_text="08:00").get_by_text("احجز هالوقت").count() == 1)
    pub.goto(f"{BASE}/c/demo?day={DAY}&dep=" + sql("select id from departments where name='أسنان'"))
    times = [re.sub(r"\s+", " ", t).strip() for t in pub.locator("section[aria-label='أقرب مواعيد أسنان'] a.tab").all_text_contents()]
    check("الصفحة: الصباحي 08:00 و08:30 بس", times == ["08:00 · د. أسنان صباحي", "08:30 · د. أسنان صباحي"], str(times))
    # فتح الوقت
    act(rec, lambda: rec.get_by_role("button", name="افتح الوقت من جديد").click())
    check("«افتح» بيرجّع الخانات", rec.locator(".row", has_text="09:00").get_by_text("احجز هالوقت").count() == 1)

    # ---- إجازة أيام من الإدارة ----
    adm.goto(f"{BASE}/admin/doctors?d={morning}")
    adm.fill("#od", DAY); adm.check("input[name=full]"); adm.fill("#ou", sql(f"select ('{DAY}'::date + 2)::text")); adm.fill("#or", "مؤتمر")
    act(adm, lambda: adm.get_by_role("button", name="سكّر الوقت").click())
    lbl = adm.locator("section[aria-label^='تفاصيل'] .row", has_text="اليوم كله").first.text_content()
    check("إجازة 3 أيام بتبيّن كمدى", "→" in lbl, lbl)
    check("بسجل التدقيق", sql("select count(*) from audit_logs where action='doctor_time_off:insert'") == "3")

    # ---- الدكتور ما بيسكّر، والاستقبال ما بيعمل أقسام ----
    rec.goto(BASE + "/admin/doctors")
    check("الاستقبال ما بيفتح إدارة الأقسام", "/admin" not in rec.url)
    am = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    login(am, "reception", "Recep-2026!"); am.goto(f"{BASE}/reception?doctor={morning}&day={DAY}")
    sw = am.evaluate("document.documentElement.scrollWidth")
    check("الاستقبال على الموبايل بلا تمرير أفقي", sw <= 392, str(sw))
    adm.screenshot(path="/tmp/dept_admin.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
