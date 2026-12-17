// End-to-end: official browser URLs are fulfilled from a local package and ALL
// auth requests go to a local GoTrue/PostgreSQL/SMTP stack. Never run against production.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const auth = new URL(process.env.PF_ISOLATED_AUTH || "http://127.0.0.1:18100");
const staticRoot = process.env.PF_RECOVERY_SITE || "/tmp/pf-password-web/reset-password";
const mailbox = process.env.PF_SMTP_MESSAGE || "/tmp/pf-reset-isolated/mail.eml";
assert.equal(auth.protocol, "http:");
assert.equal(auth.hostname, "127.0.0.1");
assert.equal(auth.username, "");
assert.equal(auth.password, "");
const official = "https://prayerandfire.org";
const original = "https://xikmhnulxksadgvzajdk.supabase.co";
const routePath = "/reset-password/";
const resetUrl = official + routePath;
const api = (path, method, body, token) => fetch(new URL(path, auth), {
  method, redirect:"error", headers:{"Content-Type":"application/json", ...(token ? {Authorization:"Bearer " + token} : {})},
  body:body === undefined ? undefined : JSON.stringify(body),
});
const src = {
  "": ["index.html","text/html"],
  "recovery.mjs": ["recovery.mjs","text/javascript"],
  "recovery.css": ["recovery.css","text/css"],
};
const readEmail = () => execFileSync("python3", ["-c", `from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
import sys, json
class Links(HTMLParser):
 def __init__(self): super().__init__(); self.hrefs=[]
 def handle_starttag(self,tag,attrs):
  if tag=="a": self.hrefs.extend(v for k,v in attrs if k=="href")
with open(sys.argv[1],"rb") as f: msg=BytesParser(policy=policy.default).parse(f)
p=Links()
for part in msg.walk():
 if part.get_content_type()=="text/html": p.feed(part.get_content())
print(json.dumps({"to":str(msg["To"]),"links":p.hrefs}))`, mailbox], {encoding:"utf8"});

test("real local SMTP email → first-party web page → same account with new password", async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args:["--no-sandbox"]});
  try {
    const email = "reset-" + randomUUID().slice(0,8) + "@example.invalid";
    const old = "Fixture-only-old-9340!";
    const password = "Fixture-only-new-3641?";
    const create = await api("/signup", "POST", {email,password:old});
    assert.equal(create.status,200);
    const id = (await create.json()).user.id;
    await rm(mailbox, {force:true});
    const seen = [];
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
    page.setDefaultTimeout(8000);
    await page.route("**/*", async route => {
      const req=route.request();
      const u=new URL(req.url());
      if (u.origin===official && u.pathname.startsWith(routePath)) {
        const name=u.pathname.slice(routePath.length);
        if (name==="recovery-config.mjs") return route.fulfill({contentType:"text/javascript",body:`export const AUTH_ORIGIN=${JSON.stringify(original)}; export const AUTH_PUBLISHABLE_KEY="local-only";`});
        const asset=src[name];
        if (asset) return route.fulfill({contentType:asset[1],body:await readFile(join(staticRoot,asset[0]))});
      }
      if (u.origin!==original || !/^\/auth\/v1\/(recover|verify|user|logout)$/.test(u.pathname)) return route.abort();
      const headers={"access-control-allow-origin":official,"access-control-allow-headers":"authorization,apikey,content-type","access-control-allow-methods":"POST, PUT, OPTIONS"};
      if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
      seen.push(u.pathname.split("/").pop());
      const upstream=await api(u.pathname.slice("/auth/v1".length)+u.search,req.method(),req.postDataJSON(),req.headers().authorization?.split(" ")[1]);
      return route.fulfill({status:upstream.status,headers,body:upstream.status===204?undefined:await upstream.text()});
    });

    await page.goto(resetUrl);
    await page.getByLabel("Sign-in email").fill(email);
    await page.getByRole("button",{name:"Send recovery link"}).click();
    await page.getByRole("status").getByText(/Check your inbox/).waitFor();
    const mail = JSON.parse(readEmail());
    assert.equal(mail.to,email);
    assert.equal(mail.links.length,1);
    const link = new URL(mail.links[0]);
    assert.equal(link.origin,official);
    assert.equal(link.pathname,routePath);
    assert.equal(link.search,"");
    assert.match(link.hash,/^#token_hash=[\w-]{32,256}$/);
    await page.goto(link.href);
    await page.getByRole("button",{name:"Continue securely"}).waitFor();
    assert.equal(page.url(),resetUrl);
    assert.deepEqual(seen,["recover"]); // prefetch did not redeem the link
    await page.getByRole("button",{name:"Continue securely"}).click();
    await page.getByRole("heading",{name:"Set new password"}).waitFor();
    await page.getByLabel("New password",{exact:true}).fill(password);
    await page.getByLabel("Confirm new password",{exact:true}).fill(password+"mismatch");
    await page.getByRole("button",{name:"Update password"}).click();
    await page.getByRole("status").getByText("The passwords do not match.",{exact:true}).waitFor();
    assert.deepEqual(seen,["recover","verify"]);
    await page.getByLabel("Confirm new password",{exact:true}).fill(password);
    await page.getByRole("button",{name:"Update password"}).click();
    await page.getByRole("status").getByText(/Your password was updated/).waitFor();
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,""]);
    const login = await api("/token?grant_type=password","POST",{email,password});
    assert.equal(login.status,200);
    assert.equal((await login.json()).user.id,id);
    assert.equal((await api("/token?grant_type=password","POST",{email,password:old})).ok,false);
    await page.goto(link.href);
    await page.getByRole("button",{name:"Continue securely"}).click();
    await page.getByRole("status").getByText(/already used/).waitFor();
    assert.equal(await page.getByLabel("New password",{exact:true}).isVisible(),false);
  } finally { await browser.close(); }
});
