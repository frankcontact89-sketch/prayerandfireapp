import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyValidation, validateApple } from "../scripts/testflight-apple-validate.mjs";
import { verifiedGet } from "../scripts/testflight-readonly.mjs";

const success = "VERIFY SUCCEEDED with no errors, 1 warning\nNo errors, 1 warnings, validating archive at '/tmp/App.ipa'.";
const timeout = "ERROR: [altool] Failed to determine the Apple ID. The request timed out. (-1001) (12)";

test("a zero exit after an Apple timeout does not constitute validation", () => {
  assert.equal(classifyValidation({ status: 0, output: timeout }), "retry-timeout");
  assert.equal(classifyValidation({ status: 0, output: "Apple validation succeeded" }), "rejected");
  assert.equal(classifyValidation({ status: 0, output: success }), "verified");
  assert.equal(classifyValidation({ status: 0, output: "ERROR ITMS-90000: rejected\n" + success }), "rejected");
  assert.equal(classifyValidation({ status: 1, output: success }), "rejected");
});

test("validation retries the very same IPA, never invoking upload", async () => {
  const calls = [];
  const env = { IPA_PATH: "/tmp/App.ipa", APP_STORE_CONNECT_KEY_ID: "fixture", APP_STORE_CONNECT_ISSUER_ID: "fixture" };
  const run = (bin, args) => {
    calls.push([bin, args]);
    return calls.length === 1 ? { status: 0, stderr: timeout } : { status: 0, stdout: success };
  };
  await validateApple({ env, run, delay: async () => {}, print() {} });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0][1][1], "--validate-app");
  let errors = 0;
  await assert.rejects(validateApple({ env, run: () => (++errors, { status: 0, stderr: timeout }), delay: async () => {}, print() {} }));
  assert.equal(errors, 3);
});

test("GET retry is bounded, preserves URL and rejects unauthorized and redirects", async () => {
  const url = new URL("https://fixture.invalid/auth/v1/health");
  const requests = [];
  const transport = async (target, opts) => {
    requests.push({ target, opts });
    if (requests.length === 1) throw new DOMException("Fixture timeout", "TimeoutError");
    if (requests.length === 2) return new Response(null, { status: 503 });
    return new Response(null, { status: 200 });
  };
  const delay = async () => {};
  assert.equal((await verifiedGet(url, {}, { transport, delay })).status, 200);
  assert.equal(requests.length, 3);
  for (const { target, opts } of requests) {
    assert.equal(target, url);
    assert.equal(opts.redirect, "error");
    assert.equal(opts.method, "GET");
  }
  for (const status of [401, 403, 302, 503]) {
    let count = 0;
    await assert.rejects(verifiedGet(url, {}, { transport: async () => (++count, new Response(null, { status })), delay }), new RegExp("HTTP " + status));
    assert.equal(count, status === 503 ? 3 : 1);
  }
});
