// Local fixture only. Start Vite with VITE_SUPABASE_URL=https://fixture.invalid,
// VITE_SUPABASE_PUBLISHABLE_KEY=fixture and VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4198";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("real touch drag reveals and settles actual tabs without moving the app bars", async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"]});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const id = "80000000-0000-4000-8000-000000000001";
    const group = "80000000-0000-4000-8000-000000000002";
    const user = {id,email:"fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp = Math.floor(Date.now()/1000)+3600;
    const session = {user,access_token:"e30."+Buffer.from(JSON.stringify({sub:id,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(session=>{
      localStorage.setItem("sb-fixture-auth-token",JSON.stringify(session));
      localStorage.setItem("pf_lang","en");
      localStorage.setItem("pf_bible_mode","day");
      // Record browser speech requests, without requiring a system voice.
      window.testSpeech={spoken:0,canceled:0};
      if(window.speechSynthesis){
        window.speechSynthesis.speak=()=>window.testSpeech.spoken++;
        window.speechSynthesis.cancel=()=>window.testSpeech.canceled++;
      }
    },session);
    await page.routeWebSocket("**/*", ws=>ws.close());
    await page.route("**/*", route=>{
      const req=route.request(), url=new URL(req.url()), method=req.method();
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS","content-range":"0-0/0"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers});
      const one=req.headers().accept?.includes("vnd.pgrst.object");
      const name=url.pathname.split("/").pop();
      const sample={id:group,name:"Fixture prayer group",description:"Isolated",created_by:id};
      const row={group_id:group,user_id:id,role:"member",community_groups:sample};
      const data={
        user, profiles:one?{id,username:"Fixture"}:[{id,username:"Fixture"}],
        community_can_create_group:false,
        community_group_members:one?row:[row],
        community_groups:one?sample:[sample],
      };
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json:data[name]??(one?null:[])})});
    });
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,x,y)=>cdp.send("Input.dispatchTouchEvent",{
      type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{x,y,id:1}],
    });
    const drag=async(x,y,x2,y2=y)=>{
      await touch("touchStart",x,y);
      await touch("touchMove",x+(x2-x)*0.45,y+(y2-y)*0.45);
      await touch("touchMove",x2,y2);
    };
    const active=name=>page.locator(`[data-main-tab="${name}"][data-active="true"]`).waitFor({state:"visible"});
    const tab=name=>page.locator(`[data-main-tab="${name}"]`);
    const nav=page.locator("nav[data-prayer-keep-clear]");
    const finish=()=>touch("touchEnd");
    const noPreview=()=>page.locator("[data-swipe-preview]").waitFor({state:"detached"});
    const swipe=async(x,x2,y=590)=>{await drag(x,y,x2);await finish();};
    await page.goto(base);
    await active("home");
    await tab("community").getByText("Fixture prayer group",{exact:true}).waitFor({state:"attached"});
    const [navBefore, headerBefore]=await Promise.all([nav.boundingBox(),page.getByRole("button",{name:"Profile",exact:true}).boundingBox()]);
    assert.equal(await nav.getByRole("button").count(),4);
    await drag(295,590,200);
    const preview=tab("community").and(page.locator("[data-swipe-preview]"));
    await preview.waitFor({state:"visible"});
    assert.equal(await preview.evaluate(el=>el.inert),true);
    const [homeRect, previewRect]=await Promise.all([tab("home").boundingBox(),preview.boundingBox()]);
    assert.ok(homeRect.x < -75);
    assert.ok(previewRect.x > 250&&previewRect.x < 320);
    await touch("touchMove",125,590);
    await page.waitForFunction(()=>document.querySelector('[data-swipe-preview]').getBoundingClientRect().left<240);
    assert.deepEqual(await nav.boundingBox(),navBefore);
    assert.deepEqual(await page.getByRole("button",{name:"Profile",exact:true}).boundingBox(),headerBefore);
    assert.equal(await nav.locator("[aria-current=page]").innerText(),"Home");
    await finish();
    await active("community");
    await noPreview();
    assert.equal(new URL(page.url()).pathname,"/community");
    assert.match(await nav.locator("[aria-current=page]").innerText(),/Community/i);
    assert.deepEqual(await nav.boundingBox(),navBefore);

    // A short drag and OS cancellation restore the original tab.
    await drag(275,590,233);
    await tab("bible").and(page.locator("[data-swipe-preview]")).waitFor({state:"visible"});
    await finish();
    await noPreview();
    await active("community");
    await drag(280,590,125);
    await touch("touchCancel");
    await noPreview();
    await active("community");

    // Search input, native edge and vertical drag are not intercepted.
    const search=page.getByRole("searchbox",{name:"Search chats"});
    const searchRect=await search.boundingBox();
    await swipe(300,115,searchRect.y+searchRect.height/2);
    await noPreview();
    await active("community");
    await swipe(18,210);
    await noPreview();
    await active("community");
    await drag(240,630,235,405);
    await finish();
    await active("community");

    // An open conversation keeps its existing local gestures and no tab preview.
    await tab("community").getByText("Fixture prayer group",{exact:true}).click();
    await tab("community").locator("[data-no-main-swipe]").getByRole("button",{name:"Back",exact:true}).waitFor();
    await swipe(305,90);
    await noPreview();
    await active("community");
    await tab("community").locator("[data-no-main-swipe]").getByRole("button",{name:"Back",exact:true}).click();
    await swipe(300,95);
    await active("bible");
    await tab("bible").getByText("Genesis",{exact:true}).waitFor();
    await tab("bible").getByText("Genesis",{exact:true}).click();
    await tab("bible").getByRole("button",{name:"1",exact:true}).click();
    const title=tab("bible").getByRole("heading",{name:"Genesis 1",exact:true});
    await title.waitFor();
    assert.equal(await tab("bible").locator(".pf-flame-surface").count(),0);
    await tab("bible").evaluate(el=>el.scrollTop=320);
    const scrollBefore=await tab("bible").evaluate(el=>el.scrollTop);
    await swipe(300,90);
    await active("library");
    await swipe(305,110); // no next tab after Library
    await noPreview();
    await active("library");
    await swipe(100,295);
    await active("bible");
    await title.waitFor();
    assert.equal(await tab("bible").evaluate(el=>el.scrollTop),scrollBefore);

    // An already started narration is not canceled by a swipe or a tab button.
    await tab("bible").getByRole("button",{name:"Menu",exact:true}).click();
    await tab("bible").getByRole("button",{name:"Audio Bible",exact:true}).click();
    await tab("bible").getByRole("button",{name:"Play Current Chapter",exact:true}).click();
    await page.waitForFunction(()=>window.testSpeech.spoken===1);
    const audioBefore=await page.evaluate(()=>({...window.testSpeech}));
    await page.touchscreen.tap(195,80);
    await swipe(305,90);
    await active("library");
    await nav.getByRole("button",{name:"Holy Bible",exact:true}).click();
    await active("bible");
    assert.deepEqual(await page.evaluate(()=>({...window.testSpeech})),audioBefore);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("sb-fixture-auth-token")).user.id),id);

    // Buttons still work. Academy does not participate in tab drags.
    await nav.getByRole("button",{name:"Library",exact:true}).click();
    await active("library");
    await page.getByRole("button",{name:/ABBA Academy/}).click();
    await page.getByRole("region",{name:"ABBA Academy"}).waitFor();
    await swipe(110,300);
    await noPreview();
    await page.getByRole("region",{name:"ABBA Academy"}).waitFor();
    await nav.getByRole("button",{name:"Home",exact:true}).click();
    await active("home");
  } finally {
    await browser.close();
  }
});
