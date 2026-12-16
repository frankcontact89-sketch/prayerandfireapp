// Run only with the local nonisolated Vite profile, explicit https://fixture.invalid URL,
// and a mock Capacitor bridge. All other origins are blocked; no APNs is contacted.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import test from "node:test";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base = "http://127.0.0.1:4178";
const dist = resolve(process.env.PF_WEB_FIXTURE_DIR || "/tmp/pf-push-dist");
const contentTypes = {".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png"};
assert.ok(existsSync(resolve(dist, "index.html")), "Build the disconnected web fixture first");
const [uid, other, group, hidden] = [1, 2, 3, 4].map(n => `b0000000-0000-4000-8000-00000000000${n}`);

test("a retained tap from Home opens only a current member's conversation", { timeout: 40000 }, async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"],
  });
  try {
    for (const mode of ["allowed", "previous", "not-membership", "revoked-after-list"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const user = { id: uid, email: "qa@example.invalid", aud: "authenticated", role: "authenticated" };
      const session = {
        access_token: ["e30", Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "fixture"].join("."),
        refresh_token: "fixture", token_type: "bearer", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, user,
      };
      const tap = {actionId:"tap",notification:{id:"fixture-tap",data:{
        recipient_id: mode === "previous" ? other : uid, group_id: mode === "not-membership" ? hidden : group,
      }}};
      await page.addInitScript(({session,tap,other}) => {
        localStorage.setItem("sb-fixture-auth-token", JSON.stringify(session));
        localStorage.setItem("pf_push_enabled", "1");
        localStorage.setItem(`pf_push_install_token:${session.user.id}`, "installed");
        localStorage.setItem(`pf_push_install_token:${other}`, "previous-install");
        window.CapacitorCustomPlatform = {name:"ios"};
        window.__mockPush = {listeners:0,calls:[],replay:null};
        window.Capacitor = {
          PluginHeaders:[{name:"PushNotifications",methods:[
            {name:"addListener",rtype:"callback"},
            {name:"removeListener",rtype:"promise"},
            ...["checkPermissions","requestPermissions","register"].map(name=>({name,rtype:"promise"})),
          ]}],
          nativeCallback(plugin,method,{eventName},callback) {
            if (eventName === "pushNotificationActionPerformed") {
              window.__mockPush.listeners++;
              window.__mockPush.replay=()=>callback(tap);
              queueMicrotask(window.__mockPush.replay);
            }
            return `fixture-${eventName}`;
          },
          async nativePromise(plugin,method) {
            window.__mockPush.calls.push(method);
            throw new Error("Unexpected native method: " + method);
          },
        };
      }, {session,tap,other});
      await page.routeWebSocket("**/*", socket => socket.close());
      const requests = [];
      let membershipChecks = 0;
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === base) {
          const asset = resolve(dist, "." + (url.pathname === "/" || url.pathname === "/community" ? "/index.html" : url.pathname));
          assert.ok(asset.startsWith(dist + sep));
          if (!existsSync(asset)) return route.fulfill({status:404});
          return route.fulfill({path:asset, contentType:contentTypes[extname(asset)]});
        }
        if (url.hostname !== "fixture.invalid") return route.abort();
        const path = url.pathname.split("/").pop(), method = route.request().method();
        const headers = { "access-control-allow-origin":"*", "access-control-allow-headers":"*", "access-control-allow-methods":"GET,HEAD,POST,PATCH,OPTIONS" };
        if (method === "OPTIONS") return route.fulfill({ status:204, headers });
        if (path === "community_messages") requests.push(url.searchParams.get("group_id"));
        if (path === "community_group_members" && url.searchParams.get("select") === "group_id,user_id") {
          membershipChecks++;
          assert.equal(url.searchParams.get("group_id"), `eq.${group}`);
          assert.equal(url.searchParams.get("user_id"), `eq.${uid}`);
          if (mode === "revoked-after-list") return route.fulfill({status:200,headers,json:[]});
        }
        const rows = {
          user,
          profiles: [{id:uid,username:"Fixture user",email:user.email}],
          community_can_create_group: false,
          community_group_members: [{group_id:group,user_id:uid,role:"member"}],
          community_groups: [{id:group,name:"Fixture group",updated_at:"2026-12-15T12:00:00Z",created_by:other}],
        };
        let data = rows[path] ?? [];
        if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
        return route.fulfill({status:200,headers,...(method === "HEAD" ? {} : {json:data})});
      });
      const revokedLookup = mode === "revoked-after-list" ? page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith("/community_group_members") && url.searchParams.get("select") === "group_id,user_id";
      }) : null;
      await page.goto(base);
      await page.waitForFunction(() => window.__mockPush.listeners === 1);
      if (mode === "allowed") {
        await page.waitForURL(`${base}/community`);
        await page.getByPlaceholder("Message Prayer & Fire",{exact:true}).waitFor({timeout:8000});
        assert.equal(await page.evaluate(() => location.search), "");
        assert.ok(requests.includes(`eq.${group}`));
        assert.ok(membershipChecks>0);
        await page.evaluate(() => window.__mockPush.replay());
      } else if (mode === "previous") {
        await page.getByRole("button",{name:"Community",exact:true}).waitFor({timeout:8000});
        assert.equal(new URL(page.url()).pathname, "/");
      } else {
        await page.waitForURL(`${base}/community`);
        await page.getByText("Fixture group",{exact:true}).waitFor({timeout:8000});
        if (mode === "revoked-after-list") {
          await revokedLookup;
          assert.ok(membershipChecks>0);
          assert.ok(!requests.includes(`eq.${group}`));
        }
        assert.equal(await page.getByPlaceholder("Message Prayer & Fire",{exact:true}).count(),0);
      }
      assert.ok(!requests.includes(`eq.${hidden}`));
      assert.deepEqual(await page.evaluate(() => window.__mockPush.calls),[]);
      assert.equal(await page.evaluate(() => window.__mockPush.listeners),1);
      await page.close();
    }
  } finally { await browser.close(); }
});
