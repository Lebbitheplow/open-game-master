// A reaction the table is offered is one the server takes.
//
// "Use Protection?" was asked of a fighter for a friend 40 feet away, and the
// server refused it the moment the player said yes: the stop in the middle of
// the enemies' pass (src/lib/dm/reaction-stop.ts) dealt its choices with no
// distances and no sight, and three cards left out a check of their own
// (Protection's shield, Cutting Words' 60 feet, a creature words cannot
// touch). So this walks every reaction there is: each authored subclass
// reaction (authoredRows), the class features, the feats, the counters and the
// reaction spells, one holder of each, in every situation a fight puts them in
// (beside the hit, across the room, blinded, against a creature nobody sees,
// polymorphed), and plays every choice the stop would offer. A refusal fails
// the row, whatever the reaction.
//
// Two suites walk it, a friend's hit (test-enforce-reaction-offers-ally.mjs)
// and the holder's own (test-enforce-reaction-offers-own.mjs), so they can run
// side by side.
import { openWorld } from "./enforce-world.mjs";
import { limitsTable } from "./sweep-limits-world.mjs";

export const world = await openWorld({ campaign: { maxPlayers: 400 } });
export const table = await limitsTable(world);
export const { kit } = table;
const { authoredRows } = await import("../../src/lib/srd/authored-effects.ts");
const { hitChoices } = await import("../../src/lib/dm/reaction-stop.ts");
const { openHits } = await import("../../src/lib/dm/last-hit.ts");
export const { getDatabase } = await import("../../src/lib/db/core.ts");

// ---- one holder of each reaction ----

const SHIELD = { name: "Shield", qty: 1, equipped: true };
const SWORD = { name: "Longsword", qty: 1, equipped: true };
const feature = (name) => ({ name, source: "choice" });
const caster = (ability, spells) => ({ ability, slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 3, used: 0 } }, prepared: spells, known: spells, cantrips: [] });

export const friend = table.hero({ class: "fighter", subclass: "Champion" });
export const holders = [
  ["Protection, with a shield", { class: "fighter", equipment: [SWORD, SHIELD] }, { features: [feature("Fighting Style: Protection")] }],
  ["Protection, with no shield", { class: "fighter", equipment: [SWORD] }, { features: [feature("Fighting Style: Protection")] }],
  ["Uncanny Dodge", { class: "rogue" }],
  ["Deflect Missiles", { class: "monk" }],
  ["Parry and Riposte", { class: "fighter", subclass: "Battle Master" }, { features: [feature("Maneuver: Parry"), feature("Maneuver: Riposte")] }],
  ["Lucky", { class: "fighter", feats: ["Lucky"] }],
  ["Defensive Duelist", { class: "fighter", feats: ["Defensive Duelist"], equipment: [{ name: "Rapier", qty: 1, equipped: true }] }],
  ["Cutting Words", { class: "bard", subclass: "College of Lore" }],
  ["Shield and Hellish Rebuke", { class: "wizard", spellcasting: caster("int", ["Shield", "Hellish Rebuke", "Counterspell", "Feather Fall"]) }],
  ["Stone's Endurance", { class: "fighter", race: "goliath" }],
].map(([label, extra, patch]) => {
  const who = table.hero(extra);
  if (patch) world.patch(who.id, { features: [...world.sheet(who.id).features, ...patch.features] });
  return { label, who, gates: [] };
});
const bySubclass = new Map();
for (const row of authoredRows()) {
  for (const reaction of row.entry.reactions ?? []) {
    if ((reaction.usedBy ?? "holder") !== "holder" || !row.entry.subclass) continue;
    const key = `${row.classId}/${row.entry.subclass}`;
    if (!bySubclass.has(key)) {
      bySubclass.set(key, { label: key, who: table.hero({ class: row.classId, subclass: row.entry.subclass, equipment: [SWORD, SHIELD] }), gates: [] });
    }
    bySubclass.get(key).gates.push(reaction.gate ?? {});
  }
}
holders.push(...bySubclass.values());

