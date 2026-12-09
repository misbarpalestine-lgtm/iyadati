// بيانات تجريبية: مستوصف فيه 10 عيادات (دكاترة) + عيادة ثانية للتأكد من العزل.
import pg from 'pg';
import { readFileSync } from 'fs';
import { hashPassword } from '../lib/password.mjs';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL || 'postgres://postgres@localhost/iyadati_dev?host=/tmp' });
await db.connect();
const ex = await db.query("select to_regclass('public.clinics') r");
if (!ex.rows[0].r) {
  for (const f of ['../../tests/00_supabase_stub.sql', '../../supabase/migrations/0001_core.sql', '../../supabase/migrations/0002_hardening.sql',
                   '../../supabase/migrations/0003_accept_lock.sql', '../../supabase/migrations/0004_public_booking.sql', '../../supabase/migrations/0005_queue.sql', '../../supabase/migrations/0006_staff_roles.sql', '../../supabase/migrations/0007_force_password_change.sql', '../../supabase/migrations/0008_public_page.sql', '../../supabase/migrations/0009_patient_page.sql', '../../supabase/migrations/0010_reschedule_waitlist.sql', '../../supabase/migrations/0011_multi_links.sql', '../../supabase/migrations/0012_admin_schedules.sql', '../../supabase/migrations/0013_push.sql', '../../supabase/migrations/0014_departments_timeoff.sql', '../../supabase/migrations/0015_move_notify.sql', '../../supabase/migrations/0016_move_patient_reply.sql', '../../supabase/migrations/0017_reports_referrals.sql', '../../supabase/migrations/0018_redesign_support.sql', '../../supabase/migrations/0019_lab_core.sql', '../../supabase/migrations/0020_tv_first_name.sql', '../../supabase/migrations/0021_waitlist_booked.sql', '../../supabase/migrations/0022_ai_settings.sql'])
    await db.query(readFileSync(new URL(f, import.meta.url), 'utf8'));
}
await db.query(`truncate clinics, auth.users cascade`);
const U1 = '00000000-0000-0000-0000-0000000000a1', U2 = '00000000-0000-0000-0000-0000000000b2';
const C1 = '10000000-0000-0000-0000-000000000001', C2 = '20000000-0000-0000-0000-000000000002';
await db.query(`insert into auth.users (id, email) values ($1,'reception@mustawsaf.test'), ($2,'reception@other.test')`, [U1, U2]);
await db.query(`insert into clinics (id, name, slug) values ($1,'المستوصف التجريبي','demo'), ($2,'عيادة ثانية (للعزل)','other')`, [C1, C2]);
await db.query(`insert into clinic_members values ($1,$2,'reception'), ($3,$4,'reception')`, [C1, U1, C2, U2]);
const docs = [['د. سامر','باطنية'],['د. ليلى','أطفال'],['د. عمر','عظام'],['د. هالة','نسائية'],['د. نبيل','أسنان'],
              ['د. رنا','جلدية'],['د. باسل','عيون'],['د. مها','أنف وأذن'],['د. وسام','قلب'],['د. نور','تغذية']];
for (const [n, s] of docs) {
  const d = (await db.query('insert into doctors (clinic_id, full_name, specialty) values ($1,$2,$3) returning id', [C1, n, s])).rows[0].id;
  for (const wd of [0,1,2,3,4,6]) await db.query(`insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values ($1,$2,$3,'08:00','14:00',15)`, [C1, d, wd]);
}
const g = (await db.query(`insert into doctors (clinic_id, full_name, specialty) values ($1,'د. غريب','عام') returning id`, [C2])).rows[0].id;
for (const wd of [0,1,2,3,4,5,6]) await db.query(`insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes) values ($1,$2,$3,'08:00','14:00',15)`, [C2, g, wd]);
const gp = (await db.query(`insert into patients (clinic_id, phone, full_name) values ($1,'0590001111','مريض عيادة ثانية فقط') returning id`, [C2])).rows[0].id;
await db.query(`insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values ($1,$2,$3,
  ((current_date + 1) + time '10:00') at time zone 'Asia/Hebron', ((current_date + 1) + time '10:15') at time zone 'Asia/Hebron')`, [C2, g, gp]);
// مواعيد اليوم والبكرا عند د. سامر
const samer = (await db.query(`select id from doctors where full_name='د. سامر'`)).rows[0].id;
const pts = [['خالد محمود أحمد سعيد','0598124477'],['رنا سامي عبد الله حسن','0596639012'],['يوسف نبيل يوسف دراغمة','0569041188'],
             ['سعاد جمال راضي قاسم','0592275530'],['عمر فادي عمر الخطيب','0591186624'],['ليلى حسن محمد عودة','0563307781']];
let i = 0;
for (const [n, p] of pts) {
  const pid = (await db.query('insert into patients (clinic_id, phone, full_name) values ($1,$2,$3) returning id', [C1, p, n])).rows[0].id;
  for (const day of [0, 1]) await db.query(
    `insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values ($1,$2,$3,
      ((current_date + $4::int) + time '09:00' + ($5 * 15 || ' min')::interval) at time zone 'Asia/Hebron',
      ((current_date + $4::int) + time '09:15' + ($5 * 15 || ' min')::interval) at time zone 'Asia/Hebron')`, [C1, samer, pid, day, i * 2]);
  i++;
}
const w = [['هدى عماد خليل زيد','0599100001'],['طارق أمين طارق صالح','0599100002']];
for (const [n, p] of w) {
  const pid = (await db.query('insert into patients (clinic_id, phone, full_name) values ($1,$2,$3) returning id', [C1, p, n])).rows[0].id;
  await db.query(`insert into waiting_list (clinic_id, doctor_id, patient_id, wanted_date) values ($1,$2,$3,(now() at time zone 'Asia/Hebron')::date + 1)`, [C1, samer, pid]);
}
// حسابات تجريبية (كلمات السر للتطوير فقط)
const PW = { admin: 'Admin-2026!', reception: 'Recep-2026!', 'dr.samer': 'Samer-2026!', other: 'Other-2026!', lab: 'Lab-2026!', xray: 'Xray-2026!', emergency: 'Emergency-2026!' };
const U0 = '00000000-0000-0000-0000-0000000000c0', UD = '00000000-0000-0000-0000-0000000000d0';
await db.query(`insert into auth.users (id, email) values ($1,'admin@staff.local'), ($2,'dr.samer@staff.local')`, [U0, UD]);
await db.query(`insert into clinic_members (clinic_id, user_id, role, doctor_id) values ($1,$2,'owner',null), ($1,$3,'doctor',$4)`, [C1, U0, UD, samer]);
const UL = '00000000-0000-0000-0000-0000000000e1', UI = '00000000-0000-0000-0000-0000000000e2', UE = '00000000-0000-0000-0000-0000000000e3';
await db.query(`insert into auth.users (id, email) values ($1,'lab@staff.local'), ($2,'xray@staff.local'), ($3,'er@staff.local')`, [UL, UI, UE]);
await db.query(`insert into clinic_members (clinic_id, user_id, role) values ($1,$2,'lab'), ($1,$3,'imaging'), ($1,$4,'er')`, [C1, UL, UI, UE]);
for (const [uid, name] of [[U0, 'admin'], [U1, 'reception'], [UD, 'dr.samer'], [U2, 'other'], [UL, 'lab'], [UI, 'xray'], [UE, 'emergency']])
  await db.query('insert into staff_accounts (user_id, username, password_hash) values ($1,$2,$3)', [uid, name, hashPassword(PW[name])]);
console.log('seeded. accounts:', PW);
await db.end();
