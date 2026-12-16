import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { coalesceRefresh } from "../src/components/community/coalesceRefresh.ts";

test("refresh hints while loading merge into one trailing request", async () => {
  let count = 0, active = 0, peak = 0, release, finish;
  const first = new Promise(resolve => { release = resolve; });
  const second = new Promise(resolve => { finish = resolve; });
  const refresh = coalesceRefresh(async () => {
    active++;
    peak = Math.max(peak, active);
    if (++count === 1) await first;
    else finish();
    active--;
  }, assert.fail, 0);
  const initial = refresh.start();
  for (let i = 0; i < 30; i++) refresh.refresh();
  assert.equal(count, 1);
  release();
  await initial;
  await second;
  await wait(10);
  assert.equal(count, 2);
  assert.equal(peak, 1);
  refresh.stop();
});

test("closing a chat discards queued work and late errors", async () => {
  let count = 0, errors = 0, reject;
  const first = new Promise((_, rejectFirst) => { reject = rejectFirst; });
  const refresh = coalesceRefresh(async () => { count++; await first; }, () => { errors++; }, 0);
  const initial = refresh.start();
  refresh.refresh();
  refresh.stop();
  reject(new Error("closed"));
  await initial;
  refresh.refresh();
  await wait(10);
  assert.equal(count, 1);
  assert.equal(errors, 0);
});

test("a rejected refresh does not suppress the next catch-up", async () => {
  let count = 0, errors = 0, finish;
  const second = new Promise(resolve => { finish = resolve; });
  const refresh = coalesceRefresh(async () => {
    if (++count === 1) throw new Error("interrupted");
    finish();
  }, () => { errors++; }, 0);
  await refresh.start();
  assert.equal(errors, 1);
  refresh.refresh();
  await second;
  assert.equal(count, 2);
  refresh.stop();
});

test("two manual gestures while idle share one completed history read", async () => {
  let count = 0, release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  const refresh = coalesceRefresh(async () => { count++; started(); await pending; }, assert.fail, 0);
  const one = refresh.refreshAndWait();
  const two = refresh.refreshAndWait();
  await entered;
  assert.equal(count, 1);
  release();
  await Promise.all([one,two]);
  assert.equal(count, 1);
  refresh.stop();
});
