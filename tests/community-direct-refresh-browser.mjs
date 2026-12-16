// Run against a loopback Vite build using https://fixture.invalid with VITE_PF_ISOLATED_STAGE=1.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1", "Use the local disconnected fixture build");

test("Community no longer exposes or requests private messaging", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
    const uid="10000000-0000-4000-8000-000000000001";
    const user={id:uid,email:"qa@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.now()/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:uid,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(value=>localStorage.setItem("sb-fixture-auth-token",JSON.stringify(value)),session);
    const forbidden=[];
    await page.routeWebSocket("**/*",socket=>socket.onMessage(message=>{
      if(/community_direct|direct-list/.test(String(message)))forbidden.push("realtime");
    }));
    await page.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS"};
      if(["OPTIONS","HEAD"].includes(req.method()))return route.fulfill({status:204,headers});
      const path=url.pathname.split("/").pop();
      if(/community_direct|community_find_contacts/.test(path))forbidden.push(path);
      let json=path==="user"?user:path==="profiles"?[{id:uid,username:"Fixture profile"}]:path==="community_can_create_group"?false:[];
      if(req.headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(json))json=json[0]??null;
      return route.fulfill({status:200,headers,json});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Community",exact:true}).click({timeout:7000});
    await page.getByText("No chats yet",{exact:true}).waitFor({timeout:7000});
    assert.equal(await page.getByRole("button",{name:/new conversation|private|new group/i}).count(),0);
    assert.equal(await page.getByPlaceholder(/name, username or phone/i).count(),0);
    await page.evaluate(()=>{window.dispatchEvent(new Event("pf-push-direct"));document.dispatchEvent(new Event("visibilitychange"));});
    await page.waitForTimeout(190);
    assert.deepEqual(forbidden,[],"neither cold open nor resume reads private messages, contacts, or subscriptions");
  } finally { await browser.close(); }
});
