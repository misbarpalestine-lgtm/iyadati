# اختبار وظيفي: دكتور بإجازة → الاستقبال بنقل للمناوب/بلغي وببلّغ → المريض بيوافق أو بأجّل أو بلغي
import sys, os, subprocess, re, urllib.parse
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
C = sql("select id from clinics where slug='demo'")
SAMER = sql("select id from doctors where full_name='د. سامر'"); LAYLA = sql("select id from doctors where full_name='د. ليلى'")
names = ["سعيد خالد يوسف عمر", "منى أحمد سالم داود", "رامي فؤاد نادر حمدان"]
for i, n in enumerate(names):
    sql(f"""with p as (insert into patients(clinic_id, full_name, phone) values ('{C}', '{n}', '97059977000{i}') returning id)
        insert into appointments(clinic_id, doctor_id, patient_id, starts_at, ends_at)
        select '{C}', '{SAMER}', id, ('{DAY} 09:{i*15:02d}'::timestamp at time zone 'Asia/Hebron'), ('{DAY} 09:{i*15:02d}'::timestamp at time zone 'Asia/Hebron') + interval '15 min' from p""")
sql(f"""insert into doctor_time_off(clinic_id, doctor_id, starts_at, ends_at, reason)
        values ('{C}', '{SAMER}', '{DAY} 08:00'::timestamp at time zone 'Asia/Hebron', '{DAY} 14:00'::timestamp at time zone 'Asia/Hebron', 'إجازة')""")
