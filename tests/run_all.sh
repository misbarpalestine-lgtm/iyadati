#!/bin/bash
# يبني قاعدة t من الصفر ويشغّل كل الاختبارات
set -e; cd "$(dirname "$0")/.."
psql -h /tmp -U postgres -q -c "drop database if exists t" -c "create database t"
for f in tests/00_supabase_stub.sql supabase/migrations/*.sql; do psql -h /tmp -U postgres -d t -q -v ON_ERROR_STOP=1 -f $f >/dev/null 2>&1; done
psql -h /tmp -U postgres -d t -q -f tests/01_isolation_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
tests/02_race_test.sh
psql -h /tmp -U postgres -d t -q -f tests/04_public_booking_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
tests/05_public_race.sh
psql -h /tmp -U postgres -d t -q -f tests/08_public_page_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
tests/06_queue_test.sh
psql -h /tmp -U postgres -d t -q -f tests/07_roles_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/09_patient_page_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/10_reschedule_waitlist_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/11_multi_links_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/12_admin_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/13_push_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/14_departments_timeoff_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/15_move_notify_test.sql 2>&1 | grep -E "FAIL|ERROR|error|^ *[0-9]+/[0-9]+"
psql -h /tmp -U postgres -d t -q -f tests/16_move_reply_test.sql 2>&1 | grep -E "FAIL|ERROR|error|RESULT"
psql -h /tmp -U postgres -d t -q -f tests/17_reports_test.sql 2>&1 | grep -E "FAIL|ERROR|error|RESULT|PASS T"
psql -h /tmp -U postgres -d t -q -f tests/18_redesign_test.sql 2>&1 | grep -E "FAIL|ERROR|error|RESULT"
psql -h /tmp -U postgres -d t -q -f tests/19_lab_test.sql 2>&1 | grep -E "FAIL|ERROR|error|RESULT"
tests/03_backup_restore.sh
