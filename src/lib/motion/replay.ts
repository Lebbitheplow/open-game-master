import { prefersReducedMotion } from "@/lib/effects-mode";

// Restarts a one-shot CSS animation on an element that is already mounted:
// clear it, force a reflow, set it again. Used for the shake on a refused
// field and any beat that has to play a second time without a remount.
export function replayAnimation(el: HTMLElement | null, animation: string): void {
  if (!el) return;
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = animation;
}

// How long a smooth scroll is waited for: past this a hand on the wheel has
// stopped it somewhere else, and there is no arrival to come.
const ARRIVE_MS = 3_000;

// Calls back once the pane's scroll is at `top`, or has had time enough.
// Asked frame by frame because Safari only lately says `scrollend`. Returns
// what calls it off.
export function onArrival(pane: Pick<HTMLElement, "scrollTop">, top: number, then: () => void): () => void {
  const until = performance.now() + ARRIVE_MS;
  let frame = 0;
  const look = () => {
    if (Math.abs(pane.scrollTop - top) <= 1 || performance.now() >= until) {
      then();
    } else {
      frame = requestAnimationFrame(look);
    }
  };
  look();
  return () => cancelAnimationFrame(frame);
}

// A line the reader was taken to (a jump into the chronicle from a pin or
// the voice transcript): it glows and settles, so the eye finds it where
// the scroll stopped. A still device lands on it without the glow.
export function flashArrival(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  replayAnimation(el, "app-arrive var(--dur-linger) var(--ease-drift) backwards");
}
