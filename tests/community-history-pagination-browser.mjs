// Use a loopback build with VITE_SUPABASE_URL=https://fixture.invalid and VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("recent history opens quickly, keeps reading position, and catches a live message and deletion", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  let release;
  const delayedSend = new Promise(resolve => { release = resolve; });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const uid = "10000000-0000-4000-8000-000000000001";
    const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
    const token = ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join(".");
    const session = { access_token: token, refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, user };
    await page.addInitScript(value => localStorage.setItem("sb-fixture-auth-token", JSON.stringify(value)), session);
    let publishChange, publishMembershipRefresh, lateHistory, endLateHistory;
    let revoked=false, holdHistory=false;
    await page.routeWebSocket("wss://fixture.invalid/**", socket => {
      socket.onMessage(message => {
        if (typeof message !== "string") return;
        const raw = JSON.parse(message), array = Array.isArray(raw);
        const [joinRef, ref, topic, event, requestPayload] = array ? raw : [raw.join_ref, raw.ref, raw.topic, raw.event, raw.payload];
        if (!ref) return;
        const payload = { status: "ok", response: { postgres_changes: (requestPayload?.config?.postgres_changes ?? []).map((filter, id) => ({ ...filter, id: id + 1 })) } };
        if(event==="phx_join"&&topic.startsWith("realtime:chat:")){
          publishChange=(type, record)=>{
            const change={ids:[1],data:{schema:"public",table:"community_messages",commit_timestamp:new Date().toISOString(),type,record,
              old_record:type==="UPDATE"?{id:record.id}:{}, columns:[],errors:null}};
            socket.send(JSON.stringify(array ? [ref,null,topic,"postgres_changes",change] :
              {join_ref:ref,ref:null,topic,event:"postgres_changes",payload:change}));
          };
        }
        if(event==="phx_join"&&topic.startsWith("realtime:group-access:")){
          publishMembershipRefresh=()=>{
            const signal={type:"broadcast",event:"membership_refresh",payload:{}};
            socket.send(JSON.stringify(array ? [ref,null,topic,"broadcast",signal] :
              {join_ref:ref,ref:null,topic,event:"broadcast",payload:signal}));
          };
        }
        socket.send(JSON.stringify(array ? [joinRef, ref, topic, "phx_reply", payload] : { join_ref: joinRef, ref, topic, event: "phx_reply", payload }));
      });
    });
    const groups = ["Fixture Group A","Fixture Group B"].map((name,index) => ({
      id: `20000000-0000-4000-8000-00000000000${index + 1}`, name, created_by: uid, updated_at: "2026-12-15T12:00:00Z",
    }));
    const messages = Array.from({length:263}, (_, index) => ({
      id: `30000000-0000-4000-8000-${String(index).padStart(12,"0")}`,
      group_id: groups[0].id, sender_id:uid, body:`Fixture history ${index}`,
      created_at:"2026-12-15T12:00:00Z",
    })).reverse();
    const limits = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const path = url.pathname.split("/").pop(), method = route.request().method();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS" };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      const groupFilter = url.searchParams.get("group_id");
      if (path === "community_messages" && method === "GET" && groupFilter) {
        const size = Number(url.searchParams.get("limit")) || messages.length;
        const cursor = url.searchParams.get("or");
        const lastId = cursor?.match(/id\.lt\.([a-f0-9-]+)/)?.[1];
        if (cursor) await delayedSend;
        limits.push(size);
        const results = messages.filter(row => "eq." + row.group_id === groupFilter && (!lastId || row.id < lastId)).slice(0,size);
        if(holdHistory){
          holdHistory=false;
          // Model an authorized response already in flight before revocation.
          await new Promise(resolve=>{lateHistory=true;endLateHistory=resolve;});
        }
        return route.fulfill({ status: 200, headers, json:results }).catch(()=>{});

      }
      const rows = {user, profiles:[{id:uid,username:"QA profile",avatar_url:null}],
        community_group_members:(revoked?groups.slice(1):groups).map(group=>({group_id:group.id,user_id:uid,role:"member"})),
        community_groups:groups,
        community_group_inbox_summaries:groups.map(group=>({group_id:group.id,member_count:1,unread_count:0})),
        community_can_create_group:false};
      let data=rows[path]??[];
      if(route.request().headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(data))data=data[0]??null;
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json:data})});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Community",exact:true}).click({timeout:8000});
    await page.getByRole("button").filter({has:page.getByText(groups[0].name,{exact:true})}).first().click({timeout:8000});
    const message=index=>page.getByText(`Fixture history ${index}`,{exact:true});
    await message(262).waitFor({timeout:5000});
    assert.deepEqual(limits,[60]);
    assert.equal(await message(0).count(),0,"older page remains pending");
    const anchor=message(224);
    await anchor.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    const before=await anchor.evaluate(el=>el.getBoundingClientRect().top);
    release();
    await message(0).waitFor({timeout:6500});
    const after=await anchor.evaluate(el=>el.getBoundingClientRect().top);
    assert.ok(Math.abs(after-before)<6,`older history moved the reading position: ${before} → ${after}`);
    assert.deepEqual(limits.slice(0,3),[60,200,200]);
    assert.equal(await page.getByText(/^Fixture history \d+$/).count(),263);
    assert.equal(typeof publishChange,"function");
    const live={...messages[0],id:"30000000-0000-4000-8000-000000000263",sender_id:"10000000-0000-4000-8000-000000000009",body:"Incoming realtime message"};
    messages.unshift(live);
    publishChange("INSERT",live);
    const liveBubble=page.getByText(live.body,{exact:true});
    await liveBubble.waitFor({timeout:6500});
    assert.equal(await message(0).count(),1,"a new message must not replace the old history");
    const deleted={...live,deleted_at:new Date().toISOString(),deleted_by_role:"author"};
    messages[0]=deleted;
    publishChange("UPDATE",deleted);
    await liveBubble.waitFor({state:"detached",timeout:6500});
    await page.getByText("This message was deleted.",{exact:true}).waitFor({timeout:6500});
    assert.equal(await message(0).count(),1);
    assert.equal(typeof publishMembershipRefresh,"function");
    holdHistory=true;
    publishChange("INSERT",live);
    for(let i=0;i<100&&!lateHistory;i++)await page.waitForTimeout(25);
    assert.ok(lateHistory,"a chat request is pending before the membership changes");
    revoked=true;
    publishMembershipRefresh();
    await page.getByText(groups[1].name,{exact:true}).waitFor({timeout:6500});
    assert.equal(await page.getByText(groups[0].name,{exact:true}).count(),0);
    assert.equal(await message(0).count(),0);
    endLateHistory();
    // Let queued network/read handlers run before asserting old content cannot reappear.
    await page.waitForTimeout(120);
    assert.equal(await page.getByText(groups[0].name,{exact:true}).count(),0);
    assert.equal(await message(0).count(),0);


  } finally { release?.(); await browser.close(); }
});
