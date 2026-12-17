// Local app and an intercepted synthetic Supabase project only.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const base=process.env.PF_TEST_URL || "http://127.0.0.1:4193";
assert.equal(new URL(base).hostname,"127.0.0.1");

test("in-app forgot password requests the exact Global Movement URL", async ()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",args:["--no-sandbox"]});
 try {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(7000);
  let sent=0;
  await page.route("**/*",route=>{
   const req=route.request(), u=new URL(req.url());
   if(u.origin===base)return route.continue();
   if(u.hostname!=="fixture.invalid"||u.pathname!=="/auth/v1/recover")return route.abort();
   const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"OPTIONS,POST"};
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
   assert.equal(req.method(),"POST");
   assert.equal(u.searchParams.get("redirect_to"),"https://prayerandfire.org/reset-password/");
   assert.equal(req.postDataJSON().email,"reset@example.invalid");
   sent+=1;
   return route.fulfill({status:200,headers,json:{}});
  });
  await page.goto(base);
  await page.getByRole("button",{name:"Forgot Password?",exact:true}).click();
  await page.locator("input[type=email]").fill("reset@example.invalid");
  await page.getByRole("button",{name:"Send Link",exact:true}).click();
  await page.getByText("If an account matches, you’ll receive a password reset link.",{exact:true}).waitFor();
  assert.equal(sent,1);
 } finally {await browser.close();}
});
