# صور الشاشات + قياس زمن التحميل (وسيط 5 مرات). نفس البيانات (seed) قبل وبعد.
import sys, os, json, statistics, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from harness import patch_browser
from playwright.sync_api import sync_playwright
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
BASE = "http://localhost:3000"
EXTRA = sys.argv[2:]  # مسارات إضافية للصور (بعد إعادة التصميم)
def sql(q): return subprocess.run(["psql","-h","/tmp","-U","postgres","-d","iyadati_dev","-tAc",q],capture_output=True,text=True).stdout.strip()
def login(pg, u, pw):
    pg.context.clear_cookies(); pg.goto(BASE+"/login"); pg.fill("#username",u); pg.fill("#password",pw); pg.click("button[type=submit]"); pg.wait_for_load_state("networkidle")
def timed(pg, url, n=5):
    ts=[]
    for _ in range(n):
        pg.goto(url, wait_until="load"); ts.append(pg.evaluate("performance.getEntriesByType('navigation')[0].duration"))
    return round(statistics.median(ts))
res = {}
with sync_playwright() as p:
    b = patch_browser(p.chromium.launch())
    for (w,h,tag) in [(1366,768,"desk"),(390,844,"mob")]:
        c = b.new_context(viewport={"width":w,"height":h}); pg = c.new_page()
        pg.goto(BASE+"/login"); pg.screenshot(path=f"{OUT}/login-{tag}.png")
        pg.goto(BASE+"/c/demo"); pg.screenshot(path=f"{OUT}/public-{tag}.png", full_page=True)
        login(pg,"admin","Admin-2026!")
        for name,url in [("reception","/reception"),("admin","/admin"),("doctors","/admin/doctors"),("settings","/admin/settings"),("qr","/admin/qr")] + [(e.strip("/").replace("/","-"), e) for e in EXTRA]:
            pg.goto(BASE+url); pg.wait_for_load_state("networkidle"); pg.screenshot(path=f"{OUT}/{name}-{tag}.png", full_page=(tag=="mob"))
        login(pg,"dr.samer","Samer-2026!"); pg.goto(BASE+"/doctor"); pg.screenshot(path=f"{OUT}/doctor-{tag}.png", full_page=True)
        login(pg,"lab","Lab-2026!"); pg.goto(BASE+"/dept/lab"); pg.screenshot(path=f"{OUT}/lab-{tag}.png")
        c.close()
    c = b.new_context(viewport={"width":1366,"height":768}); pg = c.new_page(); login(pg,"reception","Recep-2026!")
    for name,url in [("reception","/reception"),("public","/c/demo")]: res[name]=timed(pg, BASE+url)
    login(pg,"admin","Admin-2026!")
    for name,url in [("admin","/admin"),("doctors","/admin/doctors")]: res[name]=timed(pg, BASE+url)
    login(pg,"dr.samer","Samer-2026!"); res["doctor"]=timed(pg, BASE+"/doctor")
    b.close()
res["data"] = {"appointments": sql("select count(*) from appointments"), "doctors": sql("select count(*) from doctors"), "patients": sql("select count(*) from patients")}
json.dump(res, open(f"{OUT}/perf.json","w"), ensure_ascii=False, indent=1); print(res)
