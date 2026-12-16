/** Keep one refresh in flight and merge duplicate hints into one follow-up. */
export function coalesceRefresh(run: () => Promise<void>, onError: () => void, delay = 32) {
  let stopped = false;
  let running = false;
  let waiters: Array<() => void> = [];
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = async () => {
    if (stopped || running) return;
    running = true;
    pending = false;
    const batch = waiters;
    waiters = [];
    try {
      await run();
    } catch {
      if (!stopped) onError();
    } finally {
      running = false;
      batch.forEach(resolve => resolve());
      if (pending) refresh();
    }
  };
  function refresh() {
    if (stopped) return;
    pending = true;
    if (running || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void start();
    }, delay);
  }
  return {
    start,
    refresh,
    refreshAndWait() {
      if (stopped) return Promise.resolve();
      return new Promise<void>(resolve => { waiters.push(resolve); refresh(); });
    },
    stop() {
      stopped = true;
      pending = false;
      clearTimeout(timer);
      const queued = waiters;
      waiters = [];
      queued.forEach(resolve => resolve());
    },
  };
}

/** Pull joins an in-flight read; writes/realtime may request one trailing snapshot. */
export function serializeRefreshByScope(run: (scope: string) => Promise<void>) {
  const scopes = new Map<string, { running: Promise<void>; trailing?: Promise<void> }>();
  const invoke = (scope: string, join = false): Promise<void> => {
    const active = scopes.get(scope);
    if (active) {
      if (join) return active.trailing ?? active.running;
      active.trailing ??= active.running.then(
        () => invoke(scope),
        () => invoke(scope),
      );
      return active.trailing;
    }
    const running = Promise.resolve().then(() => run(scope)).finally(() => {
      if (scopes.get(scope)?.running === running) scopes.delete(scope);
    });
    scopes.set(scope, { running });
    return running;
  };
  return invoke;
}
