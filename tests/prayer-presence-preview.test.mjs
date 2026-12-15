import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewParticipants, isPreviewSpeaker } from '../src/components/community/prayerPresencePreview.ts';

const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const c = '00000000-0000-4000-8000-000000000003';
test('counts unique connected participants, not observers or empty presence', () => {
  const data = previewParticipants({ [a]: [{ name: ' A ' }, { name:'A' }],
    [b]: [{ name: 'B', muted: false, speakingAt: 9000 }], [c]: [],
    ['observer:'+c]: [{ name: 'Observer' }], ['0'.repeat(36)]: [{name:'Bogus'}] }, 10000);
  assert.deepEqual(data.map(p => p.name), ['A', 'B']);
  assert.equal(isPreviewSpeaker(data[0], 10000), false);
  assert.equal(isPreviewSpeaker(data[1], 10000), true);
  assert.equal(isPreviewSpeaker(data[1], 14000), false);
});
test('cannot infer speaking from unmuted, stale, future or explicitly muted presence', () => {
  for (const value of [
    { muted:false }, { muted:false, speakingAt: 5000 }, { muted:false, speakingAt: 10001 },
    { muted:true, speakingAt: 9000 }, { speakingAt: 9000 },
  ]) assert.equal(previewParticipants({ [a]:[value] }, 10000)[0].speakingAt, undefined);
  assert.deepEqual(previewParticipants({}, 10000), []);
});
