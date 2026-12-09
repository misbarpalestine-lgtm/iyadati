# اختبار وظيفي: دخول باسم وكلمة سر، شاشة الدكتور، شاشة المدير، الصلاحيات حسب الدور.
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
    page.wait_for_function("p => location.href !== p", arg=prev, timeout=15000)
def login(page, user, pw):
    page.context.clear_cookies()
    page.goto(BASE + "/login"); page.fill("#username", user); page.fill("#password", pw)
    prev = page.url; page.click("button[type=submit]")
    page.wait_for_function("p => location.href !== p", arg=prev, timeout=15000)
    page.wait_for_load_state()

SAMER = sql("select id from doctors where full_name='د. سامر'")
TODAY = sql("select ((now() at time zone 'Asia/Hebron')::date)::text")
# مواعيد د. سامر اليوم: خلّيها بالمستقبل القريب عشان «وصل» يكون متاح
sql(f"""update appointments a set starts_at = date_trunc('minute', now()) + ((row_number) * interval '15 min'), ends_at = date_trunc('minute', now()) + ((row_number) * interval '15 min') + interval '15 min'
       from (select id, row_number() over (order by starts_at) from appointments where doctor_id='{SAMER}' and (starts_at at time zone 'Asia/Hebron')::date = '{TODAY}') x where a.id = x.id""")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    def newpage(mobile=False):
        c = b.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1360, "height": 900}, is_mobile=mobile)
        return c.new_page()

    # ---- الدخول ----
    pg = newpage()
    login(pg, "reception", "غلط-غلط-غلط")
    check("كلمة سر غلط → رسالة عامة", "الاسم أو كلمة السر غلط" in (pg.locator(".err").text_content() or ""))
    login(pg, "nobody", "whatever-123")
    check("اسم مش موجود → نفس الرسالة (ما بنكشف مين موجود)", "الاسم أو كلمة السر غلط" in (pg.locator(".err").text_content() or ""))
    login(pg, "RECEPTION", "Recep-2026!")
    check("الاستقبال بيدخل (الاسم مش حساس للحروف الكبيرة)", "/reception" in pg.url)
    check("كلمة السر مخزنة scrypt مش نص", sql("select password_hash like 'scrypt$%' and password_hash not like '%Recep%' from staff_accounts where username='reception'") == "t")
    pg.goto(BASE + "/admin")
    check("الاستقبال ما بيفتح شاشة الحسابات", "/reception" in pg.url and "/admin" not in pg.url)
    pg.goto(BASE + "/doctor")
    check("الاستقبال ما بيفتح شاشة الدكتور", "/doctor" not in pg.url)
    rec = pg
    rec.goto(f"{BASE}/reception?doctor={SAMER}")
    rows = rec.locator(".row", has=rec.get_by_role("button", name="وصل"))
    names = [rows.nth(i).locator(".spacer").first.text_content().strip() for i in range(2)]
    for _ in range(2):
        act(rec, lambda: rec.locator(".row", has=rec.get_by_role("button", name="وصل")).nth(1 if _ == 0 else 0).get_by_role("button", name="وصل").click())

    # ---- الدكتور ----
    doc = newpage(mobile=True)
    login(doc, "dr.samer", "Samer-2026!")
    check("الدكتور بيدخل لشاشته", "/doctor" in doc.url)
    doc.goto(BASE + "/reception"); check("الدكتور ما بيفتح الاستقبال", "/doctor" in doc.url)
    doc.goto(BASE + "/admin"); check("الدكتور ما بيفتح الحسابات", "/doctor" in doc.url)
    check("ما في حدا جوّا بالبداية", doc.get_by_text("ما في حدا جوّا").count() == 1)
    first_q = sql(f"select p.full_name from appointments a join patients p on p.id=a.patient_id where a.doctor_id='{SAMER}' and a.status='arrived' order by a.queue_no limit 1")
    check("«الجاي» هو أول واحد بالدور", first_q in doc.locator("section[aria-label='التالي']").text_content())
    doc.get_by_role("button", name="نادي أول واحد").click(); doc.wait_for_selector("text=جوّا عندك هلأ")
    check("بعد النداء: أول الدور جوّا", first_q in doc.locator("section[aria-label='المريض الحالي']").text_content())
    rec.reload()
    check("الاستقبال بيشوف «جوّا»", rec.locator(".row", has_text=first_q).locator(".pill.s-in_room").count() == 1)
    doc.get_by_role("button", name="متأخر ١٠ د").click(); doc.wait_for_selector("text=معلَن للاستقبال: متأخر")
    rec.reload()
    check("الاستقبال بيشوف إنه الدكتور متأخر", rec.locator("nav.tabs a[aria-current=page]").get_by_text("متأخر").count() == 1)
    doc.get_by_role("button", name="خلّصت — نادي اللي بعده").click(); doc.wait_for_function("n => !document.querySelector(\"section[aria-label='المريض الحالي']\").innerText.includes(n)", arg=first_q)
    check("«خلّصت»: الأول خلص والثاني جوّا", sql(f"select string_agg(status, ',' order by queue_no) from appointments where doctor_id='{SAMER}' and queue_no is not null") == "done,in_room")
    check("النداء رجّع الدكتور متاح", doc.get_by_text("معلَن للاستقبال").count() == 0)
    sw = doc.evaluate("document.documentElement.scrollWidth")
    check("شاشة الدكتور على الموبايل بلا تمرير أفقي", sw <= 392, f"{sw}")
    doc.screenshot(path="/tmp/doctor_mobile.png", full_page=True)
    doc.get_by_role("button", name="خلّصت").click(); doc.wait_for_selector("text=ما في حدا جوّا")
    check("آخر واحد خلص → ما في حدا جوّا", sql(f"select count(*) from appointments where doctor_id='{SAMER}' and status='in_room'") == "0")

    # ---- المدير ----
    adm = newpage()
    login(adm, "admin", "Admin-2026!")
    adm.goto(BASE + "/admin")
    check("المدير بيفتح الحسابات", adm.get_by_role("heading", name="الحسابات").count() == 1)
    def create(user, pw, doctor_label=None, role="doctor"):
        adm.select_option("#nr", role)
        if doctor_label: adm.select_option("#nd", label=doctor_label)
        adm.fill("#nu", user); adm.fill("#np", pw)
        act(adm, lambda: adm.get_by_role("button", name="إنشاء").click())
    check("دكتور إله حساب مش ظاهر بقائمة الاختيار", adm.locator("#nd option", has_text="د. سامر").count() == 0)
    adm.evaluate("document.querySelector('#np').removeAttribute('minlength')")  # نختبر فحص الخادم مش المتصفح
    create("dr.hala", "short", "د. هالة · نسائية")
    check("كلمة سر قصيرة مرفوضة", "8 خانات" in (adm.locator(".err").text_content() or ""))
    create("dr.hala", "Hala-2026!", "د. هالة · نسائية")
    check("إنشاء حساب دكتور", "انعمل حساب dr.hala" in (adm.locator(".ok").text_content() or ""))
    create("DR.HALA", "Hala-2026!", "د. عمر · عظام")
    check("اسم مستخدم مكرر مرفوض", "مأخوذ" in (adm.locator(".err").text_content() or ""))
    create("rec2", "Recep2-2026!", role="reception")
    check("إنشاء حساب استقبال", "انعمل حساب rec2" in (adm.locator(".ok").text_content() or ""))

    hala = newpage(mobile=True)
    def change_pw(pg, cur, new, confirm=None):
        pg.fill("#current", cur); pg.fill("#next", new); pg.fill("#confirm", confirm or new)
        act(pg, lambda: pg.get_by_role("button", name="حفظ").click()); pg.wait_for_load_state()
    login(hala, "dr.hala", "Hala-2026!")
    check("أول دخول بحساب جديد → لازم يغيّر كلمة السر", "/change-password" in hala.url)
    hala.goto(BASE + "/doctor")
    check("ما بيقدر يفوت على شاشته قبل التغيير", "/change-password" in hala.url)
    change_pw(hala, "Hala-2026!", "Hala-2026!")
    check("ما بيقبل نفس الكلمة المؤقتة", "لازم تختلف" in (hala.locator(".err").text_content() or ""))
    change_pw(hala, "Hala-2026!", "Mine-Hala-9", "Mine-Hala-8")
    check("التأكيد لازم يطابق", "مش مطابق" in (hala.locator(".err").text_content() or ""))
    change_pw(hala, "wrong-current", "Mine-Hala-9")
    check("الحالية الغلط مرفوضة", "الحالية غلط" in (hala.locator(".err").text_content() or ""))
    change_pw(hala, "Hala-2026!", "Mine-Hala-9")
    check("بعد التغيير بيوصل لشاشته", "/doctor" in hala.url and "د. هالة" in hala.locator("header").text_content())
    login(hala, "dr.hala", "Hala-2026!")
    check("الكلمة المؤقتة بطلت تشتغل", "/login" in hala.url)
    login(hala, "dr.hala", "Mine-Hala-9")
    check("الكلمة اللي اختارها بتشتغل، بلا طلب تغيير", "/doctor" in hala.url)
    hala_uid = sql("select user_id from staff_accounts where username='dr.hala'")
    adm.fill(f"#r{hala_uid}", "NewHala-2026!")
    act(adm, lambda: adm.locator(".row", has_text="dr.hala").get_by_role("button", name="تغيير").click())
    hala.reload()
    check("تغيير كلمة السر بيطلّع الجلسة القديمة", "/login" in hala.url)
    login(hala, "dr.hala", "Hala-2026!")
    check("كلمة السر القديمة ما عادت تشتغل", "/login" in hala.url)
    login(hala, "dr.hala", "NewHala-2026!")
    check("بعد ما المدير غيّرها: لازم يغيّرها من جديد", "/change-password" in hala.url)
    change_pw(hala, "NewHala-2026!", "Mine-Hala-10")
    check("الجديدة اللي اختارها بتشتغل", "/doctor" in hala.url)
    act(adm, lambda: adm.get_by_role("button", name="تعطيل dr.hala").click())
    hala.reload()
    check("التعطيل بيطلّع الجلسة", "/login" in hala.url)
    login(hala, "dr.hala", "Mine-Hala-10")
    check("الحساب المعطّل ما بيدخل", "معطّل" in (hala.locator(".err").text_content() or ""))
    act(adm, lambda: adm.get_by_role("button", name="تفعيل dr.hala").click())

    # ---- القفل ----
    for i in range(5): login(hala, "dr.hala", f"wrong-pass-{i}")
    login(hala, "dr.hala", "Mine-Hala-10")
    check("بعد 5 محاولات غلط: مقفول حتى بالكلمة الصح", "مقفول" in (hala.locator(".err").text_content() or ""))
    adm.reload()
    check("المدير بيشوف إنه الحساب مقفول", adm.locator(".row", has_text="dr.hala").get_by_text("مقفول مؤقتًا").count() == 1)
    sql("update staff_accounts set locked_until = now() - interval '1 s' where username='dr.hala'")
    login(hala, "dr.hala", "wrong-again-1")
    check("بعد انتهاء القفل، غلطة وحدة ما بتقفله من جديد", sql("select failed_count = 1 and locked_until is null from staff_accounts where username='dr.hala'") == "t")
    login(hala, "dr.hala", "Mine-Hala-10")
    check("وبيدخل بالكلمة الصح", "/doctor" in hala.url)

    # ---- عزل المدير ----
    oth = newpage(); login(oth, "other", "Other-2026!")
    oth.goto(BASE + "/admin")
    check("استقبال عيادة ثانية ما بيفتح حسابات", "/admin" not in oth.url)
    check("حسابات المستوصف ما بتطلع لعيادة ثانية", sql("select count(*) from clinic_members m join staff_accounts s using(user_id) where s.username in ('dr.hala','rec2') and m.clinic_id='20000000-0000-0000-0000-000000000002'") == "0")

    # ---- خروج ----
    act(adm, lambda: adm.get_by_role("button", name="خروج").click())
    adm.goto(BASE + "/admin")
    check("بعد الخروج بيرجع للدخول", "/login" in adm.url)
    check("سجل التدقيق فيه إنشاء وتغيير وتعطيل وتغيير ذاتي", sql("select count(distinct action) from audit_logs where action in ('account_created','password_reset','account_disabled','account_enabled','password_changed_by_self')") == "5")
    adm2 = newpage(); login(adm2, "admin", "Admin-2026!"); adm2.goto(BASE + "/admin"); adm2.screenshot(path="/tmp/admin.png", full_page=True)
    sw = adm2.evaluate("document.documentElement.scrollWidth")
    check("شاشة الحسابات بلا تمرير أفقي (كمبيوتر)", sw <= 1362, f"{sw}")
    am = newpage(mobile=True); login(am, "admin", "Admin-2026!"); am.goto(BASE + "/admin")
    sw = am.evaluate("document.documentElement.scrollWidth")
    check("شاشة الحسابات بلا تمرير أفقي (موبايل)", sw <= 392, f"{sw}")
    am.screenshot(path="/tmp/admin_mobile.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
