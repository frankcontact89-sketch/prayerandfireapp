// Attaching a track alone cannot make a receive-only m-line send.
export async function attachPrayerCapture(peer: RTCPeerConnection, track: MediaStreamTrack | null, preparingAnswer = false) {
  // During an incoming offer, currentDirection still describes the old SDP.
  // Prepare the desired sender before createAnswer; after negotiation require
  // actual sending capability before the UI can report an active mic.
  const connected = peer.connectionState === "connected" && !preparingAnswer;
  const tx = peer.getTransceivers().find(tx =>
    tx.receiver.track.kind === "audio" &&
    (connected && track
      ? tx.currentDirection === "sendrecv" || tx.currentDirection === "sendonly"
      : tx.direction === "sendrecv" || tx.direction === "sendonly")
  );
  if (!tx) {
    if (connected && track) throw new Error("LIVE_AUDIO_SENDER_NOT_NEGOTIATED");
    return;
  }
  if (tx.sender.track !== track) await tx.sender.replaceTrack(track);
}

export function prayerCaptureFailure(error: unknown) {
  const name = error != null && typeof error === "object" && "name" in error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "permission";
  if (error instanceof Error && error.message === "LIVE_AUDIO_SENDER_NOT_NEGOTIATED") return "transport";
  return null;
}
