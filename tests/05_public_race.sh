#!/bin/bash
# 10 مرضى بيحجزوا نفس الخانة من الصفحة بنفس اللحظة، و6 طلبات من نفس الرقم لدكاترة مختلفين
P="psql -h /tmp -U postgres -d t -tAq"; fail=0
S="((current_date+15)+time '09:00') at time zone 'Asia/Hebron'"
for i in $(seq 10); do ( $P -c "set role anon; select book_public('dent','d3000000-0000-0000-0000-000000000003',$S,'مريض رقم $i سباق سباق','05990000$((10+i))','race-dev-$i')" >/dev/null 2>&1 ) & done; wait
N=$($P -c "select count(*) from appointments where doctor_id='d3000000-0000-0000-0000-000000000003' and starts_at=$S and status<>'cancelled'")
[ "$N" = 1 ] && echo "PASS: 10 حجوزات متزامنة من الصفحة لنفس الخانة → واحد" || { echo "FAIL: $N"; fail=1; }
for d in d1000000-0000-0000-0000-000000000001 d3000000-0000-0000-0000-000000000003 d4000000-0000-0000-0000-000000000004 d5000000-0000-0000-0000-000000000005; do
  ( $P -c "set role anon; select book_public('dent','$d',((current_date+15)+time '09:30') at time zone 'Asia/Hebron','فرد فرد فرد $d','0599777777','fam-$d')" >/dev/null 2>&1 ) & done; wait
N=$($P -c "select count(*) from appointments a join patients p on p.id=a.patient_id where p.phone='0599777777' and a.status='booked'")
[ "$N" -le 3 ] && echo "PASS: 4 حجوزات متزامنة لنفس الرقم → $N (الحد 3)" || { echo "FAIL: حد الرقم انخرق ($N)"; fail=1; }
exit $fail
