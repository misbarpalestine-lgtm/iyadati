#!/bin/bash
# نسخة احتياطية → استعادة بقاعدة جديدة → مقارنة البيانات + RLS لسا شغّال + المحرك بيكمّل
P="psql -h /tmp -U postgres -tAq"
pg_dump -h /tmp -U postgres -Fc t > /tmp/iyadati.dump || { echo "FAIL: dump"; exit 1; }
$P -c "drop database if exists t_restored" -c "create database t_restored"
$P -d t_restored -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if; end \$\$" >/dev/null
pg_restore -h /tmp -U postgres -d t_restored /tmp/iyadati.dump 2>/tmp/restore.err; 
Q="select (select count(*) from appointments)||'/'||(select count(*) from slot_offers)||'/'||(select count(*) from audit_logs)||'/'||(select count(*) from patients)"
A=$($P -d t -c "$Q"); B=$($P -d t_restored -c "$Q")
[ "$A" = "$B" ] && echo "PASS: البيانات متطابقة بعد الاستعادة ($B)" || echo "FAIL: $A ≠ $B"
R=$($P -d t_restored -c "select count(*) from pg_class where relname in ('clinics','doctors','schedules','patients','appointments','waiting_list','slot_offers','audit_logs','clinic_members','patient_links','public_booking_attempts','queue_counters','staff_accounts','push_subscriptions','notification_queue','departments','doctor_time_off','appointment_notices','reports','lab_settings','lab_tests','lab_ranges','lab_orders','lab_order_items','lab_samples','lab_sample_events','lab_report_versions','lab_results','lab_validation_events','lab_critical_alerts','lab_links','lab_verifications') and relrowsecurity and relforcerowsecurity")
[ "$R" = 32 ] && echo "PASS: RLS مفعّل على الـ32 جداول بعد الاستعادة" || echo "FAIL: RLS على $R"
X=$($P -d t_restored -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b'; select count(*) from appointments" | tail -1)
[ "$X" = 0 ] && echo "PASS: العزل شغّال بعد الاستعادة" || echo "FAIL: B شاف $X مواعيد من A"
$P -d t_restored -c "select sweep_offers()" >/dev/null 2>&1 && echo "PASS: المحرك بيكمّل شغله على القاعدة المستعادة" || echo "FAIL: sweep بعد الاستعادة"
