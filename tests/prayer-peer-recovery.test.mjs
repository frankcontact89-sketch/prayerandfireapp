import test from "node:test";
import assert from "node:assert/strict";
import { createPrayerPeerRecovery } from "../src/components/community/prayerPeerRecovery.ts";
function scenario(initiator = true) {
 let state="disconnected", alive=true, stable=true, now=0, next=0, starts=0;
 const timers=new Map(), states=[];
 const recovery=createPrayerPeerRecovery({
  initiator,alive:()=>alive,state:()=>state,stable:()=>stable,
  restart:async()=>{starts++;return true;},update:s=>states.push(s),
  delay:(run,ms)=>{const key=++next;timers.set(key,{run,at:now+ms});return key;},
  cancel:key=>timers.delete(key),
 });
 const advance=ms=>{
  const end=now+ms;
  for(;;){
   const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!first||first[1].at>end)break;
   timers.delete(first[0]);now=first[1].at;first[1].run();
  }
  now=end;
 };
 return {advance,recovery,states,starts:()=>starts,
  state:s=>{state=s;recovery.update();},dispose:()=>{alive=false;recovery.dispose();},stable:s=>{stable=s;}};
}
test("a brief interruption recovers without renegotiating; connected listeners need not send packets",()=>{
 const x=scenario();x.state("disconnected");x.advance(2000);x.state("connected");x.advance(25000);
 assert.equal(x.starts(),0);assert.deepEqual(x.states,["connecting","ready"]);
});
test("the designated peer restarts sustained interruption only once and can recover another time",()=>{
 const x=scenario();x.state("disconnected");x.advance(3000);x.state("failed");x.advance(2000);
 assert.equal(x.starts(),1);x.state("connected");x.state("disconnected");x.advance(3000);assert.equal(x.starts(),2);
});
test("the other peer waits and expires without competing offers; closing cancels retries",()=>{
 const x=scenario(false);x.state("failed");x.advance(19000);assert.equal(x.starts(),0);assert.equal(x.states.at(-1),"failed");
 const y=scenario();y.state("disconnected");y.dispose();y.advance(20000);assert.equal(y.starts(),0);
});
test("unstable signaling is retried only until the recovery window expires",()=>{
 const x=scenario();x.stable(false);x.state("failed");x.advance(50000);x.stable(true);x.advance(3000);
 assert.equal(x.starts(),0);assert.equal(x.states.at(-1),"failed");
});
