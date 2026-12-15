// Run with Node 24 and werift@0.28.0 available on NODE_PATH.
// For relay-only coverage, set PRAYER_TEST_TURN_URL and PRAYER_TEST_TURN_SECRET
// to a local coturn fixture with TURN REST authentication enabled.
const assert = require("node:assert/strict");
const os = require("node:os");
// A restricted runner may deny interface enumeration while allowing loopback UDP.
try { os.networkInterfaces(); } catch (error) {
  if (error.info?.syscall !== "uv_interface_addresses") throw error;
  os.networkInterfaces = () => ({});
}
const { createHmac } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { RTCPeerConnection, MediaStreamTrack, RtpHeader, RtpPacket } = require("werift");
const { localAudioDescription, audioTransportStats, usableTurnServers } = require(
  "../src/components/community/prayerAudioTransport.ts",
);

const { attachPrayerCapture } = require("../src/components/community/prayerCaptureSender.ts");

const credentialsPath = process.env.PRAYER_TEST_ICE_FILE;
const managedIce = credentialsPath ? JSON.parse(require("node:fs").readFileSync(credentialsPath, "utf8")) : null;
const turnUrl = process.env.PRAYER_TEST_TURN_URL;
const relayOnly = Boolean(managedIce || turnUrl);
const turnSecret = process.env.PRAYER_TEST_TURN_SECRET;
assert.equal(Boolean(turnUrl), Boolean(turnSecret), "Set both TURN fixture variables");
const expiresAt = Math.floor(Date.now() / 1000) + 3600;

function client(name, frequency) {
  const username = `${expiresAt}:${name}`;
  const iceServers = managedIce ? usableTurnServers(managedIce[name]) : turnUrl ? usableTurnServers({
    expiresAt,
    iceServers: [{ urls: turnUrl, username, credential: createHmac("sha1", turnSecret).update(username).digest("base64") }],
  }) : [];
  const peer = new RTCPeerConnection({
    iceUseIpv6: false,
    ...(managedIce ? {} : {
      iceInterfaceAddresses: { udp4: "127.0.0.1" },
      iceAdditionalHostAddresses: ["127.0.0.1"],
    }),
    iceTransportPolicy: relayOnly ? "relay" : "all",
    iceServers,
  });
  const track = new MediaStreamTrack({ kind: "audio" });

  const received = new Set();
  peer.onTrack.subscribe(remote => remote.onReceiveRtp.subscribe(packet => received.add(packet.payload.toString("hex"))));

  // Both senders use PCMU at 8 kHz, but their tones have different frequencies.
  const tone = Buffer.from(Array.from({ length: 160 }, (_, index) => {
    const sample = Math.round(8000 * Math.sin(2 * Math.PI * frequency * index / 8000));
    const magnitude = Math.min(32635, Math.abs(sample)) + 132;
    const exponent = Math.max(0, Math.floor(Math.log2(magnitude)) - 7);
    const mantissa = (magnitude >> (exponent + 3)) & 15;
    return ~(Number(sample < 0) * 128 | exponent << 4 | mantissa) & 255;
  }));
  return { peer, track, tone, received };
}

