// The bestiary's Adjust panel and "What changed" (src/lib/bestiary/
// adjust-logic.ts, origin-logic.ts): a copy made tougher keeps its shape and
// rolls what its lines say, a recipe is laid over the original and never
// over the last result, whatever the author changed by hand stays theirs,
// and every change can be put back. Driven on three SRD creatures written
// out here, and on the whole SRD bestiary when the content pack is there.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { applyRecipe, normalizeRecipe, glanceOf } = await import("../src/lib/bestiary/adjust-logic.ts");
const { dealtTypes } = await import("../src/lib/bestiary/adjust-themes-logic.ts");
const { adjustDraft, changesFrom, normalizeOrigin, originOf, sameValue, variantName } = await import("../src/lib/bestiary/origin-logic.ts");
const { printedMean, scaleAttackDamage, scaleDice, scaleLine } = await import("../src/lib/bestiary/scale-dice-logic.ts");
const { checkMonsterDraft, draftFromStats } = await import("../src/lib/bestiary/monster-draft.ts");
const { CR_TABLE, crRowIndex, deriveCr } = await import("../src/lib/bestiary/derive-cr.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { legendaryProfile } = await import("../src/lib/dm/legendary-logic.ts");
const { legendaryRoutes } = await import("../src/lib/dm/legendary-route-logic.ts");
const { hasTrait } = await import("../src/lib/dm/monster-abilities.ts");
const { isValidExpression } = await import("../src/lib/dice.ts");
const { averageOf } = await import("../src/lib/srd/odds.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const kept = (name, stats) => {
  const checked = checkMonsterDraft({ ...stats, name });
  assert.ok(checked.draft, checked.error);
  return checked.draft;
};

// A hell hound, as the pack's row prints it (SRD 5.1).
const hound = kept(
  "Hell Hound",
  parseMonster(
    {
      name: "Hell Hound", size: "Medium", type: "fiend", armor_class: 15, hit_points: 45, speed: { walk: 50 },
      strength: 17, dexterity: 12, constitution: 14, intelligence: 6, wisdom: 13, charisma: 6, skills: { perception: 5 },
      damage_immunities: "fire", senses: "darkvision 60 ft., passive Perception 15", languages: "understands Infernal but can't speak it",
      special_abilities: [{ name: "Pack Tactics", desc: "The hound has advantage on an attack roll against a creature if at least one of the hound's allies is within 5 ft. of the creature and the ally isn't incapacitated." }],
      actions: [
        { name: "Bite", desc: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage plus 7 (2d6) fire damage.", attack_bonus: 5, damage_dice: "1d8+2d6", damage_bonus: 3 },
        { name: "Fire Breath (Recharge 5-6)", desc: "The hound exhales fire in a 15-foot cone. Each creature in that area must make a DC 12 Dexterity saving throw, taking 21 (6d6) fire damage on a failed save, or half as much damage on a successful one." },
      ],
    },
    3,
  ),
);
const goblin = kept("Goblin", {
  ac: 15, maxHp: 7, dexMod: 2, cr: 0.25, size: "Small", type: "humanoid", speed: "30",
  attacks: [{ name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 }],
  traits: ["Nimble Escape: The goblin can take the Disengage or Hide action as a bonus action on each of its turns."],
});
const origin = originOf(hound, { name: "Hell Hound", document: "SRD 5.1" });
const row = (draft) => crRowIndex(draft.stats.cr);

test("dice scale to the ratio asked, stay dice the table rolls, and keep their die", () => {
  for (const dice of ["1d6+2", "2d8+5", "18d6", "2d10+2d6+8", "1d4", "9d4+18", "4d6-1"]) {
    for (const ratio of [0.1, 0.25, 0.5, 0.75, 1.15, 2, 3.5]) {
      const next = scaleDice(dice, ratio);
      assert.ok(isValidExpression(next), `${dice} x${ratio} = ${next}`);
      const target = averageOf(dice) * ratio;
      assert.ok(Math.abs(averageOf(next) - target) <= Math.max(2, target * 0.12), `${dice} x${ratio} = ${next}, ${averageOf(next)} for ${target}`);
    }
  }
  assert.equal(scaleDice("2d8+5", 1), "2d8+5");
  assert.match(scaleDice("2d8+5", 2), /^\d+d8\+\d+$/);
  assert.match(scaleDice("18d6", 0.8), /^\d+d6$/, "bare dice stay bare");
});

test("an attack's whole blow still holds the dice riding it", () => {
  const next = scaleAttackDamage({ damage: "1d8+3+2d6", riders: [{ dice: "2d6", type: "fire" }] }, 2);
  assert.ok(next.damage.includes(next.riders[0].dice), `${next.damage} holds ${next.riders[0].dice}`);
  assert.notEqual(next.riders[0].dice, "2d6");
});

test("a printed line says what the engine rolls, and a rule's own DC stays", () => {
  const dice = scaleDice("6d6", 2);
  const line = scaleLine("Each creature must make a DC 12 Dexterity saving throw, taking 21 (6d6) fire damage. Melee Weapon Attack: +5 to hit. A DC 10 or half the damage.", 2, 3);
  assert.ok(line.includes(`${printedMean(dice)} (${dice.replace("+", " + ")}) fire damage`), line);
  assert.ok(line.includes("DC 15 Dexterity") && line.includes("+8 to hit") && line.includes("DC 10 or half"), line);
  assert.match(scaleLine("taking 63 (18d6) fire dam...", 0.5, 0), /\(9d6\) fire dam\.\.\.$/, "a line cut short is still read");
});

test("a rating asked for is the rating given, with the numbers of a creature of that rating", () => {
  const one = applyRecipe(goblin, { cr: 1 });
  assert.equal(one.stats.cr, 1);
  assert.equal(one.stats.xp, 200);
  // A published CR 1 has 22 to 37 hit points where the DMG's table asks 71.
  assert.ok(one.stats.maxHp > 7 && one.stats.maxHp < 40, `${one.stats.maxHp} hit points`);
  assert.ok(averageOf(one.stats.attacks[0].damage) > 7);
  const eight = applyRecipe(hound, { cr: 8 });
  const ability = eight.stats.specials.find((entry) => entry.name === "Fire Breath");
  assert.ok(ability.dc > 12 && averageOf(ability.damage) > 30, JSON.stringify(ability));
  const line = eight.stats.fullTraits.find((entry) => entry.startsWith("Fire Breath"));
  assert.ok(line.includes(`DC ${ability.dc} Dexterity`) && line.includes(`(${ability.damage.replace("+", " + ")})`), line);
  assert.ok(eight.stats.printed.actions.find((entry) => entry.name === "Bite").desc.includes(`+${eight.stats.attacks[0].toHit} to hit`));
  assert.ok(eight.stats.attacks[0].toHit > 5 && eight.stats.skills.perception > 5 && eight.stats.saveMods.dex > 1);
});

test("a minion, an elite and a boss are a part in the fight the engine runs", () => {
  const minion = applyRecipe(hound, { role: "minion" });
  const elite = applyRecipe(hound, { role: "elite" });
  const boss = applyRecipe(hound, { role: "boss" });
  assert.equal(minion.stats.maxHp, 11);
  assert.equal(elite.stats.maxHp, 90);
  assert.ok(row(minion) < row(hound) && row(elite) >= row(hound) && row(boss) > row(hound), [minion, elite, boss].map((entry) => entry.stats.cr).join(", "));
  const profile = legendaryProfile(boss.stats);
  assert.equal(profile.resistances, 3);
  assert.equal(profile.actionsPerRound, 2);
  assert.equal(profile.actions.length, 1);
  const routes = legendaryRoutes(boss.stats, profile.actions[0]);
  assert.deepEqual(routes.map((route) => route.steps), [[{ kind: "attack", attack: "Bite" }]], "the fight can play the boss's own attack");
  // A dragon keeps its own legendary actions instead of a second set.
  const legend = kept("Wyrm", { ...hound.stats, traits: [...hound.stats.traits, "Legendary action: Tail Attack. The wyrm makes a bite attack."] });
  assert.equal(legendaryProfile(applyRecipe(legend, { role: "boss" }).stats).actions.length, 1);
});

test("fire played as cold is cold everywhere, and immunity follows", () => {
  assert.deepEqual(dealtTypes(hound.stats), ["fire", "piercing"]);
  const frost = applyRecipe(hound, { damage: { from: "fire", to: "cold" } }).stats;
  assert.equal(frost.attacks[0].type, "piercing/cold");
  assert.deepEqual(frost.attacks[0].riders, [{ dice: "2d6", type: "cold" }]);
  const breath = frost.specials.find((entry) => entry.name === "Cold Breath");
  assert.equal(breath.damageType, "cold");
  assert.equal(frost.immune, "cold");
  assert.ok(!/fire/i.test(JSON.stringify([frost.traits, frost.fullTraits, frost.printed.actions])), "no fire left in what it prints");
  assert.equal(frost.cr, 3, "the rating does not move");
  // A claw that burns is still called a claw, and weapons resistances stay.
  const burning = applyRecipe(kept("Cat", { ...goblin.stats, resist: "slashing", attacks: [{ name: "Slashing Claw", toHit: 4, damage: "1d6", type: "slashing" }] }), { damage: { from: "slashing", to: "fire" } }).stats;
  assert.equal(burning.attacks[0].name, "Slashing Claw");
  assert.equal(burning.resist, "slashing");
});

test("a theme lays traits the fights run, and drops a weakness it ends", () => {
  const dead = applyRecipe(kept("Goblin", { ...goblin.stats, vulnerable: "poison, fire" }), { theme: { id: "undead" } }).stats;
  assert.equal(dead.type, "undead");
  assert.ok(hasTrait(dead, "undeadFortitude"));
  assert.equal(dead.immune, "poison");
  assert.equal(dead.vulnerable, "fire");
  assert.ok(hasTrait(applyRecipe(goblin, { theme: { id: "fiend" } }).stats, "magicResistance"));
  const swarm = applyRecipe(goblin, { theme: { id: "swarm" } }).stats;
  assert.equal(swarm.attacks[0].alternatives[0].when, "bloodied");
  assert.ok(checkMonsterDraft({ ...swarm, name: "Swarm" }).draft.stats.attacks[0].alternatives.length === 1, "the weaker blow survives a save");
  const half = applyRecipe(goblin, { theme: { id: "half-dragon", color: "white" } }).stats;
  assert.ok(half.specials.some((entry) => entry.name === "Cold Breath"));
  assert.deepEqual(applyRecipe(hound, { theme: { id: "half-dragon", color: "white" } }).stats, hound.stats, "the SRD's template is not for a fiend");
});

test("a recipe is laid over the original: up, down and off again is where it started", () => {
  let draft = adjustDraft(hound, origin, {}, { cr: 12 });
  draft = adjustDraft(draft, origin, { cr: 12 }, { cr: 1 });
  draft = adjustDraft(draft, origin, { cr: 1 }, { cr: 5, role: "boss", theme: { id: "undead" } });
  const straight = adjustDraft(hound, origin, {}, { cr: 5, role: "boss", theme: { id: "undead" } });
  assert.deepEqual(draft, straight);
  draft = adjustDraft(draft, origin, { cr: 5, role: "boss", theme: { id: "undead" } }, {});
  assert.ok(sameValue(draft.stats, hound.stats) && draft.extraDamagePerRound === 0, JSON.stringify(changesFrom(draft, origin).map((entry) => [entry.id, entry.from, entry.to])));
});

test("what the author changed by hand stays theirs through an adjustment", () => {
  const mine = {
    ...hound,
    name: "Cinder",
    stats: {
      ...hound.stats,
      ac: 18,
      resist: "necrotic",
      attacks: [...hound.stats.attacks, { name: "Tail", toHit: 5, damage: "1d4", type: "bludgeoning" }],
      traits: hound.stats.traits.filter((line) => !line.startsWith("Pack Tactics")),
    },
  };
  const next = adjustDraft(mine, origin, {}, { cr: 6, theme: { id: "fiend" } });
  assert.equal(next.name, "Cinder");
  assert.equal(next.stats.ac, 18);
  assert.ok(next.stats.maxHp > 45);
  assert.deepEqual(next.stats.attacks.map((attack) => attack.name), ["Bite", "Tail"]);
  assert.equal(next.stats.attacks[1].damage, "1d4");
  assert.match(next.stats.resist, /necrotic.*cold.*lightning/);
  assert.ok(!next.stats.traits.some((line) => line.startsWith("Pack Tactics")), "a trait taken off does not come back");
  const off = adjustDraft(next, origin, { cr: 6, theme: { id: "fiend" } }, {});
  assert.equal(off.stats.resist, "necrotic");
  assert.equal(off.stats.maxHp, 45);
  assert.equal(off.stats.ac, 18);
});

test("what changed is named once, with the old value, and goes back one at a time", () => {
  assert.deepEqual(changesFrom(hound, origin), [], "an untouched copy has nothing to say");
  const frost = adjustDraft(hound, origin, {}, { damage: { from: "fire", to: "cold" }, cr: 5 });
  const changes = changesFrom(frost, origin);
  const ac = changes.find((entry) => entry.id === "maxHp");
  assert.equal(ac.from, "45");
  assert.equal(changes.filter((entry) => /Breath/.test(`${entry.label} ${entry.from}`)).length, 1, "the breath and the line that prints it are one change");
  const breath = changes.find((entry) => entry.label === "Cold Breath");
  const back = breath.reset(frost);
  assert.ok(back.stats.specials.some((entry) => entry.name === "Fire Breath" && entry.dc === 12));
  assert.ok(back.stats.traits.some((line) => line.startsWith("Fire Breath")) && !back.stats.traits.some((line) => line.startsWith("Cold Breath")));
  assert.ok(back.stats.printed.actions.some((entry) => entry.name.startsWith("Fire Breath") && entry.desc.includes("DC 12")));
  assert.equal(back.stats.maxHp, frost.stats.maxHp, "nothing else moved");
  const all = changes.reduce((draft, change) => change.reset(draft), frost);
  assert.deepEqual(changesFrom(all, origin), []);
  // A row taken off goes back in its place, and one added goes.
  const bare = { ...hound, stats: { ...hound.stats, attacks: [] } };
  const gone = changesFrom(bare, origin).find((entry) => entry.label === "Bite");
  assert.equal(gone.to, "");
  assert.deepEqual(gone.reset(bare).stats.attacks, hound.stats.attacks);
});

test("an origin and a recipe from outside are held to their shape", () => {
  assert.equal(normalizeOrigin(null), null);
  assert.equal(normalizeOrigin({ name: "X" }), null);
  assert.equal(normalizeOrigin({ name: "X", stats: { attacks: [{ name: "Bite", damage: "lots" }] } }), null);
  assert.deepEqual(normalizeOrigin(JSON.parse(JSON.stringify(origin))), origin);
  assert.deepEqual(normalizeRecipe({ role: "god", cr: "9", damage: { from: "fire", to: "fire" }, theme: { id: "ghost" } }), {});
  assert.deepEqual(normalizeRecipe({ role: "boss", cr: 7, theme: { id: "half-dragon", color: "plaid" } }), { role: "boss", cr: 7, theme: { id: "half-dragon", color: "black" } });
  assert.deepEqual(normalizeRecipe("boss"), {});
});

test("a copy opens under a name nothing else has", () => {
  assert.equal(variantName("Owlbear", []), "Owlbear Variant");
  assert.equal(variantName("Owlbear", ["owlbear variant"]), "Owlbear Variant 2");
  assert.equal(variantName("Owlbear Variant 2", ["Owlbear Variant", "Owlbear Variant 2"]), "Owlbear Variant 3");
  assert.ok(variantName("X".repeat(90), []).length <= 80);
});

const pack = process.env.CONTENT_DB_PATH ?? path.join(import.meta.dirname, "..", "data", "content", "open5e.sqlite");
if (fs.existsSync(pack)) {
  const { default: Database } = await import("better-sqlite3-multiple-ciphers");
  const db = new Database(pack, { readonly: true });
  const rows = db.prepare("SELECT name, cr, data_json FROM monsters WHERE document_slug = 'wotc-srd'").all();
  const drafts = rows.map((entry) => kept(entry.name, draftFromStats(entry.name, parseMonster(JSON.parse(entry.data_json), entry.cr)).stats));
  db.close();
  test(`every one of the ${drafts.length} SRD creatures takes every adjustment, keeps it through a save, and goes back`, () => {
    let near = 0;
    let scaled = 0;
    for (const draft of drafts) {
      const from = originOf(draft, { name: draft.name });
      const recipes = [{ role: "minion" }, { role: "elite" }, { role: "boss" }, { theme: { id: "undead" } }, { theme: { id: "swarm" } }, ...dealtTypes(draft.stats).map((type) => ({ damage: { from: type, to: type === "cold" ? "fire" : "cold" } }))];
      for (const step of [-3, -1, 1, 3, 6]) {
        const at = row(draft) + step;
        if (at < 0 || at >= CR_TABLE.length) continue;
        recipes.push({ cr: CR_TABLE[at].cr });
        scaled += 1;
        const made = applyRecipe(draft, { cr: CR_TABLE[at].cr });
        const worth = (entry) => crRowIndex(deriveCr(entry.stats, { extraDamagePerRound: entry.extraDamagePerRound }).cr);
        near += Math.abs(worth(made) - worth(draft) - step) <= 1 ? 1 : 0;
      }
      for (const recipe of recipes) {
        const name = `${draft.name} ${JSON.stringify(recipe)}`;
        const made = adjustDraft(draft, from, {}, recipe);
        const saved = checkMonsterDraft({ ...made.stats, name: draft.name, extraDamagePerRound: made.extraDamagePerRound });
        assert.ok(saved.draft, `${name}: ${saved.error}`);
        assert.ok(sameValue(saved.draft.stats, made.stats), `${name} changed in the save`);
        const off = adjustDraft(saved.draft, from, recipe, {});
        assert.deepEqual(changesFrom(off, from).map((change) => change.id), [], `${name} does not come off`);
        const back = changesFrom(made, from).reduce((current, change) => change.reset(current), made);
        assert.deepEqual(changesFrom(back, from).map((change) => `${change.id}: ${change.from} / ${change.to}`), [], `${name} cannot be put back`);
        assert.ok(glanceOf(made).maxHp >= 1);
      }
    }
    assert.ok(near / scaled > 0.95, `${near} of ${scaled} scaled creatures are worth about what was asked`);
  });
}

console.log(`monster adjust: ${passed} tests passed.`);
