// Full isolated Vite web build with https://fixture.invalid. No real accounts.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const base=process.env.PF_TEST_URL||"http://127.0.0.1:4177";
assert.equal(new URL(base).hostname,"127.0.0.1");
test("Drawer opens today's local devotional and a reading plan; unsuccessful progress writes never change completion",async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:320,height:700},timezoneId:"America/New_York",serviceWorkers:"block"});
    await page.clock.setFixedTime(new Date("2026-12-16T02:00:00Z"));
    const uid="70000000-0000-4000-8000-000000000001", planId="70000000-0000-4000-8000-000000000002";
    const user={id:uid,email:"plans-fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.parse("2026-12-16T02:00:00Z")/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:uid,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(s=>localStorage.setItem("sb-fixture-auth-token",JSON.stringify(s)),session);
    await page.routeWebSocket("**/*",socket=>socket.close());
    let saved=false, deletes=0, inserts=0, devotionalAttempts=0;
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,POST,DELETE,OPTIONS"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers});
      const table=url.pathname.split("/").pop();
      if(table==="devotionals"){
        devotionalAttempts++;
        assert.equal(url.searchParams.get("date"),"lte.2026-12-15");
        assert.equal(url.searchParams.get("is_published"),"eq.true");
        if(devotionalAttempts===1)return route.fulfill({status:403,headers,json:{code:"42501",message:"Synthetic read failure"}});
      }
      if(table==="reading_plan_progress"){
        if(method==="POST"){
          assert.deepEqual(req.postDataJSON(),{user_id:uid,plan_id:planId,day_number:1});
          assert.equal(url.searchParams.get("select"),"day_number");
          inserts++;
          saved=true;
          return route.fulfill({status:201,headers,json:{day_number:1}});
        }
        assert.equal(url.searchParams.get("user_id"),"eq."+uid);
        if(method==="DELETE"){
          assert.equal(url.searchParams.get("plan_id"),"eq."+planId);
          assert.equal(url.searchParams.get("day_number"),"eq.1");
          assert.equal(++deletes<=2,true);
          if(deletes===1)return route.fulfill({status:403,headers,json:{code:"42501",message:"Synthetic delete failure"}});
          saved=false;
          return route.fulfill({status:200,headers,json:{day_number:1}});
        }
      }
      if(table==="reading_plans")assert.equal(url.searchParams.get("is_published"),"eq.true");
      const values={
        user,
        profiles:[{id:uid,username:"Demo reader"}],
        devotionals:[{id:"demo",date:"2026-12-15",title_en:"Devotional for Dec 15",reflection_en:"Demo reflection"}],
        reading_plans:[{id:planId,title_en:"Demo one-day plan",duration_days:1}],
        reading_plan_days:[{id:"fixture-day",plan_id:planId,day_number:1,title_en:"A fresh start",passages:["John 1:1–5"]}],
        reading_plan_progress:saved?[{plan_id:planId,day_number:1}]:[],
      };
      let json=values[table]??[];
      if(Array.isArray(json)&&req.headers().accept?.includes("vnd.pgrst.object"))json=json[0]??null;
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json})});
    });
    await page.goto(base);
    const button=name=>page.getByRole("button",{name,exact:true});
    const open=async name=>{
      await button("Menu").click({timeout:5500});
      await page.locator("aside").getByRole("button",{name,exact:true}).click();
    };
    await open("Daily Devotional");
    await page.getByRole("alert").getByText("Could not load the devotional.").waitFor({timeout:5500});
    await button("Try again").click();
    await page.getByRole("heading",{name:"Devotional for Dec 15"}).waitFor({timeout:5500});
    await page.getByText("Tuesday, December 15, 2026",{exact:true}).waitFor();
    await open("Reading Plans");
    await page.getByRole("button",{name:/Demo one-day plan/}).click({timeout:5500});
    await button("Mark day complete: Day 1").click();
    await page.getByText("1/1 days completed",{exact:true}).waitFor({timeout:5500});
    const unmark=button("Unmark completed day: Day 1");
    await unmark.click();
    await page.getByText("Could not update your reading progress.",{exact:true}).waitFor({timeout:5500});
    assert.equal(saved,true);
    assert.equal(await unmark.getAttribute("aria-pressed"),"true");
    await unmark.click();
    await page.getByText("0/1 days completed",{exact:true}).waitFor({timeout:5500});
    assert.deepEqual([inserts,deletes,saved],[1,2,false]);
  }finally{await browser.close();}
});