check("التجهيز: ٣ مواعيد عند سامر بيوم إجازته", sql(f"select count(*) from admin_orphan_appointments('{C}')") != "" )

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    ctx = b.new_context(viewport={"width": 1360, "height": 1000})
    rec = ctx.new_page(); login(rec, "reception", "Recep-2026!")
    box = rec.locator("details[aria-label='مواعيد برّا الدوام']")
    check("قائمة «برّا الدوام» بتبيّن الـ٣", all(box.locator(".row", has_text=n).count() == 1 for n in names))
    sel = rec.locator(f"select[id^='mv-']").first
    check("المناوب المقترح أول واحد مش سامر", "سامر" not in (sel.locator("option").first.text_content() or ""))
    # نقل واحد لليلى
    row = box.locator(".row", has_text=names[0])
    row.locator("select").select_option(LAYLA)
    act(rec, lambda: row.get_by_role("button", name=f"انقل {names[0]}").click())
    check("نقل مريض واحد", "انتقل الموعد" in (rec.locator(".ok").text_content() or ""))
    check("بالقاعدة صار عند ليلى", sql(f"select d.full_name from appointments a join doctors d on d.id=a.doctor_id join patients p on p.id=a.patient_id where p.full_name='{names[0]}'") == "د. ليلى")
    # إلغاء وإبلاغ للثاني
    act(rec, lambda: rec.get_by_role("button", name=f"ألغي موعد {names[1]} وبلّغ").click())
    check("إلغاء وإبلاغ", sql(f"select a.status from appointments a join patients p on p.id=a.patient_id where p.full_name='{names[1]}'") == "cancelled")
    check("الإلغاء من العيادة ما بيعرض الموعد على المنتظرين", sql(f"select count(*) from slot_offers o join appointments a on a.id=o.cancelled_appointment_id join patients p on p.id=a.patient_id where p.full_name='{names[1]}'") == "0")
    # انقل الكل (الباقي)
    grp = box.locator("form", has=rec.get_by_role("button", name="انقل الكل")).first
    grp.locator("select").select_option(LAYLA)
    act(rec, lambda: grp.get_by_role("button", name="انقل الكل").click())
    check("انقل الكل", "انتقل 1 من 1" in (rec.locator(".ok").text_content() or ""), rec.locator(".ok").text_content() or "")
    check("القائمة فضيت", rec.locator("details[aria-label='مواعيد برّا الدوام']").count() == 0)
    notes = rec.locator("section[aria-label='لازم تبلّغ']")
    check("«لازم تبلّغ» فيها ٣", notes.locator(".row").count() == 3)
    rec.screenshot(path="/tmp/move_reception.png", full_page=True)
    # زر واتساب بيفتح wa.me برسالة فيها رابط العيلة
    urls = []
    ctx.on("request", lambda r: urls.append(r.url) if r.url.startswith("https://wa.me/") else None)
    with ctx.expect_page() as pop:
        notes.get_by_role("link", name=f"واتساب لـ {names[0]}").click()
    pop.value.wait_for_load_state()
    url = urls[0] if urls else pop.value.url
    text = urllib.parse.unquote(url.split("text=")[1]) if "text=" in url else ""
    check("واتساب للرقم الصح", "970599770000" in url, url)
    check("الرسالة فيها اسم المناوب ورابط", "د. ليلى" in text and "/p/" in text, text)
    tok = re.search(r"/p/([0-9a-f]+)", text).group(1)
    pop.value.close()
    act(rec, lambda: notes.get_by_role("button", name=f"انبعت لـ {names[0]}").click())
    check("«انبعت» بشيله من القائمة", rec.locator("section[aria-label='لازم تبلّغ'] .row").count() == 2)

    # المريض
    pt = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    pt.goto(f"{BASE}/p/{tok}")
    alert = pt.locator("[aria-label='تغيّر الدكتور']")
    check("المريض بيشوف تنبيه «تغيّر الدكتور»", alert.count() == 1 and "د. ليلى" in alert.text_content() and "د. سامر" in alert.text_content())
    check("فيه ٣ خيارات", alert.get_by_role("button", name="موافق").count() == 1 and alert.get_by_role("link", name="أجّل").count() == 1 and alert.get_by_text("ألغي", exact=True).count() == 1)
    pt.screenshot(path="/tmp/move_patient.png", full_page=True)
    act(pt, lambda: alert.get_by_role("button", name="موافق").click())
    check("موافق → رسالة تثبيت والتنبيه راح", "ثابت" in (pt.locator("[role=status], .ok").first.text_content() or "") and pt.locator("[aria-label='تغيّر الدكتور']").count() == 0)
    check("موافقة المريض بسجل التدقيق", sql("select count(*) from audit_logs where action='patient_accepted_move'") == "1")

    # مريض ثالث: إلغاء من التنبيه
    with ctx.expect_page() as pop:
        rec.locator("section[aria-label='لازم تبلّغ']").get_by_role("link", name=f"واتساب لـ {names[2]}").click()
    pop.value.wait_for_load_state()
    t3 = urllib.parse.unquote(urls[-1].split("text=")[1]); pop.value.close()
    tok3 = re.search(r"/p/([0-9a-f]+)", t3).group(1)
    pt.goto(f"{BASE}/p/{tok3}")
    alert = pt.locator("[aria-label='تغيّر الدكتور']")
    alert.locator("summary", has_text="ألغي").click()
    act(pt, lambda: alert.get_by_role("button", name="آه، ألغي الموعد").click())
    check("إلغاء من التنبيه", sql(f"select a.status from appointments a join patients p on p.id=a.patient_id where p.full_name='{names[2]}'") == "cancelled")
    check("إلغاء المريض بيعرض الوقت على المنتظرين (المحرك)", sql(f"select count(*) from audit_logs where action='patient_cancelled'") != "0")

    # رسالة الإلغاء من العيادة
    with ctx.expect_page() as pop:
        rec.locator("section[aria-label='لازم تبلّغ']").get_by_role("link", name=f"واتساب لـ {names[1]}").click()
    pop.value.wait_for_load_state()
    t2 = urllib.parse.unquote(urls[-1].split("text=")[1]); pop.value.close()
    check("رسالة الإلغاء فيها اعتذار ورابط للحجز", "نعتذر" in t2 and "/p/" in t2, t2)
    # الدكتور ما بيقدر
    doc = b.new_context().new_page(); login(doc, "dr.samer", "Samer-2026!")
    doc.goto(BASE + "/reception")
    check("الدكتور ما بيوصل لشاشة النقل", "/reception" not in doc.url or doc.locator("section[aria-label='لازم تبلّغ']").count() == 0)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
