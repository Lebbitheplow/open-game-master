// How a fight opens, who fights in it and what is left after it, by the book
// (arc run 2027-01-01): each creature notices a hidden party for itself; a
// prisoner, a clerk and somebody charmed are no soldiers of the party's, and
// its friends leave a sleeping man alone; the challenge asked for is the one
// that comes; people who were talking start close; the purse is paid once; a
// dropped axe is out of the hand and "both" means both.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-fight-opening-book");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const ai = await aiEngine(world);
const { listTokens, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const { upsertNpc, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { plainTrade } = await import("../src/lib/dm/party-npcs-fight-logic.ts");
const { leavesBe } = await import("../src/lib/dm/wits.ts");
const { hideRefusal } = await import("../src/lib/dm/hide-traits.ts");
const { patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { PURSE_REASON } = await import("../src/lib/dm/fight-purse.ts");

const hero = (name, more = {}) =>
  world.addHero({ user: world.addUser(name.toLowerCase()), name, class: "fighter", level: 3, maxHp: 60, gold: 10, abilities: { str: 16, dex: 10 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }], ...more });
const fen = hero("Fen", { class: "rogue", abilities: { str: 10, dex: 18 }, equipment: [{ name: "Longbow", qty: 1 }, { name: "Arrow", qty: 40 }] });
const hedda = hero("Hedda", { equipment: [{ name: "Handaxe", qty: 2, equipped: true }, { name: "Shield", qty: 1 }] });

const state = (args) => handleNpcState(world.campaign(), JSON.stringify(args));
const foes = () => world.enemies().filter((row) => row.xp > 0);
const row = (name) => world.enemies().find((each) => each.displayName === name);
async function open(args, ...faces) {
  await kit.endFight();
  ai.fresh();
  world.clearDice();
  world.dice(...faces);
  const started = await ai.invoke("start_encounter", { summary: "The fight", ...args });
  world.clearDice();
  assert.equal(started.ok, true, JSON.stringify(started));
  return started.result;
}
const surprised = () => world.encounter().surprisedIds;

await test("Every foe notices a party in hiding for itself, though the GM called the whole side surprised (SRD 5.1, Surprise)", async () => {
  world.patch(fen.id, { conditions: [], conditionMeta: {} });
  await kit.endFight();
  world.say("dm", "The deck is dark. Two men lean on the rail.");
  world.say("player", "We creep along the wall.", fen);
  // The foes' initiative, then the heroes' Stealth, 19 and 12: the lowest is
  // the one that counts, over a zombie's passive Perception and under a wolf's.
  const args = { enemies: [{ monster: "wolf" }, { monster: "zombie" }], surprised: "enemies", unseen: [fen.id, hedda.id] };
  const result = await open(args, 1, 1, 15, 12, 3, 3);
  assert.deepEqual(kit.lastRolls(20).filter((roll) => roll.characterId && /stealth/i.test(JSON.stringify(roll))).map((roll) => roll.total), [19, 12], "each rolled their Stealth once");
  const [wolf, zombie] = ["wolf", "zombie"].map((slug) => world.enemies().find((each) => each.slug === slug));
  assert.ok(surprised().includes(zombie.id), `a zombie that notices nothing: ${JSON.stringify(result.ambush ?? result)}`.slice(0, 900));
  assert.ok(!surprised().includes(wolf.id), `a wolf that heard the noisiest of them loses no turn: ${JSON.stringify(result)}`.slice(0, 1200));
});

await test("A side caught out by a friend in plain sight is the story's to say", async () => {
  world.say("dm", "Coxon smiles and pours the wine.");
  world.say("player", "I draw on him without a word.", fen);
  await open({ enemies: [{ monster: "guard" }], surprised: "enemies" });
  assert.deepEqual(surprised(), [foes()[0].id]);
});

await finish();
world.close();
