import sys, subprocess
sys.path.insert(0,'tests')
from harness import patch_browser
from playwright.sync_api import sync_playwright
B="http://localhost:3000"; res=[]
def sql(q): return subprocess.run(["psql","-h","/tmp","-U","postgres","-d","iyadati_dev","-tAqc",q],capture_output=True,text=True).stdout.strip()
def ck(n,ok): res.append(ok); print(("PASS" if ok else "FAIL")+": "+n)
# نخلي العيادة بلا دكاترة فعّالين مؤقتًا
sql("update doctors set active=false where clinic_id=(select id from clinics where slug='demo')")
with sync_playwright() as p:
    b=p.chromium.launch(); patch_browser(b); pg=b.new_context(viewport={"width":1400,"height":900}).new_page()
    pg.goto(B+"/login"); pg.fill("#username","admin"); pg.fill("#password","Admin-2026!"); pg.click("button[type=submit]"); pg.wait_for_timeout(4000)
    pg.goto(B+"/reception"); pg.wait_for_timeout(2500); print("URL", pg.url); print(pg.inner_text("body")[:200])
    body = pg.inner_text("body")
    ck("بتطلع رسالة ما في دكاترة", "ما في دكاترة بعد" in body)
    ck("القائمة الجانبية موجودة", pg.locator(".side, .topbar, nav").count() > 0)
    ck("فيه زر يوصل لإضافة دكتور", pg.get_by_role("link", name="ضيف دكتور").count() == 1)
    pg.get_by_role("link", name="ضيف دكتور").click(); pg.wait_for_timeout(2500)
    ck("الزر بيفتح شاشة الأطباء", "/admin/doctors" in pg.url)
sql("update doctors set active=true where clinic_id=(select id from clinics where slug='demo')")
print(f"{sum(res)}/{len(res)}")
