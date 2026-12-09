# اختبار وظيفي للمرحلة 5: إدارة الدكاترة والدوام والإعدادات.
# يشتغل بعد `npm run seed` والتطبيق شغّال على :3000
import sys, subprocess, re
from playwright.sync_api import sync_playwright
import os; sys.path.insert(0, os.path.dirname(__file__)); from harness import patch_browser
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

# يوم الاختبار: بعد 3 أيام (مش جمعة)
DAY = sql("select d::date::text from generate_series((now() at time zone 'Asia/Hebron')::date + 3, (now() at time zone 'Asia/Hebron')::date + 9, '1 day') d where extract(dow from d) <> 5 limit 1")
DOW = int(sql(f"select extract(dow from '{DAY}'::date)"))
DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    adm = b.new_context(viewport={"width": 1360, "height": 900}).new_page()
    login(adm, "admin", "Admin-2026!")
    adm.goto(BASE + "/admin/doctors")
    check("صفحة الدكاترة فيها العشرة", adm.locator("section[aria-label='الدكاترة'] a.row").count() == 10)

    # إضافة دكتور ودوامه
    adm.fill("#dn", "د. سلمى"); adm.fill("#ds", "عيون أطفال")
    act(adm, lambda: adm.get_by_role("button", name="أضف", exact=True).click())
    check("إضافة دكتور → بيفتح تفاصيله", "انضاف الدكتور" in (adm.locator(".ok").text_content() or "") and adm.get_by_role("heading", name="د. سلمى").count() == 1)
    adm.select_option("#bw", str(DOW)); adm.fill("#bs", "09:00"); adm.fill("#be", "11:00"); adm.fill("#bm", "20")
    act(adm, lambda: adm.get_by_role("button", name="أضف فترة").click())
    check("إضافة فترة دوام", "انضافت" in (adm.locator(".ok").text_content() or "") and adm.locator("section[aria-label='تفاصيل د. سلمى'] .row", has_text=DAYS[DOW]).count() == 1)
    adm.select_option("#bw", str(DOW)); adm.fill("#bs", "10:00"); adm.fill("#be", "12:00"); adm.fill("#bm", "20")
    act(adm, lambda: adm.get_by_role("button", name="أضف فترة").click())
    check("فترة متداخلة → رسالة واضحة", "بتتداخل" in (adm.locator(".err").text_content() or ""))
    adm.select_option("#bw", str(DOW)); adm.fill("#bs", "13:00"); adm.fill("#be", "12:00")
    act(adm, lambda: adm.get_by_role("button", name="أضف فترة").click())
    check("نهاية قبل البداية → رسالة واضحة", "النهاية بعد البداية" in (adm.locator(".err").text_content() or ""))

    # الصفحة العامة بتبيّنها
    pub = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    pub.goto(f"{BASE}/c/demo?day={DAY}")
    salma = pub.locator("section.card", has=pub.get_by_role("heading", name=re.compile("د. سلمى")))
    times = [t.strip() for t in salma.locator("a.tab").all_text_contents()]
    check("الدكتورة الجديدة بالصفحة العامة بخانات 20 دقيقة", times == ["09:00", "09:20", "09:40", "10:00", "10:20", "10:40"], str(times))
    # مريض بيحجز 10:40
    pub.goto(f"{BASE}/c/demo?day={DAY}")
    act(pub, lambda: salma.get_by_role("link", name="احجز الساعة 10:40").click())
    pub.fill("#name", "مريض عند الدكتورة الجديدة"); pub.fill("#phone", "0599070707")
    act(pub, lambda: pub.get_by_role("button", name="احجز الموعد").click())
    check("حجز عند الدكتورة الجديدة", "/done" in pub.url)

    # تقصير الدوام → تحذير
    adm.goto(BASE + "/admin/doctors?d=" + sql("select id from doctors where full_name='د. سلمى'"))
    act(adm, lambda: adm.get_by_role("button", name=re.compile(f"شيل دوام {DAYS[DOW]}")).click())
    adm.select_option("#bw", str(DOW)); adm.fill("#bs", "09:00"); adm.fill("#be", "10:00"); adm.fill("#bm", "20")
    act(adm, lambda: adm.get_by_role("button", name="أضف فترة").click())
    warn = adm.locator("section[aria-label='مواعيد برّا الدوام']")
    check("تقصير الدوام → تحذير بالموعد اللي صار برّا", warn.count() == 1 and "مريض عند الدكتورة الجديدة" in warn.text_content())
    check("الموعد ما انلغى لحاله", sql("select status from appointments a join patients p on p.id=a.patient_id where p.phone='0599070707'") == "booked")

    rec = b.new_context(viewport={"width": 1360, "height": 900}).new_page()
    login(rec, "reception", "Recep-2026!")
    rec.goto(BASE + "/reception")
    check("الاستقبال بيشوف التحذير ورقم المريض", rec.get_by_text("برّا دوام الدكتور").count() == 1 and "059 907 0707" in rec.content())
    rec.goto(BASE + "/admin/doctors")
    check("الاستقبال ما بيفتح إدارة الدكاترة", "/admin" not in rec.url)

    # تعديل اسم + تعطيل
    adm.fill("#en", "د. سلمى خليل"); act(adm, lambda: adm.get_by_role("button", name="حفظ").click())
    check("تعديل الاسم", adm.get_by_role("heading", name="د. سلمى خليل").count() == 1)
    adm.locator("summary", has_text="تعطيل الدكتور").click()
    check("تحذير التعطيل بيذكر المواعيد الجاية", "عنده ١ مواعيد جاية" in adm.content())
    act(adm, lambda: adm.get_by_role("button", name="آه، عطّله").click())
    check("التعطيل", "تعطّل الدكتور" in (adm.locator(".ok").text_content() or ""))
    pub.goto(f"{BASE}/c/demo?day={DAY}")
    check("المعطّل ما بيظهر بالصفحة العامة", pub.get_by_role("heading", name=re.compile("د. سلمى")).count() == 0)
    rec.goto(BASE + "/reception")
    check("المعطّل ما بيظهر بتبويبات الاستقبال", rec.locator("nav.tabs a", has_text="د. سلمى").count() == 0)
    check("التحذير صار «الدكتور معطّل»", "(الدكتور معطّل)" in rec.content())
    act(adm, lambda: adm.get_by_role("button", name="رجّعه فعّال").click())
    check("إرجاعه فعّال", "رجع الدكتور فعّال" in (adm.locator(".ok").text_content() or ""))

    # الإعدادات
    adm.goto(BASE + "/admin/settings")
    adm.fill("#co", "15"); act(adm, lambda: adm.get_by_role("button", name="حفظ").click())
    check("تغيير مهلة العرض", sql("select offer_minutes from clinics where slug='demo'") == "15")
    adm.evaluate("document.querySelector('#co').removeAttribute('max')")
    adm.fill("#co", "500"); act(adm, lambda: adm.get_by_role("button", name="حفظ").click())
    check("مهلة 500 → مرفوضة من الخادم", "بين ٢ و ٦٠" in (adm.locator(".err").text_content() or "") and sql("select offer_minutes from clinics where slug='demo'") == "15")
    adm.fill("#cn", "مستوصف الشفاء التجريبي"); act(adm, lambda: adm.get_by_role("button", name="حفظ").click())
    pub.goto(BASE + "/c/demo")
    check("الاسم الجديد بالصفحة العامة", pub.get_by_role("heading", name="مستوصف الشفاء التجريبي").count() == 1)
    check("السجل فيه إضافة وتعديل وحذف دوام والإعدادات", sql("select count(distinct action) from audit_logs where action in ('doctors:insert','doctors:update','schedules:insert','schedules:delete','clinics:update')") == "5")

    # مهلة 15 بتنطبق على العروض الجديدة
    SAMER = sql("select id from doctors where full_name='د. سامر'")
    TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    act(rec, lambda: rec.locator(".row", has_text="رنا سامي عبد الله حسن").get_by_role("button", name="إلغاء").click())
    rec.evaluate("window.open = (u) => { window.__wa = u; return null; }")
    card = rec.locator(".offers-side .offer").first
    card.get_by_role("button", name=re.compile("افتح واتساب")).click(); rec.wait_for_function("window.__wa")
    act(rec, lambda: card.get_by_role("button", name=re.compile("انبعت")).click())
    check("العرض الجديد مهلته 15 دقيقة", sql("select round(extract(epoch from expires_at - sent_at)) from slot_offers where status='pending'") == "900")

    # موبايل
    am = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    login(am, "admin", "Admin-2026!"); am.goto(BASE + "/admin/doctors?d=" + SAMER)
    sw = am.evaluate("document.documentElement.scrollWidth")
    check("إدارة الدكاترة على الموبايل بلا تمرير أفقي", sw <= 392, str(sw))
    adm.goto(BASE + "/admin/doctors?d=" + SAMER); adm.screenshot(path="/tmp/admin_doctors.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
