// The sentence a lit intent badge spells out ("Goblin will likely attack
// Kara with its Scimitar"). It was drawn on the map's own layer, which moves
// and grows with the camera, while the turn's heading, pips and plate are
// fixed to the board's frame: at phone width, on the viewer's own turn, the
// pips lay over the sentence's end and the frame's edge cut the rest. On a
// narrow board the frame now carries it: it wraps to the frame's width and
// stands below the chrome it would touch. A wide board keeps it on the map.
import { check, eventually, newContext, openPanelTab, seeAllTours, signIn, untilStill } from "../lib.mjs";

// What a longer plan than any stat block's says, for the wrapped sentence.
const LONG_PLAN = "Rain of Poisoned Arrows from the Ridge";

// The lit sentence in one board's frame, and what is wrong with where it
// stands: outside the frame, cut short, or sharing space with the frame's
// own chrome. `touches` names each piece it shares space with.
const read = (frame) => frame.evaluate((view) => {
  const shown = (node) => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== "hidden";
  };
  const toast = [...view.querySelectorAll(".intent-toast")].find(shown);
  if (!toast) return { text: "", framed: false, lines: 0, problems: ["no sentence is shown"], touches: [] };
  const edge = view.getBoundingClientRect();
  const box = toast.getBoundingClientRect();
  // The sentence itself: the faces beside it are spans too.
  const words = toast.querySelector(".intent-words") ?? toast.querySelector("span.font-serif");
  const problems = [];
  if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5 || box.top < edge.top - 0.5 || box.bottom > edge.bottom + 0.5) {
    problems.push(`the sentence leaves the frame (${Math.round(box.left - edge.left)} to ${Math.round(box.right - edge.left)} of ${Math.round(edge.width)}, ${Math.round(box.top - edge.top)} to ${Math.round(box.bottom - edge.top)} of ${Math.round(edge.height)})`);
  }
  if (words.scrollWidth > words.clientWidth + 1) problems.push(`the sentence is cut short ("${words.textContent}")`);
  const pieces = [
    ["the turn's heading", ".board-turn-hud > .board-eyebrow"],
    ["the turn's pips", ".board-turn-hud > .turn-hud-pips"],
    ["the turn's plate", ".board-turn-hud > :not(.board-eyebrow, .turn-hud-pips)"],
    ["the order", '[data-tour="battle-initiative"]'],
    ["the corner's buttons", ".board-corner > *"],
  ];
  const touches = [];
  for (const [name, selector] of pieces) {
    for (const piece of [...view.querySelectorAll(selector)].filter(shown)) {
      const other = piece.getBoundingClientRect();
      const over = Math.min(box.right, other.right) - Math.max(box.left, other.left);
      const down = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
      if (over > 0.5 && down > 0.5) touches.push(`${name} (${Math.round(over)} by ${Math.round(down)} px)`);
    }
  }
  const line = parseFloat(getComputedStyle(words).lineHeight);
  return {
    text: words.textContent ?? "",
    framed: toast.classList.contains("intent-toast-framed"),
    lines: Number.isFinite(line) ? Math.round(words.getBoundingClientRect().height / line) : 1,
    problems,
    touches,
  };
});

const boardOf = (page, root = "") => page.locator(`${root}.board-panel`).locator("visible=true").first().locator(".board-view").first();

// Focus holds the sentence, as a hover or a press does.
async function light(page, frame, label) {
  const badge = frame.locator(".intent-badge").locator("visible=true").first();
  await eventually(() => badge.count(), { timeoutMs: 30_000, label: `the goblin's intent badge (${label})` });
  await badge.focus();
  await eventually(async () => (await read(frame)).text, { label: `the sentence (${label})` });
  await untilStill(page);
  return badge;
}

