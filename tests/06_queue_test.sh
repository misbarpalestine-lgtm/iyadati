#!/bin/bash
# رقم الدور حسب الوصول + 12 وصول متزامن
P="psql -h /tmp -U postgres -d t -tAq"; fail=0
C=11111111-0000-0000-0000-000000000001; D=d5000000-0000-0000-0000-000000000005
$P >/dev/null <<SQL
insert into schedules (clinic_id, doctor_id, weekday, start_time, end_time, slot_minutes)
  values ('$C','$D', extract(dow from current_date), '00:00','23:45',5);
insert into patients (id, clinic_id, phone, full_name)
  select ('cc000000-0000-0000-0000-0000000000'||lpad(g::text,2,'0'))::uuid, '$C', '05995000'||lpad(g::text,2,'0'), 'مريض دور رقم '||g
  from generate_series(10,25) g;
insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at)
  select '$C','$D', ('cc000000-0000-0000-0000-0000000000'||lpad(g::text,2,'0'))::uuid,
         (current_date + time '08:00' + (g*5||' min')::interval) at time zone 'Asia/Hebron',
         (current_date + time '08:05' + (g*5||' min')::interval) at time zone 'Asia/Hebron'
  from generate_series(10,25) g;
SQL
AUTH="set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';"
# ترتيب وصول معكوس عن ترتيب المواعيد: صاحب الموعد الأخير بيوصل أول
$P -c "$AUTH update appointments set status='arrived' where patient_id='cc000000-0000-0000-0000-000000000025'" >/dev/null
$P -c "$AUTH update appointments set status='arrived' where patient_id='cc000000-0000-0000-0000-000000000010'" >/dev/null
Q=$($P -c "select string_agg(queue_no::text, ',' order by patient_id desc) from appointments where patient_id in ('cc000000-0000-0000-0000-000000000025','cc000000-0000-0000-0000-000000000010')")
[ "$Q" = "1,2" ] && echo "PASS: الدور حسب الوصول مش حسب ساعة الموعد" || { echo "FAIL: $Q"; fail=1; }
for g in $(seq 11 22); do ( $P -c "$AUTH update appointments set status='arrived' where patient_id='cc000000-0000-0000-0000-0000000000$g'" >/dev/null ) & done; wait
R=$($P -c "select count(*)||'/'||count(distinct queue_no)||'/'||max(queue_no) from appointments where doctor_id='$D' and queue_no is not null")
[ "$R" = "14/14/14" ] && echo "PASS: 12 وصول متزامن → أرقام 1..14 بلا تكرار ولا فراغ" || { echo "FAIL: $R"; fail=1; }
$P -c "$AUTH update appointments set status='booked' where patient_id='cc000000-0000-0000-0000-000000000011'; update appointments set status='arrived' where patient_id='cc000000-0000-0000-0000-000000000011'" >/dev/null
N=$($P -c "select queue_no from appointments where patient_id='cc000000-0000-0000-0000-000000000011'")
O=$($P -c "select count(*) from appointments where doctor_id='$D' and queue_no=$N")
[ "$O" = 1 ] && echo "PASS: تسجيل الوصول مرتين ما بيكرر الرقم" || { echo "FAIL: تكرار"; fail=1; }
X=$($P -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b'; select count(*) from queue_counters" 2>&1 | tail -1)
echo "$X" | grep -q "permission denied" && echo "PASS: عدّاد الدور مش مكشوف للمستخدمين" || { echo "FAIL: $X"; fail=1; }
exit $fail
