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

test("Academy and articles stay available while optional counts stall; article failure can recover", async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"]});
  let finishCounts;
  const noteId="80000000-0000-4000-8000-000000000003";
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
    let reads=0, listReads=0;
    let releaseRefresh;
    const secondRead = new Promise(resolve => { releaseRefresh=resolve; });
    let noteAttempts=0;
    let savedNote="Nota anterior";
    let openedAtLeastOnce=false;
    await page.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url()), method=req.method();
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const header={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,PATCH,OPTIONS"};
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
        listReads++;
        if (listReads === 2) await secondRead;
        return route.fulfill({status:200,headers:header,json:[article]});
      }
      if(name==="user_notes"){
        if(method==="PATCH"){
          noteAttempts++;
          if(noteAttempts===1)return route.fulfill({status:403,headers:header,json:{code:"42501",message:"Synthetic permission failure"}});
          assert.deepEqual(Object.fromEntries(url.searchParams),{id:"eq."+noteId,user_id:"eq."+user.id,item_type:"eq.article",item_id:"eq."+article.id,select:"id"});
          savedNote=req.postDataJSON().content;
          return route.fulfill({status:200,headers:header,json:{id:noteId}});
        }
        if(method==="GET")return route.fulfill({status:200,headers:header,json:{id:noteId,content:savedNote}});
      }
      const value=name==="user"?user:name==="profiles"?[{id:user.id,username:"Perfil de demostración"}]:[];
      return route.fulfill({status:200,headers:header,...(method==="HEAD"?{}:{json:req.headers().accept?.includes("vnd.pgrst.object")&&Array.isArray(value)?value[0]??null:value})});
    });
    await page.goto(base);
    await page.getByRole("button",{name:"Biblioteca",exact:true}).click({timeout:6000});
    await page.getByRole("button",{name:"Entrar a ABBA Academy",exact:true}).waitFor({timeout:5500});
    const academy = page.getByRole("region", {name:"ABBA Academy"});
    const contrast = async locator => locator.evaluate(el => {
      const parse = css => css.match(/[\d.]+/g).map(Number);
      const composite = (front, back) => back.map((c, i) => front[i] * (front[3] ?? 1) + c * (1 - (front[3] ?? 1)));
      const ancestors = [];
      for (let node = el; node; node = node.parentElement) ancestors.unshift(node);
      const bg = ancestors.reduce((back, node) => composite(parse(getComputedStyle(node).backgroundColor), back), [255,255,255]);
      const fg = composite(parse(getComputedStyle(el).color), bg);
      const luminance = rgb => rgb.map(v => v/255).map(v => v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [0.2126,0.7152,0.0722][i], 0);
      const [low, high] = [luminance(fg), luminance(bg)].sort((a,b) => a-b);
      return (high+0.05)/(low+0.05);
    });
    const contrastChecks = [
      ["enrollment note", academy.getByText(/El acceso a las clases privadas/)],
      ["Academy button", academy.getByRole("button", {name:"Entrar a ABBA Academy"})],
    ];
    for (const dark of [false, true]) {
      await page.evaluate(on => document.documentElement.classList.toggle("dark", on), dark);
      for (const [label, locator] of contrastChecks) {
        const measured = await contrast(locator);
        assert.ok(measured >= 4.5, `${label} ${dark ? "dark" : "light"} mode contrast: ${measured.toFixed(2)}:1`);
        console.log(`ABBA ${label}, ${dark ? "dark" : "light"}: ${measured.toFixed(2)}:1`);
      }
    }
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    const academyTarget = await contrastChecks[1][1].boundingBox();
    assert.ok(academyTarget && academyTarget.height >= 44 && academyTarget.x + academyTarget.width <= 320);
    const existing = page.getByRole("button",{name:"Una vida de oración",exact:true});
    await existing.waitFor();
    finishCounts();
    await page.waitForFunction(() => !document.body.innerText.includes("Cargando la biblioteca"));
    await page.waitForTimeout(250);
    const originalY=(await academy.boundingBox()).y;
    await pullDown(academy);
    for (let i=0;i<50 && listReads<2;i++) await page.waitForTimeout(30);
    assert.equal(listReads,2);
    assert.equal((await academy.boundingBox()).y,originalY,"refresh must not move the visible Library");
    assert.equal(await existing.count(),1,"article stays visible during the pending GET");
    await pullDown(academy);
    await page.waitForTimeout(130);
    assert.equal(listReads,2,"repeated pulls do not duplicate the read");
    releaseRefresh();
    await page.getByRole("button",{name:"Una vida de oración",exact:true}).click({timeout:5500});
    assert.equal(openedAtLeastOnce,true);
    await page.getByRole("alert").getByText("No se pudo cargar este artículo.").waitFor({timeout:6000});
    await page.getByRole("button",{name:"Intentar de nuevo",exact:true}).click();
    await page.getByText("Texto de demostración.").waitFor({timeout:6000});
    assert.equal(reads,2);
    await page.getByRole("button",{name:"Editar nota",exact:true}).click({timeout:6000});
    const note=page.getByRole("dialog");
    const editor=note.getByRole("textbox");
    await editor.fill("Borrador para conservar");
    await note.getByRole("button",{name:"Guardar nota",exact:true}).click();
    await page.getByText("No se pudo guardar la nota. Intenta de nuevo.",{exact:true}).waitFor({timeout:3000});
    assert.equal(await editor.inputValue(),"Borrador para conservar");
    assert.equal(savedNote,"Nota anterior");
    await note.getByRole("button",{name:"Guardar nota",exact:true}).click();
    await note.waitFor({state:"hidden",timeout:6000});
    assert.equal(savedNote,"Borrador para conservar");
    assert.equal(await page.locator("html").getAttribute("lang"),"es");
  } finally {
    finishCounts();
    await browser.close();
  }
});