async function run({ log = true } = {}) {
  const reverse = process.env.PRAYER_TEST_REVERSE_ORDER === "1";
  // Match the 1.1 client setup: a legacy peer pre-attaches its disabled mic.
  // The current client reserves sendrecv and attaches only when unmuted.
  const legacy = process.env.PRAYER_TEST_LEGACY_PEER ?? "";
  assert.ok(["", "offerer", "answerer"].includes(legacy), "Unknown legacy peer selection");
  const alice = client(reverse ? "bob" : "alice", reverse ? 600 : 400);
  const bob = client(reverse ? "alice" : "bob", reverse ? 400 : 600);
  try {
    if (managedIce) assert.ok(usableTurnServers(managedIce.alice).length && usableTurnServers(managedIce.bob).length, "Missing fresh relay credentials");
    const aliceSender = legacy === "offerer"
      ? alice.peer.addTrack(alice.track)
      : alice.peer.addTransceiver("audio", {direction:"sendrecv"}).sender;
    if (legacy === "answerer") bob.peer.addTrack(bob.track);
    const bareOffer = await alice.peer.createOffer();
    assert.doesNotMatch(bareOffer.sdp, /a=candidate:/);
    const offer = await localAudioDescription(alice.peer, bareOffer);
    assert.match(offer.sdp, /m=audio/);
    assert.match(offer.sdp, /a=fingerprint:/);
    assert.ok(/a=candidate:/.test(offer.sdp), "Missing offer ICE candidates");
    await bob.peer.setRemoteDescription(offer);
    const bobAudio = bob.peer.getTransceivers().find(tx => tx.receiver.track.kind === "audio");
    if (legacy !== "answerer") bobAudio.direction = "sendrecv";
    const answer = await localAudioDescription(bob.peer, await bob.peer.createAnswer());
    assert.ok(/a=candidate:/.test(answer.sdp), "Missing answer ICE candidates");
    await alice.peer.setRemoteDescription(answer);

    // Deliberately transmit only SDP to reproduce dropped trickle messages.
    for (let i = 0; i < 150; i++) {
      if (alice.peer.connectionState === "connected" && bob.peer.connectionState === "connected") break;
      await sleep(100);
    }
    assert.equal(alice.peer.connectionState, "connected");
    assert.equal(bob.peer.connectionState, "connected");

    assert.equal(aliceSender.track ?? null, legacy === "offerer" ? alice.track : null);
    assert.equal(bobAudio.sender.track ?? null, legacy === "answerer" ? bob.track : null);
    const aliceTone = alice.tone.toString("hex");
    const bobTone = bob.tone.toString("hex");
    const push = (sender, index) => sender.track.writeRtp(new RtpPacket(new RtpHeader({
      payloadType: 0, sequenceNumber: index, timestamp: index * 160,
    }), sender.tone));

    // Francisco can be heard first while Aline remains a listener.
    await attachPrayerCapture(alice.peer, alice.track);
    assert.equal(aliceSender.track, alice.track);
    for (let index = 0; index < 20; index++) {
      push(alice, index);
      await sleep(20);
    }
    assert.ok(bob.received.has(aliceTone), "The listener receives the first speaker");
    assert.ok(!alice.received.has(bobTone), "A muted listener must not transmit");

    // Aline taps her mic after ICE is established: use the app's real
    // sender helper and verify packets in the original missing direction.
    await attachPrayerCapture(bob.peer, bob.track);
    assert.equal(bobAudio.sender.track, bob.track);
    for (let index = 20; index < 84; index++) {
      for (const sender of [alice, bob]) push(sender, index);
      await sleep(20);
    }
    for (const [receiver, sender] of [[alice, bob], [bob, alice]]) {
      const stats = await audioTransportStats(receiver.peer);
      assert.ok(receiver.received.has(sender.tone.toString("hex")), "Received the other client's synthetic tone");
      assert.ok(stats.inboundPackets > 10 && stats.outboundPackets > 10, JSON.stringify(stats));
      assert.equal(stats.dtlsState, "connected");
      assert.equal(stats.selectedPair?.local, relayOnly ? "relay" : "host");
      assert.equal(stats.selectedPair?.remote, relayOnly ? "relay" : "host");
      if (log) console.log(JSON.stringify(stats));
    }
    // The mixed test reproduces the compatibility boundary. The baseline
    // client retains its capture on mute, unlike the current implementation.
    if (legacy) return;

    // A late speaker can mute and reacquire a fresh microphone while still
    // receiving the other speaker, without renegotiating the same call.
    const sdpBefore = [alice.peer.localDescription?.sdp, bob.peer.localDescription?.sdp];
    await attachPrayerCapture(bob.peer, null);
    bob.track.stop();
    assert.ok(!bobAudio.sender.track, "Mute releases the late speaker's track");
    const whileMutedTone = Buffer.from(alice.tone.map(sample => sample ^ 0x11));
    for (let index = 84; index < 104; index++) {
      push({ ...alice, tone: whileMutedTone }, index);
      await sleep(20);
    }
    assert.ok(bob.received.has(whileMutedTone.toString("hex")), "The muted speaker still receives fresh audio");
    const reopened = { ...bob, track: new MediaStreamTrack({ kind: "audio" }), tone: Buffer.from(bob.tone.map(sample => sample ^ 0x23)) };
    assert.ok(!alice.received.has(reopened.tone.toString("hex")), "New capture must not have transmitted while muted");
    await attachPrayerCapture(bob.peer, reopened.track);
    assert.equal(bobAudio.sender.track, reopened.track);
    for (let index = 104; index < 134; index++) {
      push(reopened, index);
      await sleep(20);
    }
    assert.ok(alice.received.has(reopened.tone.toString("hex")), "Fresh microphone audio reaches the original speaker");
    assert.deepEqual([alice.peer.localDescription?.sdp, bob.peer.localDescription?.sdp], sdpBefore,
      "Reacquiring a negotiated microphone must not renegotiate or rejoin the room");
    await attachPrayerCapture(alice.peer, null);
    alice.track.stop();
    assert.ok(!aliceSender.track, "Mute detaches the sending track");
    assert.equal(bobAudio.sender.track, reopened.track, "Mute preserves the remote participant's sender");
    reopened.track.stop();
    assert.equal(alice.peer.connectionState, "connected", "Mute does not disconnect the call");
  } finally {
    await Promise.all([alice.peer.close(), bob.peer.close()]);
  }
}
async function main() {
  const links = Number(process.env.PRAYER_TEST_CONCURRENT_LINKS || 1);
  assert.ok(Number.isInteger(links) && links >= 1 && links <= 99, "Expected 1–99 concurrent links");
  if (links === 1) { await run(); return; }
  assert.ok(!relayOnly, "Use the local transport for load tests");
  const started = performance.now();
  const results = await Promise.allSettled(Array.from({ length: links }, () => run({ log: false })));
  const failed = results.filter(result => result.status === "rejected");
  console.log(JSON.stringify({ links, passing: links - failed.length, failed: failed.length, durationMs: Math.round(performance.now() - started) }));
  if (failed.length) throw failed[0].reason;
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
