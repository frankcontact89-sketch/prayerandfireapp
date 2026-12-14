import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createConversationMemory } from "../src/components/community/conversationMemory.ts";

test("conversation seed is isolated by account and chat; clearing invalidates stale in-flight writes",()=>{
 let clock=250;const m=createConversationMemory(2,300,()=>clock);
 m.write("a","chat-1",[1],m.epoch());assert.deepEqual(m.read("a","chat-1"),[1]);
 assert.equal(m.read("a","chat-2"),undefined);assert.equal(m.read("b","chat-1"),undefined);
 const old=m.epoch();m.clear();m.write("a","chat-1",[2],old);assert.equal(m.read("a","chat-1"),undefined);
 m.write("b","chat-1",[3],m.epoch());clock+=301;assert.equal(m.read("b","chat-1"),undefined);
 m.write("b","chat-1",[4],m.epoch());m.write("b","chat-2",[5],m.epoch());m.write("b","chat-3",[6],m.epoch());
 assert.equal(m.read("b","chat-1"),undefined);assert.deepEqual(m.read("b","chat-3"),[6]);
});

test("same artificial delay for cold/network and warm/background measurements",async t=>{
 const m=createConversationMemory();const rows=Array.from({length:50},(_,i)=>({i,body:"Synthetic message"}));
 const sample=()=>new Promise(resolve=>setTimeout(()=>resolve(rows),150));
 const cold=[],warm=[],refresh=[];
 for(let i=0;i<12;i++){
  let started=performance.now();await sample();cold.push(performance.now()-started);
  m.write("test","chat",rows,m.epoch());started=performance.now();
  assert.equal(m.read("test","chat")?.length,50);warm.push(performance.now()-started);
  started=performance.now();await sample();refresh.push(performance.now()-started);
 }
 const p50=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
 t.diagnostic(JSON.stringify({condition:"150 ms artificial latency; this does not measure UI paint or a physical iPhone",samples:12,networkGatedMs:p50(cold),cacheSeedMs:p50(warm),backgroundNetworkMs:p50(refresh)}));
});
