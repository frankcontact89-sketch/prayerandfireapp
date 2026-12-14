import assert from 'node:assert/strict';
const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002', g='00000000-0000-4000-8000-000000000003';
const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const bytes=new Uint8Array(await crypto.subtle.exportKey('pkcs8',key.privateKey));
Deno.env.set('APNS_PRIVATE_KEY',btoa(String.fromCharCode(...bytes)));
Deno.env.set('APNS_ENV','production'); Deno.env.set('APNS_BUNDLE_ID','com.frankcontact89.prayerandfiremobile');
Deno.env.set('APNS_KEY_ID','SYNTHETIC'); Deno.env.set('APNS_TEAM_ID','SYNTHETIC_TEAM');
Deno.env.set('SUPABASE_URL','http://127.0.0.1:54321'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','synthetic-server'); Deno.env.set('SUPABASE_ANON_KEY','synthetic-anon');
const out=[], calls=[]; let handler, claimed=false, code=200;
Deno.serve=fn=>{handler=fn};
const decoded=x=>Uint8Array.from(atob(x.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const j=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
globalThis.fetch=async (input,init)=>{
 const u=new URL(typeof input==='string'?input:input.url);
 const headers=new Headers(init?.headers ?? input.headers);
 calls.push({path:u.pathname,method:init?.method??'GET'});
 if(u.hostname==='api.push.apple.com'){
  assert.equal(headers.get('apns-topic'),'com.frankcontact89.prayerandfiremobile');
  assert.equal(headers.get('apns-push-type'),'alert');
  const [h,p,s]=headers.get('authorization').split(' ')[1].split('.');
  assert.equal(JSON.parse(new TextDecoder().decode(decoded(h))).alg,'ES256');
  assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key.publicKey,decoded(s),new TextEncoder().encode(h+'.'+p)),true);
  out.push(JSON.parse(init.body));
  return code===200 ? new Response(null,{status:200}) : j({reason:'Unregistered'},code);
 }
 assert.equal(u.hostname,'127.0.0.1');
 if(u.pathname==='/auth/v1/user')return headers.get('authorization')==='Bearer signed-a'?j({id:a}):j({message:'unauthorized'},401);
 if(u.pathname.endsWith('/claim_community_direct_push')){
   const body=JSON.parse(init.body); assert.deepEqual(body,{_message:g,_actor:a});
   const data=claimed?[]:[{recipient_id:b}];claimed=true;return j(data);
 }
 if(u.pathname.endsWith('/user_push_tokens') && init?.method==='PATCH')return j([]);
 if(u.pathname.endsWith('/user_push_tokens')) {
  assert.equal(u.searchParams.get('enabled'),'eq.true');assert.equal(u.searchParams.get('user_id'),`in.(${b})`);
  return j([{token:'test-device-token',locale:'es',platform:'ios',user_id:b},{token:'test-device-token',locale:'es',platform:'ios',user_id:b}]);
 }
 if(u.pathname.endsWith('/community_messages'))return j({id:g,group_id:g,sender_id:a,body:'Welcome @member'});
 if(u.pathname.endsWith('/community_push_targets'))return j([{user_id:b}]);
 if(u.pathname.endsWith('/community_groups'))return j({name:'Staging group'});
 if(u.pathname.endsWith('/profiles'))return u.searchParams.has('id') && u.searchParams.get('id').startsWith('in.')?j([{id:b,username:'member'}]):j({username:'Sender'});
 if(u.pathname.endsWith('/is_group_admin'))return j(true);
 throw new Error('Unmapped fixture: '+u.pathname);
};
await import(new URL('../supabase/functions/community-push/index.ts', import.meta.url).href);
const post=async (auth,body)=>{const r=await handler(new Request('http://127.0.0.1:54321',{method:'POST',body:JSON.stringify(body),headers:auth?{Authorization:'Bearer '+auth}:{}}));return [r.status,await r.json()]};
const dm={kind:'direct_message',message_id:g};
assert.equal((await post(null,dm))[0],401);
assert.equal((await post('unknown',dm))[0],401);
assert.equal((await post('signed-a',{...dm,message_id:'invalid'}))[0],400);
assert.equal((await post('signed-a',{...dm,user_ids:[a]}))[1].dispatched,1);
assert.equal(out[0].aps.alert.body,'Tienes un mensaje privado nuevo');
assert.equal(out[0].direct_peer_id,a);
assert.equal((await post('signed-a',dm))[1].dispatched,0);
assert.equal(out.length,1);
assert.equal((await post('signed-a',{kind:'message',message_id:g}))[1].dispatched,1);
assert.equal(out[1].mentions,b);
assert.equal((await post('signed-a',{kind:'pinned',message_id:g}))[1].dispatched,1);
assert.ok(out[2].aps.alert.body.startsWith('📌'));
claimed=false;code=410;
assert.equal((await post('signed-a',dm))[1].dispatched,0);
assert.ok(calls.some(x=>x.path.endsWith('/user_push_tokens') && x.method==='PATCH'));
console.log('Edge runtime: 8 checks passed (authentication, ID validation, server recipient, ES payload, deduplication, mentions, pinned announcements, APNs 410); local synthetic Apple signer, zero real notifications.');
