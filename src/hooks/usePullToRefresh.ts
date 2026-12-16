import { useEffect, useRef, useState, type TouchEvent } from "react";

const TRIGGER_DISTANCE = 72;

function atTop(target: EventTarget | null): boolean {
  let element = target instanceof HTMLElement ? target : null;
  while (element) {
    const overflow = getComputedStyle(element).overflowY;
    if (/^(auto|scroll|overlay)$/.test(overflow) && element.scrollTop > 1) return false;
    element = element.parentElement;
  }
  return window.scrollY <= 1;
}

export function usePullToRefresh(refresh: () => Promise<unknown>, enabled = true) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const origin = useRef<{ x: number; y: number; distance: number } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!enabled) { origin.current = null; setPull(0); }
  }, [enabled]);
  const release = () => {
    origin.current = null;
    setPull(0);
  };

  return {
    pull,
    refreshing,
    bind: {
      onTouchStart(event: TouchEvent<HTMLElement>) {
        if (!enabled || running.current || event.touches.length !== 1 || !atTop(event.target)) return release();
        const touch = event.touches[0];
        origin.current = { x: touch.clientX, y: touch.clientY, distance: 0 };
      },
      onTouchMove(event: TouchEvent<HTMLElement>) {
        const start = origin.current;
        if (!start) return;
        if (event.touches.length !== 1 || !atTop(event.target)) return release();
        const touch = event.touches[0];
        const dy = touch.clientY - start.y;
        const dx = Math.abs(touch.clientX - start.x);
        if (dy < -8 || (dx > 12 && dx > dy)) return release();
        start.distance = Math.max(0, dy);
        setPull(Math.min(1, start.distance / TRIGGER_DISTANCE));
      },
      onTouchEnd() {
        const shouldRefresh = enabled && !running.current && (origin.current?.distance ?? 0) >= TRIGGER_DISTANCE;
        release();
        if (!shouldRefresh) return;
        running.current = true;
        setRefreshing(true);
        void (async () => {
          try {
            await Promise.allSettled([
              Promise.resolve().then(refresh),
              new Promise<void>(resolve => setTimeout(resolve, 180)),
            ]);
          } finally {
            running.current = false;
            if (mounted.current) setRefreshing(false);
          }
        })();
      },
      onTouchCancel: release,
    },
  };
}
