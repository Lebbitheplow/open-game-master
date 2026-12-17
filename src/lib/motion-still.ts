// Motion: Still (Settings > Appearance) is the device's reduced-motion
// setting, asked for from inside the app by a reader who cannot reach the
// device's own: a shared TV, a Steam Deck in game mode, a browser on someone
// else's machine. Every sheet already says what reduced motion looks like in
// its `@media (prefers-reduced-motion: reduce)` blocks (75 of them, written
// one by one: a die frozen on a readable face, a fade kept where a slide is
// dropped), so Still does not write a second, blunter version of them. It
// opens those same blocks: while Still is on, each one's media condition is
// rewritten to hold on this device, and each `no-preference` block is shut,
// as if the device had asked. Turning Still off puts every condition back.
//
// The apps load the server's sheet and their own into one document, so this
// reaches the game screens and the app's home, servers and Settings alike.

const REDUCE = /\(\s*prefers-reduced-motion(?:\s*:\s*reduce)?\s*\)/gi;
const NO_PREFERENCE = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/gi;
// Always true and always false, in the media syntax every engine reads.
const HOLDS = "(min-width: 0px)";
const NEVER = "(max-width: 0px) and (min-width: 1px)";

// The condition a media rule reads under Still, or null when the rule does
// not ask about motion at all.
export function stillMediaText(text: string): string | null {
  if (!/prefers-reduced-motion/i.test(text)) return null;
  return text.replace(REDUCE, HOLDS).replace(NO_PREFERENCE, NEVER);
}

interface RuleWithMedia { media: MediaList; cssRules?: CSSRuleList }
type Grouping = { cssRules: CSSRuleList };

// Kept on the window, not in this module: the apps' shell bundles this file
// to lay Still from their first frame, and their game bundle carries its own
// copy, so two copies run in one document. Sharing one record lets either
// turn Still off and put back the conditions the other rewrote.
interface StillState { original: WeakMap<object, string>; still: boolean; watcher: MutationObserver | null }
const KEY = Symbol.for("odm.motion-still");
function state(): StillState {
  const holder = globalThis as unknown as Record<symbol, StillState | undefined>;
  return (holder[KEY] ??= { original: new WeakMap(), still: false, watcher: null });
}

function eachRule(rules: CSSRuleList, visit: (rule: CSSRule) => void) {
  for (const rule of Array.from(rules)) {
    visit(rule);
    // Media inside @supports, @layer, @container or a nested style rule.
    const inner = (rule as Partial<Grouping>).cssRules;
    if (inner) eachRule(inner, visit);
  }
}

function rulesOf(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules;
  } catch {
    // Another origin's sheet keeps its rules to itself; the app has none.
    return null;
  }
}

function setSheet(sheet: CSSStyleSheet, on: boolean) {
  const rules = rulesOf(sheet);
  if (!rules) return;
  eachRule(rules, (rule) => {
    const media = (rule as Partial<RuleWithMedia>).media;
    if (!media || rule.type !== CSSRule.MEDIA_RULE) return;
    const { original } = state();
    if (on) {
      const kept = original.get(rule) ?? media.mediaText;
      const turned = stillMediaText(kept);
      if (turned === null) return;
      original.set(rule, kept);
      if (media.mediaText !== turned) media.mediaText = turned;
    } else {
      const kept = original.get(rule);
      if (kept !== undefined && media.mediaText !== kept) media.mediaText = kept;
    }
  });
}

function allSheets(): CSSStyleSheet[] {
  return [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets ?? [])];
}

// A route's sheet arrives when the route does (Next loads CSS per page, and
// the apps load the game sheet a moment after their home): a sheet added
// while Still is on is opened as it lands.
function watch(shared: StillState) {
  const watcher = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node instanceof HTMLStyleElement && node.sheet) setSheet(node.sheet, true);
        if (node instanceof HTMLLinkElement && node.rel === "stylesheet") {
          if (node.sheet) setSheet(node.sheet, true);
          node.addEventListener("load", () => { if (shared.still && node.sheet) setSheet(node.sheet, true); }, { once: true });
        }
      }
    }
  });
  // Sheets land in <head> (React hoists them there) or beside <body>'s own
  // children; nothing deeper, so a busy table's updates are not watched.
  watcher.observe(document.head, { childList: true });
  watcher.observe(document.body, { childList: true });
  shared.watcher = watcher;
}

export function setStillSheets(on: boolean) {
  if (typeof document === "undefined") return;
  const shared = state();
  if (on === shared.still) return;
  shared.still = on;
  for (const sheet of allSheets()) setSheet(sheet, on);
  if (on) watch(shared);
  else {
    shared.watcher?.disconnect();
    shared.watcher = null;
  }
}
