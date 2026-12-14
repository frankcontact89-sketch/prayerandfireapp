import assert from "node:assert/strict";
import test from "node:test";
import { attachPrayerCapture, prayerCaptureFailure } from "../src/components/community/prayerCaptureSender.ts";
const track = {kind:"audio",enabled:false};
function fixture(direction, signalingState = "stable") {
  const sender={track:null, async replaceTrack(t){this.track=t}};
  const tx={receiver:{track:{kind:"audio"}},sender,direction:"sendrecv",currentDirection:direction};
  return {sender, peer:{connectionState:"connected",signalingState,getTransceivers:()=>[tx]}};
}
test("already-connected listener attaches to an existing negotiated sender", async ()=>{
  const {peer,sender}=fixture("sendrecv");
  await attachPrayerCapture(peer,track);
  assert.equal(sender.track,track);
  assert.equal(track.enabled,false);
});
test("receive-only cannot falsely report successful transmission", async ()=>{
  const {peer,sender}=fixture("recvonly");
  await assert.rejects(attachPrayerCapture(peer,track),/LIVE_AUDIO_SENDER_NOT_NEGOTIATED/);
  assert.equal(sender.track,null);
});

test("a connected answerer can prepare a sender during a fresh remote offer", async () => {
  const {peer, sender}=fixture("recvonly", "have-remote-offer");
  await assert.rejects(attachPrayerCapture(peer, track), /LIVE_AUDIO_SENDER_NOT_NEGOTIATED/);
  await attachPrayerCapture(peer, track, true);
  assert.equal(sender.track, track);
  assert.equal(track.enabled, false);
});
test("permission denial and a non-sending audio route surface distinct failures", () => {
  assert.equal(prayerCaptureFailure(new DOMException("Denied", "NotAllowedError")), "permission");
  assert.equal(prayerCaptureFailure(new Error("LIVE_AUDIO_SENDER_NOT_NEGOTIATED")), "transport");
  assert.equal(prayerCaptureFailure(new Error("Not implemented")), null);
});
