import sys
# اختبار وظيفي من الواجهة لشاشة الاستقبال (المرحلة 2).
# يشتغل على iyadati_dev بعد `npm run seed` والتطبيق شغّال على :3000
import re, sys, subprocess
from playwright.sync_api import sync_playwright
import os; sys.path.insert(0, os.path.dirname(__file__)); from harness import patch_browser

BASE = "http://localhost:3000"
U1, U2 = "00000000-0000-0000-0000-0000000000a1", "00000000-0000-0000-0000-0000000000b2"
results = []
def check(name, ok, extra=""):
    results.append(ok); print(("PASS" if ok else "FAIL") + ": " + name + (f" ({extra})" if extra and not ok else ""))

def sql(q):
    return subprocess.run(["psql", "-h", "/tmp", "-U", "postgres", "-d", "iyadati_dev", "-tAc", q], capture_output=True, text=True).stdout.strip()

def act(page, click):
    """بيمسح رسالة سابقة، بيكبس، وبيستنى رسالة النتيجة الجديدة."""
    prev = page.url
    click()
    page.wait_for_function("p => location.href !== p", arg=prev, timeout=15000)
    page.wait_for_selector(".ok, .err", timeout=15000)

CREDS = {U1: ("reception", "Recep-2026!"), U2: ("other", "Other-2026!")}
def login(page, uid):
    page.goto(BASE + "/login")
    page.fill("#username", CREDS[uid][0]); page.fill("#password", CREDS[uid][1])
    page.click("button[type=submit]")
    page.wait_for_url("**/reception**")

