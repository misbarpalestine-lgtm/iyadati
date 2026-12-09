-- روابط متعددة للعيلة (يشتغل بعد 10)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table r7 (n serial, test text, ok boolean);
grant all on r7, r7_n_seq to anon, authenticated;
\set C '11111111-0000-0000-0000-000000000001'
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598900002') as a1 \gset
select issue_patient_link(:'C', '0598900002', false) as a2 \gset
reset role; reset request.jwt.claim.sub;
insert into r7(test,ok) select 'رابط إضافي ما بيبطّل الأول', exists (select 1 from link_ok(:'a1')) and exists (select 1 from link_ok(:'a2'));
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598900002') as a3 \gset
reset role; reset request.jwt.claim.sub;
insert into r7(test,ok) select 'إعادة إصدار صريحة بتبطّل كل القديم', not exists (select 1 from link_ok(:'a1')) and not exists (select 1 from link_ok(:'a2')) and exists (select 1 from link_ok(:'a3'));
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select issue_patient_link(:'C', '0598900002', false) as a4 \gset
select revoke_patient_link(:'C', '0598900002') \g /dev/null
reset role; reset request.jwt.claim.sub;
insert into r7(test,ok) select 'الإلغاء بيبطّل كل روابط العيلة', not exists (select 1 from link_ok(:'a3')) and not exists (select 1 from link_ok(:'a4'));
insert into r7(test,ok) select 'link_ok بيرجّع سطر واحد بالكثير لكل توكن', (select count(*) from link_ok(:'a3')) <= 1;
insert into r7(test,ok) select 'انسجل إضافة رابط', exists (select 1 from audit_logs where action = 'link_added');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$ begin perform issue_patient_link('11111111-0000-0000-0000-000000000001', '0598900002', false); insert into r7(test,ok) values ('الدكتور ما بيطلّع روابط (حتى الإضافية)', false);
exception when others then insert into r7(test,ok) values ('الدكتور ما بيطلّع روابط (حتى الإضافية)', sqlerrm = 'not allowed'); end $$;
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, test from r7 order by n;
select count(*) filter (where ok) || '/' || count(*) as total from r7;
