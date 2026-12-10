import 'server-only';
import { Pool, PoolClient } from 'pg';

const g = globalThis as unknown as { __pool?: Pool };
export const pool = g.__pool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
g.__pool = pool;

/** كل استعلام للموظف بيمشي جوّا معاملة بدور authenticated وهويته — RLS هي اللي بتعزل. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function asUser<T>(uid: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  if (!UUID.test(uid)) throw new Error('bad uid');   // بنتأكد قبل ما ندخله بنص الاستعلام
  const c = await pool.connect();
  try {
    // كل التهيئة برحلة وحدة للقاعدة بدل تلاتة — الفرق بيبان لما القاعدة ببلد تاني.
    // الصيغتين: القديمة (claim.sub) والجديدة (claims JSON) — عشان auth.uid() يشتغل محليًا وعلى Supabase
    await c.query(
      `begin;
       select set_config('request.jwt.claim.sub', '${uid}', true),
              set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
       set local role authenticated;`);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** استعلامات الزوار (بلا دخول): دور anon — بيوصل بس للدوال العامة. */
export async function asAnon<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin; set local role anon;');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
