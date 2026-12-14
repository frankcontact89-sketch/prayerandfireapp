const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
(async()=>{
 const pg=new PGlite();
 const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002';
 try{
 await pg.exec(`create role authenticated; create role anon; create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('pf.uid',true),'')::uuid$$;
 create table auth.users(id uuid primary key);
 create table public.user_push_tokens (id uuid default gen_random_uuid() primary key,user_id uuid not null references auth.users(id) on delete cascade,token text not null unique,platform text default 'ios' not null,enabled boolean default true not null,last_seen_at timestamptz default now() not null,created_at timestamptz default now() not null,updated_at timestamptz default now() not null,locale text default 'en');
 alter table public.user_push_tokens enable row level security;
 grant select,insert,update,delete on public.user_push_tokens to authenticated;
 create policy own_select on public.user_push_tokens for select to authenticated using (user_id=auth.uid());
 create policy own_insert on public.user_push_tokens for insert to authenticated with check (user_id=auth.uid());
 create policy own_update on public.user_push_tokens for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 create policy own_delete on public.user_push_tokens for delete to authenticated using(user_id=auth.uid());`);
 await pg.query('insert into auth.users values ($1),($2)',[a,b]);
 const set=uid=>pg.exec(`set role authenticated;set pf.uid='${uid}'`);
 const add=(uid,token)=>pg.query('insert into user_push_tokens(user_id,token,locale) values($1,$2,\'es\') on conflict(token) do update set user_id=excluded.user_id, locale=excluded.locale, enabled=true returning enabled',[uid,token]);
 await set(a); await add(a,'a-phone1');await add(a,'a-phone2');
 await set(b); await add(b,'b-phone');
 assert.deepEqual((await pg.query('select token from user_push_tokens')).rows,[{token:'b-phone'}]);
 await assert.rejects(add(b,'a-phone1'),/row-level security/);
 assert.equal((await pg.query('update user_push_tokens set enabled=false where user_id=$1 and token=$2 returning id',[a,'a-phone1'])).rows.length,0);
 await assert.rejects(add(a,'falsely-owned'),/row-level security/);
 await set(a);await pg.query('update user_push_tokens set enabled=false where user_id=$1 and token=$2',[a,'a-phone1']);
 assert.deepEqual((await pg.query('select token,enabled from user_push_tokens order by token')).rows,[{token:'a-phone1',enabled:false},{token:'a-phone2',enabled:true}]);
 await add(a,'a-phone1');
 assert.equal((await pg.query("select enabled from user_push_tokens where token='a-phone1'")).rows[0].enabled,true);
 await pg.exec('reset role;set role anon');
 await assert.rejects(pg.query('select token from user_push_tokens'),/permission denied/);
 console.log('Registro bajo RLS con 2 cuentas y 3 dispositivos ficticios: dueño, select/update ajenos, colisión token, alta, baja por dispositivo, reactivación y anon verificados.');
 }finally{await pg.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
