// Run the full Vite app with VITE_PF_ISOLATED_STAGE=0 and a synthetic
// https://fixture.invalid Supabase URL. Every external origin is intercepted
// or blocked; neither the real Academy nor Mux receives any request.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
const bridgeHost = "yecywtxbuhfukergbwfc.supabase.co";
const mockUid = "80000000-0000-4000-8000-000000000001";
const mockCourse = { id: "course-a", slug: "fixture-course", title: "Demo course", description: null, total_lessons: 2 };
const lesson = { id:"80000000-0000-4000-8000-000000000002", course_id:mockCourse.id, lesson_number:1,
  title:"Demo private lesson", description:null, summary:"Demo private summary", duration_minutes:5, videos:[], attachments:[] };
const resource = {name:"Demo private audio",type:"audio",url:`https://${bridgeHost}/storage/v1/object/sign/abba-course-files/test-only/demo.wav?token=fixture`};

const pullDown = locator => locator.evaluate(target => {
  const touch = (type, y, ended = false) => {
    const point = new Touch({identifier:1,target,clientX:50,clientY:y});
    target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:ended?[]:[point],changedTouches:[point]}));
  };
  touch("touchstart",100);
  touch("touchmove",205);
  touch("touchend",205,true);
});

test("Library opens Academy only with the latest enrollment and media authorization", { timeout: 20000 }, async () => {
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"] });
  let finish;
  const pending = new Promise(resolve => { finish=resolve; });
  try {
    const page = await browser.newPage({ viewport:{width:375,height:750},serviceWorkers:"block" });
    const user = { id:mockUid,email:"academy-fixture@example.invalid",aud:"authenticated",role:"authenticated" };
    const exp = Math.floor(Date.now()/1000)+3600;
    const session = { user,access_token:"e30."+Buffer.from(JSON.stringify({sub:user.id,exp})).toString("base64url")+".fixture",
      refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer" };
    await page.addInitScript(session => localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session)), session);
    await page.routeWebSocket("**/*", socket => socket.close());
    let state="not_enrolled", mediaReads=0, holdNext=false, holdCaptured=false;
    const writes=[];
    await page.route("**/*", async route => {
      const req=route.request(), url=new URL(req.url()), method=req.method();
      if (url.origin===base) return route.continue();
      if (url.hostname!==bridgeHost && url.hostname!=="fixture.invalid") return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS"};
      if (method==="OPTIONS") return route.fulfill({status:204,headers});
      if (url.hostname===bridgeHost) {
        assert.equal(url.pathname,"/functions/v1/abba-mobile-bridge");
        assert.equal(req.headers().authorization,"Bearer "+session.access_token);
        if (method==="GET") {
          if(state==="error")return route.fulfill({status:503,headers,json:{}});
          const access = {status:state==="incomplete"?"enrolled":state,courses:state==="incomplete"?[]:[mockCourse],
            ...(["enrolled","incomplete"].includes(state)?{lessons:state==="enrolled"?[lesson]:[],progress:[]}:{})};
          return route.fulfill({status:200,headers,json:access});
        }
        const action=req.postDataJSON();
        if(action.action!=="lesson_content")writes.push(action);
        assert.deepEqual(action,{action:"lesson_content",lesson_id:lesson.id});
        mediaReads++;
        const content={lesson_id:lesson.id,playback_id:"fixture_video",extra_videos:[],resources:[resource]};
        if(holdNext){holdNext=false;holdCaptured=true;await pending;}
        return route.fulfill({status:200,headers,json:content}).catch(()=>{});
      }
      const name=url.pathname.split("/").pop();
      let json=name==="user"?user:name==="profiles"?[{id:user.id,username:"Fixture learner"}]:[];
      if(Array.isArray(json)&&req.headers().accept?.includes("vnd.pgrst.object"))json=json[0]??null;
      return route.fulfill({status:200,headers,...(method==="HEAD"?{}:{json})});
    });
    await page.goto(base);
    const button=name=>page.getByRole("button",{name,exact:true}).first();
    await button("Library").click({timeout:6000});
    await button("Open ABBA Academy").click({timeout:6000});
    const welcome=page.getByRole("heading",{name:"Welcome to ABBA Academy",exact:true});
    await welcome.waitFor({timeout:6000});
    await page.getByText("Demo course",{exact:true}).waitFor({timeout:6000});
    assert.equal(await page.getByRole("region",{name:"ABBA Academy"}).getByRole("link").count(),0);
    state="error";
    await button("Check enrollment again").click();
    const syncFailure=page.getByRole("heading",{name:"We couldn’t sync your Academy access",exact:true});
    await syncFailure.waitFor();
    assert.equal(await welcome.count(),0);
    state="incomplete";
    await button("Try again").click();
    await page.getByRole("heading",{name:"Your enrollment is confirmed",exact:true}).waitFor();
    assert.equal(await syncFailure.count(),0);
    assert.equal(await welcome.count(),0);
    state="not_enrolled";
    await button("Check again").click();
    await welcome.waitFor();
    const academy = page.getByRole("region",{name:"ABBA Academy"});
    for (const viewport of [{width:320,height:760},{width:393,height:852},{width:932,height:430}]) {
      await page.setViewportSize(viewport);
      const layout = await academy.evaluate((section) => {
        const frame = section.parentElement;
        const sr = section.getBoundingClientRect(), fr = frame.getBoundingClientRect();
        return { spaceAbove: sr.top-fr.top, emptyBelow: fr.bottom-sr.bottom,
          leftGap: sr.left-fr.left, rightGap: fr.right-sr.right,
          horizontalOverflow: section.scrollWidth-section.clientWidth };
      });
      for (const [metric, delta] of Object.entries(layout)) {
        assert.ok(Math.abs(delta) <= 1 || metric === "emptyBelow" && delta < 0,
          `${metric}: ${delta}px at ${viewport.width}×${viewport.height}`);
      }
    }
    await page.setViewportSize({width:375,height:750});
    assert.equal(await page.locator("video").count(),0);
    assert.equal(mediaReads,0);
    state="enrolled";
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await page.getByRole("button",{name:/^Demo course.*Progress.*0%/}).click({timeout:6000});
    // Course contains an unreleased second lesson. It has no metadata in the
    // authenticated response and must not be reachable from the UI.
    assert.equal(await button("Next lesson").count(),0);
    await page.getByRole("button",{name:/^Continue studying/}).click({timeout:6000});
    await page.getByRole("link",{name:"Demo private audio"}).waitFor({timeout:6000});
    assert.equal(await page.locator("video").count(),1);
    assert.equal(await button("Next lesson").count(),0);
    holdNext=true;
    await pullDown(page.getByRole("region",{name:"ABBA Academy"}));
    for (let i=0;i<60&&!holdCaptured;i++)await page.waitForTimeout(30);
    assert.equal(holdCaptured,true);
    state="not_enrolled";
    await button("Refresh course and progress").click();
    await welcome.waitFor({timeout:6000});
    finish();
    await page.waitForTimeout(80);
    assert.equal(await page.locator("video").count(),0);
    assert.equal(await page.getByRole("link",{name:"Demo private audio"}).count(),0);
    assert.equal(await page.getByText("Demo private summary",{exact:true}).count(),0);
    assert.deepEqual(writes,[]);
    for (const [language, enter, greeting, retry, syncError] of [
      ["es","Entrar a ABBA Academy","Te damos la bienvenida a ABBA Academy","Volver a verificar la matrícula","No pudimos sincronizar tu acceso a la Academia"],
      ["pt","Entrar na ABBA Academy","Boas-vindas à ABBA Academy","Verificar matrícula novamente","Não conseguimos sincronizar seu acesso à Academia"],
    ]){
      await page.evaluate(value=>localStorage.setItem("pf_lang",value), language);
      await page.goto(base);
      await button("Biblioteca").click();
      await button(enter).click();
      await page.getByRole("heading",{name:greeting,exact:true}).waitFor();
      state="error";
      await button(retry).click();
      await page.getByRole("heading",{name:syncError,exact:true}).waitFor();
      assert.equal(await page.locator("html").getAttribute("lang"),language);
      state="not_enrolled";
    }
    assert.deepEqual(writes,[]);
  } finally {
    finish();
    await browser.close();
  }
});
