import assert from "node:assert/strict";
import test from "node:test";
import {createPrayerReconnectGate} from "../src/components/community/prayerReconnectGate.ts";
test("foreground, network and timeout share one retry after a recoverable failure",()=>{
  const g=createPrayerReconnectGate();
  assert.equal(g.automatic(true),false);
  g.fail(true);
  assert.equal(g.automatic(false),false);
  assert.equal(g.automatic(true),true);
  assert.equal(g.automatic(true),false);
  g.beginning();
  assert.equal(g.automatic(true),false);
  g.fail(false);
  assert.equal(g.automatic(true),false,"permission denial is not auto retried");
});
test("automatic recovery is bounded; user retry and a joined room reset the budget",()=>{
  const g=createPrayerReconnectGate(2);
  for(let i=0;i<2;i++){g.fail(true);assert.equal(g.automatic(true),true);}
  g.fail(true);assert.equal(g.automatic(true),false);
  g.manual();assert.equal(g.automatic(true),false);
  g.fail(true);assert.equal(g.automatic(true),true);
  g.joined();assert.equal(g.delay(),2000);
});
