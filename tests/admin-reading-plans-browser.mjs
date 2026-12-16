// Loopback Vite build only: VITE_SUPABASE_URL=https://fixture.invalid and VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
const owner = "70000000-0000-4000-8000-000000000001";
const publishedPin = readFileSync(new URL("../src/hooks/useUserRole.ts", import.meta.url), "utf8")
  .match(/PRIMARY_ADMIN_UUID_HASH = "([a-f0-9]{64})"/)?.[1];
assert.ok(publishedPin);
const fixturePin = createHash("sha256").update(owner).digest("hex");

test("Admin Reading Plans cancels without writes and removes children only through a confirmed parent DELETE", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: {width:390,height:844}, serviceWorkers:"block" });
    await page.routeWebSocket("**/*",socket=>socket.close());
    const user = {id:owner,role:"authenticated",aud:"authenticated",email:"fixture@example.invalid"};
    const expires_at = Math.floor(Date.now()/1000)+3600;
    const session = {user,access_token:"e30."+Buffer.from(JSON.stringify({sub:owner,exp:expires_at})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(state=>localStorage.setItem("sb-fixture-auth-token",JSON.stringify(state)),session);
    const planId = "80000000-0000-4000-8000-000000000001";
    let plan = {id:planId,slug:"fixture-plan",title_en:"Fixture reading plan",duration_days:1,is_published:true};
    let days = [{id:"90000000-0000-4000-8000-000000000001",plan_id:planId,day_number:1,title_en:"Fixture first day",passages:["John 1:1"]}];
    let mode = "denied";
    const mutations = [];
    await page.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url()), method=req.method();
      if(url.origin===base){
        if(!/\/assets\/App-.*\.js$/.test(url.pathname))return route.continue();
        const response=await route.fetch(), js=await response.text();
        assert.ok(js.includes("fixture.invalid")&&js.includes(publishedPin));
        return route.fulfill({response,body:js.replaceAll(publishedPin,fixturePin)});
      }
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,POST,PATCH,DELETE,OPTIONS"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers});
      const table=url.pathname.split("/").pop();
      const object=req.headers().accept?.includes("vnd.pgrst.object");
      if(method==="DELETE"){
        mutations.push({table,filter:url.searchParams.get("id")||url.searchParams.get("plan_id"),returning:url.searchParams.get("select")});
        if(table==="reading_plan_days"){
          days=[];
          return route.fulfill({status:204,headers});
        }
        if(table==="reading_plans"){
          if(mode==="denied")return route.fulfill({status:403,headers,json:{code:"42501",message:"Synthetic permission denied"}});
          if(mode==="zero")return route.fulfill({status:406,headers,json:{code:"PGRST116",details:"The result contains 0 rows",message:"Cannot coerce the result to a single JSON object"}});
          plan=null;days=[];
          return route.fulfill({status:200,headers,json:object?{id:planId}:[{id:planId}]});
        }
      }
      const rows={user,user_roles:[{role:"admin"}],profiles:[{id:owner,username:"Fixture admin",avatar_url:null}],reading_plans:plan?[plan]:[],reading_plan_days:days};
      const data=rows[table]??[];
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json:object&&Array.isArray(data)?data[0]??null:data})});
    });
    const button=name=>page.getByRole("button",{name,exact:true});
    await page.goto(base);
    await button("Profile").click({timeout:7000});
    await button("Admin Panel").click({timeout:7000});
    await page.getByRole("tab",{name:"Reading Plans",exact:true}).click({timeout:7000});
    const entry=page.getByRole("button",{name:/^Fixture reading plan/});
    await entry.click({timeout:7000});
    await page.getByText("Days (1)",{exact:true}).waitFor({timeout:7000});
    const deletePlan=button("Delete reading plan");
    const confirm=async accept=>{
      const dialogEvent=page.waitForEvent("dialog",{timeout:6000});
      const click=deletePlan.click({timeout:7000});
      const dialog=await dialogEvent;
      assert.equal(dialog.type(),"confirm");
      assert.match(dialog.message(),/delete|borrar|excluir/i);
      await (accept?dialog.accept():dialog.dismiss());
      await click;
    };
    await confirm(false);
    assert.deepEqual(mutations,[],"dismissing confirmation must not send a write");
    await confirm(true);
    for(let i=0;!mutations.length&&i<30;i++)await page.waitForTimeout(25);
    assert.notEqual(mutations[0]?.table,"reading_plan_days","the client must never delete children before securing a plan DELETE");
    const unconfirmed=page.getByText("Reading plan deletion not confirmed",{exact:true});
    await unconfirmed.waitFor({timeout:7000});
    assert.equal(await entry.isVisible(),true);
    assert.equal(await page.getByText("Days (1)",{exact:true}).isVisible(),true);
    assert.equal(days.length,1);
    assert.equal(await page.getByText("Reading plan deleted",{exact:true}).count(),0);
    mode="zero";
    await confirm(true);
    await deletePlan.waitFor({state:"visible",timeout:7000});
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Delete reading plan"]')?.disabled);
    await unconfirmed.waitFor({timeout:7000});
    assert.equal(await entry.isVisible(),true);
    assert.equal(await page.getByText("Days (1)",{exact:true}).isVisible(),true);
    assert.equal(days.length,1);
    assert.equal(await page.getByText("Reading plan deleted",{exact:true}).count(),0);
    mode="ok";
    await confirm(true);
    await page.getByText("Reading plan deleted",{exact:true}).waitFor({timeout:7000});
    await entry.waitFor({state:"hidden",timeout:7000});
    assert.deepEqual(mutations,Array(3).fill({table:"reading_plans",filter:"eq."+planId,returning:"id"}));

  } finally {await browser.close();}
});
