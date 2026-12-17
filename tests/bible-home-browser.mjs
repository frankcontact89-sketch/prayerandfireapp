// Run the full isolated web build. All non-fixture network requests are blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");

test("changing app language preserves Bible translation and position; daily content is stable", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 667 }, locale: "pt-BR", timezoneId: "America/New_York", serviceWorkers: "block" });
    await page.clock.setFixedTime(new Date("2026-12-16T01:15:00Z")); // Still December 15 locally.
    const uid = "70000000-0000-4000-8000-000000000017";
    const user = { id: uid, email: "reading-fixture@example.invalid", aud: "authenticated", role: "authenticated" };
    const exp = Math.floor(Date.parse("2026-12-16T01:15:00Z")/1000) + 7200;
    const session = { user, access_token: "e30." + Buffer.from(JSON.stringify({ sub: uid, exp })).toString("base64url") + ".fixture", refresh_token: "fixture", expires_at: exp, expires_in: 7200, token_type: "bearer" };
    await page.addInitScript(session => {
      if (localStorage.getItem("sb-fixture-auth-token")) return;
      localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
      localStorage.setItem("pf_bible_lang", "rvr");
      localStorage.setItem("pf_bible_last_app_lang", "es");
      localStorage.setItem("pf_bible_view", "verses");
      localStorage.setItem("pf_bible_book", "0");
      localStorage.setItem("pf_bible_chapter", "1");
      localStorage.setItem("pf_bible_verse", "0");
    }, session);
    const verses = [0,1].map(n => ({ text_en: "Daily EN " + n, ref_en: "Ref " + n, text_es: "Diario ES " + n, ref_es: "Ref " + n, text_pt: "Diário PT " + n, ref_pt: "Ref " + n }));
    await page.routeWebSocket("**/*", socket => socket.close());
    const sideEffects = [];
    let verseReads = 0, releaseVerse, nextRead;
    const heldVerse = new Promise(resolve => { releaseVerse = resolve; });
    const secondRead = new Promise(resolve => { nextRead = resolve; });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      if (url.hostname !== "fixture.invalid") return route.abort();
      const key = url.pathname.split("/").pop();
      if(url.pathname.includes("/functions/")||route.request().method()==="POST"&&/voice|prayer|push/.test(key))sideEffects.push(key);
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,OPTIONS" };
      if (["OPTIONS","HEAD"].includes(route.request().method())) return route.fulfill({ status: 204, headers });
      if (key === "verses" && ++verseReads === 2) { nextRead(); await heldVerse; }
      let json = key === "user" ? user : key === "profiles" ? [{ id: uid, username: "Reading fixture", avatar_url: null }] : key === "verses" ? verses : [];
      if (Array.isArray(json) && route.request().headers().accept?.includes("vnd.pgrst.object")) json = json[0] ?? null;
      return route.fulfill({ status: 200, headers, json });
    });
    const button = name => page.getByRole("button", { name, exact: true }).first();
    const shown = locator => locator.waitFor({ timeout: 7000 }).catch(async error => {
      throw new Error(await page.locator("body").innerText(), { cause: error });
    });
    const assertPublicMenu = async (closingLabel, expected) => {
      await button("Menu").click();
      const drawer = page.locator("aside");
      assert.deepEqual(await drawer.locator("nav button").allTextContents(), expected);
      await drawer.getByRole("button", {name: closingLabel, exact: true}).click();
    };
    const verifyPrayerAccess = async (label, unavailable, lang) => {
      assert.equal(await page.locator("html").getAttribute("lang"), lang);
      const cta = button(label);
      await shown(cta);
      const box = await cta.boundingBox();
      assert.ok(box.width <= 320 && box.height >= 44, "fits small screen with a large hit target");
      await cta.click();
      await shown(page.getByText(unavailable,{exact:true}));
      assert.equal(await page.getByRole("alertdialog").count(),0,"a regular member cannot start a room");
      assert.equal(await page.getByRole("button",{name:"24H Prayer & Fire",exact:true}).count(),0,"Community has no redundant prayer phone");
      assert.deepEqual(sideEffects, [], "opening Home’s prayer entry does not dispatch or start a call");
      await page.goBack();
      await shown(cta);
    };
    const dailySlot = Math.floor(Date.parse("2026-12-15T00:00:00Z")/86400000) % 2;
    await page.goto(base);
    await shown(page.getByText('"Daily EN ' + dailySlot + '"', { exact: true }));
    const firstVerse = page.getByText('"Daily EN ' + dailySlot + '"', { exact:true });
    const dragHome = () => firstVerse.evaluate(el => {
      const emit = (type,y,ending = false) => {
        const t = {clientX: 90, clientY: y};
        const e = new Event(type, {bubbles:true,cancelable:true});
        Object.defineProperties(e,{touches:{value:ending?[]:[t]},changedTouches:{value:[t]}});
        el.dispatchEvent(e);
      };
      emit("touchstart",100); emit("touchmove",210); emit("touchend",210,true);
    });
    await dragHome();
    await secondRead;
    await shown(page.getByRole("status").filter({hasText:"Refreshing…"}));
    await dragHome();
    assert.equal(verseReads,2, "a second pull while loading joins the first fetch");
    assert.equal(await firstVerse.isVisible(),true);
    releaseVerse();
    await page.getByRole("status").filter({hasText:"Refreshing…"}).waitFor({state:"hidden",timeout:7000});
    await assertPublicMenu("Close menu", ["Home","Community","Bible","Christian Library","Share Prayer & Fire","Connect","About","Settings"]);
    for (const [width,height] of [[320,667],[390,844],[430,932],[844,390]]) {
      await page.setViewportSize({width,height});
      const geometry = await page.evaluate(() => {
        const nav = [...document.querySelectorAll("nav")].find(n => n.querySelectorAll("button").length===4);
        const last = [...document.querySelectorAll("section")].find(s=>s.textContent.includes("DAILY REFLECTION"));
        let scroll = last;
        while (scroll && !/^(auto|scroll)$/.test(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
        if (!nav || !last || !scroll) throw Error("main layout missing");
        scroll.scrollTop = scroll.scrollHeight;
        const r = nav.getBoundingClientRect(), card = last.getBoundingClientRect();
        const result = {navBottom:r.bottom,navTop:r.top,cardBottom:card.bottom,taps:[...nav.querySelectorAll("button")].map(x=>x.getBoundingClientRect().height)};
        scroll.scrollTop = 0;
        return result;
      });
      assert.ok(geometry.navBottom <= height+1);
      assert.ok(geometry.cardBottom <= geometry.navTop+1, "reflection remains scrollable above the navigation");
      assert.ok(geometry.taps.every(h=>h>=44));
    }
    await page.setViewportSize({width:320,height:667});
    const prayerCard = page.locator("section").filter({ has: page.getByText("DAILY PRAYER", { exact: true }) });
    const dailyPrayer = await prayerCard.innerText();
    await verifyPrayerAccess("24-hour Prayer Room","No prayer room is live right now.","en");
    await button("Holy Bible").click();
    await shown(page.getByRole("heading", { name: "Génesis 2", exact: true }));
    await button("Menu").click();
    await shown(button("Bible Translation · RVR"));
    await button("Bible Translation · RVR").click();
    await shown(button("Español | Reina-Valera 1960"));
    await button("Español | Reina-Valera 1960").click();
    await button("Home").click();
    await shown(prayerCard);
    assert.equal(await prayerCard.innerText(), dailyPrayer, "re-entering Home does not pick a different prayer");
    for (const [currentProfile, currentLanguage, language, save, home, bible, title, ui, daily, code, cta, audio, jump, toast, menu, clear] of [
      ["Profile", "Language", "Español", "Save Changes", "Inicio", "Santa Biblia", "Génesis 2", "Traducción Bíblica · RVR", "Diario ES ", "es", "Sala de oración 24 h", "Biblia en audio", "Ir a libro o capítulo", "Idioma guardado", "Menú de la Biblia", "Limpiar selección"],
      ["Perfil", "Idioma", "Português", "Guardar Cambios", "Início", "Bíblia Sagrada", "Génesis 2", "Tradução da Bíblia · RVR", "Diário PT ", "pt", "Sala de oração 24 h", "Bíblia em áudio", "Ir para livro ou capítulo", "Idioma salvo", "Menu da Bíblia", "Limpar seleção"],
    ]) {
      await button(currentProfile).click();
      await page.getByRole("button", { name: new RegExp(`^${currentLanguage} (EN|ES|PT)$`, "i") }).click({ timeout: 7000 });
      await button(language).click();
      await button(save).click();
      await shown(page.getByText(toast,{exact:true}));
      await button(home).click();
      await shown(page.getByText('"' + daily + dailySlot + '"', { exact: true }));
      await assertPublicMenu(
        code==="es"?"Cerrar menú":"Fechar menu",
        code==="es"
          ? ["Inicio","Comunidad","Biblia","Biblioteca Cristiana","Compartir Prayer & Fire","Conectar","Acerca de","Ajustes"]
          : ["Início","Comunidade","Bíblia","Biblioteca Cristã","Compartilhar Prayer & Fire","Conectar","Sobre","Ajustes"]
      );
      await verifyPrayerAccess(cta,code==="es"?"No hay una sala de oración en vivo en este momento.":"Não há uma sala de oração ao vivo no momento.",code);
      await button(bible).click();
      await shown(page.getByRole("heading", { name: title, exact: true }));
      await shown(button(menu));
      await page.locator("p > sup").getByText("1", { exact: true }).first().click();
      const clearSelection = button(clear);
      await shown(clearSelection);
      await clearSelection.click();
      await clearSelection.waitFor({ state: "hidden" });
      await button(menu).click();
      await shown(button(ui));
      await shown(button(audio));
      await shown(button(jump));
      await button(ui).click();
      await button("Español | Reina-Valera 1960").click();
    }
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem("pf_bible_lang"), localStorage.getItem("pf_bible_chapter")]), ["rvr","1"]);
  } finally { await browser.close(); }
});
