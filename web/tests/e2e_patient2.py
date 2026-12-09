# اختبار وظيفي: «تأجيل» و«بدي موعد أقرب» من صفحة المريض.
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
def link_for(phone):
    r = sql(f"set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a1'; select issue_patient_link('10000000-0000-0000-0000-000000000001','{phone}')")
    return r.splitlines()[-1]
def appt_card(page, name):
    return page.locator("section[aria-label='مواعيد العيلة'] > div", has_text=name)

SAMER = sql("select id from doctors where full_name='د. سامر'")
TOM = sql("select ((now() at time zone 'Asia/Hebron')::date + 1)::text")
D3 = sql("select ((now() at time zone 'Asia/Hebron')::date + 3)::text")
D3_DOW = int(sql(f"select extract(dow from '{D3}'::date)"))
if D3_DOW == 5:  # الجمعة ما في دوام بالبذر
    D3 = sql("select ((now() at time zone 'Asia/Hebron')::date + 4)::text")

with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    def newpage(mobile=True):
        c = b.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1360, "height": 900}, is_mobile=mobile)
        return c.new_page()

    # ---- تأجيل ----
    omar = newpage(); tok_o = link_for("0591186624"); omar.goto(f"{BASE}/p/{tok_o}")
    card = appt_card(omar, "عمر فادي عمر الخطيب").filter(has=omar.get_by_role("link", name="تأجيل")).filter(has_text=re.compile(r"11:00")).last
    act(omar, lambda: card.get_by_role("link", name="تأجيل").click())
    check("صفحة التأجيل بتفتح بموعده الحالي", "موعدك الحالي" in omar.content() and "د. سامر" in omar.content())
    omar.goto(omar.url.split("&day=")[0] + f"&day={D3}")
    act(omar, lambda: omar.get_by_role("button", name="أجّل للساعة 08:00").click())
    check("التأجيل → رسالة تأكيد", "تأجّل الموعد" in (omar.locator(".ok").text_content() or ""))
    check("القديم انلغى والجديد محجوز", sql(f"""select count(*) from appointments a join patients p on p.id=a.patient_id where p.phone='0591186624'
          and a.status='booked' and a.starts_at = ('{D3}'::date + time '08:00') at time zone 'Asia/Hebron'""") == "1"
          and sql(f"""select count(*) from appointments a join patients p on p.id=a.patient_id where p.phone='0591186624' and a.status='cancelled'
          and (a.starts_at at time zone 'Asia/Hebron')::date = '{TOM}'""") == "1")
    check("التأجيل بيشغّل المحرك (عرض لأول منتظر)", sql("select count(*) from slot_offers where status='draft'") == "1")
    check("التأجيل انسجل", sql("select count(*) from audit_logs where action='patient_rescheduled'") == "1")
    # تأجيل لوقت انحجز بين ما فتح الصفحة وكبس
    omar.goto(f"{BASE}/p/{tok_o}")
    card = appt_card(omar, "عمر فادي عمر الخطيب").filter(has=omar.get_by_role("link", name="تأجيل")).filter(has_text=re.compile(r"11:00")).last
    act(omar, lambda: card.get_by_role("link", name="تأجيل").click())
    omar.goto(omar.url.split("&day=")[0] + f"&day={D3}")
    sql(f"""insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) select '10000000-0000-0000-0000-000000000001', '{SAMER}', id,
          ('{D3}'::date + time '08:30') at time zone 'Asia/Hebron', ('{D3}'::date + time '08:45') at time zone 'Asia/Hebron' from patients where phone='0598124477' limit 1""")
    act(omar, lambda: omar.get_by_role("button", name="أجّل للساعة 08:30").click())
    check("وقت انحجز بالنص → رسالة وموعده ما تغيّر", "انحجز قبل شوي" in (omar.locator(".err").text_content() or "")
          and sql(f"select count(*) from appointments a join patients p on p.id=a.patient_id where p.phone='0591186624' and a.status='booked' and a.starts_at = ('{D3}'::date + time '08:00') at time zone 'Asia/Hebron'") == "1")
    omar.screenshot(path="/tmp/patient_move.png", full_page=True)

    # ---- «بدي موعد أقرب» ----
    sql("update slot_offers set status='expired' where status='draft'; update waiting_list set status='left'")  # نفضّي القائمة للاختبار
    layla = newpage(); tok_l = link_for("0563307781"); layla.goto(f"{BASE}/p/{tok_l}")
    lc = appt_card(layla, "ليلى حسن محمد عودة").filter(has=layla.get_by_role("button", name="بدي موعد أقرب")).last
    act(layla, lambda: lc.get_by_role("button", name="بدي موعد أقرب").click())
    check("«بدي موعد أقرب» → رسالة توضح إنه الحالي بينلغى لحاله", "بينلغى لحاله" in (layla.locator(".ok").text_content() or ""))
    check("الحالة ظاهرة على الموعد", layla.get_by_text("بقائمة الانتظار لموعد أقرب").count() >= 1)

    rec = newpage(False)
    rec.goto(BASE + "/login"); rec.fill("#username", "reception"); rec.fill("#password", "Recep-2026!")
    act(rec, lambda: rec.click("button[type=submit]"))
    rec.goto(f"{BASE}/reception?doctor={SAMER}&day={TOM}")
    check("الاستقبال بيشوفها بقائمة الانتظار مع «بدو أقرب»", rec.locator("section[aria-label='قائمة الانتظار'] .row", has_text="ليلى حسن محمد عودة").get_by_text("بدو أقرب").count() == 1)
    act(rec, lambda: rec.locator(".row", has_text="يوسف نبيل يوسف دراغمة").get_by_role("button", name="إلغاء").click())
    offer = rec.locator(".offers-side .offer", has_text="ليلى حسن محمد عودة")
    check("الموعد الأقرب انعرض على ليلى", offer.count() == 1)
    rec.evaluate("window.open = (u) => { window.__wa = u; return null; }")
    offer.get_by_role("button", name=re.compile("افتح واتساب")).click(); rec.wait_for_function("window.__wa")
    text = urllib.parse.parse_qs(urllib.parse.urlparse(rec.evaluate("window.__wa")).query)["text"][0]
    act(rec, lambda: offer.get_by_role("button", name=re.compile("انبعت")).click())
    url = re.search(r"(http://\S+/p/[0-9a-f]{48}\?offer=[0-9a-f-]{36})", text).group(1)
    layla.goto(url)
    act(layla, lambda: layla.get_by_role("button", name="آه، بدي إياه").click())
    check("قبلت الأقرب", "صار إلك" in (layla.locator(".ok").text_content() or ""))
    check("موعدها الأصلي انلغى لحاله", sql("""select string_agg(a.status || '@' || to_char(a.starts_at at time zone 'Asia/Hebron','HH24:MI'), ',' order by a.starts_at)
          from appointments a join patients p on p.id=a.patient_id where p.phone='0563307781' and (a.starts_at at time zone 'Asia/Hebron')::date = '""" + TOM + "'") == "booked@10:00,cancelled@11:30",
          sql("select string_agg(a.status || '@' || to_char(a.starts_at at time zone 'Asia/Hebron','HH24:MI'), ',') from appointments a join patients p on p.id=a.patient_id where p.phone='0563307781'"))
    check("انسجل «moved_earlier»", sql("select count(*) from audit_logs where action='moved_earlier'") == "1")
    check("ما ضل إلها طلبات «أقرب»", sql("select count(*) from waiting_list w join patients p on p.id=w.patient_id where p.phone='0563307781' and w.status='waiting'") == "0")
    layla.goto(f"{BASE}/p/{tok_l}")
    check("رابطها الأصلي لسا شغّال بعد ما وصلها العرض", layla.get_by_text("الرابط مش صالح").count() == 0 and layla.locator("section[aria-label='مواعيد العيلة']").count() == 1)
    check("صفحتها بتبيّن الموعد الجديد، وبلا «أقرب»", layla.get_by_text("بقائمة الانتظار لموعد أقرب").count() == 0 and appt_card(layla, "ليلى حسن محمد عودة").filter(has_text="10:00").count() >= 1)
    # إطفاء «أقرب»
    kh = newpage(); tok_k = link_for("0598124477"); kh.goto(f"{BASE}/p/{tok_k}")
    kc = appt_card(kh, "خالد محمود أحمد سعيد").filter(has=kh.get_by_role("button", name="بدي موعد أقرب")).last
    act(kh, lambda: kc.get_by_role("button", name="بدي موعد أقرب").click())
    act(kh, lambda: kh.get_by_role("button", name="اطلع من الانتظار").first.click())
    check("«اطلع من الانتظار» بيشيله", "طلعت من قائمة الانتظار" in (kh.locator(".ok").text_content() or "") and kh.get_by_text("بقائمة الانتظار لموعد أقرب").count() == 0)
    sw = layla.evaluate("document.documentElement.scrollWidth")
    check("بلا تمرير أفقي على الموبايل", sw <= 392, str(sw))
    layla.screenshot(path="/tmp/patient_family.png", full_page=True)
    b.close()

print(f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
