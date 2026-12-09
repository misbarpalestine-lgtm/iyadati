# اختبار وظيفي: المختبر بيرفع تقرير → ترجمة (وضع تجريبي) → مراجعة وتعديل → اعتماد → رابط خاص للمريض
#                + عزل الأقسام + إلغاء الرابط + تحويل من الطوارئ لدكتور مختص
import sys, os, subprocess, re, urllib.parse, urllib.request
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
    if "/change-password" in page.url:
        new = pw + "x"
        page.fill("#current", pw) if page.locator("#current").count() else None
        for sel in ["#password", "#new", "#confirm", "#new2"]:
            if page.locator(sel).count(): page.fill(sel, new)
        act(page, lambda: page.click("button[type=submit]"))
def status(url):
    try: return urllib.request.urlopen(url).status
    except urllib.error.HTTPError as e: return e.code

D = "/tmp/rep_files"; os.makedirs(D, exist_ok=True)
from PIL import Image, ImageDraw
im = Image.new("RGB", (600, 400), "white"); ImageDraw.Draw(im).text((20, 20), "CBC  Hb 12.1 g/dL (13-17)", fill="black"); im.save(f"{D}/cbc.png")
open(f"{D}/bad.txt", "w").write("not a report")
open(f"{D}/fake.png", "w").write("<html>not png</html>")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    lab = b.new_context(viewport={"width": 1360, "height": 1000}).new_page()
    login(lab, "lab", "Lab-2026!")
    check("حساب المختبر بيفتح على شاشة المختبر", "/dept/lab" in lab.url, lab.url)

    def upload(f):
        lab.goto(BASE + "/dept/lab")
        lab.fill("#name", "أحمد محمد علي حسن"); lab.fill("#phone", "0599123456"); lab.fill("#title", "فحص دم شامل")
        lab.set_input_files("#file", f)
        act(lab, lambda: lab.get_by_role("button", name="ارفع").click())
    upload(f"{D}/fake.png")
    check("ملف مزيّف (امتداده png بس مش صورة) → مرفوض", "PDF أو صورة" in (lab.locator(".err").text_content() or ""))
    check("الملف المرفوض ما انحفظ", sql("select count(*) from reports") == "0")
    upload(f"{D}/cbc.png")
    check("الرفع بيفتح صفحة المراجعة", re.search(r"/dept/lab/[0-9a-f-]{36}", lab.url) is not None, lab.url)
    rid = re.search(r"/dept/lab/([0-9a-f-]{36})", lab.url).group(1)
    check("الأصل ظاهر جنب الترجمة", lab.locator("img[alt='التقرير الأصلي']").count() == 1)
    check("ما في زر اعتماد قبل الترجمة", lab.get_by_role("button", name="راجعت — اعتمد وابعت").count() == 0)
    act(lab, lambda: lab.get_by_role("button", name="ترجم").click())
    check("الترجمة نزلت (فحصين)", lab.locator("fieldset").count() == 2)
    check("تحذير المراجعة ظاهر للموظف", lab.get_by_text("ممكن تغلط").count() == 1)
    check("ما في أي تصنيف طبيعي/مرتفع", not re.search(r"طبيعي|مرتفع|منخفض|حرج", " ".join(lab.locator("section[aria-label='الترجمة'] input, section[aria-label='الترجمة'] textarea").evaluate_all("els => els.map(e => e.value)"))))
    # تعديل قيمة + حذف سطر + إضافة سطر
    lab.fill("#value_0", "12.4"); lab.check("input[name=del_1]")
    lab.locator("summary", has_text="أضف فحص").click()
    lab.fill("input[name=name_ar_new]", "الصفائح الدموية"); lab.fill("input[name=name_orig_new]", "PLT"); lab.fill("input[name=value_new]", "250")
    act(lab, lambda: lab.get_by_role("button", name="احفظ التعديلات").click())
    tr = sql(f"select translation::text from reports where id='{rid}'")
    check("التعديلات انحفظت", '"12.4"' in tr and "WBC" not in tr and "PLT" in tr, tr[:200])
    act(lab, lambda: lab.get_by_role("button", name="راجعت — اعتمد وابعت").click())
    wa = lab.get_by_role("link", name="ابعت واتساب").get_attribute("href")
    text = urllib.parse.unquote(wa.split("text=")[1])
    check("واتساب للرقم الصح", wa.startswith("https://wa.me/970599123456"), wa[:40])
    m = re.search(r"/r/([0-9a-f]{48})", text); tok = m.group(1) if m else ""
    check("الرسالة فيها رابط خاص للتقرير", bool(tok), text)
    check("بعد الاعتماد الترجمة مقفولة", lab.locator("#value_0").is_disabled())
    check("التوكن مش مخزّن نص صريح", tok not in sql("select coalesce(token_hash::text,'') from reports"))

    # المريض
    pt = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page()
    pt.goto(f"{BASE}/r/{tok}")
    check("المريض بيشوف عنوان التقرير واسمه", pt.get_by_role("heading", name="فحص دم شامل").count() == 1 and pt.get_by_text("أحمد محمد علي حسن").count() >= 1)
    check("المريض بيشوف القيمة المعدّلة", "12.4" in pt.content())
    check("تنبيه «مش تشخيص» ظاهر", pt.get_by_text("مش تشخيص ولا تقييم لنتيجتك").count() == 1)
    check("ما في أي حكم على النتيجة عند المريض", not re.search(r"طبيعي|مرتفع|منخفض|حرج|ننصح|دواء|جرعة", pt.locator("main").text_content()))
    pt.screenshot(path="/tmp/report_patient.png", full_page=True)
    check("الملف الأصلي بيفتح بالرابط", status(f"{BASE}/r/{tok}/file") == 200)
    check("المختبر بيشوف إنه المريض فتح", sql(f"select viewed_at is not null from reports where id='{rid}'") == "t")
    check("توكن غلط → صفحة «مش صالح»", (pt.goto(f"{BASE}/r/{'0'*48}") or True) and pt.get_by_text("الرابط مش صالح").count() == 1)
    check("ملف بتوكن غلط → 404", status(f"{BASE}/r/{'0'*48}/file") == 404)

    # عزل الأقسام
    img = b.new_context().new_page(); login(img, "xray", "Xray-2026!")
    check("التصوير بيفتح على شاشته", "/dept/imaging" in img.url, img.url)
    check("التصوير ما بيشوف تقارير المختبر بالقائمة", img.get_by_text("أحمد محمد علي حسن").count() == 0)
    img.goto(f"{BASE}/dept/lab/{rid}")
    check("التصوير ما بيفتح صفحة تقرير المختبر", "/dept/lab/" not in img.url or img.get_by_text("فحص دم شامل").count() == 0, img.url)
    r = img.request.get(f"{BASE}/dept/file/{rid}")
    check("التصوير ما بيوصل لملف المختبر", r.status == 404, str(r.status))
    rec = b.new_context().new_page(); login(rec, "reception", "Recep-2026!")
    rec.goto(BASE + "/dept/lab")
    check("الاستقبال ما بيدخل شاشة المختبر", "/dept/lab" not in rec.url, rec.url)
    r = rec.request.get(f"{BASE}/dept/file/{rid}")
    check("الاستقبال ما بيوصل لملف التقرير", r.status == 404, str(r.status))
    check("بدون تسجيل دخول → ممنوع", status(f"{BASE}/dept/file/{rid}") == 401)

    # إلغاء الرابط
    lab.goto(f"{BASE}/dept/lab/{rid}")
    act(lab, lambda: lab.get_by_role("button", name="ألغي الرابط").click())
    pt.goto(f"{BASE}/r/{tok}")
    check("بعد الإلغاء الرابط ما بيفتح", pt.get_by_text("الرابط مش صالح").count() == 1)
    check("الملف كمان ما بيفتح بعد الإلغاء", status(f"{BASE}/r/{tok}/file") == 404)
    check("سجل التدقيق بدون محتوى طبي", sql("select count(*) from audit_logs where entity='reports' and data::text like '%12.4%'") == "0" and sql("select count(*) from audit_logs where action like 'reports:update:%'") != "0")

    # الطوارئ: تحويل
    er = b.new_context(viewport={"width": 1280, "height": 1000}).new_page(); login(er, "emergency", "Emergency-2026!")
    check("حساب الطوارئ بيفتح على شاشته", "/dept/er" in er.url, er.url)
    act(er, lambda: er.get_by_role("link", name="تحويل لدكتور").click())
    tomorrow = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
    if sql(f"select extract(dow from '{tomorrow}'::date)") == "5": tomorrow = sql("select ((now() at time zone 'Asia/Hebron')::date + 2)::text")
    er.goto(f"{BASE}/dept/er/refer?day={tomorrow}")
    er.fill("#name", "سامي خليل محمود ناصر"); er.fill("#phone", "0599000111"); er.fill("#note", "ألم بالصدر")
    radio = er.locator("fieldset", has_text="د. وسام").locator("input[type=radio]").first
    radio.check()
    act(er, lambda: er.get_by_role("button", name="حوّل واحجز").click())
    check("التحويل نجح", "انحوّل المريض" in (er.locator(".ok").text_content() or ""), er.locator(".err").text_content() if er.locator(".err").count() else "")
    row = sql("select d.full_name||'|'||a.source||'|'||a.referral_note from appointments a join doctors d on d.id=a.doctor_id join patients p on p.id=a.patient_id where p.full_name='سامي خليل محمود ناصر'")
    check("انحجز عند د. وسام كتحويل طوارئ مع السبب", row == "د. وسام|er_referral|ألم بالصدر", row)
    check("التحويل بسجل التدقيق", sql("select count(*) from audit_logs where action='er_referral'") == "1")
    wid = sql("select id from doctors where full_name='د. وسام'")
    rec.goto(f"{BASE}/reception?doctor={wid}&day={tomorrow}")
    check("الاستقبال بيشوف «تحويل طوارئ» والسبب", rec.get_by_text("تحويل طوارئ: ألم بالصدر").count() == 1)
    er.goto(BASE + "/dept/lab")
    check("الطوارئ ما بتدخل شاشة المختبر", "/dept/lab" not in er.url, er.url)

    # المدير بيعمل حساب مختبر
    adm = b.new_context().new_page(); login(adm, "admin", "Admin-2026!")
    adm.goto(BASE + "/admin")
    check("المدير بيقدر يختار دور «مختبر»", adm.locator("#nr option[value=lab]").count() == 1 and adm.locator("#nr option[value=er]").count() == 1)
    adm.goto(BASE + "/dept/imaging")
    check("المدير بيقدر يفتح شاشة التصوير", "/dept/imaging" in adm.url)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
