// Phases and regional effects on a stat block (src/lib/bestiary/phase-logic.ts,
// regional-logic.ts): what the workshop's save keeps, how a blow switches the
// block, and the regional effects the PDF importer used to fold into the lair.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { checkPhases, enterPhase, phaseShift, phaseLine, phaseChanges, poolAfterPhase, currentPhase } = await import("../src/lib/bestiary/phase-logic.ts");
const { checkMonsterDraft, draftToData, draftFromData } = await import("../src/lib/bestiary/monster-draft.ts");
const { regionalEffectsOf, regionalFromSection, fadeIn, normalizeRegional } = await import("../src/lib/bestiary/regional-logic.ts");
const { readStatBlock } = await import("../src/lib/pdf-import/statblock-text-logic.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { lairOptionsOf } = await import("../src/lib/bestiary/block-fields.ts");
const { legendaryProfile } = await import("../src/lib/dm/legendary-logic.ts");

const claw = { name: "Claw", toHit: 7, damage: "2d6+4", type: "slashing" };
const lava = { name: "Lava Spit", toHit: 8, damage: "3d10", type: "fire" };
const base = {
  name: "Ember Wyrm",
  ac: 17,
  maxHp: 200,
  dexMod: 0,
  saveMods: {},
  speed: "40",
  cr: 10,
  attacks: [claw],
  attacksPerTurn: 2,
  routines: [[{ attack: "Claw", count: 2 }]],
  traits: ["Legendary actions: The creature can take 3 legendary actions a round.", "Legendary action: Claw Attack. The wyrm makes one claw attack."],
  resist: "",
  immune: "fire",
  vulnerable: "",
  conditionImmune: "",
};

// ---- the save keeps phases, checked ----
{
  const checked = checkMonsterDraft({
    ...base,
    phases: [
      { name: "Molten Fury", at: 50, ac: 19, attacks: [lava], legendaryActions: 5, resist: "cold", look: "Fire Elemental", line: "Its scales crack and fire pours out." },
      { name: "Last Ember", at: 0, freshHp: 60, traits: ["Death Throes. When it dies it explodes."] },
    ],
    regional: { effects: ["Springs within a mile run hot.", "  "], fadeDays: "1d10" },
  });
  assert.ok(!("error" in checked), JSON.stringify(checked));
  const { phases, regional } = checked.draft.stats;
  assert.equal(phases.length, 2);
  assert.equal(phases[0].look, "fire elemental");
  assert.equal(phases[0].attacks[0].damage, "3d10");
  assert.equal(phases[1].freshHp, 60);
  assert.deepEqual(regional, { effects: ["Springs within a mile run hot."], fadeDays: "1d10" });
  // A bundle, a copy and the shelf all store the draft as data and read it back.
  const back = draftFromData("Ember Wyrm", JSON.parse(JSON.stringify(draftToData(checked.draft, "lore"))));
  assert.deepEqual(back.stats.phases, phases);
  assert.deepEqual(back.stats.regional, regional);
}

// A phase at 0 hit points with no fresh pool would start on a dead creature.
{
  const refused = checkPhases([{ name: "Rise", at: 0 }], () => ({ attack: claw }));
  assert.match(refused.error, /needs a fresh pool/);
  const badAttack = checkMonsterDraft({ ...base, phases: [{ name: "Fury", at: 50, attacks: [{ name: "Bite", toHit: 5, damage: "lots", type: "piercing" }] }] });
  assert.match(badAttack.error, /Fury: .*not a dice expression/);
  // At most three, named when the author left it blank.
  const many = checkPhases([{ at: 75 }, { at: 50 }, { at: 25 }, { at: 10 }], () => ({ attack: claw }));
  assert.equal(many.phases.length, 3);
  assert.equal(many.phases[0].name, "Phase 2");
}

const wyrm = { ...base, phases: checkPhases([
  { name: "Molten Fury", at: 50, ac: 19, attacks: [lava], legendaryActions: 5, resist: "cold", look: "fire-elemental" },
  { name: "Last Ember", at: 0, freshHp: 60, traits: ["Death Throes. When it dies it explodes."] },
], () => ({ attack: lava })).phases };

// ---- a blow switches the block ----
{
  assert.equal(phaseShift(wyrm, { currentHp: 101, maxHp: 200, dropped: false }), null, "above bloodied, no change");
  const bloodied = phaseShift(wyrm, { currentHp: 100, maxHp: 200, dropped: false });
  assert.equal(bloodied.entered.length, 1);
  assert.equal(bloodied.currentHp, 100);
  assert.equal(bloodied.stats.ac, 19);
  assert.deepEqual(bloodied.stats.attacks, [lava]);
  assert.equal(bloodied.stats.routines, undefined, "a routine naming the old claws goes with them");
  assert.equal(bloodied.stats.resist, "cold");
  assert.equal(bloodied.stats.immune, "fire", "what a phase leaves alone stays");
  assert.equal(bloodied.stats.phaseIndex, 0);
  assert.equal(currentPhase(bloodied.stats).name, "Molten Fury");
  assert.equal(legendaryProfile(bloodied.stats).actionsPerRound, 5);
  assert.equal(bloodied.stats.traits.filter((line) => /can take \d legendary/.test(line)).length, 1);
  // Once: the same phase does not start again.
  assert.equal(phaseShift(bloodied.stats, { currentHp: 40, maxHp: 200, dropped: false }), null);
  // The next one, at 0 hit points, keeps it standing with its fresh pool.
  const rises = phaseShift(bloodied.stats, { currentHp: 0, maxHp: 200, dropped: true });
  assert.equal(rises.currentHp, 60);
  assert.equal(rises.maxHp, 60);
  assert.equal(rises.stats.maxHp, 60);
  assert.ok(rises.stats.traits.includes("Death Throes. When it dies it explodes."));
  assert.equal(rises.stats.phaseIndex, 1);
  // And past its last phase it dies.
  assert.equal(phaseShift(rises.stats, { currentHp: 0, maxHp: 60, dropped: true }), null);
}

// One blow from full to 0 crosses both, in order, and stands it up.
{
  const both = phaseShift(wyrm, { currentHp: 0, maxHp: 200, dropped: true });
  assert.deepEqual(both.entered.map((phase) => phase.name), ["Molten Fury", "Last Ember"]);
  assert.equal(both.currentHp, 60);
  assert.equal(both.stats.ac, 19);
}

// A block whose only phase has no pool dies from a killing blow, unannounced.
{
  const onlyBloodied = { ...base, phases: [{ name: "Fury", at: 50, ac: 20 }] };
  assert.equal(phaseShift(onlyBloodied, { currentHp: 0, maxHp: 200, dropped: true }), null);
  // Shares, not hit points: a block rolled to 150 turns at 75.
  assert.ok(phaseShift(onlyBloodied, { currentHp: 75, maxHp: 150, dropped: false }));
  assert.equal(phaseShift(onlyBloodied, { currentHp: 76, maxHp: 150, dropped: false }), null);
  // A Polymorph's beast is not the block the phases were written for.
  assert.equal(phaseShift({ ...onlyBloodied, polymorphedFrom: { form: "Goat" } }, { currentHp: 10, maxHp: 200, dropped: false }), null);
}

// What the table and the GM are told.
{
  assert.equal(phaseLine("Ember Wyrm", wyrm.phases[0]), "Ember Wyrm changes: Molten Fury.");
  assert.equal(phaseLine("Ember Wyrm", { ...wyrm.phases[0], line: "Fire pours out." }), "Fire pours out.");
  assert.equal(phaseLine("Ember Wyrm", wyrm.phases[1]), "Ember Wyrm rises again: Last Ember.");
  assert.equal(phaseChanges(wyrm.phases[0]), "AC 19; new attacks: Lava Spit; 5 legendary actions a round; resists cold");
  assert.equal(poolAfterPhase(1, 3, 5), 3);
  assert.equal(poolAfterPhase(3, 3, 1), 1);
  assert.equal(poolAfterPhase(0, 3, 2), 0);
  // Entering a phase that is not there changes nothing.
  assert.equal(enterPhase(base, 4), base);
}

// ---- regional effects ----
const caveDragonLore = `Its lair is deep.

### Lair Actions

On initiative count 20 (losing initiative ties), the dragon takes a lair action to cause one of the following effects:
* The ceiling collapses above one creature that the dragon can see within 120 feet.
* A ten-foot-wide pit opens beneath a creature the dragon chooses.

### Regional Effects

The region containing a legendary cave dragon's lair is warped by the dragon's magic, which creates one or more of the following effects:
* Poisonous and odorless gases suddenly fill passages and caverns within six miles of the dragon's lair.
* Swarms of vermin within one mile of the lair increase in both size and number.

If the dragon dies, these effects fade over the course of 1d10 days.`;
{
  const regional = regionalEffectsOf(caveDragonLore);
  assert.equal(regional.effects.length, 2);
  assert.match(regional.effects[0], /^Poisonous and odorless gases/);
  assert.equal(regional.fadeDays, "1d10");
  // The pack's block keeps them beside its lair actions, not among them.
  const stats = parseMonster({ name: "Cave Dragon", armor_class: 18, hit_points: 200, desc: caveDragonLore, actions: [], special_abilities: [] }, 12);
  assert.equal(stats.regional.effects.length, 2);
  assert.equal(stats.lairOptions.length, 2);
  assert.ok(!stats.lairOptions.some((line) => /vermin|gases/.test(line)));
  assert.equal(fadeIn("When the lich is destroyed, the effects end immediately."), "0");
  assert.equal(fadeIn("If the hag dies, these effects fade over 2d4 days."), "2d4");
  assert.equal(fadeIn("A plain sentence."), null);
  // No list: every sentence but the lead-in and the ending.
  const prose = regionalFromSection("The land sours:\nMilk curdles within a mile.\nIf it dies, the effects fade over 3 days.");
  assert.deepEqual(prose, { effects: ["Milk curdles within a mile."], fadeDays: "3" });
  assert.equal(normalizeRegional({ effects: [] }), undefined);
  assert.equal(normalizeRegional({ effects: ["A"], fadeDays: "soon" }).fadeDays, "1d10");
}

// ---- the PDF importer keeps them as their own section ----
{
  const block = (text, extra = {}) => ({ page: 3, kind: "paragraph", level: 0, text, size: 10, bold: false, italic: false, ...extra });
  const blocks = [
    block("Mire Hag", { kind: "heading", level: 3, bold: true }),
    block("Medium fey, neutral evil"),
    block("**Armor Class** 17 (natural armor)"),
    block("**Hit Points** 82 (11d8 + 33)"),
    block("**Speed** 30 ft."),
    block("STR DEX CON INT WIS CHA 18 (+4) 12 (+1) 16 (+3) 13 (+1) 14 (+2) 16 (+3)"),
    block("**Challenge** 5 (1,800 XP)"),
    block("Actions"),
    block("**Claws.** Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) slashing damage."),
    block("Lair Actions"),
    block("On initiative count 20, the hag takes a lair action to cause one of the following effects:"),
    block("• Grasping roots restrain a creature the hag can see within 60 feet."),
    block("Regional Effects"),
    block("The region around the hag's mire is changed by her magic:"),
    block("• Water within a mile of the mire tastes of rot."),
    block("• Will-o'-wisps gather at dusk within three miles."),
    block("If the hag dies, these effects fade over 1d4 days."),
  ];
  const found = readStatBlock(blocks, 0);
  assert.match(found.monster.desc, /### Lair Actions\n/);
  assert.match(found.monster.desc, /### Regional Effects\n/);
  const stats = parseMonster(found.monster, found.monster.cr);
  assert.deepEqual(stats.regional, { effects: ["Water within a mile of the mire tastes of rot.", "Will-o'-wisps gather at dusk within three miles."], fadeDays: "1d4" });
  // The lair keeps its own option, and the regional lines are not among them.
  assert.deepEqual(lairOptionsOf(found.monster, []), ["Grasping roots restrain a creature the hag can see within 60 feet."]);
}

// ---- the editor's closed groups and the borrow picker ----
{
  const { monsterFoldSummary } = await import("../src/app/workshop/bestiary/monster-folds.ts");
  const { borrowParts, borrowInto } = await import("../src/lib/bestiary/borrow.ts");
  const draft = { name: "Ember Wyrm", extraDamagePerRound: 0, stats: { ...wyrm, traits: [], attacks: [] } };
  assert.equal(monsterFoldSummary("phases", draft), "Molten Fury at 50% · Last Ember at 0 hit points");
  assert.match(monsterFoldSummary("phases", { ...draft, stats: { ...draft.stats, phases: undefined } }), /^None/);
  assert.match(monsterFoldSummary("regional", draft), /^None/);
  const cave = parseMonster({ name: "Cave Dragon", armor_class: 18, hit_points: 200, desc: caveDragonLore, actions: [], special_abilities: [] }, 12);
  const part = borrowParts(cave).find((entry) => entry.kind === "regional");
  assert.match(part.label, /^Regional effects: Poisonous/);
  const borrowed = borrowInto(draft, part);
  assert.deepEqual(borrowed.stats.regional, cave.regional);
  assert.equal(monsterFoldSummary("regional", borrowed), "2 effects · fade over 1d10 days");
}

console.log("test-boss-phases: ok");
