import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";

const src = await readFile(new URL("../src/components/community/VoiceRoom.tsx", import.meta.url), "utf8");
const body = src.split("const refreshModeration = useCallback")[1]
  .split("=> {\n")[1].split("    if (import.meta.env")[0];
const run = new Function("generation","voiceRevision","supabase","groupId","stopCapture","reconnect","closeRoomRef","sessionId",
  `return async (cancelled = () => false) => { ${body} };`);
async function simulate(code, stale) {
  const generation = {current: 9}, voiceRevision = {current: 0}, reconnect = {current: true};
  let stopped = 0, closed = 0, resolve;
  const pending = new Promise(r => { resolve = r; });
  const rpc = (_name, {_room}) => {
    assert.equal(_room, "fixture");
    pending.abortSignal = () => pending;
    return pending;
  };
  const result = run(generation, voiceRevision, {rpc}, "fixture", () => stopped++, {current:{fail(retry){reconnect.current=retry}}}, {current: () => closed++},undefined)();
  if (stale) generation.current++;
  resolve({data: null, error: {code}});
  assert.equal(await result, false);
  return {stopped, closed, reconnect: reconnect.current};
}
test("ignore a previous room generation's permission denial", async()=>{
  assert.deepEqual(await simulate("42501",true),{stopped:0,closed:0,reconnect:true});
});
test("current membership denial closes the room and disables automatic rejoin", async()=>{
  assert.deepEqual(await simulate("42501",false),{stopped:1,closed:1,reconnect:false});
});
test("temporary service error does not masquerade as revocation", async()=>{
  assert.deepEqual(await simulate("503",false),{stopped:0,closed:0,reconnect:true});
});
