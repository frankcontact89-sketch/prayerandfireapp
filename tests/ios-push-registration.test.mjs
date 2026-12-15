import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile("src/lib/push.ts", "utf8");
const js = stripTypeScriptTypes(source
  .replace(/^import .*;$/gm, "")
  .replace(/^export /gm, "")
  .replaceAll("import.meta.env.VITE_PF_ISOLATED_STAGE", "isolatedStage")
  .replace(/const core = .*;/, "const core = async () => fakeCapacitor;")
  .replace(/const plugin = .*;/, "const plugin = async () => ({ native: fakePush });"))
  + "\n({enablePush, disablePush, getPushUiState, releaseThisDeviceBeforeSignOut})";

function mount({store = new Map(), upsertCodes = [], register = null, permission = "granted", isolatedStage = "0"} = {}) {
  const events = new Map(), changes = [], filters = [], log = { requests: 0, writes: 0 };
  const fakePush = {
    checkPermissions: async () => ({receive: permission}),
    requestPermissions: async () => { log.requests++; return {receive: permission}; },
    addListener: async (name, handler) => {
      events.set(name, handler);
      return {remove: async () => events.delete(name)};
    },
    register: async () => {
      if (register) return register(events);
      events.get("registration")?.({value:"test-install"});
    },
  };
  const supabase = {
    auth: {
      getUser: async () => ({data:{user:{id:"account"}}}),
      getSession: async () => ({data:{session:{user:{id:"account"}}}}),
    },
    from(table) {
      assert.equal(table,"user_push_tokens");
      const write = {
        select() { return write; },
        maybeSingle: async () => ({data:{enabled:store.has("pf_push_install_token:account")}}),
        upsert(row) {
          log.writes++; changes.push(JSON.parse(JSON.stringify(row)));
          return {abortSignal: async () => {
            const code = upsertCodes.shift();
            return {error:code ? {code} : null};
          }};
        },
        update(row) { changes.push(row); return write; },
        delete() { changes.push({release:true}); return write; },
        eq(key,value) { filters.push([key,value]); return write; },
        abortSignal: async () => ({error:null}),
      };
      return write;
    },
  };
  const api = runInNewContext(js,{
    isolatedStage, supabase, fakePush, fakeCapacitor:{isNativePlatform:()=>true,isPluginAvailable:()=>true,getPlatform:()=>"ios"},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    setTimeout,clearTimeout,AbortController,
  });
  return {...api, events, store, changes, filters, log};
}

test("a native token alone does not turn on alerts when persistence fails", async()=>{
  const h=mount({upsertCodes:["42501"]});
  assert.equal(await h.enablePush(250),"error");
  assert.equal((await h.getPushUiState()).enabled,false);
  assert.equal(h.store.has("pf_push_install_token:account"),false);
});

test("only the supported schema rollout error retries without locale", async()=>{
  const h=mount({upsertCodes:["PGRST204"]});
  assert.equal(await h.enablePush(250),"granted");
  assert.equal(h.changes[0].locale,"en");
  assert.equal(Object.hasOwn(h.changes[1],"locale"),false);
  assert.equal((await h.getPushUiState()).enabled,true);
});

test("native register hang is bounded; a late token does not enroll the device", async()=>{
  const h=mount({register:()=>new Promise(()=>{})});
  assert.equal(await h.enablePush(25),"error");
  h.events.get("registration")({value:"late-token"});
  assert.equal(h.log.writes,0);
});

test("device disable after a cold start is filtered by owner and exact token", async()=>{
  const first=mount();
  await first.enablePush(250);
  const reopened=mount({store:first.store});
  await reopened.disablePush();
  assert.deepEqual(reopened.filters,[["user_id","account"],["token","test-install"]]);
  assert.equal((await reopened.getPushUiState()).enabled,false);
  const unknown=mount();
  await assert.rejects(unknown.disablePush(), /push_device_not_identified/);
  assert.deepEqual(unknown.filters,[]);
});

test("iOS denial never triggers a second permission prompt or token writes", async()=>{
  const h=mount({permission:"denied"});
  assert.equal(await h.enablePush(250),"denied");
  assert.deepEqual(h.log,{requests:0,writes:0});
});

test("sign-out releases only this device and never guesses a legacy token", async () => {
  const h = mount();
  await h.enablePush(250);
  await h.releaseThisDeviceBeforeSignOut();
  assert.deepEqual(h.filters,[["user_id","account"],["token","test-install"]]);
  assert.equal(h.changes.at(-1).release,true);
  assert.equal(h.store.has("pf_push_install_token:account"),false);
  const legacy=mount();
  await legacy.releaseThisDeviceBeforeSignOut();
  assert.deepEqual(legacy.filters,[]);
});

test("isolated native builds never request APNs permission or store a push token", async () => {
  const h = mount({ isolatedStage: "1", permission: "prompt" });
  assert.equal(await h.enablePush(), "unsupported");
  assert.deepEqual(h.log, { requests: 0, writes: 0 });
  await h.disablePush();
  assert.deepEqual(h.filters, []);
});
