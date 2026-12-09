# الحجز من زر «احجز» بقائمة الانتظار بيشيل المريض من القائمة (0021)
import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from harness import patch_browser
from playwright.sync_api import sync_playwright
B = "http://localhost:3000"; res = []
def sql(q): return subprocess.run(["psql","-h","/tmp","-U","postgres","-d","iyadati_dev","-tAqc",q],capture_output=True,text=True).stdout.strip()
def check(n, ok): res.append(ok); print(("PASS" if ok else "FAIL") + ": " + n)
C = sql("select id from clinics where slug='demo'"); D = sql(f"select id from doctors where clinic_id='{C}' and full_name like '%سامر%'")
sql("delete from audit_logs where false"); [sql(q) for q in ["delete from appointments where patient_id in (select id from patients where phone='0595105555')", "delete from waiting_list where patient_id in (select id from patients where phone='0595105555')", "delete from patients where phone='0595105555'"]]
P = sql(f"insert into patients(clinic_id,phone,full_name) values ('{C}','0595105555','سامي عماد محمد سليلة') returning id")
W = sql(f"insert into waiting_list(clinic_id,doctor_id,patient_id,wanted_date) values ('{C}','{D}','{P}',(now() at time zone 'Asia/Hebron')::date+1) returning id")
with sync_playwright() as p:
    b = p.chromium.launch(); patch_browser(b); pg = b.new_context(viewport={"width":1400,"height":900}).new_page()
    pg.goto(B+"/login"); pg.fill("#username","reception"); pg.fill("#password","Recep-2026!"); pg.click("button[type=submit]"); pg.wait_for_url("**/reception**", timeout=20000)
    pg.goto(B+f"/waitlist?doctor={D}"); pg.get_by_role("link", name="احجز لـ سامي عماد محمد سليلة").click()
    dlg = pg.get_by_role("dialog"); dlg.locator("#bk-name").wait_for()
    dlg.locator("button.slot, .slots button").first.click() if dlg.locator("button.slot, .slots button").count() else None
    pg.wait_for_timeout(500)
    if not dlg.get_by_role("button", name="تأكيد الحجز").is_enabled():
        tm = sql("select to_char(now() at time zone 'Asia/Hebron' + interval '1 day','YYYY-MM-DD')")
        dlg.locator("input[type=date]").fill(tm); pg.wait_for_timeout(1500); dlg.locator("button", has_text=":").first.click()
    dlg.get_by_role("button", name="تأكيد الحجز").click(); pg.wait_for_timeout(3000)
    check("الحجز انحفظ", sql(f"select count(*) from appointments where patient_id='{P}' and status='booked'") == "1")
    check("المريض انشال من قائمة الانتظار", sql(f"select status from waiting_list where id='{W}'") == "booked")
    pg.goto(B+f"/waitlist?doctor={D}"); check("ما عاد يطلع بالقائمة", "سامي عماد محمد سليلة" not in pg.inner_text("body"))
    check("مسجّل بالتدقيق", sql(f"select count(*) from audit_logs where action='waitlist_booked_manual' and entity_id='{W}'") == "1")
print(f"{sum(res)}/{len(res)}")
