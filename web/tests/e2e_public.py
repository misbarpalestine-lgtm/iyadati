# اختبار وظيفي للمرحلة 3: الصفحة العامة، الحجز منها، حدود المحاولات، كود QR.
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

SAMER = sql("select id from doctors where full_name='د. سامر'")
TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
TOM_DOW = int(sql(f"select extract(dow from '{TOM}'::date)"))
# بيانات البذر: الدكاترة بيداوموا كل الأيام إلا الجمعة (5). إذا بكرا جمعة، منستعمل بعد بكرا
DAY = TOM if TOM_DOW != 5 else sql("select ((now() at time zone 'Asia/Hebron')::date + 2)::text")
if DAY != TOM:  # نقل مواعيد د. سامر ليوم الاختبار
    sql(f"update appointments set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where doctor_id='{SAMER}' and (starts_at at time zone 'Asia/Hebron')::date = '{TOM}'")

def card(page, name): return page.locator("section.card", has=page.get_by_role("heading", name=re.compile(name)))
def pick(page, doctor, time):
    page.goto(f"{BASE}/c/demo?day={DAY}")
    act(page, lambda: card(page, doctor).get_by_role("link", name=f"احجز الساعة {time}").click())
def submit(page, name, phone):
    page.fill("#name", name); page.fill("#phone", phone)
    act(page, lambda: page.get_by_role("button", name="احجز الموعد").click())

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    def newpage(mobile=False, headers=None):
        c = b.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1280, "height": 900}, is_mobile=mobile, extra_http_headers=headers or {})
        return c.new_page()

    pg = newpage(mobile=True)
    r = pg.goto(BASE + "/c/nope")
    check("رابط عيادة مش موجودة → 404", r.status == 404)
    pg.goto(BASE + "/c/demo")
    check("الصفحة العامة بتفتح بلا دخول وفيها اسم المستوصف", pg.get_by_role("heading", name="المستوصف التجريبي").count() == 1)
    check("7 أيام للاختيار", pg.locator("nav.tabs a").count() == 7)
    html = pg.content()
    check("الصفحة ما فيها أسماء المرضى ولا أرقامهم", "خالد محمود" not in html and "0598124477" not in html and "059 812" not in html)
    # اليوم: كل الخانات بالمستقبل
    now_hm = sql("select to_char(now() at time zone 'Asia/Hebron', 'HH24:MI')")
    today_times = [t.strip() for t in pg.locator("section.card a.tab").all_text_contents()]
    check("اليوم: ما في خانات فاتت", all(t > now_hm for t in today_times), f"now={now_hm} first={today_times[:3]}")

    pg.goto(f"{BASE}/c/demo?day={DAY}")
    check("الدكاترة المداومين ظاهرين (10)", pg.locator("section.card").count() == 10)
    samer = card(pg, "د. سامر")
    check("الخانة المحجوزة (09:00) مش معروضة", samer.get_by_role("link", name="احجز الساعة 09:00").count() == 0)
    check("الخانة الفاضية (08:00) معروضة", samer.get_by_role("link", name="احجز الساعة 08:00").count() == 1)

    pick(pg, "د. سامر", "08:00")
    check("اختيار وقت بيفتح نموذج الحجز", pg.get_by_role("heading", name="حجز عند د. سامر").count() == 1)
    pg.evaluate("document.querySelector('#name').removeAttribute('minlength')")
    submit(pg, "سامي علي", "0599000111")
    check("اسم مش رباعي → رسالة واضحة", "الاسم رباعي" in (pg.locator(".err").text_content() or ""))
    submit(pg, "سامي علي حسن عودة", "059-900 0111")
    check("حجز صحيح → صفحة تأكيد", "/done" in pg.url and pg.get_by_role("heading", name="انحجز موعدك").count() == 1)
    check("التأكيد فيه الدكتور والوقت", "د. سامر" in pg.content() and "08:00" in pg.content())
    check("التأكيد ما فيه اسم المريض ولا رقمه", "سامي علي حسن عودة" not in pg.content() and "0599000111" not in pg.content())
    pg.screenshot(path="/tmp/public_done.png", full_page=True)
    check("الحجز انسجل من الصفحة", sql("select count(*) from appointments a join patients p on p.id=a.patient_id where p.phone='0599000111' and a.source='public' and a.status='booked'") == "1")
    pg.goto(f"{BASE}/c/demo?day={DAY}")
    check("بعد الحجز الخانة اختفت", card(pg, "د. سامر").get_by_role("link", name="احجز الساعة 08:00").count() == 0)

    pick(pg, "د. سامر", "08:15")
    submit(pg, "سامي علي حسن عودة", "0599000111")
    check("نفس المريض عند نفس الدكتور مرة ثانية → مرفوض", "عندك موعد عند هالدكتور" in (pg.locator(".err").text_content() or ""))

    # سباق: اثنين فاتحين نفس الخانة، الأول بيحجز
    a, c2 = newpage(True), newpage(True)
    pick(a, "د. ليلى", "08:30"); pick(c2, "د. ليلى", "08:30")
    submit(a, "أول واحد حجز الخانة", "0599000222")
    submit(c2, "ثاني واحد متأخر شوي", "0599000333")
    check("الثاني بياخد رسالة إنه الوقت انحجز", "انحجز" in (c2.locator(".err").text_content() or "") and c2.locator("#name").count() == 0)

    # حد الرقم: 3 مواعيد جاية
    fam = newpage(True)
    for doc, nm in (("د. عمر", "فرد أول عيلة واحدة"), ("د. هالة", "فرد ثاني عيلة واحدة"), ("د. نبيل", "فرد ثالث عيلة واحدة")):
        pick(fam, doc, "09:00"); submit(fam, nm, "0599000444")
    pick(fam, "د. رنا", "09:00"); submit(fam, "فرد رابع عيلة واحدة", "0599000444")
    check("الحجز الرابع لنفس الرقم → مرفوض", "٣ مواعيد" in (fam.locator(".err").text_content() or ""))

    # حد الجهاز: 5 بالساعة
    spam = newpage(True)
    for i in range(5):
        pick(spam, "د. باسل", "10:00"); spam.evaluate("document.querySelector('#name').removeAttribute('minlength')")
        submit(spam, "اسم ناقص", f"05990010{i:02d}")
    pick(spam, "د. باسل", "10:15"); submit(spam, "اسم كامل صحيح هلق", "0599001099")
    check("المحاولة السادسة من نفس الجهاز → محاولات كثيرة", "محاولات كثيرة" in (spam.locator(".err").text_content() or ""))
    check("الجهاز إله كوكي httpOnly", any(ck["name"] == "iy_dev" and ck["httpOnly"] for ck in spam.context.cookies()))

    # IP من الوكيل بينسجل
    ipp = newpage(True, {"x-forwarded-for": "203.0.113.7, 10.0.0.1"})
    pick(ipp, "د. مها", "11:00"); submit(ipp, "زائر من شبكة معروفة", "0599000555")
    check("أول IP من x-forwarded-for بينسجل مع المحاولة", sql("select count(*) from public_booking_attempts where ip='203.0.113.7'") == "1")

    # التلاعب: دكتور من عيادة ثانية بالرابط
    other = sql("select id from doctors where full_name='د. غريب'")
    t_iso = sql(f"select to_char((('{DAY}'::date + time '10:00') at time zone 'Asia/Hebron') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.000\"Z\"')")
    pg.goto(f"{BASE}/c/demo?day={DAY}&doctor={other}&t={t_iso}")
    check("دكتور عيادة ثانية ما بيفتح نموذج", pg.locator("#name").count() == 0)
    pick(pg, "د. وسام", "12:00")
    pg.fill("#name", "محاولة تلاعب بالدكتور هون"); pg.fill("#phone", "0599000666")
    # التزوير والإرسال بنفس اللحظة
    act(pg, lambda: pg.evaluate(f"() => {{ const i = document.querySelector('input[name=doctor]'); i.value = '{other}'; i.form.requestSubmit(); }}"))
    check("تلاعب بالنموذج لدكتور عيادة ثانية → مرفوض", "الدكتور مش متاح" in (pg.locator(".err").text_content() or "") and sql("select count(*) from patients where phone='0599000666'") == "0")

    # الاستقبال بيشوف حجز الصفحة مميّز
    rec = newpage()
    rec.goto(BASE + "/login"); rec.fill("#username", "reception"); rec.fill("#password", "Recep-2026!")
    act(rec, lambda: rec.click("button[type=submit]"))
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={DAY}")
    check("الاستقبال بيشوف «من الصفحة» على الحجز", rec.locator(".row", has_text="سامي علي حسن عودة").get_by_text("من الصفحة").count() == 1)
    rec.goto(BASE + "/admin/qr")
    check("الاستقبال ما بيفتح صفحة الكود", "/admin/qr" not in rec.url)

    # QR
    adm = newpage()
    adm.goto(BASE + "/login"); adm.fill("#username", "admin"); adm.fill("#password", "Admin-2026!")
    act(adm, lambda: adm.click("button[type=submit]"))
    adm.goto(BASE + "/admin")
    act(adm, lambda: adm.get_by_role("link", name="كود QR").click())
    check("صفحة الكود فيها QR", adm.locator(".poster-qr svg").count() == 1)
    check("الكود بيأشّر على صفحة المستوصف", "/c/demo" in (adm.locator(".poster-qr [role=img]").get_attribute("aria-label") or ""))
    check("تحذير إنه الرابط localhost", adm.get_by_text("localhost — بيشتغل بس").count() == 1)
    adm.emulate_media(media="print"); adm.screenshot(path="/tmp/qr_print.png", full_page=True)
    check("بالطباعة: الأزرار والتحذير مخفيين", not adm.get_by_role("button", name="طباعة").is_visible() and not adm.get_by_text("localhost — بيشتغل بس").is_visible())
    import cv2
    dec, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread("/tmp/qr_print.png"))
    check("الكود المطبوع بينقرأ وبيعطي رابط المستوصف", dec == "http://localhost:3000/c/demo", dec)
    adm.emulate_media(media="screen")

    m = newpage(True); m.goto(f"{BASE}/c/demo?day={DAY}")
    sw = m.evaluate("document.documentElement.scrollWidth")
    check("الصفحة العامة على الموبايل بلا تمرير أفقي", sw <= 392, str(sw))
    m.screenshot(path="/tmp/public_mobile.png", full_page=False)
    pick(m, "د. سامر", "08:30"); m.screenshot(path="/tmp/public_form.png", full_page=False)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
