// Run with the full isolated fixture build at https://fixture.invalid. No real writes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const base=process.env.PF_TEST_URL||"http://127.0.0.1:4177";
assert.equal(new URL(base).hostname,"127.0.0.1");
const owner="70000000-0000-4000-8000-000000000001";
const fixturePin=createHash("sha256").update(owner).digest("hex");
const originalPin=readFileSync(new URL("../src/hooks/useUserRole.ts",import.meta.url),"utf8").match(/PRIMARY_ADMIN_UUID_HASH = "([a-f0-9]{64})"/)?.[1];
assert.ok(originalPin);

test("editing dates from the real admin route preserves instants and rejects invalid local times", {timeout:25000}, async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:360,height:700},timezoneId:"America/New_York",serviceWorkers:"block"});
    page.setDefaultTimeout(4500);
    const user={id:owner,email:"admin-fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.now()/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:owner,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(s=>localStorage.setItem("sb-fixture-auth-token",JSON.stringify(s)),session);
    const event={id:"70000000-0000-4000-8000-000000000022",title:"Fixture event",event_date:"2026-12-15T23:30:45Z",is_online:true,is_active:true};
    const writes=[];
    let refuseUpdate=false;
    let attendeeReads=0;
    let legacyNamesOnly=true;
    const notices=[];
    const logged=[];
    page.on("console",message=>logged.push(message.text()));
    await page.routeWebSocket("**/*",socket=>socket.close());
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(url.origin===base){
        if(!/\/assets\/App-.*\.js$/.test(url.pathname))return route.continue();
        const response=await route.fetch(),js=await response.text();
        assert.ok(js.includes("fixture.invalid"));
        assert.ok(js.includes(originalPin));
        return route.fulfill({response,body:js.replaceAll(originalPin,fixturePin)});
      }
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,PATCH,POST,OPTIONS"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers});
      const name=url.pathname.split("/").pop();
      if(name==="events"&&method==="PATCH"){
        assert.equal(url.searchParams.get("id"),"eq."+event.id);
        const patch=req.postDataJSON();
        writes.push(patch);
        if(refuseUpdate)return route.fulfill({status:200,headers,json:null});
        Object.assign(event,patch);
        return route.fulfill({status:200,headers,json:{id:event.id}});
      }
      if(name==="admin_event_attendee_profiles"&&method==="POST"){
        assert.deepEqual(req.postDataJSON(),{p_event_id:event.id});
        attendeeReads++;
        if (legacyNamesOnly) return route.fulfill({status:404,headers,json:{code:"PGRST202",message:"Fixture rollout missing RPC"}});
        return route.fulfill({status:200,headers,json:[{id:"fixture-rsvp",user_id:owner,created_at:event.event_date,username:"Fixture attendee",email:"authorized-fixture@example.invalid"}]});
      }
      if(name==="profiles"){
        assert.doesNotMatch(url.searchParams.get("select")??"",/email|\*/);
      }
      if(name==="notifications"&&method==="POST"){
        notices.push(req.postDataJSON());
        assert.equal(url.searchParams.get("select"),"id");
        return route.fulfill({status:200,headers,json:notices.length===1?null:{id:"simulated-notice"}});
      }
      if(!["GET","HEAD"].includes(method))assert.fail(`Unexpected write to ${name}`);
      const rows={user,profiles:[{id:owner,username:"Fixture owner"}],user_roles:[{role:"admin"}],events:[event],event_rsvps:[{id:"fixture-rsvp",user_id:owner,created_at:event.event_date}]};
      let json=rows[name]??[];
      if(req.headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(json))json=json[0]??null;
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json})});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Profile",exact:true}).click({timeout:6000});
    await page.getByRole("button",{name:"Admin Panel",exact:true}).click({timeout:6000});
    await page.getByRole("tab",{name:"Events",exact:true}).click();
    await page.getByRole("button",{name:/^Attendees /}).click();
    await page.getByRole("dialog").getByText("Fixture owner",{exact:true}).waitFor();
    assert.equal(await page.getByRole("dialog").getByText("authorized-fixture@example.invalid",{exact:true}).count(),0);
    await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
    legacyNamesOnly=false;
    await page.getByRole("button",{name:/^Attendees /}).click();
    await page.getByRole("dialog").getByText("authorized-fixture@example.invalid",{exact:true}).waitFor();
    assert.equal(attendeeReads,2);
    await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
    const edit=()=>page.getByRole("button",{name:"Edit",exact:true}).click();
    const dialog=page.getByRole("dialog");
    const when=dialog.locator('input[type="datetime-local"]');
    const submit=()=>dialog.getByRole("button",{name:"Update",exact:true}).click();
    await edit();
    assert.equal(await when.inputValue(),"2026-12-15T18:30","event should open in the device's editable local time");
    await dialog.getByPlaceholder("Title",{exact:true}).fill("Title only");
    await submit();
    await dialog.waitFor({state:"hidden"});
    assert.equal(writes.length,1);
    assert.equal(Object.hasOwn(writes[0],"event_date"),false);
    assert.equal(event.event_date,"2026-12-15T23:30:45Z");
    await edit();
    await when.fill("2026-12-15T19:30");
    await submit();
    await dialog.waitFor({state:"hidden"});
    assert.equal(event.event_date,"2026-12-16T00:30:00.000Z");
    await edit();
    for(const invalid of ["2026-03-08T02:30","2026-11-01T01:30"]){
      await when.fill(invalid);
      await submit();
      await dialog.getByRole("alert").waitFor({timeout:4000});
      assert.equal(writes.length,2);
    }
    await when.fill("2026-12-17T19:30");
    await dialog.getByPlaceholder("Title",{exact:true}).fill("Keep this unsaved edit");
    refuseUpdate=true;
    await submit();
    await page.getByText("Could not save the event.",{exact:true}).waitFor({timeout:4000});
    assert.equal(await dialog.getByPlaceholder("Title",{exact:true}).inputValue(),"Keep this unsaved edit");
    assert.equal(event.event_date,"2026-12-16T00:30:00.000Z");
    await dialog.getByRole("button",{name:"Close",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await page.getByRole("tab",{name:"Notifications",exact:true}).click();
    await page.getByText(/does not send a push alert to phones/).waitFor({timeout:4000});
    const noticeText="Synthetic message, not for delivery";
    const input=page.getByRole("textbox",{name:"Notice for all users",exact:true});
    await input.fill(noticeText);
    const post=page.getByRole("button",{name:"Post in the app",exact:true});
    await post.click();
    await page.getByText("Could not confirm the notice.",{exact:true}).waitFor({timeout:4000});
    assert.equal(await input.inputValue(),noticeText);
    assert.equal(await page.getByText("Notice posted in the app",{exact:true}).count(),0);
    await post.click();
    await page.getByText("Notice posted in the app",{exact:true}).waitFor({timeout:4000});
    assert.equal(await input.inputValue(),"");
    assert.equal(notices.length,2);
    assert.ok(notices.every(n=>n.user_id===null&&n.type==="admin_message"&&n.message===noticeText));
    assert.ok(logged.every(line=>!line.includes(noticeText)));
  }finally{await browser.close();}
});
