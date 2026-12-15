/** Keep one refresh in flight and merge duplicate hints into one follow-up. */
export function coalesceRefresh(run: () => Promise<void>, onError: () => void, delay = 32) {
  let stopped = false;
  let running = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = async () => {
    if (stopped || running) return;
    running = true;
    pending = false;
    try {
      await run();
    } catch {
      if (!stopped) onError();
    } finally {
      running = false;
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
    stop() {
      stopped = true;
      pending = false;
      clearTimeout(timer);
    },
  };
}
