import test from "node:test";
import assert from "node:assert/strict";
import { AuthDeadlineError, createStageAuthFetch, isAuthConnectionError, withAuthDeadline } from "../src/lib/auth-connection.ts";

const origin = "https://pf-staging.example.invalid";

test("stalled session restore returns control to the screen", async () => {
  await assert.rejects(withAuthDeadline(new Promise(() => {}), 15), AuthDeadlineError);
});

test("reachable authentication preserves success and bad-password responses", async () => {
  for (const status of [200, 400]) {
    const response = new Response(JSON.stringify({ status }), { status });
    const authFetch = createStageAuthFetch(origin, async () => response, 15);
    assert.equal(await authFetch(origin + "/auth/v1/token?grant_type=password"), response);
    assert.equal(isAuthConnectionError({ status, message: "Invalid login credentials" }), false);
  }
});

test("staging auth and recovery requests are aborted when the network stalls", async () => {
  const authFetch = createStageAuthFetch(origin, (_input, { signal }) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })), 15);
  for (const path of ["/auth/v1/token", "/auth/v1/recover", "/rest/v1/rpc/get_username_by_email"]) {
    await assert.rejects(authFetch(origin + path), (e) => e instanceof AuthDeadlineError && isAuthConnectionError(e));
  }
});

test("an upstream caller abort keeps its reason and non-auth traffic is untouched", async () => {
  const controller = new AbortController();
  controller.abort(new Error("caller aborted"));
  const transport = async (_input, init) => {
    if (init?.signal?.aborted) throw init.signal.reason;
    assert.equal(init?.signal, undefined);
    return new Response(null, { status: 204 });
  };
  const authFetch = createStageAuthFetch(origin, transport);
  await assert.rejects(authFetch(new Request(origin + "/auth/v1/token", { signal: controller.signal })), /caller aborted/);
  assert.equal((await authFetch(origin + "/rest/v1/profiles")).status, 204);
  assert.equal((await authFetch("https://another.example.invalid/auth/v1/token")).status, 204);
});

test("iOS WebView network failures, timeouts and upstream errors are recognized", () => {
  for (const error of [new TypeError("Load failed"), { name: "AuthRetryableFetchError" },
    { status: 503 }, { name: "AbortError" }, new AuthDeadlineError()]) assert.equal(isAuthConnectionError(error), true);
  assert.equal(isAuthConnectionError({ status: 429, message: "Too many requests" }), false);
});

test("Supabase SDK sends the password only to isolated Auth and accepts an existing synthetic user", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const syntheticUser = { id: "11111111-2222-4333-8444-555555555555", aud: "authenticated", email: "existing@example.invalid" };
  const requests = [];
  const transport = async (input, init) => {
    const url = new URL(input);
    requests.push(url.href);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/auth/v1/token");
    assert.equal(JSON.parse(init.body).email, syntheticUser.email);
    return Response.json({ user: syntheticUser, access_token: "synthetic-access", refresh_token: "synthetic-refresh",
      token_type: "bearer", expires_in: 3600 });
  };
  const client = createClient(origin, "sb_publishable_synthetic", {
    global: { fetch: createStageAuthFetch(origin, transport) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await withAuthDeadline(client.auth.signInWithPassword({
    email: syntheticUser.email, password: "synthetic-password",
  }));
  assert.equal(error, null);
  assert.equal(data.user.id, syntheticUser.id);
  assert.equal(requests.length, 1);
});
