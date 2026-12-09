# اختبار وظيفي للمرحلة 4: صفحة المريض (رابط العيلة).
# يشتغل بعد `npm run seed` والتطبيق شغّال على :3000
import sys, subprocess, re, urllib.parse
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
def link_for(phone):  # إصدار رابط عيلة كموظف استقبال
    r = sql(f"set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a1'; select issue_patient_link('10000000-0000-0000-0000-000000000001','{phone}')")
    return r.splitlines()[-1]

SAMER = sql("select id from doctors where full_name='د. سامر'")
TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    def newpage(mobile=True):
        c = b.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1360, "height": 900}, is_mobile=mobile)
        return c.new_page()
    rec = newpage(False)
    rec.goto(BASE + "/login"); rec.fill("#username", "reception"); rec.fill("#password", "Recep-2026!")
    act(rec, lambda: rec.click("button[type=submit]"))

    def send_offer(cancel_name):
        """الاستقبال بيلغي موعد → بيفتح واتساب → بيكبس انبعت. بيرجّع الرابط اللي بالرسالة."""
        rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
        act(rec, lambda: rec.locator(".row", has_text=cancel_name).get_by_role("button", name="إلغاء").click())
        rec.evaluate("window.open = (u) => { window.__wa = u; return null; }")
        card = rec.locator(".offers-side .offer").last
        card.get_by_role("button", name=re.compile("افتح واتساب")).click()
        rec.wait_for_function("window.__wa")
        text = urllib.parse.parse_qs(urllib.parse.urlparse(rec.evaluate("window.__wa")).query)["text"][0]
        act(rec, lambda: card.get_by_role("button", name=re.compile("انبعت")).click())
        return re.search(r"(http://\S+/p/[0-9a-f]{48}\?offer=[0-9a-f-]{36})", text).group(1)

    # ---- قبول عرض ----
    url1 = send_offer("رنا سامي عبد الله حسن")
    check("رسالة الواتس فيها رابط المريض مع العرض", "/p/" in url1 and "offer=" in url1)
    pt = newpage(); pt.goto(url1)
    off = pt.locator("section[aria-label='عرض موعد']")
    check("صفحة المريض بتفتح على العرض", off.count() == 1 and "د. سامر" in off.text_content() and "هدى عماد خليل زيد" in off.text_content())
    check("في عدّاد للمهلة", "باقي للرد" in off.text_content())
    act(pt, lambda: pt.get_by_role("button", name="آه، بدي إياه").click())
    check("القبول → رسالة تأكيد", "الموعد صار إلك" in (pt.locator(".ok").text_content() or ""))
    check("الموعد انحجز لهدى من مصدر الاستعادة", sql("select count(*) from appointments a join patients p on p.id=a.patient_id where p.full_name='هدى عماد خليل زيد' and a.source='recovery' and a.status='booked'") == "1")
    check("الموعد الجديد ظاهر بمواعيد العيلة", pt.locator("section[aria-label='مواعيد العيلة']").get_by_text("هدى عماد خليل زيد").count() >= 1)
    pt.goto(url1)
    check("فتح نفس العرض مرة ثانية: بلا أزرار", pt.get_by_role("button", name="آه، بدي إياه").count() == 0)
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    check("الاستقبال بيشوف «مُستعاد»", rec.locator(".row", has_text="هدى عماد خليل زيد").get_by_text("مُستعاد").count() == 1)

    # ---- رفض ----
    url2 = send_offer("يوسف نبيل يوسف دراغمة")
    p2 = newpage(); p2.goto(url2)
    check("العرض الثاني راح للي بعدها (طارق)", "طارق أمين طارق صالح" in p2.locator("section[aria-label='عرض موعد']").text_content())
    act(p2, lambda: p2.get_by_role("button", name="لأ، شكرًا").click())
    check("الرفض → رسالة", "بنعرضه على غيرك" in (p2.locator(".ok").text_content() or ""))
    check("الرفض انسجل بالقاعدة", sql("select count(*) from slot_offers where status='declined'") == "1")

    # ---- انتهاء المهلة ----
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    rec.locator("#wn").fill("سلمى حسن سليم عرار"); rec.locator("#wp").fill("0597771234")
    act(rec, lambda: rec.get_by_role("button", name="أضف").click())
    url3 = send_offer("سعاد جمال راضي قاسم")
    oid3 = url3.split("offer=")[1]
    sql(f"update slot_offers set expires_at = now() - interval '1 second' where id = '{oid3}'")
    p3 = newpage(); p3.goto(url3)
    check("عرض خلصت مهلته: رسالة وبلا أزرار", "خلصت مهلة العرض" in p3.content() and p3.get_by_role("button", name="آه، بدي إياه").count() == 0)

    # ---- أمان ----
    bad = newpage(); bad.goto(BASE + "/p/" + "0" * 48)
    check("توكن غلط → «الرابط مش صالح»", bad.get_by_text("الرابط مش صالح").count() == 1)
    bad.goto(BASE + "/p/abc")
    check("توكن بصيغة غلط → «الرابط مش صالح»", bad.get_by_text("الرابط مش صالح").count() == 1)
    tok_hoda = url1.split("/p/")[1].split("?")[0]
    tok_tareq = url2.split("/p/")[1].split("?")[0]
    oid2 = url2.split("offer=")[1]
    bad.goto(f"{BASE}/p/{tok_hoda}?offer={oid2}")
    check("عرض عيلة ثانية ما بيظهر برابطي", bad.locator("section[aria-label='عرض موعد']").count() == 0)
    # تلاعب: إلغاء موعد عيلة ثانية من نموذج الإلغاء تبعي
    other_appt = sql("select a.id from appointments a join patients p on p.id=a.patient_id where p.full_name='عمر فادي عمر الخطيب' and a.status='booked' order by a.starts_at desc limit 1")
    bad.goto(f"{BASE}/p/{tok_hoda}")
    bad.locator("section[aria-label='مواعيد العيلة'] summary").first.click()
    act(bad, lambda: bad.evaluate(f"() => {{ const f = [...document.querySelectorAll('form')].find(f => f.innerText.includes('آه، ألغيه')); f.querySelector('input[name=id]').value = '{other_appt}'; f.requestSubmit(); }}"))
    check("ما بقدر ألغي موعد عيلة ثانية بالتلاعب", sql(f"select status from appointments where id='{other_appt}'") == "booked" and bad.locator(".err").count() == 1)
    hdr = bad.request.get(f"{BASE}/p/{tok_hoda}").headers
    check("الرابط: no-referrer و noindex و no-store", hdr.get("referrer-policy") == "no-referrer" and "noindex" in hdr.get("x-robots-tag", "") and "no-store" in hdr.get("cache-control", ""))
    check("الرقم بالعنوان مخفي جزئيًا", "059•••001" in bad.locator("header").text_content())

    # ---- إلغاء من المريض → المحرك ----
    sql("select sweep_offers()")  # الكنّاس (كل دقيقة بالنظام الحقيقي) بيرجّع سلمى للانتظار بعد انتهاء عرضها
    bad.goto(f"{BASE}/p/{tok_hoda}")
    bad.locator("section[aria-label='مواعيد العيلة'] summary").first.click()
    act(bad, lambda: bad.get_by_role("button", name="آه، ألغيه").first.click())
    check("المريض لغى موعده من الرابط", "انلغى الموعد" in (bad.locator(".ok").text_content() or ""))
    check("الإلغاء انسجل كإلغاء من العيلة", sql("select count(*) from audit_logs where action='patient_cancelled'") == "1")
    check("المحرك جهّز عرض للمنتظرة (سلمى)", sql("select count(*) from slot_offers o join waiting_list w on w.id=o.waiting_id join patients p on p.id=w.patient_id where p.full_name='سلمى حسن سليم عرار' and o.status='draft'") == "1")
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    check("الاستقبال بيشوف عرض جديد لسلمى", rec.locator(".offers-side .offer", has_text="سلمى حسن سليم عرار").count() == 1)

    # ---- الدور اليوم ----
    TODAY = sql("select ((now() at time zone 'Asia/Hebron')::date)::text")
    sql(f"""update appointments a set starts_at = date_trunc('minute', now()) + (rn * interval '15 min'), ends_at = date_trunc('minute', now()) + (rn * interval '15 min') + interval '15 min'
           from (select id, row_number() over (order by starts_at) rn from appointments where doctor_id='{SAMER}' and (starts_at at time zone 'Asia/Hebron')::date = '{TODAY}') x where a.id = x.id""")
    rec.goto(f"{BASE}/reception?doctor={SAMER}")
    first = rec.locator(".row", has=rec.get_by_role("button", name="وصل")).nth(0).locator(".spacer").first.text_content().strip()
    act(rec, lambda: rec.locator(".row", has_text=first).get_by_role("button", name="وصل").click())
    second = rec.locator(".row", has=rec.get_by_role("button", name="وصل")).nth(0).locator(".spacer").first.text_content().strip()
    act(rec, lambda: rec.locator(".row", has_text=second).get_by_role("button", name="وصل").click())
    ph2 = sql(f"select phone from patients where full_name='{second}' and clinic_id='10000000-0000-0000-0000-000000000001'")
    ph1 = sql(f"select phone from patients where full_name='{first}' and clinic_id='10000000-0000-0000-0000-000000000001'")
    q = newpage(); q.goto(f"{BASE}/p/{link_for(ph2)}")
    card = q.locator(f"section[aria-label='دور {second}']")
    check("الدور ظاهر: رقم ٢ وقدامه ١", card.count() == 1 and "٢" in card.text_content() and "قدامك ١ مريض" in card.text_content(), card.text_content() if card.count() else "")
    check("تقدير الوقت معلَن كتقدير", "تقريبًا ١٥ دقيقة" in card.text_content() and "تقدير، مش وعد" in card.text_content())
    q1 = newpage(); tok1 = link_for(ph1); q1.goto(f"{BASE}/p/{tok1}")
    check("أول الدور: «إنت الجاي»", "إنت الجاي" in q1.locator(f"section[aria-label='دور {first}']").text_content())
    # الدكتور بينادي
    doc = newpage(); doc.goto(BASE + "/login"); doc.fill("#username", "dr.samer"); doc.fill("#password", "Samer-2026!")
    act(doc, lambda: doc.click("button[type=submit]"))
    doc.get_by_role("button", name="نادي أول واحد").click(); doc.wait_for_selector("text=جوّا عندك هلأ")
    q1.reload(); q.reload()
    check("بعد النداء: الأول «دورك هلّق»", "دورك هلّق" in q1.locator(f"section[aria-label='دور {first}']").text_content())
    t2 = q.locator(f"section[aria-label='دور {second}']").text_content()
    check("والثاني صار «إنت الجاي»، والتقدير بيحسب اللي جوّا", "إنت الجاي" in t2 and "تقريبًا ١٥ دقيقة" in t2, t2)
    q.screenshot(path="/tmp/patient_queue.png", full_page=True)
    # إعادة إصدار الرابط بتبطّل القديم
    link_for(ph1); q1.reload()
    check("إعادة إصدار الرابط بتبطّل القديم", q1.get_by_text("الرابط مش صالح").count() == 1)
    sw = q.evaluate("document.documentElement.scrollWidth")
    check("صفحة المريض على الموبايل بلا تمرير أفقي", sw <= 392, str(sw))
    p3.screenshot(path="/tmp/patient_expired.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
