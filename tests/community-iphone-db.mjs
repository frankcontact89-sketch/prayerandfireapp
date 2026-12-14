import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
const {PGlite}=createRequire(import.meta.url)("@electric-sql/pglite");
const a="00000000-0000-4000-8000-000000000001", b="00000000-0000-4000-8000-000000000002", c="00000000-0000-4000-8000-000000000003";
const g1="00000000-0000-4000-8000-000000000004",g2="00000000-0000-4000-8000-000000000005";
const d1="00000000-0000-4000-8000-000000000011",d2="00000000-0000-4000-8000-000000000012";
const migration=name=>readFile("supabase/migrations/"+name,"utf8");

test("direct push recipient is server-derived, service-only, and claimed at most once", async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec("create table public.community_direct_messages(id uuid primary key,sender_id uuid,recipient_id uuid,read_at timestamptz,created_at timestamptz default now());create table public.community_blocks(blocker_id uuid,blocked_id uuid);");
  await db.exec(await migration("20261214032000_direct_push_claim.sql"));
  await db.query("insert into community_direct_messages(id,sender_id,recipient_id) values($1,$2,$3),($4,$2,$3)",[d1,a,b,d2]);
  await db.query("update community_direct_messages set read_at=now() where id=$1",[d2]);
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from claim_community_direct_push($1,$2)",[d1,a]),/permission denied/);
  await db.exec("reset role;set role service_role");
  async function targets(id,actor){return (await db.query("select * from claim_community_direct_push($1,$2)",[id,actor])).rows;}
  assert.deepEqual(await targets(d1,c),[]);
  assert.deepEqual(await targets(d2,a),[]);
  await db.exec("reset role");
  await db.query("insert into community_blocks values($1,$2)",[b,a]);
  await db.exec("set role service_role");
  assert.deepEqual(await targets(d1,a),[]);
  await db.exec("reset role;delete from community_blocks;set role service_role");
  assert.deepEqual(await targets(d1,a),[{recipient_id:b}]);
  assert.deepEqual(await targets(d1,a),[]);
 }finally{await db.close();}
});

test("inbox selects a visible group once and keeps exact unread counts under RLS",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;");
  await db.exec("create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('pf.uid',true),'')::uuid$$;");
  await db.exec("create table community_group_members(group_id uuid,user_id uuid);create table community_messages(id uuid primary key default gen_random_uuid(),group_id uuid,sender_id uuid,created_at timestamptz,body text,media_type text,deleted_at timestamptz);create table profiles(id uuid,username text);create table community_message_reads(message_id uuid,user_id uuid);");
  await db.exec("grant select on community_group_members,community_messages,profiles,community_message_reads to authenticated;alter table community_messages enable row level security;create policy my_group_messages on community_messages to authenticated using (exists(select from community_group_members gm where gm.group_id=community_messages.group_id and gm.user_id=auth.uid()));");
  await db.exec(await migration("20261214032500_community_inbox_summaries.sql"));
  await db.query("insert into community_group_members values($1,$2),($1,$3),($4,$5)",[g1,a,b,g2,c]);
  const msg=(id,g,s,age,body,deleted=false)=>db.query("insert into community_messages(id,group_id,sender_id,created_at,body,deleted_at) values($1,$2,$3,now()-$4::interval,$5,case when $6 then now() else null end)",[id,g,s,age,body,deleted]);
  await msg(d1,g1,b,"5 minutes","read");
  await msg(d2,g1,b,"3 minutes","latest");
  await db.query("insert into community_message_reads values($1,$2)",[d1,a]);
  await db.query("insert into community_messages(group_id,sender_id,created_at,body,deleted_at) values($1,$2,now(),'deleted',now()),($3,$4,now(),'private other group',null)",[g1,b,g2,c]);
  await db.query("insert into profiles values($1,'Sender')",[b]);
  await db.exec("set role authenticated;set pf.uid = '"+a+"';");
  const rows=(await db.query("select group_id,last_body,last_sender_name,unread_count::int,member_count::int from community_group_inbox_summaries()")).rows;
  assert.deepEqual(rows,[{group_id:g1,last_body:"latest",last_sender_name:"Sender",unread_count:1,member_count:2}]);
  await db.exec("reset role;set role anon");
  await assert.rejects(db.query("select * from community_group_inbox_summaries()"),/permission denied/);
 }finally{await db.close();}
});

test("invite requires signed-in consent, rejects expired/revoked links and counts one use",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;");
  await db.exec("create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('pf.uid',true),'')::uuid$$;create function public.has_community_access(uuid) returns boolean language sql as $$select $1 is not null and $1=auth.uid()$$;");
  await db.exec("create table community_groups(id uuid primary key,name text);create table community_group_members(group_id uuid,user_id uuid,role text,primary key(group_id,user_id));create table community_group_invite_links(id uuid primary key default gen_random_uuid(),group_id uuid,token text unique,revoked boolean default false,expires_at timestamptz,max_uses int,uses int not null default 0,updated_at timestamptz);");
  await db.exec(await migration("20261214033000_group_invite_atomic.sql"));
  const token="a".repeat(40),expired="b".repeat(40),revoked="c".repeat(40);
  await db.query("insert into community_groups values($1,'fixture')",[g1]);
  await db.query("insert into community_group_invite_links(group_id,token,expires_at,max_uses,revoked) values($1,$2,now()+interval '1 hour',1,false),($1,$3,now()-interval '1 hour',1,false),($1,$4,now()+interval '1 hour',1,true)",[g1,token,expired,revoked]);
  const use=async key=>(await db.query("select join_group_by_invite_token($1) as result",[key])).rows[0].result.status;
  await db.exec("set role anon");
  await assert.rejects(use(token),/permission denied/);
  await db.exec("reset role;set role authenticated;set pf.uid = '"+a+"';");
  assert.equal(await use(expired),"invalid");
  assert.equal(await use(revoked),"invalid");
  assert.equal(await use(token),"joined");
  assert.equal(await use(token),"already_member");
  await db.exec("set pf.uid = '"+b+"';");
  assert.equal(await use(token),"invalid");
  await db.exec("reset role");
  assert.deepEqual((await db.query("select uses from community_group_invite_links where token=$1",[token])).rows,[{uses:1}]);
 }finally{await db.close();}
});
