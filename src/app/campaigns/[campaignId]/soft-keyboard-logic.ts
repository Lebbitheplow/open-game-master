// A phone's keyboard takes 250 to 330 px of the page, while an address bar
// coming back takes about 56: a fall of at least this much is the keyboard.
// Pure, so its rules are tested directly (scripts/test-soft-keyboard.mjs).
export const KEYBOARD_ROOM = 150;

export type PageSize = { width: number; height: number };

// An Android split screen or a window dragged shorter loses height with no
// keyboard, so the tallest height ever seen would leave the bars hidden. What
// counts is the page when nothing was being written: at rest the window as it
// is now is the page, and a turned phone starts over at its new width. While
// something is being written, the taller height at this width is the page the
// keyboard took its room from.
export function pageAtRest(rest: PageSize, now: PageSize, writing: boolean): PageSize {
  if (!writing || rest.width !== now.width) {
    return now;
  }
  return { width: now.width, height: Math.max(rest.height, now.height) };
}

export function keyboardTookRoom(rest: PageSize, height: number): boolean {
  return rest.height - height >= KEYBOARD_ROOM;
}
