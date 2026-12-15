// Run against the full isolated web fixture. The browser must not contact production.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
test("Academy and articles stay available while optional counts stall; article failure can recover", async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"]});
  let finishCounts;
  const counts = new Promise(resolve => { finishCounts=resolve; });
  try {
    const page=await browser.newPage({viewport:{width:320,height:700},serviceWorkers:"block"});
    const user={id:"80000000-0000-4000-8000-000000000001",email:"fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.now()/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:user.id,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    const article={id:"80000000-0000-4000-8000-000000000002",category:"articles",is_published:true,title_es:"Una vida de oración",body_es:"Texto de demostración."};
    await page.addInitScript(session=>{
      localStorage.setItem("sb-fixture-auth-token",JSON.stringify(session));
      localStorage.setItem("pf_lang","es");
      localStorage.setItem("pf_dark_mode","false");
    },session);
    await page.routeWebSocket("**/*", socket=>socket.close());
    let reads=0;
    let openedAtLeastOnce=false;
    await page.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url()), method=req.method();
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const header={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,OPTIONS"};
      if(method==="OPTIONS")return route.fulfill({status:204,headers:header});
      const name=url.pathname.split("/").pop();
      if(["greek_words","solas"].includes(name)&&method==="HEAD"){
        await counts;
        return route.fulfill({status:200,headers:{...header,"content-range":"0-0/1"}}).catch(()=>{});
      }
      if(name==="library_articles"){
        assert.equal(url.searchParams.get("is_published"),"eq.true");
        if(url.searchParams.has("id")){
          reads++;
          if(reads===1)return route.fulfill({status:503,headers:header,json:{message:"Disconnected synthetic article"}});
          return route.fulfill({status:200,headers:header,json:article});
        }
        openedAtLeastOnce=true;
        return route.fulfill({status:200,headers:header,json:[article]});
      }
      const value=name==="user"?user:name==="profiles"?[{id:user.id,username:"Perfil de demostración"}]:[];
      return route.fulfill({status:200,headers:header,...(method==="HEAD"?{}:{json:req.headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(value)?value[0]??null:value})});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Biblioteca",exact:true}).click({timeout:6000});
    await page.getByRole("button",{name:"Entrar a ABBA Academy",exact:true}).waitFor({timeout:5500});
    await page.getByRole("button",{name:"Una vida de oración",exact:true}).click({timeout:5500});
    assert.equal(openedAtLeastOnce,true);
    await page.getByRole("alert").getByText("No se pudo cargar este artículo.").waitFor({timeout:6000});
    await page.getByRole("button",{name:"Intentar de nuevo",exact:true}).click();
    await page.getByText("Texto de demostración.").waitFor({timeout:6000});
    assert.equal(reads,2);
    assert.equal(await page.locator("html").getAttribute("lang"),"es");
  } finally {
    finishCounts();
    await browser.close();
  }
});
