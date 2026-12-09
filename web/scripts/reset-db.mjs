// يمسح قاعدة التطوير ويعيد بناءها فاضية (بعدها شغّل seed). للتجربة بس — مش للسيرفر الحقيقي.
import pg from 'pg';
const url = new URL(process.env.DATABASE_URL || 'postgres://postgres@localhost/iyadati_dev?host=/tmp');
const name = url.pathname.slice(1);
url.pathname = '/postgres';
const c = new pg.Client({ connectionString: url.toString() });
await c.connect();
await c.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [name]);
await c.query(`drop database if exists "${name}"`);
await c.query(`create database "${name}"`);
await c.end();
console.log('تمام: القاعدة ' + name + ' صارت فاضية');
