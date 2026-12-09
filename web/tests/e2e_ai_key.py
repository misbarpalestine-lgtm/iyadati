import sys, subprocess
sys.path.insert(0,'tests')
from harness import patch_browser
from playwright.sync_api import sync_playwright
B="http://localhost:3000"; res=[]
def sql(q): return subprocess.run(["psql","-h","/tmp","-U","postgres","-d","iyadati_dev","-tAqc",q],capture_output=True,text=True).stdout.strip()
def ck(n,ok): res.append(ok); print(("PASS" if ok else "FAIL")+": "+n)
with sync_playwright() as p:
    b=p.chromium.launch(); patch_browser(b); pg=b.new_context(viewport={"width":1300,"height":900}).new_page()
    pg.goto(B+"/login"); pg.fill("#username","admin"); pg.fill("#password","Admin-2026!"); pg.click("button[type=submit]"); pg.wait_for_timeout(4000)
    pg.goto(B+"/admin/settings"); pg.wait_for_selector("#ai-k", timeout=20000)
    pg.select_option("#ai-p","both"); pg.fill("#ai-k","sk-test-deepseek-key-1234567890abcd")
    pg.check("input[name=keymode][value=set]")
    pg.get_by_role("button", name="حفظ المفتاح").click(); pg.wait_for_timeout(3000)
    enc = sql("select ai_key_enc from lab_settings limit 1")
    ck("المفتاح انحفظ مشفّر", enc.startswith("v1.") and "sk-test" not in enc)
    ck("المزوّد انحفظ", sql("select ai_provider from lab_settings limit 1")=="both")
    pg.goto(B+"/admin/settings"); pg.wait_for_selector("#ai-k", timeout=20000)
    body = pg.inner_text("body")
    ck("الشاشة بتعرض آخر ٤ خانات بس", "abcd" in body and "sk-test-deepseek" not in body)
    ck("مش موجود بالـ HTML كامل", "sk-test-deepseek" not in pg.content())
    ck("مسجّل بالتدقيق", sql("select count(*) from audit_logs where action='lab_ai_key_save'") >= "1")
print(f"{sum(res)}/{len(res)}")
