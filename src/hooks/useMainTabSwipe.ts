import { useLayoutEffect, type RefObject } from "react";

export const MAIN_TABS = ["home", "community", "bible", "library"] as const;
export type MainTab = typeof MAIN_TABS[number];
type Direction = -1 | 1;
type Drag = {
  direction: Direction;
  target: MainTab;
  current: HTMLElement;
  next: HTMLElement;
  width: number;
  distance: number;
};
const excluded = [
  "[data-no-main-swipe]", "[role=dialog]", "[role=alertdialog]", "[role=slider]",
  "header", "form", "input", "textarea", "select", "label", "audio", "video",
  "[contenteditable]:not([contenteditable=false])",
].join(",");

function canStart(target: Element, area: HTMLElement): boolean {
  if (target.closest(excluded) || window.getSelection()?.type === "Range") return false;
  if (document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return false;
  for (let node: Element | null = target; node && node !== area; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return false;
  }
  return true;
}

export function useMainTabSwipe(
  root: RefObject<HTMLDivElement | null>,
  tab: MainTab | null,
  onNavigate: (tab: MainTab) => void,
  accountId: string | undefined,
) {
  useLayoutEffect(() => {
    const shell = root.current;
    if (!shell || !tab) return;
    const current = shell.querySelector<HTMLElement>(`[data-main-tab="${tab}"]`);
    if (!current) return;

    let touchStart: { id: number; x: number; y: number; time: number } | null = null;
    let drag: Drag | null = null;
    let animations: Animation[] = [];
    let frame = 0;
    let settling = false;

    const translation = (x: number) => `translate3d(${x}px,0,0)`;
    const positions = (state: Drag, distance: number) => [
      translation(-state.direction * distance),
      translation(state.direction * (state.width - distance)),
    ];
    const paint = () => {
      frame = 0;
      if (!drag) return;
      const [from, to] = positions(drag, drag.distance);
      drag.current.style.transform = from;
      drag.next.style.transform = to;
    };
    const clear = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      for (const animation of animations) animation.cancel();
      animations = [];
      if (drag) {
        drag.current.style.removeProperty("transform");
        drag.next.style.removeProperty("transform");
        delete drag.next.dataset.swipePreview;
      }
      touchStart = null;
      drag = null;
      settling = false;
    };
    const finish = (commit: boolean) => {
      touchStart = null;
      if (!drag || settling) return;
      const state = drag;
      settling = true;
      if (frame) cancelAnimationFrame(frame);
      paint();
      const destination = positions(state, commit ? state.width : 0);
      const arrived = () => {
        if (drag !== state) return;
        if (commit) {
          // Keep both panels aligned until the shared tab selection updates.
          state.current.style.transform = destination[0];
          state.next.style.transform = destination[1];
          onNavigate(state.target);
        } else clear();
      };
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !current.animate) {
        arrived();
        return;
      }
      animations = [state.current, state.next].map((node, i) => node.animate(
        [{ transform: node.style.transform }, { transform: destination[i] }],
        { duration: 250, easing: "cubic-bezier(.2,.7,.25,1)", fill: "forwards" },
      ));
      void Promise.all(animations.map(animation => animation.finished)).then(arrived).catch(() => {});
    };

    const start = (event: TouchEvent) => {
      if (settling) return;
      if (event.touches.length !== 1) { finish(false); return; }
      touchStart = null;
      if (!(event.target instanceof Element) || !current.contains(event.target) || !canStart(event.target, current)) return;
      const touch = event.touches[0];
      const viewport = window.visualViewport;
      if (viewport && viewport.scale > 1.02) return;
      // Reserve iOS back/forward edges and the home indicator.
      if (touch.clientX < 28 || touch.clientX > (viewport?.width ?? innerWidth) - 28 ||
          touch.clientY < 28 || touch.clientY > (viewport?.height ?? innerHeight) - 30) return;
      touchStart = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: performance.now() };
    };
    const move = (event: TouchEvent) => {
      if (!touchStart || settling) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touchStart.id !== touch.identifier) { finish(false); return; }
      const x = touch.clientX - touchStart.x;
      const y = Math.abs(touch.clientY - touchStart.y);
      if (!drag) {
        if (Math.max(Math.abs(x), y) < 12) return;
        if (!event.cancelable || Math.abs(x) < 1.55 * y || performance.now() - touchStart.time > 220) {
          touchStart = null;
          return;
        }
        const direction: Direction = x < 0 ? 1 : -1;
        const target = MAIN_TABS[MAIN_TABS.indexOf(tab) + direction];
        const next = target && shell.querySelector<HTMLElement>(`[data-main-tab="${target}"]`);
        if (!target || !next) { touchStart = null; return; }
        drag = { direction, target, current, next, width: current.clientWidth, distance: 0 };
        next.style.transform = positions(drag, 0)[1];
        next.dataset.swipePreview = "";
      }
      if (!event.cancelable || y > 70) { finish(false); return; }
      // Prevent the compatibility click only after recognizing a horizontal gesture.
      // Do not stop propagation: Bible long-press still receives touchmove to cancel its timer.
      event.preventDefault();
      drag.distance = Math.max(0, Math.min(drag.width, -x * drag.direction));
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const end = (event: TouchEvent) => {
      if (!touchStart || settling) return;
      const startPoint = touchStart;
      const touch = Array.from(event.changedTouches).find(t => t.identifier === startPoint.id);
      if (!drag || !touch || event.touches.length) { finish(false); return; }
      if (event.cancelable) event.preventDefault();
      const dx = (startPoint.x - touch.clientX) * drag.direction;
      const dy = Math.abs(touch.clientY - startPoint.y);
      const velocity = dx / Math.max(1, performance.now() - startPoint.time);
      finish(dy <= 70 && dx > dy * 1.35 && (dx >= drag.width * 0.34 || (dx >= 62 && velocity >= 0.36)));
    };
    const cancel = () => finish(false);

    shell.addEventListener("touchstart", start, { passive: true });
    shell.addEventListener("touchmove", move, { passive: false });
    shell.addEventListener("touchend", end, { passive: false });
    shell.addEventListener("touchcancel", cancel);
    window.addEventListener("resize", cancel);
    return () => {
      shell.removeEventListener("touchstart", start);
      shell.removeEventListener("touchmove", move);
      shell.removeEventListener("touchend", end);
      shell.removeEventListener("touchcancel", cancel);
      window.removeEventListener("resize", cancel);
      clear();
    };
  }, [root, tab, onNavigate, accountId]);
}
