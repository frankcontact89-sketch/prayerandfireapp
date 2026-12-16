// Run against an in-memory PGlite instance; no Supabase project is contacted.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.PGLITE_MODULE||"@electric-sql/pglite");
const migration=await readFile(new URL("../supabase/migrations/20260702182023_118a1842-60bb-4de7-9cfb-627bad32e4a6.sql",import.meta.url),"utf8");
const ddl=migration.match(/-- READING PLANS\r?\n([\s\S]*?)-- LIBRARY ARTICLES/)?.[1];
assert.ok(ddl);
const admin="70000000-0000-4000-8000-000000000001", member="70000000-0000-4000-8000-000000000002";
const first="70000000-0000-4000-8000-000000000003", other="70000000-0000-4000-8000-000000000004";
test("the existing schema cascades a permitted parent delete and never changes children on a denied delete",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function public.has_role(uid uuid, role_name text) returns boolean language sql stable
        as $$ select uid = '${admin}'::uuid and role_name = 'admin' $$;
      create function public.update_updated_at_column() returns trigger language plpgsql
        as $$ begin new.updated_at = now(); return new; end $$;
    `);
    await db.exec(ddl);
    await db.exec(`
      insert into auth.users values ('${admin}'), ('${member}');
      insert into public.reading_plans (id,slug,title_en,duration_days)
        values ('${first}','fixture-delete','Fixture delete',1), ('${other}','fixture-keep','Fixture keep',1);
      insert into public.reading_plan_days (plan_id,day_number) values ('${first}',1), ('${other}',1);
      insert into public.reading_plan_progress (plan_id,day_number,user_id)
        values ('${first}',1,'${member}'), ('${other}',1,'${member}');
    `);
    const ids=async table=>(await db.query(`select plan_id from public.${table} order by plan_id`)).rows.map(r=>r.plan_id);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${member}',false)`);
    assert.deepEqual((await db.query("delete from public.reading_plans where id=$1 returning id",[first])).rows,[]);
    await db.exec("reset role");
    assert.deepEqual(await ids("reading_plan_days"),[first,other]);
    assert.deepEqual(await ids("reading_plan_progress"),[first,other]);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${admin}',false)`);
    assert.deepEqual((await db.query("delete from public.reading_plans where id=$1 returning id",[first])).rows,[{id:first}]);
    await db.exec("reset role");
    assert.deepEqual((await db.query("select id from public.reading_plans")).rows,[{id:other}]);
    assert.deepEqual(await ids("reading_plan_days"),[other]);
    assert.deepEqual(await ids("reading_plan_progress"),[other]);
  }finally{await db.close();}
});
