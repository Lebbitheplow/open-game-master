// Hidden things on the map (src/lib/dm/board-secrets.ts) at a table a person
// runs, mid-fight. The board's place tool carries a "Hidden from players"
// switch, a real switch, checked with axe by night and by day. A piece put
// down hidden and a marker only the GM reads are on the GM's own board, and
// on neither a player's board nor the TV's, which the GM's seat opens: the
// TV asks for the table's view (battle-map ?table=1), so a GM's TV no longer
// shows what the GM keeps.
import { axeViolations, check, eventually, newContext, signIn, untilStill } from "../lib.mjs";

const PIECE = "Hidden sentry";
const MARKER = "Watch post";

export default {
  name: "hidden-things",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, ids, viewport } = t;
    const table = ids.gmTools[viewport];
    const route = (path) => `${base}/api/campaigns/${table.id}${path}`;
    const boardAs = async (request, query = "") => (await (await request.get(route(`/battle-map${query}`))).json()).view;
    const labelsBefore = (await boardAs(api)).labels ?? [];
    let pieceId = null;
    try {
      await t.open(`/campaigns/${table.id}`);
      const place = page.locator(`${root}.board-tools button`, { hasText: "Put something down" }).locator("visible=true").first();
      await eventually(() => place.count(), { timeoutMs: 30_000, label: "the board's place tool" });
      await t.tap(place);
      const form = page.locator(`${root}[data-place-form]`).locator("visible=true").first();
      await eventually(() => form.count(), { label: "the place form" });
      const hidden = form.getByRole("switch", { name: "Hidden from players" });
      check((await hidden.getAttribute("aria-checked")) === "false", "a piece goes down shown unless the GM says");
      await t.tap(hidden);
      await eventually(async () => (await hidden.getAttribute("aria-checked")) === "true", { label: "the switch on" });
      await form.getByRole("textbox").fill(PIECE);
      await eventually(() => form.getByText("Only you see it until you reveal it from its token.", { exact: false }).count(), { label: "the hint for a hidden piece" });
      const box = await hidden.boundingBox();
      const row = await hidden.locator("xpath=..").boundingBox();
      check(Boolean(row && row.height >= 40), `the switch's row is finger-sized (${row?.height}px; switch ${box?.width}x${box?.height})`);
      await untilStill(page);
      await t.shot("place-hidden");
      for (const theme of ["dark", "light"]) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
        await untilStill(page);
        const found = await axeViolations(page, "[data-place-form]");
        check(!found.length, `the place form passes axe (${theme}): ${found.map((violation) => violation.id).join(", ")}`);
      }
      await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
      await t.tap(hidden);

      // A piece put down hidden, and a marker only the GM reads.
      const gm = await boardAs(api);
      const taken = new Set(gm.tokens.map((token) => `${token.x},${token.y}`));
      let spot = null;
      for (let y = 1; y < gm.height - 1 && !spot; y += 1) {
        for (let x = 1; x < gm.width - 1 && !spot; x += 1) {
          if (gm.terrain[y * gm.width + x] === "." && !taken.has(`${x},${y}`)) spot = { x, y };
        }
      }
      check(Boolean(spot), "an open square for the piece");
      const added = await api.post(route("/dm/board"), { data: { do: "add", kind: "npc", name: PIECE, hidden: true, ...spot } });
      check(added.ok(), `putting the piece down hidden answered ${added.status()}`);
      const marked = await api.post(route("/dm/invoke"), { data: { name: "hide_or_reveal", args: { target: MARKER, x: spot.x, y: spot.y, hidden: true } } });
      check(marked.ok(), `marking the post for the GM only answered ${marked.status()}`);

      const mine = await boardAs(api);
      const piece = mine.tokens.find((token) => token.name === PIECE);
      pieceId = piece?.id ?? null;
      check(piece?.hidden === true, "the GM's board draws the piece, marked hidden");
      check(mine.labels.some((label) => label.text === MARKER && label.dmOnly), "the GM's board has the GM-only marker");

      const tv = await boardAs(api, "?table=1");
      check(!tv.tokens.some((token) => token.name === PIECE), "the TV's board leaves the hidden piece off");
      check(!tv.labels.some((label) => label.text === MARKER), "the TV's board leaves the GM-only marker off");
      check(tv.doors === undefined && tv.tokenHp === undefined, "the TV's board carries no door states or hit points");

      const seat = await newContext(page.context().browser(), viewport, { app: false });
      try {
        await signIn(seat, base, ids.player, ids.password);
        const theirs = await boardAs(seat.request);
        check(!theirs.tokens.some((token) => token.name === PIECE), "a player's board leaves the hidden piece off");
        check(!theirs.labels.some((label) => label.text === MARKER), "a player's board leaves the GM-only marker off");
      } finally {
        await seat.close();
      }

      // The TV view itself asks for the table's board.
      const asked = page.waitForResponse((response) => response.url().includes("/battle-map?table=1"), { timeout: 60_000 });
      await t.open(`/campaigns/${table.id}/table`);
      check((await asked).ok(), "the TV view asks for the table's board");
      await untilStill(page);
      await t.shot("tv");
    } finally {
      if (pieceId) {
        await api.post(route("/dm/board"), { data: { do: "remove", tokenId: pieceId } });
      }
      await api.post(route("/dm/map-studio/paint"), { data: { labels: labelsBefore } });
    }
  },
};
