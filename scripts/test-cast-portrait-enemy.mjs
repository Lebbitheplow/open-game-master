// A Cast member who fights wears the portrait the Cast painted for them
// (src/lib/enemy-face-logic.ts). A GM plans a villain ahead in the Cast, with
// a stat block and a painted face. In the fight that villain is an enemy row
// that borrowed the Cast's race and gender and nothing else, so the painting
// never showed: Sister Anne, painted days before, fought behind the plate any
// elf woman draws. The fight's view now carries her portrait, read from her
// Cast record as the view is built, to the seats that may see it: the person
// running the fight always, the table once it knows her and while she fights
// under her own name. Once revealed she is the creature, as before.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-cast-portrait-enemy");
const world = await openWorld({ campaign: { theme: "horror" }, gameSettings: { genre: "horror" } });
const kit = await combatKit(world);
const { renameEnemy } = await import("../src/lib/db/encounters.ts");
const { createNpcFromDraft, getNpcById, markNpcMet, setNpcPortrait } = await import("../src/lib/db/npcs.ts");
const { normalizeNpcDraft } = await import("../src/lib/npcs/forge.ts");
const { castForSeat } = await import("../src/lib/dm/cast.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { getBattleMapForEncounter, getTokenByRef, setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { castPortraitFor, enemyFace } = await import("../src/lib/enemy-face-logic.ts");

const PAINTED = "/uploads/sister-anne.webp";
const REPAINTED = "/uploads/sister-anne-older.webp";

function castMember(fields) {
  const draft = normalizeNpcDraft({ attitude: "hostile", ...fields });
  assert.ok("draft" in draft, draft.error);
  return createNpcFromDraft(world.campaignId, draft.draft);
}

// Planned ahead: a stat block to fight with and a face, before the table has
// met her or heard her name.
const anne = castMember({ name: "Sister Anne", statBlock: "werewolf", race: "elf", gender: "Female" });
setNpcPortrait(anne.id, PAINTED);

world.addHero({ class: "fighter", level: 8, proficiencies: TRAINED });
world.addHero({ class: "fighter", level: 8, proficiencies: TRAINED });
await world.beginFight([{ monster: "Sister Anne" }, { monster: "bandit", name: "Road Vulture", cr: 0.125 }]);
kit.openField();
const genre = world.campaign().genre;
const sister = world.enemies().find((enemy) => enemy.npcId === anne.id);
const vulture = world.enemies().find((enemy) => enemy.displayName === "Road Vulture");

// The two shapes of the fight that leave the server: the table's, which is
// also what every seat is sent as the fight changes, and the one the person
// running the fight fetches for themself.
const tableSees = (enemyId) => activePublicEncounter(world.campaignId).enemies.find((entry) => entry.id === enemyId);
const gmSees = (enemyId) => activePublicEncounter(world.campaignId, { enemyNumbers: true }).enemies.find((entry) => entry.id === enemyId);
// What a screen draws from either: the board, the tracker, the reaction
// cards and the cinematic view all call this with the view's own fields.
const drawn = (enemy) => enemyFace(enemy, genre);

await test("a Cast member in a fight is their Cast record's own row", () => {
  assert.ok(sister, "Sister Anne fights as an enemy linked to her Cast record");
  assert.equal(sister.displayName, "Sister Anne");
  assert.equal(sister.slug, "werewolf");
});

await test("the person running the fight sees the portrait painted in the Cast", () => {
  assert.equal(gmSees(sister.id).face, PAINTED);
  assert.equal(drawn(gmSees(sister.id)), PAINTED);
});

await test("a table that has not met her or heard her name is sent no face of hers", () => {
  assert.equal(castForSeat(world.campaignId, false).some((member) => member.id === anne.id), false, "the Cast keeps her from the players' seats");
  assert.equal(Object.hasOwn(tableSees(sister.id), "face"), false);
  assert.doesNotMatch(JSON.stringify(activePublicEncounter(world.campaignId)), /sister-anne/, "nowhere in what the table is sent");
  assert.match(drawn(tableSees(sister.id)), /\/character-race\/elf-feminine\.webp$/, "the players draw the plate her race and gender pick, as before");
});

await test("once the table knows her, every seat draws her portrait", () => {
  markNpcMet(anne.id);
  assert.equal(castForSeat(world.campaignId, false).some((member) => member.id === anne.id), true);
  assert.equal(tableSees(sister.id).face, PAINTED);
  assert.equal(drawn(tableSees(sister.id)), PAINTED);
});

await test("a face changed in the Cast shows in the running fight, and one taken away gives the plate back", () => {
  setNpcPortrait(anne.id, REPAINTED);
  assert.equal(drawn(tableSees(sister.id)), REPAINTED);
  assert.equal(drawn(gmSees(sister.id)), REPAINTED);
  setNpcPortrait(anne.id, "");
  assert.equal(Object.hasOwn(tableSees(sister.id), "face"), false);
  assert.match(drawn(gmSees(sister.id)), /\/character-race\/elf-feminine\.webp$/);
  setNpcPortrait(anne.id, PAINTED);
  assert.equal(drawn(tableSees(sister.id)), PAINTED);
});

await test("the reveal takes the portrait away for the creature, and the disguise put back returns it", async () => {
  const out = await world.invoke("reveal_enemy", { enemyId: sister.id });
  assert.equal(out.ok, true, out.error);
  for (const seen of [tableSees(sister.id), gmSees(sister.id)]) {
    assert.equal(Object.hasOwn(seen, "face"), false, "a revealed enemy carries no portrait");
    assert.match(drawn(seen), /\/monster\/werewolf\.webp$/);
  }
  // A screen still holding the view from before the reveal, told only that
  // she is revealed, draws the creature too.
  assert.match(enemyFace({ ...tableSees(sister.id), face: PAINTED }, genre), /\/monster\/werewolf\.webp$/);
  const back = await world.invoke("reveal_enemy", { enemyId: sister.id, disguised: true });
  assert.equal(back.ok, true, back.error);
  assert.equal(drawn(tableSees(sister.id)), PAINTED);
});

await test("fighting under another name, she keeps her portrait from the players and not from the person running the fight", () => {
  // The table knows Sister Anne. It has not been told the Hooded Figure is
  // her, and her portrait on that token would tell it.
  renameEnemy(sister.id, "Hooded Figure");
  assert.equal(Object.hasOwn(tableSees(sister.id), "face"), false);
  assert.equal(gmSees(sister.id).face, PAINTED);
  renameEnemy(sister.id, "sister anne");
  assert.equal(tableSees(sister.id).face, PAINTED, "her own name, however it is cased");
  renameEnemy(sister.id, "Sister Anne");
});

await test("an enemy the GM keeps hidden stays out of the players' fight, portrait and all", () => {
  const map = getBattleMapForEncounter(world.encounter().id);
  const token = getTokenByRef(map.id, sister.id);
  assert.ok(token, "Sister Anne has a token on the board");
  setTokenHidden(token.id, true);
  assert.equal(tableSees(sister.id), undefined);
  assert.doesNotMatch(JSON.stringify(activePublicEncounter(world.campaignId)), /sister-anne/);
  assert.equal(gmSees(sister.id).face, PAINTED);
  setTokenHidden(token.id, false);
  assert.equal(tableSees(sister.id).face, PAINTED);
});

await test("a face painted while she fights sends the fight again, so no seat waits for the next blow to see it", async () => {
  const heard = [];
  // The bus hands a subscriber the text a seat is sent.
  const stop = subscribe(world.campaignId, (chunk) =>
    heard.push({ type: /^event: (.+)$/m.exec(chunk)?.[1] ?? "", payload: JSON.parse(/^data: (.+)$/m.exec(chunk)?.[1] ?? "{}") }),
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
  await settle();
  heard.length = 0;
  setNpcPortrait(anne.id, REPAINTED);
  await settle();
  const sent = heard.filter((event) => event.type === "encounter_updated");
  assert.equal(sent.length, 1, "one fight for one change to the cast");
  assert.equal(sent[0].payload.encounter.enemies.find((entry) => entry.id === sister.id).face, REPAINTED);
  // A write that changes nothing a seat holds sends nothing.
  heard.length = 0;
  setNpcPortrait(anne.id, REPAINTED);
  await settle();
  assert.equal(heard.filter((event) => event.type === "encounter_updated").length, 0);
  setNpcPortrait(anne.id, PAINTED);
  await settle();
  stop();
});

await test("an enemy who is nobody in the Cast draws what it drew before", () => {
  for (const seen of [tableSees(vulture.id), gmSees(vulture.id)]) {
    assert.equal(Object.hasOwn(seen, "face"), false);
    assert.match(drawn(seen), /\/assets\/placeholders\//);
  }
});

await test("the rule itself: who is shown a Cast portrait", () => {
  const npc = getNpcById(anne.id);
  const stranger = { ...npc, metAt: "", heardAt: "" };
  const fights = { displayName: "Sister Anne" };
  assert.equal(castPortraitFor(fights, null, true), "", "nobody in the Cast");
  assert.equal(castPortraitFor(fights, { ...npc, portraitUrl: "" }, true), "", "nothing painted");
  assert.equal(castPortraitFor(fights, stranger, true), PAINTED, "the person running the fight sees everyone");
  assert.equal(castPortraitFor(fights, stranger, false), "", "a stranger to the table");
  assert.equal(castPortraitFor(fights, { ...stranger, heardAt: "2026-01-01T00:00:00.000Z" }, false), PAINTED, "named by the story");
  assert.equal(castPortraitFor(fights, { ...stranger, metAt: "2026-01-01T00:00:00.000Z" }, false), PAINTED, "met through a rule");
  assert.equal(castPortraitFor({ displayName: "Hooded Figure" }, npc, false), "", "under another name");
  assert.equal(castPortraitFor({ ...fights, revealed: true }, npc, true), "", "revealed, on any seat");
});

finish();