SAMER = sql("select id from doctors where full_name='د. سامر'")
TOMORROW = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    ctx = b.new_context(viewport={"width": 1360, "height": 900}, locale="ar")
    page = ctx.new_page()

    page.goto(BASE + "/reception")
    check("بدون دخول بيحوّل لصفحة الدخول", "/login" in page.url)

    login(page, U1)
    check("10 دكاترة بالتبويبات", page.locator("nav.tabs a").count() == 10)
    page.goto(f"{BASE}/reception?doctor={SAMER}")
    booked = page.locator(".pill.s-booked").count()
    today_has_sched = sql("select count(*) from schedules where doctor_id='%s' and weekday=extract(dow from (now() at time zone 'Asia/Hebron')::date)" % SAMER) != "0"
    check("مواعيد اليوم ظاهرة (6)" if today_has_sched else "مواعيد اليوم ظاهرة (6, حتى بيوم بلا دوام)", booked == 6, f"booked={booked}")
    page.screenshot(path="/tmp/reception_desktop.png", full_page=True)

    # ---- يوم بكرا: حجز، خطأ، وصول، إلغاء + محرك ----
    page.goto(f"{BASE}/reception?doctor={SAMER}&day={TOMORROW}")
    free = page.locator("details").first
    free.locator("summary").click()
    free.locator("input[name=name]").fill("محمد علي")
    free.locator("input[name=phone]").fill("0599888777")
    act(page, lambda: free.locator("button[type=submit]").click())
    check("اسم مش رباعي → رسالة خطأ", "الاسم رباعي" in (page.locator(".err").text_content() or ""))

    free = page.locator("details").first
    free.locator("summary").click()
    free.locator("input[name=name]").fill("محمد علي حسن يوسف")
    free.locator("input[name=phone]").fill("059-988 8777")
    act(page, lambda: free.locator("button[type=submit]").click())
    check("حجز صحيح من الاستقبال", (page.locator(".ok").text_content() or "") == "انحجز الموعد")
    check("المريض الجديد ظاهر بالجدول", page.get_by_text("محمد علي حسن يوسف").count() == 1)

    row = page.locator(".row", has_text="خالد محمود أحمد سعيد")
    act(page, lambda: row.get_by_role("button", name="وصل").click())
    check("تسجيل وصول → رقم الدور 1", "رقم الدور 1" in (page.locator(".ok").text_content() or ""))
    check("رقم الدور ظاهر بالصف", page.locator(".row", has_text="خالد محمود أحمد سعيد").get_by_text("دور ١").count() == 1)

    act(page, lambda: page.locator(".row", has_text="خالد محمود أحمد سعيد").get_by_role("button", name="خلص").click())
    check("حضر → خلص", page.locator(".row", has_text="خالد محمود أحمد سعيد").get_by_text("خلص", exact=True).count() >= 1 and sql("select count(*) from appointments where status='done'") == "1")
    check("«ما إجا» مش ظاهر لموعد لسا وقته ما إجا", page.locator(".row", has_text="يوسف نبيل يوسف دراغمة").get_by_role("button", name="ما إجا").count() == 0)
    # موعد اليوم بوقت فات → «ما إجا»
    past_id = sql("""insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at)
       select '10000000-0000-0000-0000-000000000001', '%s', id, date_trunc('minute', now()) - interval '1 day', date_trunc('minute', now()) - interval '1 day' + interval '15 min'
       from patients where full_name='سعاد جمال راضي قاسم' returning id""" % SAMER).splitlines()[0]
    YDAY = sql("select ((now() - interval '1 day') at time zone 'Asia/Hebron')::date::text")
    page.goto(f"{BASE}/reception?doctor={SAMER}&day={YDAY}")
    check("يوم فات: ما في «وصل» ولا «إلغاء»", page.get_by_role("button", name="وصل").count() == 0 and page.get_by_role("button", name="إلغاء").count() == 0)
    act(page, lambda: page.locator(".row", has_text="سعاد جمال راضي قاسم").get_by_role("button", name="ما إجا").click())
    check("محجوز → ما إجا", sql(f"select status from appointments where id='{past_id}'") == "no_show")
    page.goto(f"{BASE}/reception?doctor={SAMER}&day={TOMORROW}")
    check("قائمة الانتظار فيها 2 بالترتيب", page.locator("section[aria-label='قائمة الانتظار'] .num").count() == 2)
    act(page, lambda: page.locator(".row", has_text="رنا سامي عبد الله حسن").get_by_role("button", name="إلغاء").click())
    check("الإلغاء بيجهّز عرض", "انجهّز عرض" in (page.locator(".ok").text_content() or ""))
    offer = page.locator(".offers-side .offer")
    check("العرض راح لأول منتظر (هدى)", offer.count() >= 1 and "هدى عماد خليل زيد" in offer.text_content())
    sent_btn = offer.get_by_role("button", name=re.compile("انبعت"))
    check("زر «انبعت» معطّل قبل فتح واتساب", sent_btn.is_disabled())

    page.evaluate("window.open = (u) => { window.__wa = u; return null; }")
    offer.get_by_role("button", name=re.compile("افتح واتساب")).click()
    page.wait_for_function("window.__wa")
    url = page.evaluate("window.__wa")
    check("رابط واتساب للرقم الصحيح بصيغة دولية", "wa.me/970599100001" in url or "api.whatsapp.com" in url and "970599100001" in url, url[:80])
    check("الرسالة فيها رابط المريض والعرض", "%2Fp%2F" in url or "/p/" in url)
    check("ما في مهلة قبل تأكيد الإرسال", sql("select count(*) from slot_offers where status='draft' and expires_at is null") == "1")
    act(page, lambda: sent_btn.click())
    check("بعد «انبعت» المهلة بلّشت", "باقي" in page.locator(".offers-side .offer").text_content())
    check("المهلة بالقاعدة 10 دقايق", sql("select round(extract(epoch from expires_at - sent_at)) from slot_offers where status='pending'") == "600")

    # ---- إضافة وشيل من الانتظار ----
    page.locator("#wn").fill("سلمى حسن سليم عرار"); page.locator("#wp").fill("0597771234")
    act(page, lambda: page.get_by_role("button", name="أضف").click())
    check("إضافة لقائمة الانتظار", page.locator("section[aria-label='قائمة الانتظار']").get_by_text("سلمى حسن سليم عرار").count() == 1)
    page.locator("#wn").fill("سلمى حسن سليم عرار"); page.locator("#wp").fill("0597771234")
    act(page, lambda: page.get_by_role("button", name="أضف").click())
    check("ما بينضاف مرتين لنفس اليوم", "أصلًا" in (page.locator(".err").text_content() or ""))
    act(page, lambda: page.get_by_role("button", name="شيل سلمى حسن سليم عرار").click())
    check("الشيل من القائمة", page.locator("section[aria-label='قائمة الانتظار']").get_by_text("سلمى حسن سليم عرار").count() == 0)

    # ---- عزل من الواجهة: موظف العيادة الثانية ----
    ctx2 = b.new_context(viewport={"width": 1360, "height": 900})
    p2 = ctx2.new_page(); login(p2, U2)
    check("B بيشوف دكتوره بس", p2.locator("nav.tabs a").count() == 1 and p2.get_by_text("د. سامر").count() == 0)
    p2.goto(f"{BASE}/reception?doctor={SAMER}&day={TOMORROW}")
    check("B ما بيفتح جدول دكتور A بتغيير الرابط", p2.get_by_text("خالد محمود أحمد سعيد").count() == 0 and p2.get_by_text("د. سامر").count() == 0)
    # تلاعب بالنموذج: إضافة لانتظار دكتور A
    p2.locator("#wn").fill("مخترق مخترق مخترق مخترق"); p2.locator("#wp").fill("0590000000")
    act(p2, lambda: p2.evaluate(f"""() => {{ const f = document.querySelector("form.inline-form");
        f.querySelector("input[name=doctor]").value = "{SAMER}";
        f.querySelector("input[name=clinic]").value = "10000000-0000-0000-0000-000000000001"; f.requestSubmit(); }}"""))
    check("B ما بيقدر يضيف لانتظار A بتلاعب بالنموذج", sql("select count(*) from patients where full_name='مخترق مخترق مخترق مخترق'") == "0" and p2.locator(".err").count() == 1)
    # تلاعب: إلغاء موعد A
    a_appt = sql(f"select a.id from appointments a join patients p on p.id=a.patient_id where p.full_name='يوسف نبيل يوسف دراغمة' and a.status='booked' limit 1")
    p2.goto(f"{BASE}/reception?day={TOMORROW}")
    # التزوير والإرسال بنفس اللحظة (عشان React ما يرجّع القيمة الأصلية قبل الإرسال)
    act(p2, lambda: p2.evaluate(f"""() => {{ const f=[...document.querySelectorAll('form')].find(f=>f.innerText.includes('إلغاء'));
        f.querySelector('input[name=id]').value='{a_appt}'; f.requestSubmit(f.querySelector('button')); }}"""))
    check("B بياخد رسالة رفض", "مش موجود" in (p2.locator(".err").text_content() or ""))
    check("B ما بيقدر يلغي موعد A بنموذج مزوّر", sql(f"select status from appointments where id='{a_appt}'") == "booked")

    # ---- موبايل ----
    m = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
    mp = m.new_page(); login(mp, U1); mp.goto(f"{BASE}/reception?doctor={SAMER}&day={TOMORROW}")
    sw = mp.evaluate("document.documentElement.scrollWidth")
    check("على الموبايل ما في تمرير أفقي للصفحة", sw <= 392, f"scrollWidth={sw}")
    check("على الموبايل العرض فوق الجدول", mp.locator(".offers-top .offer").is_visible() and not mp.locator(".offers-side .offer").is_visible())
    mp.screenshot(path="/tmp/reception_mobile.png", full_page=True)
    page.screenshot(path="/tmp/reception_tomorrow.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
