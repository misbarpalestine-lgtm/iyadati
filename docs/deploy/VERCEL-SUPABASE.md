# النشر على Vercel + Supabase — الحالة والخطوات الباقية
تاريخ: 2026-12-10

## خلص (ما بدّه منك إشي)
- مشروع Supabase: `iyadati` — فرانكفورت (eu-central-1)، المرجع `zfhawveudyjnvrxkcynb`.
- القاعدة: 32 جدول، كلها RLS مفعّل + FORCE، و104 دالة. كل الملفات 0001→0022 انطبّقت.
- `dabet` انوقف (pause) عشان الخطة بتسمح بمشروعين شغّالين.
- الكنّاس: `pg_cron` كل دقيقة → `sweep_offers()`.
- bucket خاص للملفات اسمه `reports` (مش عام، حد ١٠ ميغا، PDF/صور بس).
- الكود انرفع على GitHub: `misbarpalestine-lgtm/iyadati` فرع `main`.

## فروقات Supabase عن Postgres العادي (انصلحت)
1. `pgcrypto` بسكيما `extensions` مش `public`، والدوال عنا `search_path = public` → ضفت غلاف رقيق بـ `public` لـ `digest` و `gen_random_bytes`.
2. `auth.users.id` ما إله قيمة افتراضية على Supabase → صار الإدخال بـ `gen_random_uuid()` صراحةً (0006، 0007، 0017، و `create-clinic.mjs`).
3. `pg_cron` بدّه `with schema extensions`.

## لسا بدها منك (٤ خطوات)

### ١) كلمة سر القاعدة
Supabase Dashboard → Project Settings → Database → **Reset database password**.
انسخ الـ **Connection string** (Session أو Transaction pooler). هاي بتصير `DATABASE_URL`.

### ٢) اربط GitHub بـ Vercel
Vercel رفض ينشئ المشروع لأنه ما بيشوف المستودع.
vercel.com → Add New → Project → Import Git Repository → **Configure GitHub App** → اسمح لـ `misbarpalestine-lgtm/iyadati`.

### ٣) إعدادات المشروع على Vercel
- **Root Directory**: `web`
- **Framework**: Next.js

### ٤) الدومين
Vercel → Project → Settings → Domains → `iy.lolostyle.net`
بعدها بـ Cloudflare: سجل **CNAME** باسم `iy` بيأشّر على اللي بيعطيك ياه Vercel، و**Proxy status = DNS only** (السحابة رمادية) لحد ما تشتغل الشهادة.

## متغيرات البيئة (Production)

| المتغير | من وين |
|---|---|
| `DATABASE_URL` | خطوة ١ |
| `SESSION_SECRET` | ولّده بنفسك (تحت) |
| `SETTINGS_SECRET` | ولّده بنفسك (تحت) |
| `BASE_URL` | `https://iy.lolostyle.net` |
| `SUPABASE_URL` | `https://zfhawveudyjnvrxkcynb.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API Keys → `service_role` |
| `SUPABASE_BUCKET` | `reports` |
| `GEMINI_API_KEY` | مفتاحك (اختياري) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | من `.env.local` تبعك |

لتوليد السرّين، شغّل على جهازك مرتين:
```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

⚠️ `SETTINGS_SECRET` هو اللي بيفك تشفير مفتاح DeepSeek المحفوظ بالقاعدة. لو تغيّر، المفتاح المحفوظ بيوقف وبدك تعيد إدخاله من شاشة الإعدادات.

## نقاط ضعف معروفة
- **الإشعارات**: `scripts/sweeper.mjs` بيوزّعها كل ١٠ ثواني كعملية دايمة. Vercel ما بيشغّل عمليات دايمة، والخطة المجانية بتسمح بمهمة مجدولة مرة باليوم بس. [استنتاج] الإشعارات رح تتأخر. الحل المقترح: `pg_cron` + `pg_net` ينادوا مسار بالتطبيق كل دقيقة. لسا ما انعمل.
- **بيانات المرضى**: بتنحفظ بفرانكفورت. لا أملك معلومات مؤكدة عن شروط وزارة الصحة الفلسطينية لاستضافة بيانات المرضى خارج البلد — لازم تتأكد قبل أي مريض حقيقي.
- **رابط QR**: بينطبع على ورق. تغيير الدومين بعدين بيبطّل الأكواد المطبوعة.
