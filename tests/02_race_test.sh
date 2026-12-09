#!/bin/bash
# اختبارات التزامن. بتشتغل على قاعدة t بعد 01_isolation_test.sql
P="psql -h /tmp -U postgres -d t -tAq"
C=11111111-0000-0000-0000-000000000001; D=d1000000-0000-0000-0000-000000000001
fail=0; ok(){ echo "PASS: $1"; }; bad(){ echo "FAIL: $1"; fail=1; }

# تجهيز موعد ملغي جديد + منتظرين
$P >/dev/null <<SQL
insert into appointments (id, clinic_id, doctor_id, patient_id, starts_at, ends_at) values
 ('ab000000-0000-0000-0000-0000000000f1','$C','$D','a1000000-0000-0000-0000-000000000003', now()+interval '2 day', now()+interval '2 day 15 min');
update appointments set status='cancelled' where id='ab000000-0000-0000-0000-0000000000f1';
insert into waiting_list (clinic_id, doctor_id, patient_id, wanted_date) values
 ('$C','$D','a1000000-0000-0000-0000-000000000003', ((now()+interval '2 day') at time zone 'Asia/Hebron')::date),
 ('$C','$D','a1000000-0000-0000-0000-000000000002', ((now()+interval '2 day') at time zone 'Asia/Hebron')::date);
SQL

# 1) 8 كنّاسين بالتوازي → عرض مفتوح واحد بس
for i in $(seq 8); do $P -c "select sweep_offers()" >/dev/null 2>&1 & done; wait
N=$($P -c "select count(*) from slot_offers where cancelled_appointment_id='ab000000-0000-0000-0000-0000000000f1' and status in ('draft','pending')")
[ "$N" = 1 ] && ok "8 كنّاسين متوازيين → عرض مفتوح واحد" || bad "8 كنّاسين → $N عروض"

# 2) قبولين بنفس اللحظة → واحد بس
OFFER=$($P -c "select id from slot_offers where cancelled_appointment_id='ab000000-0000-0000-0000-0000000000f1' and status='draft'")
PHONE=$($P -c "select p.phone from slot_offers o join waiting_list w on w.id=o.waiting_id join patients p on p.id=w.patient_id where o.id='$OFFER'")
AUTH="set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';"
TOK=$($P -c "$AUTH select issue_patient_link('$C','$PHONE')" | tail -1)
$P -c "$AUTH select mark_offer_sent('$OFFER')" >/dev/null
for i in $(seq 6); do ( $P -c "set role anon; select accept_offer('$OFFER','$TOK')" >/tmp/acc_$i 2>&1 ) & done; wait
W=$(grep -L ERROR /tmp/acc_* | wc -l)
N=$($P -c "select count(*) from appointments where source='recovery' and status<>'cancelled' and starts_at=(select starts_at from appointments where id='ab000000-0000-0000-0000-0000000000f1')")
[ "$W" = 1 ] && [ "$N" = 1 ] && ok "6 قبولات متزامنة → نجح واحد وانحجز موعد واحد" || bad "قبولات: نجح $W، مواعيد $N"

# 3) 10 حجوزات متزامنة لنفس الخانة → واحد بس
T="now()+interval '5 day'"
for i in $(seq 10); do ( $P -c "insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at) values ('$C','$D','a1000000-0000-0000-0000-000000000002', date_trunc('hour',$T), date_trunc('hour',$T)+interval '15 min')" >/dev/null 2>&1 ) & done; wait
N=$($P -c "select count(*) from appointments where starts_at=date_trunc('hour',$T) and status<>'cancelled'")
[ "$N" = 1 ] && ok "10 حجوزات متزامنة لنفس الخانة → حجز واحد" || bad "حجوزات متزامنة → $N"

# 4) قبول بنفس لحظة انتهاء المهلة عبر الكنّاس → يا قبول يا انتهاء، مش الاثنين
$P -c "update appointments set status='cancelled' where source='recovery' and starts_at=(select starts_at from appointments where id='ab000000-0000-0000-0000-0000000000f1') and status='booked'" >/dev/null
$P -c "select sweep_offers()" >/dev/null
O2=$($P -c "select o.id from slot_offers o join appointments a on a.id=o.cancelled_appointment_id where a.source='recovery' and o.status='draft' limit 1")
if [ -n "$O2" ]; then
  PH2=$($P -c "select p.phone from slot_offers o join waiting_list w on w.id=o.waiting_id join patients p on p.id=w.patient_id where o.id='$O2'")
  TK2=$($P -c "$AUTH select issue_patient_link('$C','$PH2')" | tail -1)
  $P -c "$AUTH select mark_offer_sent('$O2')" >/dev/null
  $P -c "update slot_offers set expires_at = now() + interval '300 ms' where id='$O2'" >/dev/null
  sleep 0.25; ( $P -c "set role anon; select accept_offer('$O2','$TK2')" >/dev/null 2>&1 ) & ( sleep 0.1; $P -c "select sweep_offers()" >/dev/null 2>&1 ) & wait
  S=$($P -c "select status from slot_offers where id='$O2'")
  B=$($P -c "select count(*) from slot_offers where id='$O2' and status='accepted' and result_appointment_id is not null")
  { [ "$S" = accepted ] && [ "$B" = 1 ]; } || [ "$S" = expired ] && ok "قبول × انتهاء متزامنين → حالة وحدة متسقة ($S)" || bad "قبول × انتهاء → $S"
else bad "ما انعمل عرض للاختبار 4"; fi
exit $fail
