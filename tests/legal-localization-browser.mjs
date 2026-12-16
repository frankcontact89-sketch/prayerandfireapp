// Disconnected synthetic fixture; no policy, account, or data changes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const base=process.env.PF_TEST_URL||"http://127.0.0.1:4177";
assert.equal(new URL(base).hostname,"127.0.0.1");
const cases={
  en:{profile:"Profile",privacy:"Privacy",language:"Language",save:"Save Changes",back:"Back",subtitle:"Last updated: August 2026",
    titles:["About Prayer & Fire","Community Standards","Reporting, Blocking & Moderation","Privacy Policy","Storage & Media","Terms of Service","Account & Content Deletion","Support & Privacy Contact"],
    bodies:["faith-based global prayer","treat one another respectfully","Block user","Phone number (optional):","secure cloud infrastructure","protecting your account","from Settings inside the app","Website:"],},
  es:{profile:"Perfil",privacy:"Privacidad",language:"Idioma",save:"Guardar Cambios",back:"Volver",subtitle:"Última actualización: agosto de 2026",
    titles:["Acerca de Prayer & Fire","Normas de la Comunidad","Denuncias, bloqueo y moderación","Política de privacidad","Almacenamiento y archivos multimedia","Términos del servicio","Eliminación de cuentas y contenido","Asistencia y contacto de privacidad"],
    bodies:["comunidad mundial de oración","tratarse con respeto","Bloquear usuario","Número de teléfono (opcional):","infraestructura segura en la nube","proteger tu cuenta","desde Ajustes en la app","Sitio web:"],},
  pt:{profile:"Perfil",privacy:"Privacidade",language:"Idioma",save:"Salvar Alterações",back:"Voltar",subtitle:"Última atualização: agosto de 2026",
    titles:["Sobre o Prayer & Fire","Normas da Comunidade","Denúncias, bloqueio e moderação","Política de privacidade","Armazenamento e mídias","Termos de serviço","Exclusão de contas e conteúdo","Suporte e contato de privacidade"],
    bodies:["comunidade mundial de oração","tratar uns aos outros com respeito","Bloquear usuário","Número de telefone (opcional):","infraestrutura segura na nuvem","proteger sua conta","em Ajustes, dentro do aplicativo","Site:"],},
};
test("legal UI follows the app language at every accordion and never changes the session",async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:320,height:667},locale:"pt-BR",serviceWorkers:"block"});
    const user={id:"80000000-0000-4000-8000-000000000009",email:"legal-fixture@example.invalid",aud:"authenticated",role:"authenticated"};
    const exp=Math.floor(Date.now()/1000)+3600;
    const session={user,access_token:"e30."+Buffer.from(JSON.stringify({sub:user.id,exp})).toString("base64url")+".fixture",refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer"};
    await page.addInitScript(session=>{
      if(!localStorage.getItem("sb-fixture-auth-token"))localStorage.setItem("sb-fixture-auth-token",JSON.stringify(session));
    },session);
    const writes=[];
    await page.routeWebSocket("**/*",socket=>socket.close());
    await page.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin===base)return route.continue();
      if(url.hostname!=="fixture.invalid")return route.abort();
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,OPTIONS"};
      if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
      if(!["GET","HEAD"].includes(req.method()))writes.push(url.pathname);
      const name=url.pathname.split("/").pop();
      let json=name==="user"?user:name==="profiles"?[{id:user.id,username:"Demo profile"}]:[];
      if(Array.isArray(json)&&req.headers().accept?.includes("vnd.pgrst.object"))json=json[0]??null;
      return route.fulfill({status:200,headers,...(req.method()==="HEAD"?{}:{json})});
    });
    await page.goto(base);
    const button=name=>page.getByRole("button",{name,exact:true}).first();
    await button("Profile").click({timeout:6000});
    for(const [code,switchTo,next] of [["en","Español","es"],["es","Português","pt"],["pt",null,null]]){
      const fixture=cases[code];
      assert.equal(await page.locator("html").getAttribute("lang"),code,"device locale does not set app language");
      await button(fixture.privacy).click({timeout:6000});
      await page.getByText(fixture.subtitle,{exact:true}).waitFor({timeout:6000});
      for(const [i,title] of fixture.titles.entries()){
        const heading=button(title);
        await heading.click();
        const id=await heading.getAttribute("aria-controls");
        assert.ok(id);
        const section=page.locator("[id="+JSON.stringify(id)+"]");
        await section.getByText(fixture.bodies[i],{exact:false}).first().waitFor({timeout:6000});
        if(code!=="en")assert.equal(await section.getByText(cases.en.bodies[i],{exact:false}).count(),0);
      }
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("sb-fixture-auth-token")).user.id),user.id);
      if(switchTo){
        await button(fixture.back).click();
        await page.getByRole("button",{name:new RegExp("^"+fixture.language+" (EN|ES|PT)$","i")}).click();
        await button(switchTo).click();
        await button(fixture.save).click();
        await page.waitForFunction(next=>document.documentElement.lang===next,next);
      }
    }
    assert.deepEqual(writes,[]);
  }finally{await browser.close();}
});
