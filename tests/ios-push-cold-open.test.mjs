import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const app = await readFile("src/App.tsx", "utf8");
const community = await readFile("src/pages/CommunityV2.tsx", "utf8");
const source = await readFile("src/lib/push.ts", "utf8");
const [owner, other, group, message] = [1,2,3,4].map(n => `a0000000-0000-4000-8000-00000000000${n}`);
const notice = { id: "native-tap-1", data: { recipient_id: owner, group_id: group, message_id: message } };
const tap = (notification = notice, actionId = "tap") => ({notification, actionId});

function mount({ initial = owner, queued = null, isolatedStage = "0", optedIn = true } = {}) {
  const listeners = new Map(), routes = [], deliveries = [], calls = [];
  let uid = initial, queuedEvent = queued;
  const fakePush = {
    addListener: async (name, fn) => {
      calls.push(name);
      listeners.set(name, fn);
      if (name === "pushNotificationActionPerformed" && queuedEvent) {
        fn(queuedEvent);
        queuedEvent = null;
      }
      return { remove: async () => listeners.delete(name) };
    },
    checkPermissions: () => assert.fail("Listening for taps must not check or request permissions"),
    requestPermissions: () => assert.fail("Must not prompt"),
    register: () => assert.fail("Must not register at app startup"),
  };
  const store = new Map([["pf_push_enabled", optedIn ? "1" : "0"],
    [`pf_push_install_token:${owner}`, "fake-installed-owner"], [`pf_push_install_token:${other}`, "fake-installed-other"]]);
  const supabase = {
    auth: { getSession: async () => ({data:{session:uid ? {user:{id:uid}} : null}}) },
    rpc: async (method, data) => { deliveries.push([method, Array.from(data.p_ids??data._message_ids)]); return {error:null}; },
  };
  const code = stripTypeScriptTypes(source.replace(/^import .*;$/gm, "").replace(/^export /gm, "")
    .replaceAll("import.meta.env.VITE_PF_ISOLATED_STAGE", "isolatedStage")
    .replace(/const core = .*;/, "const core = async () => fakeCapacitor;")
    .replace(/const plugin = .*;/, "const plugin = async () => ({ native: fakePush });"))
    + "\n({listenForPushAtStartup,takePushOpen,ackDelivered})";
  const api = runInNewContext(code, {
    isolatedStage, supabase, fakePush, fakeCapacitor:{isNativePlatform:()=>true,isPluginAvailable:()=>true},
    localStorage:{getItem:key => store.get(key) ?? null},
    window:{dispatchEvent:()=>{}}, Event,
  });
  const drain = () => new Promise(resolve => setImmediate(resolve));
  const fromHome = () => api.listenForPushAtStartup(() => routes.push("/community"));
  const emit = (payload, name = "pushNotificationActionPerformed") => listeners.get(name)?.(payload);
  return { ...api, routes, deliveries, calls, fromHome, emit, drain, switchTo: next => { uid = next; } };
}

test("the always-mounted app shell installs the listener, not the Community route", () => {
  assert.match(app, /<PushTapStartup\s*\/>[\s\S]*<Routes>/);
  assert.match(app, /useEffect\([^\n]+listenForPushAtStartup/);
  assert.match(app, /navigate\("\/community", \{ state: \{ fromNativePush: true \} \}\)/);
  assert.match(community, /!openedFromNativePush&&pushPreferred\(\)/);
});

test("from Home a retained native tap opens Community once, without registration", async () => {
  const h = mount({queued:tap()});
  await Promise.all([h.fromHome(), h.fromHome()]);
  h.emit(tap());
  await h.drain();
  assert.equal(h.calls.filter(n => n === "pushNotificationActionPerformed").length, 1);
  assert.deepEqual(h.routes, ["/community"]);
  assert.deepEqual(h.deliveries, []);
  assert.equal(h.takePushOpen(owner)?.groupId, group);
  assert.equal(h.takePushOpen(owner), null);
});

test("previous-account, legacy, malformed, dismissed and signed-out taps are ignored", async () => {
  const h = mount({ initial:other, queued:tap() });
  await h.fromHome();
  h.emit(tap({id:"legacy",data:{group_id:group,message_id:message}}));
  h.emit(tap({id:"bad",data:{recipient_id:other,group_id:"https://elsewhere.invalid/"}}));
  h.emit(tap({id:"dismiss",data:{recipient_id:other,group_id:group}}, "dismiss"));
  h.switchTo(null);
  h.emit(tap());
  await h.drain();
  assert.deepEqual(h.routes, []);
  assert.deepEqual(h.deliveries, []);
  assert.equal(h.takePushOpen(other), null);
});

test("private-message notifications remain ignored; isolated mode is disabled", async () => {
  const h = mount();
  await h.fromHome();
  const dm = {id:"dm",data:{recipient_id:owner,direct_peer_id:other,kind:"direct_message"}};
  h.emit(tap(dm));
  await h.drain();
  assert.equal(h.takePushOpen(owner), null);
  h.emit(tap({...dm,id:"second"}));
  await h.drain();
  h.switchTo(other);
  assert.equal(h.takePushOpen(other), null);
  assert.equal(h.takePushOpen(owner), null);
  const isolated = mount({isolatedStage:"1",queued:tap()});
  await isolated.fromHome();
  assert.deepEqual(isolated.calls, []);
  assert.deepEqual(isolated.routes, []);
});


test("a foreground notification or tap is not receipt of the message itself", async () => {
  const h = mount();
  await h.fromHome();
  h.emit(notice, "pushNotificationReceived");
  await h.drain();
  assert.deepEqual(h.routes, []);
  h.emit(tap());
  await h.drain();
  assert.deepEqual(h.routes, ["/community"]);
  assert.deepEqual(h.deliveries, []);
  assert.equal(await h.ackDelivered([message]),true);
  assert.deepEqual(h.deliveries,[["community_record_group_receipts",[message]]]);
  const disabled = mount({ queued:tap(), optedIn:false });
  await disabled.fromHome();
  await disabled.drain();
  assert.deepEqual(disabled.routes, []);
  assert.deepEqual(disabled.deliveries, []);
});
