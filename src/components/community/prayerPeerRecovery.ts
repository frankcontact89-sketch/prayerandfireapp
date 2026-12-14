type PeerState = RTCPeerConnectionState;
type Timer = number | ReturnType<typeof setTimeout>;

// One designated peer restarts ICE on a sustained interruption. The other waits
// for the renegotiation. Closing/replacing a peer makes pending work inert.
export function createPrayerPeerRecovery(options: {
  initiator: boolean;
  alive: () => boolean;
  state: () => PeerState;
  stable: () => boolean;
  restart: () => Promise<boolean>;
  update: (status: "connecting" | "ready" | "failed") => void;
  delay?: (run: () => void, milliseconds: number) => Timer;
  cancel?: (timer: Timer) => void;
}) {
  let restartTimer: Timer | undefined;
  let failureTimer: Timer | undefined;
  let epoch = 0;
  const delay = options.delay ?? setTimeout;
  const cancel = options.cancel ?? clearTimeout;
  const clear = () => {
    epoch++;
    if (restartTimer !== undefined) cancel(restartTimer);
    if (failureTimer !== undefined) cancel(failureTimer);
    restartTimer = undefined;
    failureTimer = undefined;
  };
  const interrupted = () => options.state() === "failed" || options.state() === "disconnected";
  const update = () => {
    if (!options.alive()) { clear(); return; }
    const state = options.state();
    if (state === "connected") { clear(); options.update("ready"); return; }
    if (state === "closed") { clear(); return; }
    if (!interrupted()) return;
    options.update("connecting");
    if (failureTimer !== undefined) return;
    const current = ++epoch;
    const valid = () => current === epoch && options.alive();
    failureTimer = delay(() => {
      if (valid() && options.state() !== "connected") { clear(); options.update("failed"); }
    }, 19000);
    if (!options.initiator) return;
    const attempt = () => {
      if (!valid() || !interrupted()) return;
      if (!options.stable()) {
        restartTimer = delay(attempt, 800);
        return;
      }
      void options.restart().then(started => {
        if (!started && valid() && interrupted()) options.update("failed");
      }).catch(() => {
        if (valid() && interrupted()) options.update("failed");
      });
    };
    restartTimer = delay(attempt, state === "failed" ? 0 : 3000);
  };
  return { update, dispose: clear };
}
