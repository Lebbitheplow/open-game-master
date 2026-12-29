// A line said in a language of the world (issue #1609), as each seat reads it,
// on desktop and phone, on the website and in the app's screens:
//
//   - the GM narrates one line in a language the player's hero follows and one
//     in a language they do not; the GM's transcript holds the words of both;
//   - the player reads the first and sees only how the second sounds: its
//     words are nowhere in the page or in what the server sent, as it arrives
//     and after a reload;
//   - the transcript is clean under axe by day and night.
import { axeViolations, check, eventually, newContext, signIn, untilStill } from "../lib.mjs";

const FOLLOWED = "The friend waits by the gate.";
const LOST = "The heir sleeps under the harbor.";
const BEAT = "Lantern light swings over the water.";

export default {
  name: "spoken-words",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const tableId = ids.dictionaryTables[viewport];
    const campaign = `${base}/api/campaigns/${tableId}`;
    // The one the player's hero has (scripts/browser/seed.mjs), and another.
    const reed = `Reedspeech ${viewport}`;
    const stone = `Stonecant ${viewport}`;
    const post = async (path, data) => {
      const response = await api.post(path, { data });
      const answer = await response.json().catch(() => ({}));
      check(response.ok(), `${path} (${JSON.stringify(answer).slice(0, 300)})`);
      return answer;
    };
    const mine = async () => ((await (await api.get(`${base}/api/homebrew`)).json()).entries ?? []).filter((entry) => entry.kind === "language" && [reed, stone].includes(entry.name));
    const themed = async (where, scope, name, shot) => {
      for (const theme of ["dark", "light"]) {
        await where.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
        await untilStill(where).catch(() => undefined);
        const serious = (await axeViolations(where, scope)).filter((violation) => violation.impact === "serious" || violation.impact === "critical");
        check(!serious.length, `axe finds nothing serious on the ${name} by ${theme === "dark" ? "night" : "day"} (${serious.map((violation) => violation.id).join(", ")})`);
        await shot(`${name}-${theme === "dark" ? "night" : "day"}`);
      }
      await where.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    };
    // The passage in a page's transcript, as it reads.
    const row = (where, scope) => where.locator(`${scope}[data-message-id]`).filter({ hasText: BEAT }).locator("visible=true").last();
    const playerContext = await newContext(page.context().browser(), viewport, { app: false });
    try {
      await post(`${base}/api/homebrew`, { kind: "language", name: reed, data: { desc: "Soft.", dictionary: "oru = friend\nk'tar = gate" } });
      await post(`${base}/api/homebrew`, { kind: "language", name: stone, data: { desc: "Cut, not spoken.", dictionary: "dorn = harbor\nkhaz = stone\nurgu = king" } });
      await signIn(playerContext, base, ids.player, ids.password);
      const seat = await playerContext.newPage();
      await seat.goto(`${base}/campaigns/${tableId}`, { waitUntil: "networkidle", timeout: 120_000 });
      await t.open(`/campaigns/${tableId}`);
      await post(`${campaign}/dm/narrate`, {
        content: `${BEAT} The ferrywoman leans close. [${reed}: "${FOLLOWED}"] Behind her a mason mutters. [${stone}: "${LOST}"]`,
      });

      const reads = async (where, scope, label) => {
        await eventually(() => row(where, scope).count(), { timeoutMs: 30_000, label });
        await untilStill(where).catch(() => undefined);
        return row(where, scope).innerText();
      };
      const gm = await reads(page, root, "the passage in the GM's story");
      check(gm.includes(FOLLOWED) && gm.includes(LOST) && !gm.includes("["), `the GM reads the words of both, no brackets ("${gm}")`);
      await row(page, root).scrollIntoViewIfNeeded();
      await t.shot("gm-story");

      for (const when of ["as it arrives", "after a reload"]) {
        if (when === "after a reload") await seat.reload({ waitUntil: "networkidle", timeout: 120_000 });
        const player = await reads(seat, "", `the passage in the player's story ${when}`);
        check(player.includes(`(${reed})`) && player.includes(FOLLOWED), `the player reads the line their hero follows ${when} ("${player}")`);
        check(player.includes(`(${stone})`) && /dorn/i.test(player), `and sees how the other sounds ${when} ("${player}")`);
        check(!(await seat.content()).includes("heir sleeps"), `its words are not in the page ${when}`);
      }
      const sent = await (await playerContext.request.get(campaign)).text();
      check(sent.includes(BEAT) && !sent.includes("heir sleeps"), "nor in what the server sends");
      await row(seat, "").scrollIntoViewIfNeeded();
      await themed(seat, "[data-message-id]", "player-story", (shot) => seat.screenshot({ path: t.shotPath(shot) }));
    } finally {
      await playerContext.close().catch(() => {});
      for (const entry of await mine().catch(() => [])) await api.delete(`${base}/api/homebrew/${entry.id}`).catch(() => {});
    }
  },
};
