// Use the full, isolated Vite build with fixture.invalid; never serves live data.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = process.env.PF_TEST_URL || "http://127.0.0.1:4177";
assert.equal(new URL(base).hostname, "127.0.0.1");
const owner = "70000000-0000-4000-8000-000000000001";
const other = "70000000-0000-4000-8000-000000000002";
const publishedPin = readFileSync(new URL("../src/hooks/useUserRole.ts", import.meta.url), "utf8")
  .match(/PRIMARY_ADMIN_UUID_HASH = "([a-f0-9]{64})"/)?.[1];
assert.ok(publishedPin);
const fixturePin = createHash("sha256").update(owner).digest("hex");

test("admin pull uses one server read without discarding the Library draft", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const [id, serverId, role] of [
      [owner, owner, "admin"],
      [owner, owner, "moderator"],
      [owner, other, "admin"],
      [other, other, "admin"],
    ]) {
      const context = await browser.newContext({ viewport: { width: 320, height: 844 }, serviceWorkers: "block" });
      try {
        const page = await context.newPage();
        const account = uid => ({ id: uid, role: "authenticated", aud: "authenticated", email: "fixture@example.invalid", user_metadata: { admin: true } });
        const expires_at = Math.floor(Date.now() / 1000) + 3600;
        const session = { user: account(id), access_token: "e30." + Buffer.from(JSON.stringify({ sub: id, exp: expires_at })).toString("base64url") + ".fixture", refresh_token: "fixture", expires_at, expires_in: 3600, token_type: "bearer" };
        await page.addInitScript(session => {
          localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
        }, session);
        let pinned = false;
        let roleCalls = 0;
        let verifiedIdentity = 0;
        let grant = role;
        const adminWrites = [];
        const article = { id:"70000000-0000-4000-8000-000000000003", slug:"fixture-article", category:"articles", title_en:"Fixture article", is_published:false };
        let publicationAttempts = 0;
        let libraryReads = 0;
        let releaseRead;
        await page.routeWebSocket("**/*", socket => socket.close());
        await page.route("**/*", async route => {
          const req = route.request();
          const url = new URL(req.url());
          if (url.origin === base) {
            if (!/\/assets\/App-.*\.js$/.test(url.pathname)) return route.continue();
            const response = await route.fetch();
            const js = await response.text();
            assert.ok(js.includes("fixture.invalid"), "the test runner must use the isolated web build");
            assert.ok(js.includes(publishedPin), "the compiled gate must include the original UUID pin");
            pinned = true;
            return route.fulfill({ response, body: js.replaceAll(publishedPin, fixturePin) });
          }
          if (url.hostname !== "fixture.invalid") return route.abort();
          const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS" };
          if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
          const key = url.pathname.split("/").pop();
          let rows = [];
          if (key === "user") {
            verifiedIdentity++;
            return route.fulfill({ status: 200, headers, json: account(serverId) });
          }
          if (key === "user_roles") {
            roleCalls++;
            assert.equal(url.searchParams.get("user_id"), "eq." + id);
            assert.equal(url.searchParams.get("role"), "eq.admin");
            rows = grant === "admin" ? [{ role: "admin" }] : [];
          }
          if (key === "profiles") rows = [{ id, username: "Synthetic account", avatar_url: null }];
          if (req.method() !== "GET" && req.method() !== "HEAD" && !url.pathname.includes("/rpc/")) adminWrites.push(url.pathname);
          if (key === "library_articles") {
            if (req.method() === "PATCH") {
              assert.equal(id, owner);
              assert.equal(url.searchParams.get("id"), "eq." + article.id);
              assert.deepEqual(req.postDataJSON(), { is_published: true });
              publicationAttempts++;
              if (publicationAttempts <= 2) return route.fulfill({ status: publicationAttempts === 1 ? 403 : 406, headers, json: { message:"Synthetic publication refusal" } });
              article.is_published = true;
              return route.fulfill({ status: 200, headers, json:{id:article.id,is_published:true} });
            }
            libraryReads++;
            if (libraryReads === 2) await new Promise(resolve => { releaseRead = resolve; });
            rows = [article];
          }
          if (req.method() === "HEAD") return route.fulfill({ status: 200, headers });
          return route.fulfill({ status: 200, headers, json: req.headers().accept?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows });
        });
        await page.goto(base);
        const previousChecks = verifiedIdentity;
        await page.getByRole("button", { name: "Profile", exact: true }).click({ timeout: 7000 });
        const button = page.getByRole("button", { name: "Admin Panel", exact: true });
        const locked = page.getByRole("heading", { name: "Administrator access required" });
        const navTabs = page.getByRole("tablist").getByRole("tab");
        if (id === owner && serverId === owner && role === "admin") {
          await button.click({ timeout: 7000 });
          await page.getByRole("heading", { name: "Admin Panel" }).waitFor({ timeout: 7000 });
          assert.deepEqual((await navTabs.allTextContents()).map(s => s.trim()),
            ["Logo", "Links", "Events", "Courses", "Content", "Verses", "Devotionals", "Reading Plans", "Library", "Solas", "Greek", "Notifications"]);
          const checklist = page.getByRole("button", { name: "Checklist", exact: true });
          const rect = await checklist.boundingBox();
          assert.ok(rect.x + rect.width <= 320, "checklist fits the compact admin header");
          await checklist.click();
          await page.getByText("Reference only. This list does not report test results or App Store readiness.").waitFor();
          assert.equal(await page.getByText("100%", { exact: true }).count(), 0);
          await page.getByRole("button",{name:"Back",exact:true}).click();
          assert.equal(roleCalls, 1, "Settings and the panel share one verified check");
          await page.getByRole("tab", {name:"Library", exact:true}).click();
          const draftButton = page.getByRole("button", {name:"Draft",exact:true});
          const titleField = page.getByPlaceholder("Title EN", {exact:true});
          await titleField.fill("Unsaved fixture edit");
          assert.equal(libraryReads, 1);
          const pull = () => page.getByRole("heading", {name:"Admin Panel"}).evaluate(el => {
            window.scrollTo(0, 0);
            for (let node = el; node; node = node.parentElement) node.scrollTop = 0;
            for (const [type, y] of [["touchstart", 70], ["touchmove", 180], ["touchend", 180]]) {
              const point = new Touch({identifier:1,target:el,clientX:100,clientY:y});
              el.dispatchEvent(new TouchEvent(type, {touches:type === "touchend" ? [] : [point],changedTouches:[point],bubbles:true,cancelable:true}));
            }
          });
          await pull();
          for (let i=0; !releaseRead && i<50; i++) await page.waitForTimeout(40);
          assert.equal(libraryReads, 2);
          await pull();
          assert.equal(libraryReads, 2);
          assert.equal(await titleField.inputValue(),"Unsaved fixture edit");
          releaseRead();
          await page.waitForTimeout(200);
          assert.equal(await titleField.inputValue(),"Unsaved fixture edit");
          assert.equal(libraryReads, 2);
          for (let i=0;i<2;i++) {
            await draftButton.click();
            await page.getByText("Publication status not confirmed", {exact:true}).first().waitFor({timeout:4000});
            assert.equal(article.is_published,false);
            assert.equal(await titleField.inputValue(),"Unsaved fixture edit");
            await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Draft" && !b.disabled));
          }
          await draftButton.click();
          await page.getByRole("button", {name:"Published",exact:true}).waitFor({timeout:6000});
          assert.equal(publicationAttempts,3);
          assert.equal(await titleField.inputValue(),"Unsaved fixture edit");
          grant = "moderator";
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
          await locked.waitFor({ timeout: 7000 });
          assert.equal(await navTabs.count(), 0, "a revoked role cannot leave controls mounted");
        } else {
          await page.getByRole("button", { name: "Notifications", exact: true }).waitFor({ timeout: 7000 });
          if (id === owner) {
            for (let attempts = 0; verifiedIdentity <= previousChecks && attempts < 50; attempts++) await page.waitForTimeout(40);
            assert.ok(verifiedIdentity > previousChecks);
            if (serverId === owner) {
              for (let attempts = 0; roleCalls === 0 && attempts < 50; attempts++) await page.waitForTimeout(40);
            }
          }
          assert.equal(await navTabs.count(), 0);
          assert.equal(await button.count(), 0);
          assert.equal(roleCalls, id === owner && serverId === owner ? 1 : 0);
        }
        assert.equal(pinned, true);
        assert.deepEqual(adminWrites, id === owner && serverId === owner && role === "admin"
          ? Array(3).fill("/rest/v1/library_articles") : []);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