// ---- the choices, dealt and taken ----

// What a holder's own feature asks before it answers anything, laid on the
// sheet as the feature that grants it would lay it.
function openGates({ who, gates }, extra = []) {
  const sheet = world.sheet(who.id);
  const conditions = [...new Set([...extra, ...gates.flatMap((gate) => [...(gate.raging ? ["raging"] : []), ...(gate.condition ? [gate.condition] : [])])])];
  const raised = sheet.resources?.sub_arcane_ward_raised;
  world.patch(who.id, { conditions, ...(raised ? { resources: { ...sheet.resources, sub_arcane_ward_raised: { max: raised.max, used: 1 } } } : {}) });
}

// The choices the stop puts to this holder's player (reaction-stop.ts).
const choices = (who) => hitChoices(world.campaignId, freshTurn(), world.sheet(who.id), world.sheets(), new Set())?.choices ?? [];
// The GM turn the open hits were made in: the stop asks only of its own.
const freshTurn = () => world.sheets().flatMap((sheet) => openHits(world.campaignId, sheet.id)).at(-1)?.dmTurn;

// Every choice of this moment taken in turn, each from the same moment.
export async function takeAll(refused, situation, reactors) {
  let taken = 0;
  for (const { label, who } of reactors) {
    for (const { name, calls } of choices(who)) {
      getDatabase().exec("SAVEPOINT offer");
      world.clearDice();
      world.dice(...Array(12).fill(10));
      const outs = [];
      for (const one of calls) outs.push(await world.invoke(one.name, one.args));
      world.clearDice();
      getDatabase().exec("ROLLBACK TO offer; RELEASE offer");
      const bad = outs.find((out) => !out.ok);
      if (bad) refused.push(`${situation}: ${label} is offered ${name} and refused: ${bad.error}`);
      else taken += 1;
    }
  }
  return taken;
}

const SHEEP = { form: "Sheep", kind: "polymorph", type: "beast", beastHp: 60, beastMaxHp: 60, beastAc: 10, speed: 40, abilities: { str: 2, dex: 10, con: 11, int: 2, wis: 10, cha: 5 }, attacks: [] };
export const ROOMS = {
  // Squares between a holder and the friend who was hit.
  beside: 1,
  "20 feet off": 4,
  "45 feet off": 9,
  "80 feet off": 16,
};
export const STATES = {
  "": {},
  ", blinded": { conditions: ["blinded"] },
  ", polymorphed": { shape: SHEEP },
  ", against a creature nobody sees": { enemy: { conditions: ["invisible"] } },
  ", against a deafened creature": { enemy: { conditions: ["deafened"] } },
  ", against a creature nothing charms": { stats: { conditionImmune: "charmed" } },
};

// One fight with every holder in it, set once and gone back to: rolling fifty
// initiatives again for each situation is what would take the time.
const [foe] = await table.stage([friend, ...holders.map((entry) => entry.who)]);
getDatabase().exec("SAVEPOINT fight");

// `corner`: every holder waits there, for a suite that brings one in at a time.
export function set(apart, state, corner = false) {
  getDatabase().exec("ROLLBACK TO fight");
  const enemy = kit.enemy(foe.id);
  kit.place(enemy.id, 0, 2);
  kit.place(friend.id, corner ? 19 : 1, corner ? 13 : 2);
  for (const holder of holders) {
    kit.place(holder.who.id, corner ? 19 : 1 + apart, corner ? 14 : 2);
    openGates(holder, state.conditions);
    world.patch(holder.who.id, { wildShape: state.shape ?? null });
  }
  kit.setEnemy(enemy.id, { ...(state.enemy ?? {}), stats: { attacks: [{ name: "Club", toHit: 4, damage: "1d6+2", type: "bludgeoning" }], ...(state.stats ?? {}) } });
  return kit.enemy(enemy.id);
}