export default {
  name: "intent-sentence",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, base, ids, viewport } = t;
    const table = ids.intentTables[viewport];
    const found = [];
    // `over` names what a sentence too long for any free band may cover.
    const look = async (frame, label, { text, over = /^$/ } = {}) => {
      const seen = await read(frame);
      for (const problem of seen.problems) found.push(`${label}: ${problem}`);
      for (const piece of seen.touches) if (!over.test(piece)) found.push(`${label}: the sentence shares space with ${piece}`);
      if (text && !text.test(seen.text)) found.push(`${label}: the sentence reads "${seen.text}"`);
      return seen;
    };

    const panel = boardOf(page, root);
    // The fight's title card plays over the board as the table opens.
    const openBoard = async (label) => {
      await t.open(`/campaigns/${table.id}`);
      await openPanelTab(t, "battle");
      await eventually(() => panel.isVisible(), { timeoutMs: 30_000, label });
      await eventually(() => page.locator(".announce").count().then((n) => n === 0), { timeoutMs: 30_000, label: "the title card leaving" });
    };
    await openBoard("the board");

    if (viewport === "desktop") {
      // Where the board is wide the sentence is where it was: on the map,
      // between the order and the turn's heading, on one line.
      await light(page, panel, "the docked board");
      const docked = await look(panel, "the docked board", { text: /^Goblin will likely attack Kara with its Scimitar$/ });
      if (docked.framed) found.push("the docked board: the sentence left the map for the frame");
      await t.shot("docked", { animations: "disabled" });
      check(!found.length, found.join("\n"));
      return;
    }

    // Vex's own turn: the plate hangs down the frame's right (and the pips on
    // the enlarged board; on the tab the Hand under the board shows them),
    // End turn and the camera's buttons stand under them. The sentence
    // shares space with none of them. On the small panel board at 320 it
    // takes two lines and no band is that tall, so the turn's heading, which
    // the order above the board repeats, gives way to it.
    const heading = /^the turn's heading/;
    await eventually(() => panel.locator(".board-endturn").isVisible(), { timeoutMs: 30_000, label: "End turn on Vex's own turn" });
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await light(page, panel, `the panel at ${width}`);
      await look(panel, `the panel at ${width}, Vex's turn`, { text: /^Goblin will likely attack Kara with its Scimitar$/, over: heading });
      await t.shot(`panel-${width}`, { animations: "disabled" });
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await t.tap(page.locator(`${root}[aria-label="Enlarge battle map"]`).locator("visible=true").first());
    const enlarged = page.locator('[role="dialog"] .board-view').first();
    await eventually(() => enlarged.isVisible(), { label: "the enlarged board" });
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await light(page, enlarged, `the enlarged board at ${width}`);
      await look(enlarged, `the enlarged board at ${width}, Vex's turn`, { over: heading });
      await t.shot(`enlarged-${width}`, { animations: "disabled" });
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await t.tap(page.locator(".cine-tabletop-close").first());
    check(!found.length, found.join("\n"));

    // The GM declares a plan with a long name, and reads the board off the
    // turn, where the frame's right holds the turn's heading alone.
    const seat = await newContext(page.context().browser(), "phone", { app: false });
    try {
      await signIn(seat, base, ids.player, ids.password);
      await seeAllTours(seat.request, base);
      const said = await seat.request.post(`${base}/api/campaigns/${table.id}/dm/invoke`, {
        data: { name: "declare_intent", args: { actor: table.goblin, verb: LONG_PLAN, kind: "ranged", target: table.kara } },
      });
      check(said.ok(), `the GM declared the goblin's plan (${said.status()})`);
      const gm = await seat.newPage();
      await gm.setViewportSize({ width: 375, height: 812 });
      await gm.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await gm.locator("nav.cine-bottombar").getByRole("button", { name: "Battle", exact: true }).click();
      const gmPanel = boardOf(gm);
      await eventually(() => gmPanel.isVisible(), { timeoutMs: 30_000, label: "the GM's board" });
      await eventually(() => gm.locator(".announce").count().then((n) => n === 0), { timeoutMs: 30_000, label: "the title card leaving the GM's screen" });
      for (const width of [375, 320]) {
        await gm.setViewportSize({ width, height: 812 });
        await light(gm, gmPanel, `the GM's panel at ${width}`);
        const seen = await read(gmPanel);
        for (const problem of [...seen.problems, ...seen.touches.map((piece) => `the sentence shares space with ${piece}`)]) found.push(`the GM's panel at ${width}, off the turn: ${problem}`);
        if (seen.text !== `Goblin plans to attack Kara with its ${LONG_PLAN}`) found.push(`the GM's panel at ${width}: the sentence reads "${seen.text}"`);
        if (seen.lines < 2) found.push(`the GM's panel at ${width}: the long sentence did not wrap (${seen.lines} line)`);
      }
      await gm.screenshot({ path: t.shotPath("gm-off-turn-320"), animations: "disabled" }).catch(() => {});
    } finally {
      await seat.close();
    }

    // The same long plan on Vex's own turn, in English and in German, whose
    // frame is the longest ("plant, ... anzugreifen"). It wraps to two lines
    // above the pips, over the heading alone.
    const declared = panel.locator(".intent-badge").locator("visible=true").first();
    await eventually(async () => /plans to attack/.test((await declared.getAttribute("aria-label")) ?? ""), { timeoutMs: 30_000, label: "the declared plan on the lead's board" });
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await light(page, panel, `the long plan at ${width}`);
      const seen = await look(panel, `the long plan at ${width}, Vex's turn`, { over: heading });
      if (seen.lines < 2) found.push(`the long plan at ${width}: the sentence did not wrap (${seen.lines} line)`);
    }
    await t.shot("long-plan-320", { animations: "disabled" });

    await page.evaluate(() => {
      window.localStorage.setItem("odm.locale", "de");
      document.cookie = "odm_locale=de; path=/; max-age=3600; SameSite=Lax";
    });
    await openBoard("the board in German");
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await light(page, panel, `the long plan in German at ${width}`);
      await look(panel, `the long plan in German at ${width}`, { text: new RegExp(`^Goblin plant, Kara mit ${LONG_PLAN} anzugreifen$`), over: heading });
    }
    await t.shot("long-plan-german-320", { animations: "disabled" });

    // By day the sentence keeps its own dark plate, as the pips do.
    await page.evaluate(() => {
      window.localStorage.setItem("odm.theme", "light");
      document.documentElement.dataset.theme = "light";
      document.documentElement.style.colorScheme = "light";
    });
    await openBoard("the board by day");
    await page.setViewportSize({ width: 375, height: 812 });
    await light(page, panel, "the long plan by day");
    await look(panel, "the long plan by day, in German", { over: heading });
    await t.shot("long-plan-german-day-375", { animations: "disabled" });

    check(!found.length, found.join("\n"));
  },
};
