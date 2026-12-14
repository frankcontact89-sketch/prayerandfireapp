// Run with PGlite present in module resolution. Uses a fresh in-memory database, no Supabase connection.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const [alice,bob,cara] = [1,2,3].map(n => `00000000-0000-0000-0000-00000000000${n}`);
try {
  await db.exec(`
    create schema auth;
    create role anon; create role authenticated;
    create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.profiles(id uuid primary key);
    create table public.community_admins(user_id uuid,role text);
    create table public.community_blocks(blocker_id uuid,blocked_id uuid);
    create function public.is_community_global_admin(u uuid) returns boolean language sql as $$
      select exists(select from public.community_admins where user_id=u and role in ('owner','admin')) $$;
    create function public.has_community_access(u uuid default auth.uid()) returns boolean language sql as $$
      select u is not null and u=auth.uid() $$;
    create function public.can_send_community_direct_message(u uuid) returns boolean language sql as $$
      select auth.uid() <> u and not exists(select from public.community_blocks where
      (blocker_id=auth.uid() and blocked_id=u) or (blocked_id=auth.uid() and blocker_id=u)) $$;
    insert into auth.users values ('${alice}','alice-secret@example.test'),('${bob}','bob-secret@example.test'),('${cara}','cara-secret@example.test');
    insert into public.profiles values ('${alice}'),('${bob}');
    insert into public.community_admins values ('${bob}','admin');
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261214122500_community_directory.sql', import.meta.url),'utf8'));
  async function as(id) { await db.exec(`reset role; set request.jwt.claim.sub='${id}'; set role authenticated`); }
  async function page(query = '',offset = 0) {
    return (await db.query('select public.community_directory_page($1,$2) as info',[query,offset])).rows[0].info;
  }
  async function set(name,dm) { return db.query('select public.community_directory_set($1,$2)',[name,dm]); }
  async function allows(id) {return (await db.query('select public.community_directory_dm_allowed($1) as allowed',[id])).rows[0].allowed;}
  await db.exec('set role anon');
  await assert.rejects(page(),/permission denied/);
  await as('');
  await assert.rejects(page(),/Access denied/);
  await assert.rejects(set('Cara',true),/Access denied/);
  await as(alice);
  assert.deepEqual(await page(),{total:0,mine:null,members:[]});
  await assert.rejects(db.query('select * from public.community_directory_preferences'),/permission denied/);
  for(const invalid of ['alice-secret','alice@example.test','Alice 123 456 7890']) await assert.rejects(set(invalid,true),/Invalid directory name/);
  await as(bob);
  await set('Bób Souza',false);
  await as(alice);
  assert.equal((await page()).total,1);
  const listing = (await page('ób')).members;
  assert.deepEqual(listing,[{id:bob,name:'Bób Souza',admin:true,canMessage:false}]);
  assert.deepEqual((await page('ób',1)).members,[]);
  assert.deepEqual((await page('%')).members,[]);
  assert.equal(await allows(bob),false);
  await as(bob); await set('Bób Souza',true);
  await as(alice); assert.equal(await allows(bob),true);
  await db.exec(`reset role; insert into public.community_blocks values ('${bob}','${alice}')`);
  await as(alice); assert.equal(await allows(bob),false); assert.deepEqual((await page()).members,[]);
  await as(bob); await set('',false); assert.equal((await page()).mine,null);
  await as(cara); assert.deepEqual(await page(),{total:0,mine:null,members:[]});
  await assert.rejects(set('Cara',true),/Access denied/);
  console.log('PASS: isolated PostgreSQL directory checks (membership, admin, opt-in, DM consent, RLS, redaction, blocking, pagination).');
} finally { await db.close(); }
