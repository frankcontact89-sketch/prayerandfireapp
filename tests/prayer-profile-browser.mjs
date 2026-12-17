// Start Vite locally with VITE_SUPABASE_URL=https://fixture.supabase.co,
// VITE_SUPABASE_PUBLISHABLE_KEY=fixture-key and managed rooms disabled.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4186";
assert.equal(new URL(base).hostname, "127.0.0.1");
const backend = "https://fixture.supabase.co";
const owner = "10000000-0000-4000-8000-000000000002";
const other = "10000000-0000-4000-8000-000000000001";
const photo = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Crect width='32' height='32' fill='gold'/%3E%3C/svg%3E";
const group = "10000000-0000-4000-8000-000000000010";
const button = (page,name) => page.getByRole("button", {name,exact:true});
const visible = async locator => locator.waitFor({state:"visible", timeout:8500});

test("the real room opens the Community identity and role without leaving or rejoining", async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  try {
    const page = await browser.newPage({viewport:{width:320,height:568},serviceWorkers:"block"});
    const expires = Math.floor(Date.now()/1000)+1800;
    const session = {access_token:["e30",Buffer.from(JSON.stringify({sub:owner,exp:expires})).toString("base64url"),"fixture"].join("."), refresh_token:"fixture", expires_at:expires, user:{id:owner}};
    await page.addInitScript(s => localStorage.setItem("sb-fixture-auth-token",JSON.stringify(s)), session);
    let joins = 0, leaves = 0, requests = 0, moderator = false;
    let presence;
    await page.routeWebSocket("**/*", ws => {
      if (new URL(ws.url()).hostname !== "fixture.supabase.co") { ws.close(); return; }
      ws.onMessage(raw=>{
        const a=JSON.parse(raw);
        const array=Array.isArray(a);
        const [joinRef,ref,topic,event,data] = array ? a : [a.join_ref,a.ref,a.topic,a.event,a.payload];
        const send=(evt,payload,r=null)=>ws.send(JSON.stringify(array?[joinRef,r,topic,evt,payload]:{join_ref:joinRef,ref:r,topic,event:evt,payload}));
        if (event==="phx_join") joins++;
        if (event==="phx_leave") leaves++;
        if (ref) send("phx_reply",{status:"ok",response:{}},ref);
        if (event==="presence" && data.event==="track") presence = () => send("presence_state",{
          [other]:{metas:[{name:"Untrusted presence name",muted:true,phx_ref:"fixture"}]}
        });
      });
    });
    await page.route("**/*", async route=>{
      const u=new URL(route.request().url());
      if(u.origin===base)return route.continue();
      assert.equal(u.origin,backend);
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS"};
      if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
      const json=data=>route.fulfill({json:data,headers});
      if(u.pathname.endsWith("/community_group_members")){
        requests++;
        assert.equal(u.searchParams.get("select"),"user_id,role");
        assert.equal(u.searchParams.get("user_id"),"eq."+other);
        assert.equal(u.searchParams.get("group_id"),"eq."+group);
        return json({user_id:other,role:"admin",email:"fixture-private@example.invalid",phone:"555-0100"});
      }
      if(u.pathname.endsWith("/profiles")){
        assert.equal(u.searchParams.get("select"),"id,username,avatar_url");
        return json([{id:other,username:"Visible fixture",avatar_url:photo,email:"fixture-private@example.invalid",phone:"555-0100"}]);
      }
      if(u.pathname.endsWith("/prayer_room_controls"))return json({admin:moderator,moderator,removed_users:[]});
      if(u.pathname.endsWith("/community_blocks"))return json([]);
      throw Error("Unexpected fixture request "+u.pathname);
    });
    await page.goto(base+"/tests/fixtures/prayer-profile/");
    await button(page,"Join fixture room").click();
    await visible(page.getByText("Prayer in progress",{exact:true}));
    assert.ok(presence); presence();
    const variants = [
      ["en","View profile","Community profile","Admin","Back to prayer room"],
      ["es","Ver perfil","Perfil de la comunidad","Administrador","Volver a la sala de oración"],
      ["pt","Ver perfil","Perfil da Comunidade","Administrador","Voltar à sala de oração"],
    ];
    for(const [lang,view,region,role,back] of variants){
      await page.getByLabel("Fixture language").selectOption(lang,{force:true});
      for (const dark of [false,true]) {
        await page.evaluate(d=>document.documentElement.classList.toggle("dark",d),dark);
        const participant = button(page,"Visible fixture");
        await visible(participant.first());
        await (dark ? participant.first() : participant.last()).click();
        await button(page,view).click();
        const card=page.getByRole("region",{name:region});
        await visible(card.getByText("Visible fixture",{exact:true}));
        await visible(card.getByText(role,{exact:true}));
        assert.equal(await card.locator("img").getAttribute("src"),photo);
        assert.doesNotMatch(await card.innerText(),/555-0100|fixture-private|Untrusted/);
        assert.equal(await page.getByRole("button",{name:/^(Mute microphone|Silenciar micrófono|Silenciar microfone)$/}).count(),0);
        const key=dark?"Escape":null;
        if(key)await page.keyboard.press(key);
        else await card.getByRole("button",{name:back}).click();
        assert.equal(await card.count(),0);
        assert.equal(await page.evaluate(()=>document.activeElement?.textContent?.trim()),view);
        await page.keyboard.press("Escape");
        assert.equal(joins,1);assert.equal(leaves,0);
      }
    }
    assert.equal(requests,6);
    await page.getByRole("button",{name:"Participantes",exact:true}).first().click();
    assert.equal(await page.getByRole("button",{name:"Remover da sala",exact:true}).count(),0);

    moderator=true; presence=undefined;
    await page.reload();
    await button(page,"Join fixture room").click();
    await visible(page.getByText("Prayer in progress",{exact:true}));
    assert.ok(presence); presence();
    await button(page,"Participants").click();
    await visible(button(page,"Remove from room"));
    assert.equal(joins,2);

  } finally {await browser.close();}
});
