# اختبار وظيفي لإعادة التصميم: البحث المركزي، نافذة الحجز، لوحة الموعد، التقويم (سحب)، الدور، الانتظار،
# شاشة صالة الانتظار، الوضع الليلي، القائمة على الموبايل، أرقام مركز القيادة، التقارير، المرضى. كله من الواجهة للقاعدة.
import sys, os, subprocess, re, json, urllib.request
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
    page.wait_for_function("p => location.href !== p", arg=prev, timeout=20000); page.wait_for_load_state()
def login(page, u, pw):
    page.context.clear_cookies(); page.goto(BASE + "/login"); page.fill("#username", u); page.fill("#password", pw)
    act(page, lambda: page.click("button[type=submit]"))
def search(page, q):
    inp = page.get_by_role("combobox", name="البحث المركزي"); inp.fill(q)
    page.wait_for_function("() => { const r = document.querySelector('#gs-res'); return r && r.getAttribute('aria-busy') === 'false' && !r.innerText.includes('عم يدوّر'); }", timeout=15000)
    page.wait_for_timeout(400)
    return page.locator("#gs-res").inner_text()

TODAY = sql("select (now() at time zone 'Asia/Hebron')::date::text")
TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
SAMER = sql("select id from doctors where full_name='د. سامر'")
BASIL = sql("select id from doctors where full_name='د. باسل'")
C1 = "10000000-0000-0000-0000-000000000001"
# عيلة على نفس الرقم
sql(f"insert into patients (clinic_id, phone, full_name) values ('{C1}', '0598124477', 'سلمى محمود أحمد سعيد')")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    ctx = b.new_context(viewport={"width": 1440, "height": 900}); pg = ctx.new_page()
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    login(pg, "reception", "Recep-2026!")
    pg.goto(BASE + "/dashboard")

    # ===== البحث =====
    t = search(pg, "خالد محمود أحمد سعيد"); check("بحث باسم المريض الكامل", "خالد محمود أحمد سعيد" in t and "المرضى" in t)
    t = search(pg, "دراغمة"); check("بحث بجزء من الاسم", "يوسف نبيل يوسف دراغمة" in t)
    t = search(pg, "8124477"); check("بحث بجزء من الرقم", "خالد محمود أحمد سعيد" in t)
    t = search(pg, "+970598124477"); check("بحث برقم بصيغة دولية (توحيد الأرقام)", "خالد محمود أحمد سعيد" in t)
    check("أفراد العيلة بيظهروا مع المريض", "سلمى محمود أحمد سعيد" in t)
    t = search(pg, "احمد"); check("الهمزات: «احمد» بتلاقي «أحمد»", "خالد محمود أحمد سعيد" in t)
    t = search(pg, "سامر"); check("بحث باسم الطبيب", "الأطباء" in t and "د. سامر" in t and "أقرب فاضي" in t)
    t = search(pg, "عيون"); check("بحث بالتخصص بيبيّن أطباءه", "التخصصات" in t and "د. باسل" in t)
    ref = sql(f"select upper(left(replace(a.id::text,'-',''),8)) from appointments a join patients p on p.id=a.patient_id where p.full_name='سعاد جمال راضي قاسم' order by a.starts_at limit 1")
    t = search(pg, "#" + ref); check("بحث برقم الحجز", ref in t and "سعاد جمال راضي قاسم" in t, t[:200])
    t = search(pg, "مريض عيادة ثانية"); check("ما في بيانات عيادة ثانية", "مريض عيادة ثانية فقط" not in t and "ما في نتائج" in t)
    t = search(pg, "هدى عماد"); check("بحث بقائمة الانتظار", "قائمة الانتظار" in t)
    # تتابع سريع: آخر عبارة بس
    inp = pg.get_by_role("combobox", name="البحث المركزي")
    inp.fill("خالد"); pg.wait_for_timeout(60); inp.fill("ليلى حسن")
    t = search(pg, "ليلى حسن محمد"); check("بحث سريع متتابع بلا نتائج قديمة", "ليلى حسن محمد عودة" in t and "خالد محمود" not in t)
    # كيبورد
    inp.fill(""); pg.keyboard.press("Escape")
    pg.keyboard.press("Control+k"); check("Ctrl+K بيركّز على البحث", pg.evaluate("document.activeElement.getAttribute('aria-label')") == "البحث المركزي")
    search(pg, "خالد محمود")
    pg.keyboard.press("Escape"); check("Escape بيسكّر النتائج", pg.locator("#gs-res").count() == 0)
    search(pg, "خالد محمود"); pg.keyboard.press("ArrowDown"); pg.keyboard.press("ArrowUp")
    act(pg, lambda: pg.keyboard.press("Enter")); check("Enter بيفتح النتيجة المختارة", "/patients?id=" in pg.url, pg.url)
    # صلاحيات
    doc = b.new_context().new_page(); login(doc, "dr.samer", "Samer-2026!")
    r = doc.request.get(BASE + "/api/search?q=خالد"); check("الدكتور ممنوع من البحث المركزي (403)", r.status == 403, str(r.status))
    other = b.new_context().new_page(); login(other, "other", "Other-2026!")
    r = other.request.get(BASE + "/api/search?q=" + "خالد"); j = r.json()
    check("حساب عيادة ثانية ما بيلاقي مرضى العيادة الأولى", r.status == 200 and len(j["patients"]) == 0 and len(j["appointments"]) == 0)
    r = pg.context.request.get(BASE + "/api/search?q=خالد"); check("النتائج ما بتنخزن بكاش مشترك", "no-store" in r.headers.get("cache-control", ""))
    check("بدون دخول → 401", urllib.request.Request(BASE) and pg.evaluate("fetch('/api/search?q=xx',{credentials:'omit'}).then(r=>r.status)") == 401)

    # ===== نافذة الحجز =====
    pg.goto(BASE + "/dashboard")
    pg.get_by_role("button", name="حجز موعد جديد").click()
    dlg = pg.get_by_role("dialog", name="حجز موعد جديد")
    check("نافذة الحجز بتنفتح", dlg.count() == 1)
    dlg.locator("#bk-doc").select_option(BASIL); dlg.locator("#bk-day").fill(TOM)
    dlg.get_by_role("radio").first.wait_for(timeout=10000)
    first_slot = dlg.get_by_role("radio").first.inner_text()
    dlg.get_by_role("radio").first.click()
    dlg.locator("#bk-name").fill("نادر سمير خالد عيسى"); dlg.locator("#bk-phone").fill("0597770001"); dlg.locator("#bk-note").fill("أول زيارة")
    dlg.get_by_role("button", name="تأكيد الحجز").click()
    dlg.get_by_text("انحجز الموعد وانحفظ بالقاعدة").wait_for(timeout=15000)
    row = sql(f"select d.full_name||'|'||a.admin_note||'|'||to_char(a.starts_at at time zone 'Asia/Hebron','HH24:MI') from appointments a join patients p on p.id=a.patient_id join doctors d on d.id=a.doctor_id where p.full_name='نادر سمير خالد عيسى'")
    check("الحجز انحفظ بالقاعدة مع الملاحظة والوقت الصح", row == f"د. باسل|أول زيارة|{first_slot}", row)
    check("بعد الحجز في واتساب ونسخ رابط", dlg.get_by_role("link", name="فتح واتساب").count() == 1 and dlg.get_by_role("button", name="نسخ رابط المريض").count() == 1)
    dlg.get_by_role("button", name="نسخ رابط المريض").click(); dlg.get_by_label("رابط المريض").wait_for(timeout=10000)
    check("رابط المريض بيطلع", "/p/" in dlg.get_by_label("رابط المريض").input_value())
    # حجز مزدوج لنفس الخانة من جهاز ثاني (النافذة لسا قديمة)
    pg2 = ctx.new_page(); pg2.goto(BASE + "/dashboard"); pg2.get_by_role("button", name="حجز موعد جديد").click()
    d2 = pg2.get_by_role("dialog", name="حجز موعد جديد")
    dlg.get_by_role("button", name="حجز آخر").click()
    d2.locator("#bk-doc").select_option(BASIL); d2.locator("#bk-day").fill(TOM); d2.get_by_role("radio").first.wait_for()
    # نخلّي الجهاز الثاني يحجز الخانة اللي بعدها، والأول يحاول نفس الخانة بنفس اللحظة
    s2 = d2.get_by_role("radio").first.inner_text(); d2.get_by_role("radio").first.click()
    dlg.get_by_role("radio").first.wait_for();
    dlg.locator("#bk-doc").select_option(BASIL); dlg.locator("#bk-day").fill(TOM); dlg.get_by_role("radio", name=s2).wait_for()
    dlg.get_by_role("radio", name=s2).click()
    for d_, n_, ph in [(d2, "مازن سمير خالد عيسى", "0597770002"), (dlg, "رامي سمير خالد عيسى", "0597770003")]:
        d_.locator("#bk-name").fill(n_); d_.locator("#bk-phone").fill(ph)
    d2.get_by_role("button", name="تأكيد الحجز").click(); dlg.get_by_role("button", name="تأكيد الحجز").click()
    pg.wait_for_timeout(3000)
    n = sql(f"select count(*) from appointments where doctor_id='{BASIL}' and status<>'cancelled' and to_char(starts_at at time zone 'Asia/Hebron','YYYY-MM-DD HH24:MI') = '{TOM} {s2}'")
    check("حجز مزدوج من جهازين → واحد بس", n == "1", n)
    check("الجهاز الخسران بيشوف سبب الرفض", dlg.locator(".err").count() + d2.locator(".err").count() == 1)
    pg2.close()

    # ===== لوحة الموعد =====
    aid = sql(f"select a.id from appointments a join patients p on p.id=a.patient_id where p.full_name='نادر سمير خالد عيسى'")
    pg.goto(f"{BASE}/reception?doctor={BASIL}&day={TOM}&appt={aid}")
    dr = pg.get_by_role("dialog", name="تفاصيل الموعد")
    check("لوحة التفاصيل بتنفتح جنب الصفحة", dr.count() == 1 and "نادر سمير خالد عيسى" in dr.inner_text() and "#" in dr.inner_text())
    pg.wait_for_load_state("networkidle"); dr.locator("#ad-note").fill(""); dr.locator("#ad-note").fill("بدو تقرير")
    act(pg, lambda: dr.get_by_role("button", name="احفظ الملاحظة").click())
    check("حفظ ملاحظة إدارية", sql(f"select admin_note from appointments where id='{aid}'") == "بدو تقرير")
    dr = pg.get_by_role("dialog", name="تفاصيل الموعد")
    dr.locator("summary", has_text="تأجيل / نقل").click(); dr.locator("#mv-at").fill("13:30")
    act(pg, lambda: dr.get_by_role("button", name="انقل").click())
    check("نقل الموعد لوقت ثاني من اللوحة", sql(f"select to_char(starts_at at time zone 'Asia/Hebron','HH24:MI') from appointments where id='{aid}'") == "13:30")
    dr = pg.get_by_role("dialog", name="تفاصيل الموعد")
    dr.locator("summary", has_text="تأجيل / نقل").click(); dr.locator("#mv-at").fill("23:00")
    act(pg, lambda: dr.get_by_role("button", name="انقل").click())
    check("نقل لبرّا الدوام → مرفوض وبيضل مكانه", "برّا دوام" in (pg.locator(".err").first.text_content() or "") and sql(f"select to_char(starts_at at time zone 'Asia/Hebron','HH24:MI') from appointments where id='{aid}'") == "13:30")
    check("سجل الموعد بيبيّن النقل", "انتقل الموعد" in pg.get_by_role("dialog", name="تفاصيل الموعد").inner_text())

    # ===== التقويم: سحب وإفلات =====
    pg.goto(f"{BASE}/calendar?day={TOM}&doctor={BASIL}")
    ev = pg.locator("a.cal-ev", has_text="نادر سمير خالد عيسى")
    check("الموعد ظاهر بالتقويم", ev.count() == 1)
    target = pg.locator(f"a.cal-free[aria-label='احجز د. باسل الساعة 12:00']")
    ev.drag_to(target)
    pg.get_by_text("انتقل الموعد وانحفظ").wait_for(timeout=15000)
    check("سحب الموعد لوقت فاضي بينقله بالقاعدة", sql(f"select to_char(starts_at at time zone 'Asia/Hebron','HH24:MI') from appointments where id='{aid}'") == "12:00")
    # سحب لخانة صارت محجوزة (حجز من وراه) → رفض ويرجع
    pg.goto(f"{BASE}/calendar?day={TOM}&doctor={BASIL}")
    free = pg.locator("a.cal-free[aria-label='احجز د. باسل الساعة 12:30']")
    sql(f"insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) select '{C1}', '{BASIL}', id, ('{TOM}'::date + time '12:30') at time zone 'Asia/Hebron', ('{TOM}'::date + time '12:45') at time zone 'Asia/Hebron' from patients where full_name='رنا سامي عبد الله حسن'")
    pg.locator("a.cal-ev", has_text="نادر سمير خالد عيسى").drag_to(free)
    pg.locator(".err", has_text="ما انتقل").wait_for(timeout=15000)
    check("سحب لوقت محجوز → رفض والموعد بمكانه", sql(f"select to_char(starts_at at time zone 'Asia/Hebron','HH24:MI') from appointments where id='{aid}'") == "12:00")
    check("التقويم فيه دليل ألوان", pg.get_by_label("دليل الألوان").count() == 1)
    pg.goto(f"{BASE}/calendar?view=week&doctor={SAMER}&day={TODAY}")
    check("عرض الأسبوع: ٧ أعمدة", pg.locator(".cal-col").count() == 7)
    pg.goto(f"{BASE}/calendar?view=month&day={TODAY}")
    check("عرض الشهر", pg.locator(".month a").count() == 42)

    # ===== الدور =====
    ids = sql(f"select string_agg(id::text, ',' order by starts_at) from appointments where doctor_id='{SAMER}' and (starts_at at time zone 'Asia/Hebron')::date = '{TODAY}' and status='booked'").split(",")[:2]
    pg.goto(f"{BASE}/queue?doctor={SAMER}")
    for i in ids:
        nm = sql(f"select p.full_name from appointments a join patients p on p.id=a.patient_id where a.id='{i}'")
        act(pg, lambda: pg.get_by_role("button", name=f"سجّل وصول {nm}").click())
    q = sql(f"select string_agg(id::text||':'||queue_no, ',' order by queue_no) from appointments where id in ('{ids[0]}','{ids[1]}')")
    check("تسجيل وصول مريضين من شاشة الدور", q.count(":") == 2 and sql(f"select count(*) from appointments where id in ('{ids[0]}','{ids[1]}') and arrived_at is not null") == "2")
    second = sql(f"select p.full_name from appointments a join patients p on p.id=a.patient_id where a.id='{ids[1]}'")
    act(pg, lambda: pg.get_by_role("button", name=f"قدّم {second}").click())
    check("تعديل ترتيب الدور", sql(f"select queue_no from appointments where id='{ids[1]}'") < sql(f"select queue_no from appointments where id='{ids[0]}'") and sql("select count(*) from audit_logs where action='queue_reordered'") == "1")
    act(pg, lambda: pg.get_by_role("button", name="نادي أول واحد").click())
    check("النداء بياخد الأول حسب الترتيب الجديد", sql(f"select status from appointments where id='{ids[1]}'") == "in_room" and sql(f"select called_at is not null from appointments where id='{ids[1]}'") == "t")
    act(pg, lambda: pg.get_by_role("button", name="سجّل تأخير ١٥ د").click())
    check("الاستقبال بيسجل تأخير الطبيب", sql(f"select state from doctors where id='{SAMER}'") == "late")

    # ===== شاشة صالة الانتظار =====
    adm = b.new_context(viewport={"width": 1366, "height": 900}).new_page(); login(adm, "admin", "Admin-2026!")
    adm.goto(BASE + "/admin/tv"); act(adm, lambda: adm.get_by_role("button", name="اعمل رابط للشاشة").click())
    tvurl = adm.get_by_label("رابط الشاشة").input_value(); tok = tvurl.rsplit("/", 1)[1]
    tv = b.new_context(viewport={"width": 1920, "height": 1080}).new_page(); tv.goto(f"{BASE}/tv/{tok}")
    tv.locator(".tv-now").first.wait_for(timeout=10000); tv.wait_for_timeout(800)
    html = tv.content(); data = tv.request.get(f"{BASE}/tv/{tok}/data").text()
    pnames = sql(f"select string_agg(full_name, '|') from patients where clinic_id='{C1}'").split("|")
    phones = sql(f"select string_agg(phone, '|') from patients where clinic_id='{C1}'").split("|")
    check("شاشة الانتظار بتعرض رقم الدور الحالي", "د. سامر" in html and tv.locator(".tv-now").first.inner_text().strip() not in ("", "—"))
    check("شاشة الانتظار بلا أسماء كاملة", not any(n in html or n in data for n in pnames))
    check("شاشة الانتظار بلا أسماء عائلات", not any(" ".join(n.split()[1:]) in data for n in pnames if len(n.split()) > 1))
    check("شاشة الانتظار بلا أرقام هواتف", not any(ph in html or ph in data for ph in phones))
    tv.screenshot(path="/tmp/tv.png")
    check("رابط شاشة غلط → مرفوض", tv.request.get(f"{BASE}/tv/{'0'*48}/data").status == 404)

    # ===== قائمة الانتظار =====
    pg.goto(BASE + "/waitlist")
    pg.locator("#an").fill("كريم فادي سامي حمدان"); pg.locator("#ap").fill("0597770010"); pg.locator("#ad").select_option(BASIL)
    act(pg, lambda: pg.get_by_role("button", name="أضف", exact=True).click())
    check("إضافة لقائمة الانتظار", sql("select count(*) from waiting_list w join patients p on p.id=w.patient_id where p.full_name='كريم فادي سامي حمدان' and w.status='waiting'") == "1")
    act(pg, lambda: pg.get_by_role("button", name="شيل كريم فادي سامي حمدان من القائمة").click())
    check("شيل من القائمة", sql("select status from waiting_list w join patients p on p.id=w.patient_id where p.full_name='كريم فادي سامي حمدان'") == "left")

    # ===== المرضى =====
    pid = sql("select id from patients where full_name='سلمى محمود أحمد سعيد'")
    pg.goto(f"{BASE}/patients?id={pid}")
    check("ملف المريض بيبيّن العيلة على نفس الرقم", "خالد محمود أحمد سعيد" in pg.get_by_label("تفاصيل المريض").inner_text())
    pg.locator("summary", has_text="تعديل بيانات التواصل").click(); pg.locator("#ep").fill("0597770099")
    act(pg, lambda: pg.get_by_role("button", name="احفظ", exact=True).click())
    check("تعديل رقم المريض + تدقيق", sql(f"select phone from patients where id='{pid}'") == "0597770099" and sql("select count(*) from audit_logs where action='patient_updated'") == "1")

    # ===== مركز القيادة: الأرقام من القاعدة =====
    pg.goto(BASE + "/dashboard")
    kp = pg.get_by_label("الأرقام الرئيسية").inner_text()
    tr = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
    total = sql(f"select count(*) from appointments where clinic_id='{C1}' and status<>'cancelled' and (starts_at at time zone 'Asia/Hebron')::date='{TODAY}'")
    check("رقم «مواعيد اليوم» = القاعدة", f"مواعيد اليوم\n{total}" in kp.translate(tr), kp[:80])
    check("«داخل المعاينة» = ١", "داخل المعاينة\n1" in kp.translate(tr))
    check("المخطط الدائري فيه فئات غير متداخلة", pg.get_by_label("جدول اليوم").locator("ul.legend li").count() == 6)
    check("بطاقات الأطباء بحالة «يعاين الآن»", pg.locator("article[aria-label='بطاقة د. سامر']").get_by_text("يعاين الآن").count() + pg.locator("article[aria-label='بطاقة د. سامر']").get_by_text("متأخر").count() >= 1)
    act(pg, lambda: pg.get_by_role("link", name=re.compile("داخل المعاينة")).first.click())
    check("الضغط على بطاقة بيفتح قائمتها", pg.get_by_label("داخل المعاينة").count() >= 1 and "list=in_room" in pg.url)

    # ===== التقارير =====
    adm.goto(BASE + "/reports")
    check("التقارير بتفتح للمدير", adm.get_by_role("heading", name="التقارير والأداء").count() == 1 and adm.get_by_label("أداء جدول كل طبيب").count() == 1)
    pg.goto(BASE + "/reports"); check("الاستقبال ما بيفتح التقارير", "/reports" not in pg.url)

    # ===== الوضع الليلي والموبايل =====
    pg.goto(BASE + "/dashboard"); pg.get_by_role("button", name="الوضع الليلي").click()
    pg.reload(); check("الوضع الليلي بيضل بعد التحديث", pg.evaluate("document.documentElement.dataset.theme") == "dark")
    pg.screenshot(path="/tmp/dark.png")
    pg.get_by_role("button", name="الوضع النهاري").click()
    mob = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page(); login(mob, "reception", "Recep-2026!")
    mob.goto(BASE + "/dashboard")
    check("على الموبايل القائمة مخفية", not mob.get_by_role("link", name="تقويم المواعيد").is_visible())
    mob.get_by_role("button", name="افتح القائمة").click(); mob.wait_for_timeout(400)
    check("زر القائمة بيفتحها", mob.get_by_role("link", name="تقويم المواعيد").is_visible())
    check("الموبايل بلا تمرير أفقي", mob.evaluate("document.documentElement.scrollWidth") <= 392)
    check("ما في أخطاء JavaScript بالصفحات", not errors, "; ".join(errors[:3]))
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
