// A trait the character holds and a field the model leaves out
// (src/lib/srd/roll-keys.ts unnamedRollKeys): when a request_roll names no
// `about`, `creature` or `terrain` (a check) or no `against` or `magical` (a
// save) and a trait the roller holds reads it on this roll, the server takes
// it from the record, rolls at once and says what it took
// (src/lib/dm/roll-fields.ts). The roll was sent back for it: 23 times in
// three acts of one campaign, twice the calls for every check of a ranger's.
// "none" named in the call stands.
//
// SRD 5.1: Favored Enemy, advantage on Survival checks to track the chosen
// enemies; Natural Explorer, double proficiency on INT and WIS checks in the
// favored terrain; Fey Ancestry, advantage on saves against being charmed;
// Gnome Cunning, advantage on INT, WIS and CHA saves against magic.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED, d20Faces } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-unnamed-roll-keys");
const world = await openWorld({ campaign: { maxPlayers: 10 } });
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { CHECK_ABOUT } = await import("../src/lib/dm/roll-about.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { upsertCurrentLocation, setLocationLinks, setLocationParent } = await import("../src/lib/db/locations.ts");
const { heldCheckTraits } = await import("../src/lib/srd/check-traits.ts");
const { heldFeatChecks } = await import("../src/lib/srd/feat-combat.ts");
const { itemCheckKeys } = await import("../src/lib/srd/item-check-riders.ts");
const { authoredRows } = await import("../src/lib/srd/authored-effects.ts");
const { GENRE_AUTHORED } = await import("../src/lib/srd/authored-effects-genre.ts");

// The model's call, through the turn loop's dispatch.
async function ai(name, args, actor) {
  world.say("player", "I do it.", actor);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
}

const ranger = world.addHero({
  class: "ranger", level: 3, abilities: { wis: 14 },
  proficiencies: { ...TRAINED, skills: ["survival"] },
  features: [{ name: "Favored Enemy (undead)", source: "class", classId: "ranger" }, { name: "Natural Explorer (forest)", source: "class", classId: "ranger" }],
});
const elf = world.addHero({ race: "high_elf", class: "fighter", level: 3, features: [{ name: "Fey Ancestry", source: "race" }] });
const gnome = world.addHero({ race: "rock_gnome", class: "wizard", level: 3, features: [{ name: "Gnome Cunning", source: "race" }] });
const plain = world.addHero({ race: "human", class: "fighter", level: 3, proficiencies: { ...TRAINED, skills: ["survival"] } });
// The picks the builder writes on the sheet (a created hero gets its class's
// features without them).
world.patch(ranger.id, { features: [{ name: "Favored Enemy (undead)", source: "class", classId: "ranger" }, { name: "Natural Explorer (forest)", source: "class", classId: "ranger" }] });
world.patch(elf.id, { features: [{ name: "Fey Ancestry", source: "race" }] });
world.patch(gnome.id, { features: [{ name: "Gnome Cunning", source: "race" }] });
world.patch(plain.id, { features: [] });

const standAt = (name, scene) => {
  const place = upsertCurrentLocation({ campaignId: world.campaignId, name });
  setLocationLinks(place.id, { ambience: scene ? { bed: scene, music: "" } : null });
  return place;
};

// The same declaration at five tables: the reason is the table's language.
const REASONS = ["following the zombie's tracks", "seguire le tracce dello zombie", "suivre les traces du zombie", "seguir las huellas del zombi", "den Spuren des Zombies folgen"];

await test("A ranger's tracking check that names no circumstance, creature or terrain is rolled at once, at every table, and the answer says what was taken.", async () => {
  standAt("Il Porto", "harbour");
  for (const reason of REASONS) {
    const out = await ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", reason }, ranger);
    assert.equal(out.ok, true, `${reason}: ${out.error}`);
    assert.match(out.taken, /terrain coast \(Il Porto\)/, out.taken);
    assert.match(out.taken, /creature none/);
    assert.match(out.taken, /about (tracking|none)/);
    assert.equal((out.conditionEffects ?? []).some((line) => /Natural Explorer/.test(line)), false, "the coast is not a forest ranger's ground");
  }
});

await test("In the ranger's own terrain Natural Explorer applies with no terrain named, in a part of it too, and not inside a building there.", async () => {
  const wood = standAt("The Long Wood", "forest");
  const check = () => ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", reason: "finding water" }, ranger);
  const explored = (out) => (out.conditionEffects ?? []).some((line) => /Natural Explorer/.test(line));
  const first = await check();
  assert.ok(explored(first), JSON.stringify(first));
  assert.match(first.taken, /terrain forest \(The Long Wood\)/);
  const camp = standAt("The Hollow Camp", "camp");
  setLocationParent(world.campaignId, camp.id, wood.name);
  assert.ok(explored(await check()), "a camp in the wood is the wood");
  const inn = standAt("The Charcoal Burner's Rest", "tavern");
  setLocationParent(world.campaignId, inn.id, wood.name);
  const inside = await check();
  assert.equal(explored(inside), false, "the common room is no forest");
  assert.match(inside.taken, /terrain none/);
});

await test("The creature a check is aimed at is the creature it is about: a favored enemy's ranger reads them at advantage with no creature named.", async () => {
  const out = await ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", about: "tracking", againstMonster: "zombie", reason: "track it" }, ranger);
  assert.equal(out.ok, true, out.error);
  assert.match(out.taken, /creature undead/);
  assert.ok((out.conditionEffects ?? []).some((line) => /Favored Enemy/.test(line)), JSON.stringify(out));
});

await test("Named, the ranger's traits apply; named 'none', the roll goes through without them.", async () => {
  const named = await ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", reason: REASONS[1], about: "tracking", creature: "undead", terrain: "forest" }, ranger);
  assert.equal(named.ok, true, named.error);
  assert.ok(named.conditionEffects.some((line) => /Favored Enemy/.test(line)), JSON.stringify(named.conditionEffects));
  assert.ok(named.conditionEffects.some((line) => /Natural Explorer/.test(line)));
  const none = await ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", reason: REASONS[1], about: "none", creature: "none", terrain: "none" }, ranger);
  assert.equal(none.ok, true, none.error);
  assert.equal((none.conditionEffects ?? []).some((line) => /Favored Enemy|Natural Explorer/.test(line)), false);
});

await test("A save that names nothing it resists is rolled at once: what its words name, else none; a charm is magic for Gnome Cunning.", async () => {
  const song = await ai("request_roll", { kind: "saving_throw", characterId: elf.id, ability: "wis", dc: 13, reason: "il canto della sirena" }, elf);
  assert.equal(song.ok, true, song.error);
  assert.match(song.taken, /against none/);
  const charm = await ai("request_roll", { kind: "saving_throw", characterId: elf.id, ability: "wis", dc: 13, reason: "not to be charmed by the siren's song" }, elf);
  assert.match(charm.taken, /against charmed/);
  assert.ok(charm.conditionEffects.some((line) => /Fey Ancestry/.test(line)));
  const named = await ai("request_roll", { kind: "saving_throw", characterId: elf.id, ability: "wis", dc: 13, against: "charmed", reason: "il canto della sirena" }, elf);
  assert.equal(named.ok, true, named.error);
  assert.ok(named.conditionEffects.some((line) => /Fey Ancestry/.test(line)));
  assert.equal(named.taken, undefined, "nothing was left out");
  const magic = await ai("request_roll", { kind: "saving_throw", characterId: gnome.id, ability: "wis", dc: 13, against: "none", reason: "a curse" }, gnome);
  assert.match(magic.taken, /magical true/);
  assert.ok(magic.conditionEffects.some((line) => /Gnome Cunning/.test(line)));
  const plainFear = await ai("request_roll", { kind: "saving_throw", characterId: gnome.id, ability: "wis", dc: 13, against: "none", reason: "the sight of the drop" }, gnome);
  assert.match(plainFear.taken, /magical false/);
});

await test("A character with no trait the fields answer has nothing taken for them, and neither has a roll at the console.", async () => {
  const check = await ai("request_roll", { kind: "skill_check", characterId: plain.id, skill: "survival", difficulty: "moderate", reason: REASONS[0] }, plain);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.taken, undefined);
  const save = await ai("request_roll", { kind: "saving_throw", characterId: plain.id, ability: "wis", dc: 13, reason: "the song" }, plain);
  assert.equal(save.ok, true, save.error);
  const consoleRoll = await world.invoke("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "survival", difficulty: "moderate", reason: "tracking" });
  assert.equal(consoleRoll.ok, true, consoleRoll.error);
  assert.equal(consoleRoll.taken, undefined);
});

await test("A binding charm's save counts as magic for Gnome Cunning with nothing said, and one said to be none does not.", async () => {
  world.dice(1, 20);
  const charm = await ai("set_condition", { characterId: gnome.id, condition: "charmed", saveAbility: "wis", saveDc: 13, rounds: 10 }, gnome);
  world.clearDice();
  assert.equal(charm.saved, true, `two dice, the higher kept: ${JSON.stringify(charm)}`);
  world.dice(1, 20);
  const plainly = await ai("set_condition", { characterId: gnome.id, condition: "restrained", saveAbility: "wis", saveDc: 13, rounds: 10, magical: false }, gnome);
  world.clearDice();
  assert.notEqual(plainly.saved, true, `one die, a 1: ${JSON.stringify(plainly)}`);
  world.patch(gnome.id, { conditions: [] });
});

await test("A blinded roller's Perception goes by ear when the call names no sense; named sight, it fails as the rules say; a roller who sees has nothing taken.", async () => {
  world.patch(plain.id, { conditions: ["blinded"] });
  const byEar = await ai("request_roll", { kind: "skill_check", characterId: plain.id, skill: "perception", difficulty: "moderate", reason: "le orme nel fango" }, plain);
  assert.equal(byEar.ok, true, byEar.error);
  assert.equal(byEar.autoFailed, undefined, JSON.stringify(byEar));
  assert.match(byEar.taken, /by hearing/);
  const failed = await ai("request_roll", { kind: "skill_check", characterId: plain.id, skill: "perception", difficulty: "moderate", by: "sight", reason: "le orme nel fango" }, plain);
  assert.equal(failed.autoFailed, true, JSON.stringify(failed));
  world.patch(plain.id, { conditions: [] });
  const seeing = await ai("request_roll", { kind: "skill_check", characterId: plain.id, skill: "perception", difficulty: "moderate", reason: "le orme nel fango" }, plain);
  assert.equal(seeing.ok, true, seeing.error);
  assert.equal(seeing.taken, undefined);
});

await test("A check_notice that names no hidden thing is settled at once for a Dungeon Delver: the reason's trap gives the feat, another thing does not.", async () => {
  const delver = world.addHero({ race: "human", class: "rogue", level: 3, feats: ["Dungeon Delver"] });
  world.patch(delver.id, { feats: ["Dungeon Delver"] });
  const trap = await ai("check_notice", { characterIds: [delver.id], dc: 30, reason: "a tripwire across the stair" }, delver);
  assert.equal(trap.ok, true, trap.error);
  assert.match(trap.taken, /about traps_and_secret_doors/);
  assert.ok(JSON.stringify(trap).includes("Dungeon Delver, +5"), JSON.stringify(trap));
  const other = await ai("check_notice", { characterIds: [delver.id], dc: 30, reason: "una lastra che suona vuota" }, delver);
  assert.equal(other.ok, true, other.error);
  assert.match(other.taken, /about none/);
  const named = await ai("check_notice", { characterIds: [delver.id], dc: 30, about: "traps_and_secret_doors", reason: "una lastra che suona vuota" }, delver);
  assert.ok(JSON.stringify(named).includes("Dungeon Delver, +5"), JSON.stringify(named));
  const plainNotice = await ai("check_notice", { characterIds: [plain.id], dc: 30, reason: "una lastra che suona vuota" }, plain);
  assert.equal(plainNotice.taken, undefined, plainNotice.error);
});

await test("A group check is rolled at once too: the ground is taken for the ranger among them, and named, the ranger tracks at advantage.", async () => {
  standAt("The Long Wood", "forest");
  const first = await ai("group_check", { skill: "survival", difficulty: "moderate", characterIds: [ranger.id, plain.id], reason: REASONS[1] }, ranger);
  assert.equal(first.ok, true, first.error);
  assert.equal(first.total, 2);
  assert.match(first.taken, /terrain forest \(The Long Wood\)/);
  const named = await ai("group_check", { skill: "survival", difficulty: "moderate", characterIds: [ranger.id, plain.id], about: "tracking", creature: "undead", terrain: "forest", reason: REASONS[1] }, ranger);
  assert.equal(named.ok, true, named.error);
  const rangerRoll = listRecentRolls(world.campaignId, 5).filter((roll) => roll.characterId === ranger.id).at(-1);
  assert.equal(d20Faces(rangerRoll).length, 2, "Favored Enemy: two d20s on the ranger's tracking");
  const plainOnly = await ai("group_check", { skill: "survival", difficulty: "moderate", characterIds: [plain.id], reason: REASONS[1] }, plain);
  assert.equal(plainOnly.ok, true, plainOnly.error);
  assert.equal(plainOnly.taken, undefined);
});

await test("An advantage claimed with its reason but no source is a circumstance of the story, or the help of the ally it names, and is rolled at once.", async () => {
  const faces = () => d20Faces(listRecentRolls(world.campaignId, 3).filter((roll) => roll.characterId === plain.id).at(-1)).length;
  const claim = (more) => ai("request_roll", { kind: "skill_check", characterId: plain.id, skill: "athletics", difficulty: "moderate", advantage: "advantage", reason: "spingere il goblin", ...more }, plain);
  world.dice(3, 18);
  const ruled = await claim({ advantageReason: "il goblin è impigliato nella tenda" });
  world.clearDice();
  assert.equal(ruled.ok, true, ruled.error);
  assert.match(ruled.taken, /advantageSource other/);
  assert.equal(faces(), 2, "the ruling's two d20s");
  const helped = await claim({ advantageReason: `${gnome.name} pushes beside them` });
  assert.equal(helped.ok, true, helped.error);
  assert.match(helped.taken, /advantageSource help/);
  const sourced = await claim({ advantageSource: "other", advantageReason: "il goblin è impigliato nella tenda" });
  assert.equal(sourced.taken, undefined);
  assert.equal(faces(), 2);
});

await test("GAME STATE names the fields a character's traits read, from the same keys the server fills, so a call can name them itself; a character with none gets no line.", () => {
  const cue = (sheet) => describeSheet(world.sheet(sheet.id), "player").split("\n").find((line) => line.includes("Their traits read these fields"));
  assert.match(cue(ranger) ?? "", /survival checks: about 'tracking', creature \(undead\)/);
  assert.match(cue(ranger) ?? "", /terrain 'forest'/);
  assert.match(cue(elf) ?? "", /saves: against 'charmed'/);
  assert.match(cue(gnome) ?? "", /INT, WIS, CHA saves: magical/);
  assert.equal(cue(plain), undefined);
});

await test("A ranger's Nature check they are not proficient in has no terrain taken: Natural Explorer needs the proficiency.", async () => {
  const out = await ai("request_roll", { kind: "skill_check", characterId: ranger.id, skill: "nature", difficulty: "moderate", about: "none", creature: "none", reason: "le erbe del sottobosco" }, ranger);
  assert.equal(out.ok, true, out.error);
  assert.equal(out.taken, undefined);
});

await test("Every circumstance a check can be about is read by a trait's key, so none is listed that changes nothing.", () => {
  const everything = {
    race: "dwarf",
    features: ["Favored Enemy (undead)", "Stonecunning", "Artificer's Lore", "Stone Camouflage", "Expert Forgery"].map((name) => ({ name, source: "race" })),
    feats: ["Actor", "Stalker", "Forest Denizen", "Floriographer", "Surgical Combatant", "Monster Hunter", "Crafting Expert", "Ace Driver"],
  };
  // A worn item's key too (Gloves of Thievery on a lock: item-check-riders.ts;
  // a Sharkskin Vest's swim, from the pack's text, issue #1416).
  const worn = [{ name: "Gloves of Thievery", qty: 1, equipped: true }, { name: "Sharkskin Vest", qty: 1, equipped: true }];
  const read = new Set([...heldCheckTraits(everything), ...heldFeatChecks(everything), ...itemCheckKeys(worn)].map((key) => key.about));
  // The genre classes' rows are trait keys too (Ear to the Ground, Blackmail
  // Files): authoredRows() holds the SRD subclasses' alone.
  for (const row of [...authoredRows(), ...GENRE_AUTHORED]) {
    for (const effect of row.entry.effects ?? []) {
      // A floor keyed to a circumstance is a key too (Ear for Deceit's "lies":
      // authored-effects-more.ts authoredFloorKeys).
      if ((effect.kind === "check_adv" || effect.kind === "check_floor") && effect.about) read.add(effect.about);
    }
  }
  assert.deepEqual(CHECK_ABOUT.filter((about) => !read.has(about)), []);
});

world.close();
finish();
