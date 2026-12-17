import assert from "node:assert/strict";
import test from "node:test";
import { resolveAdminPinEndpoint } from "../src/lib/admin-pin-runtime-config.mjs";

const production = "https://xikmhnulxksadgvzajdk.supabase.co";
const lab = "https://pf-pin-fixture.invalid";
const approvedIOS = {mode:"approved-ios",approved:"1",isolated:"0",origin:production,
  platform:"ios",native:true,devicePlugin:true};

test("an explicitly approved native iOS build only targets the existing PIN service", () => {
  assert.equal(resolveAdminPinEndpoint(approvedIOS)?.href, production + "/functions/v1/admin-pin");
});
test("browser, Android and missing native device proof never claim mobile PIN approval", () => {
  for (const patch of [{platform:"web",native:false},{platform:"android"},{native:false},{devicePlugin:false},{approved:"0"}]) {
    assert.equal(resolveAdminPinEndpoint({...approvedIOS,...patch}),null);
  }
});
test("the isolated PIN lane cannot select production or another isolated project", () => {
  const simulated = {...approvedIOS,mode:"isolated-test",isolated:"1",fixtureOrigin:lab,origin:lab};
  assert.equal(resolveAdminPinEndpoint(simulated)?.href,lab+"/functions/v1/admin-pin");
  for (const origin of [production,"https://another-fixture.invalid"]) assert.equal(resolveAdminPinEndpoint({...simulated,origin}),null);
  assert.equal(resolveAdminPinEndpoint({...simulated,isolated:"0"}),null);
});
test("approved mode refuses mixed environments and unrecognized modes", () => {
  for (const patch of [{isolated:"1"},{origin:lab},{mode:"production"}]) assert.equal(resolveAdminPinEndpoint({...approvedIOS,...patch}),null);
});
test("misconfigured project URLs fail closed", () => {
  for (const origin of [production+"/another-path",production+"?preview=1",production+"#fragment",production.replace("https:","http:")]) {
    assert.equal(resolveAdminPinEndpoint({...approvedIOS,origin}),null);
  }
});
