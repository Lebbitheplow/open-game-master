// A combatant's picture follows the form the engine holds it in. Polymorph at
// an enemy swaps its stat block and left its row's slug and name alone, and
// the token is found by slug and name: an ogre turned into a goat still drew
// the ogre. A druid's Wild Shape was words on the sheet and the party card,
// and the board and the tracker drew her portrait on a wolf. Now both draw
// the form on every screen of the fight, and their own picture again when the
// form ends. Mist (Gaseous Form) draws the cloud over either the same way.
// The seed's Form Table, one per viewport.
import { check, eventually, untilStill } from "../lib.mjs";

const GOAT = '[src*="/monster/goat.webp"]';
const OGRE = '[src*="/monster/ogre.webp"]';
const WOLF = '[src*="/monster/wolf.webp"]';

export default {
  name: "form-token",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const table = ids.formTables[viewport];
    const campaign = `${base}/api/campaigns/${table.id}`;
    // An uploaded picture is fetched with the player's token in the apps and
    // drawn from an object URL; the shell keeps the address it asked for
    // beside it.
    const OWN = `:is([src*="${table.portrait}"], [data-odm-src*="${table.portrait}"])`;
    const seen = (selector) => page.locator(`${root}${selector}`).count();
    const invoke = async (name, args) => {
      const response = await api.post(`${campaign}/dm/invoke`, { data: { name, args } });
      check(response.ok(), `${name} answered ${response.status()}: ${await response.text()}`);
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

    await t.open(`/campaigns/${table.id}`);
    await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the table's stage" });
    // A second run on the same seed finds both back in their own forms.
    const snapshot = await api.get(campaign);
    check(snapshot.ok(), `the table answered ${snapshot.status()}`);
    const state = JSON.parse(await snapshot.text());
    const shaped = Boolean(state.encounter?.enemies?.find((enemy) => enemy.id === table.enemyId)?.conditions?.includes("polymorphed"));

    if (shaped) {
      // The ogre as the goat it is, and nowhere as the ogre.
      await eventually(async () => (await seen(GOAT)) > 0, { timeoutMs: 30_000, label: "the polymorphed ogre drawn as a goat" });
      check((await seen(OGRE)) === 0, "the polymorphed ogre is still drawn as an ogre somewhere");
      // The druid as the wolf, and her own portrait nowhere while she is one.
      await eventually(async () => (await seen(WOLF)) > 0, { timeoutMs: 30_000, label: "the wild-shaped druid drawn as a wolf" });
      check((await seen(OWN)) === 0, "the wild-shaped druid is still drawn with her own portrait somewhere");
      // The ogre's row in the fight's list, where the list is on screen.
      const row = page.locator(`${root}[data-enemy-row="${table.enemyId}"]`).locator("visible=true");
      if ((await row.count()) > 0) {
        check((await row.locator(GOAT).count()) > 0, "the ogre's row in the fight's list does not draw the goat");
      }
      await bothThemes("forms");

      // The spell ends: the ogre again, with no reload.
      await invoke("clear_condition", { enemyId: table.enemyId, condition: "polymorphed" });
      // The wolf's 11 hit points go, and the druid is herself with her own
      // untouched. Not her dropping the shape: that is hers to do on her
      // turn, and the dice decide whose turn the seed left it.
      await invoke("apply_damage", { characterId: table.druidId, amount: 11, reason: "the wolf's hit points" });
    }
    await eventually(async () => (await seen(OGRE)) > 0, { timeoutMs: 30_000, label: "the ogre drawn again once the spell ends" });
    await eventually(async () => (await seen(GOAT)) === 0, { label: "the goat gone with the spell" });
    await eventually(async () => (await seen(OWN)) > 0, { timeoutMs: 30_000, label: "the druid's own portrait once she is back" });
    await eventually(async () => (await seen(WOLF)) === 0, { label: "the wolf gone with the shape" });
    await bothThemes("own");

    // Both turned to mist (Gaseous Form): the cloud over the portrait and
    // over the ogre, and each back again when it lifts.
    const MIST = '[src*="/monster/mist-form.webp"]';
    await invoke("set_condition", { characterId: table.druidId, condition: "gaseous form", reason: "a potion of gaseous form", rounds: 10 });
    await invoke("set_condition", { enemyId: table.enemyId, condition: "gaseous form", reason: "a potion of gaseous form", rounds: 10 });
    await eventually(async () => (await seen(MIST)) > 1, { timeoutMs: 30_000, label: "the druid and the ogre drawn as mist" });
    await eventually(async () => (await seen(OGRE)) === 0, { label: "the ogre gone into the mist" });
    await eventually(async () => (await seen(OWN)) === 0, { label: "the druid's portrait gone into the mist" });
    await bothThemes("mist");
    await invoke("clear_condition", { characterId: table.druidId, condition: "gaseous form" });
    await invoke("clear_condition", { enemyId: table.enemyId, condition: "gaseous form" });
    await eventually(async () => (await seen(MIST)) === 0, { timeoutMs: 30_000, label: "the mist gone" });
    await eventually(async () => (await seen(OGRE)) > 0 && (await seen(OWN)) > 0, { timeoutMs: 30_000, label: "the ogre and the portrait after the mist" });
  },
};
