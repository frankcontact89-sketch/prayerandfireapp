// Run against the full isolated web fixture. The browser must not contact production.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
const pullDown = locator => locator.evaluate(target => {
  const touch = (type, y, ended = false) => {
    const point = new Touch({identifier:1,target,clientX:50,clientY:y});
    target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:ended?[]:[point],changedTouches:[point]}));
  };
  touch("touchstart",100);
  touch("touchmove",205);
  touch("touchend",205,true);
});

test("Notifications pull retains the existing list and joins the pending read",async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  try {
    const page=await browser.newPage({viewport:{width:375,height:750},serviceWorkers:"block"});
    const user={id:"80000000-0000-4000-8000-000000000001",email:"fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.now()/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:user.id,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(session=>localStorage.setItem("sb-fixture-auth-token",JSON.stringify(session)),session);
    await page.routeWebSocket("**/*",socket=>socket.close());
    let listReads=0;
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,OPTIONS"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers});
      if(method==="HEAD")return route.fulfill({status:200,headers});
      assert.equal(method,"GET");
      const name=url.pathname.split("/").pop();
      let data=name==="user"?user:name==="profiles"?[{id:user.id,username:"Test profile"}]:[];
      if(name==="notifications"&&url.searchParams.get("select")==="*"){
        listReads++;
        if(listReads===2)await pending;
        data=[{id:"test-notification",title:listReads<2?"Existing notification":"Updated notification",message:"Synthetic notice",type:"info",link:null,is_read:true,created_at:new Date().toISOString(),user_id:null}];
      }
      return route.fulfill({status:200,headers,json:req.headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(data)?data[0]??null:data});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Profile",exact:true}).click();
    await page.getByRole("button",{name:"Notifications",exact:true}).click();
    const old=page.getByText("Existing notification",{exact:true});
    await old.waitFor();
    const heading=page.getByRole("heading",{name:/Notifications/});
    const originalY=(await heading.boundingBox()).y;
    await pullDown(heading);
    await pullDown(heading);
    for(let i=0;i<50&&listReads<2;i++)await page.waitForTimeout(30);
    assert.equal(listReads,2);
    assert.ok(await old.isVisible());
    assert.equal((await heading.boundingBox()).y,originalY,"refresh must not move visible notifications");
    release();
    await page.getByText("Updated notification",{exact:true}).waitFor();
    assert.equal(listReads,2);
  } finally {release();await browser.close();}
});
