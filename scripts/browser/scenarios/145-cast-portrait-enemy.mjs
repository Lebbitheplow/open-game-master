// A Cast member who fights wears the portrait the Cast painted for them. A GM
// plans a villain ahead in the Cast, with a stat block and a painted face. In
// the fight she was an enemy row that borrowed the Cast's race and gender and
// nothing else, so the painting never showed: Sister Anne fought behind the
// plate any elf woman draws. Now the person running the fight sees her
// portrait from the first round; a player's seat is sent no face of a person
// the table has not met, and draws it, with no reload, once the story names
// her; and a reveal makes her the werewolf on every seat. The seed's Cast
// Portrait Table, one per viewport, left in her disguise for a second run.
// Beside her stands Brother Malk, whom the AI GM's own tool registered with
// no stat block: fielded under his name, he wears his Cast face too.
import { check, eventually, hydrated, newContext, settle, signIn, untilStill } from "../lib.mjs";

const WOLF = '[src*="/monster/werewolf.webp"]';
// What her race and gender pick with no portrait: every seat's face of her
// before this change.
const PLATE = '[src*="/character-race/elf-feminine.webp"]';

export default {
  name: "cast-portrait-enemy",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.castPortraitTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    // An uploaded picture is fetched with the player's token in the apps and
    // drawn from an object URL; the shell keeps the address it asked for
    // beside it.
    const uploaded = (url) => `:is([src*="${url}"], [data-odm-src*="${url}"])`;
    const PAINTED = uploaded(table.portrait);
    const seen = (selector) => page.locator(`${root}${selector}`).count();
    const invoke = async (args) => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name: "reveal_enemy", args: { enemyId: table.enemyId, ...args } } });
      check(response.ok(), `the reveal answered ${response.status()}: ${await response.text()}`);
    };
    const bothThemes = async (name) => {
      // The fight's opening card ("Battle: roll initiative") lies over the
      // board for a few seconds after the page opens.
      await eventually(async () => (await page.getByText(/^roll initiative$/i).locator("visible=true").count()) === 0, { timeoutMs: 30_000, label: "the fight's opening card gone" });
      await untilStill(page);
      await t.shot(name);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
      await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
      await untilStill(page);
      await t.shot(`${name}-day`);
      await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), theme);
    };
    const playerContext = await newContext(page.context().browser(), viewport, { app: false });
    try {
      // The person running the fight: her portrait, not the plate.
      await t.open(`/campaigns/${table.id}`);
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
      await eventually(async () => (await seen(PAINTED)) > 0, { timeoutMs: 30_000, label: "Sister Anne's Cast portrait in the fight" });
      check((await seen(PLATE)) === 0, "Sister Anne is still drawn as the plate her race picks beside her portrait");
      check((await seen(WOLF)) === 0, "Sister Anne is drawn as a werewolf before anyone revealed her");
      // Her row in the fight's list, where the list is on screen: it drew her
      // stat block's plate whatever her race, her portrait or a reveal said.
      const row = page.locator(`${root}[data-enemy-row="${table.enemyId}"]`).locator("visible=true");
      const listed = (await row.count()) > 0;
      if (listed) {
        check((await row.locator(PAINTED).count()) > 0, "her row in the fight's list does not draw her portrait");
      }
      // Brother Malk: registered through the AI GM's own door, with no stat
      // block, and fielded as a cultist under his name. He is his Cast
      // record all the same, and wears the face it holds.
      const NAMED = uploaded(table.namedPortrait);
      await eventually(async () => (await seen(NAMED)) > 0, { timeoutMs: 30_000, label: "Brother Malk's Cast portrait in the fight" });
      const namedRow = page.locator(`${root}[data-enemy-row="${table.namedEnemyId}"]`).locator("visible=true");
      if ((await namedRow.count()) > 0) {
        check((await namedRow.locator(NAMED).count()) > 0, "his row in the fight's list does not draw his portrait");
      }
      await bothThemes("portrait");

      // A player at the same table. A second run finds her already named.
      await signIn(playerContext, base, ids.player, ids.password);
      const snapshot = await playerContext.request.get(campaign);
      check(snapshot.ok(), `the player's table answered ${snapshot.status()}`);
      const sent = await snapshot.text();
      const stranger = !JSON.parse(sent).cast.some((member) => member.id === table.npcId);
      if (stranger) {
        check(!sent.includes(table.portrait), "a player's seat was sent the face of someone the table has not met");
      }
      // Nor what she fights as, known to the table or not: the fight sent
      // every seat her stat block, so a player's page held "werewolf" from
      // the first round (src/lib/enemy-identity-logic.ts).
      const fightSent = (text) => JSON.stringify(JSON.parse(text).encounter);
      check(!fightSent(sent).includes("werewolf"), "a player's seat was sent the stat block of an enemy still in her disguise");
      const gmFight = fightSent(await (await api.get(campaign)).text());
      check(gmFight.includes("werewolf"), "the person running the fight is no longer sent what she fights as");
      const player = await playerContext.newPage();
      await player.goto(`${base}/campaigns/${table.id}`, { waitUntil: "networkidle", timeout: 120_000 });
      await hydrated(player);
      await settle(player);
      await eventually(() => player.locator(".cine-stage").count(), { timeoutMs: 30_000, label: "the player's stage" });
      if (stranger) {
        await eventually(() => player.locator(PLATE).count(), { timeoutMs: 30_000, label: "the plate a player draws for a stranger" });
        check((await player.locator(PAINTED).count()) === 0, "a player draws the portrait of someone the table has not met");
        await player.screenshot({ path: t.shotPath("player-stranger") }).catch(() => {});
      }

      // The story names her: the player's seat draws her portrait, with no
      // reload.
      const told = await api.post(`${campaign}/dm/narrate`, { data: { content: "Sister Anne steps out of the vestry, smiling." } });
      check(told.ok(), `the narration answered ${told.status()}: ${await told.text()}`);
      await eventually(() => player.locator(PAINTED).count(), { timeoutMs: 30_000, label: "her portrait on the player's seat once the story names her" });

      // The reveal: the creature on both seats, the portrait gone.
      await invoke({});
      await eventually(async () => (await seen(WOLF)) > 0, { timeoutMs: 30_000, label: "the werewolf drawn once revealed" });
      await eventually(async () => (await seen(PAINTED)) === 0, { label: "the portrait gone from the revealed enemy" });
      if (listed) {
        await eventually(() => row.locator(WOLF).count(), { label: "the werewolf on her row in the fight's list" });
      }
      await eventually(() => player.locator(WOLF).count(), { timeoutMs: 30_000, label: "the werewolf on the player's seat" });
      await eventually(async () => (await player.locator(PAINTED).count()) === 0, { label: "the portrait gone from the player's seat" });
      // What the table has seen, every seat is sent.
      check(fightSent(await (await playerContext.request.get(campaign)).text()).includes("werewolf"), "a player's seat is not sent the creature the table has seen revealed");
      await bothThemes("revealed");

      // The disguise put back: her portrait again.
      await invoke({ disguised: true });
      await eventually(async () => (await seen(PAINTED)) > 0, { timeoutMs: 30_000, label: "her portrait again once the disguise is back" });
      check((await seen(WOLF)) === 0, "the werewolf stayed after the disguise was put back");
    } finally {
      await invoke({ disguised: true }).catch(() => {});
      await playerContext.close().catch(() => {});
    }
  },
};
