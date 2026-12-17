// Vite dev server on loopback only; use synthetic PIN and never real credentials.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const base=process.env.PF_TEST_URL||"http://127.0.0.1:4193";
assert.equal(new URL(base).hostname,"127.0.0.1");
test("local PIN boundary fails closed, remains locked after setup and relocks on session change",async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:375,height:700},serviceWorkers:"block"});
  await page.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const open=qs=>page.goto(base+"/tests/fixtures/admin-pin/?"+qs);
  const shown=loc=>loc.waitFor({state:"visible",timeout:7000});
  const panel=page.getByText("Fixture primary admin panel",{exact:true});
  await open("language=es");
  await shown(page.getByText("La verificación del PIN no está disponible."));
  assert.equal(await panel.count(),0);
  await open("role=member&available=true");
  await shown(page.getByText("PIN verification is unavailable."));
  assert.equal(await panel.count(),0);
  await open("available=true&deny=true");
  await page.getByLabel("Six-digit PIN",{exact:true}).fill("012345");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await shown(page.getByRole("alert"));
  assert.equal(await panel.count(),0);
  assert.equal(await page.getByLabel("Six-digit PIN",{exact:true}).inputValue(),"");
  await open("available=true&language=pt");
  await page.getByRole("combobox",{name:"PIN de administração"}).selectOption("setup");
  await page.getByLabel("PIN de seis dígitos",{exact:true}).fill("012345");
  await page.getByLabel("Código do autenticador",{exact:true}).fill("010101");
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await shown(page.getByText("PIN salvo. Desbloqueie para continuar."));
  assert.equal(await panel.count(),0);
  await page.getByLabel("PIN de seis dígitos",{exact:true}).fill("012345");
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await shown(panel);
  await page.getByRole("button",{name:"Alterar PIN",exact:true}).click();
  assert.equal(await page.getByRole("combobox",{name:"PIN de administração"}).inputValue(),"change");
  await page.getByLabel("PIN de seis dígitos",{exact:true}).fill("065432");
  await page.getByLabel("Código do autenticador",{exact:true}).fill("010101");
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await shown(page.getByText("PIN salvo. Desbloqueie para continuar."));
  assert.equal(await panel.count(),0);
  await page.getByLabel("PIN de seis dígitos",{exact:true}).fill("065432");
  await page.getByRole("button",{name:"Continuar",exact:true}).click();
  await shown(panel);
  await page.evaluate(()=>window.dispatchEvent(new Event("fixture-session-change")));
  await shown(page.getByLabel("PIN de seis dígitos",{exact:true}));
  assert.equal(await panel.count(),0);

  await open("available=true&enrollment=true");
  await page.getByRole("combobox",{name:"Administrator PIN"}).selectOption("setup");
  assert.equal(await page.getByLabel("Six-digit PIN",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Verify fixture authenticator"}).click();
  await page.getByLabel("Six-digit PIN",{exact:true}).fill("012345");
  await page.getByLabel("Authenticator code",{exact:true}).fill("010101");
  // Switching out to the authenticator keeps the setup step, but clears secrets.
  await page.evaluate(()=>{
    Object.defineProperty(document,"hidden",{configurable:true,get:()=>true});
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
  });
  assert.equal(await page.getByRole("combobox",{name:"Administrator PIN"}).inputValue(),"setup");
  assert.equal(await page.getByLabel("Six-digit PIN",{exact:true}).inputValue(),"");
  assert.equal(await page.getByLabel("Authenticator code",{exact:true}).inputValue(),"");
 } finally {await browser.close();}
});
