#!/bin/bash
# تشغيل Postgres المحلي (بيئة التطوير)
U=$(id -u postgres >/dev/null 2>&1 && echo postgres || echo pg)
pg_isready -h /tmp -q || su $U -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pgdata -l /tmp/pgdata/log -o '-k /tmp' start" >/dev/null 2>&1; sleep 1; pg_isready -h /tmp
