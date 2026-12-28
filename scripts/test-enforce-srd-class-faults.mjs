// Faults of SRD 5.1 class play, each staged through the tools the GM and the
// Hand call: the monk's palm, reroll and thrown-back missile, the bard's
// dice, the warlock's sight, pact and invocations, and what starts a turn.
//
// Every die that decides an assertion is fed: `t` from the clause rig feeds
// them in order, and the Hand's cards are dealt as the page deals them.
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { assert, clauseRig } from "./lib/sweep-clauses-srd-rig.mjs";
import { classFaultsHand } from "./lib/srd-class-faults-hand.mjs";

const { test, finish } = suite("test-enforce-srd-class-faults");
const rig = await clauseRig();
const hand = await classFaultsHand();
const worn = (...names) => names.map((name) => ({ name, qty: 1, equipped: true }));
const UNARMED = { weapon: "unarmed strike" };
const BOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const said = (roll) => JSON.stringify([roll?.detail, roll?.words, roll?.label, roll?.reason]);

const monk = (t, level, extra = {}) => t.hero({ class: "monk", level, ...extra, abilities: { str: 10, dex: 16, wis: 16, ...(extra.abilities ?? {}) } });
const openHand = (t, level, extra = {}) => monk(t, level, { subclass: "Way of the Open Hand", ...extra });

// ---- Monk ----

await test("Quivering Palm asks for an unarmed strike that hit this turn", async () => {
  for (const [what, faces, args, opens] of [
    ["an unarmed strike that missed", [2], UNARMED, false],
    ["a shortsword that hit", [15, 3], { weapon: "Shortsword" }, false],
    ["an unarmed strike that hit", [15, 3], UNARMED, true],
  ]) {
    const t = await rig.table();
    const who = openHand(t, 17, { equipment: worn("Shortsword") });
    const [foe] = await t.fight([who]);
    const swing = await t.swing(who, foe, faces, args);
    assert.equal(swing.ok, true, swing.error);
    const card = hand.deal(t, who).card("feature:ki:quivering-palm");
    assert.ok(card, "no Quivering Palm card");
    assert.equal(card.disabled === null, opens, `after ${what} the card says ${card.disabled}`);
    const palm = await t.use(who, "Quivering Palm", { targetEnemyId: foe.id });
    assert.equal(palm.ok, opens, `after ${what}: ${JSON.stringify(palm.error ?? palm.applied)}`);
    assert.equal(t.used(who, "ki"), opens ? 3 : 0);
    assert.equal(t.foeHas(foe, "quivering palm"), opens);
  }
});

await test("An unarmed strike of the last turn opens no Quivering Palm, and one creature's hit does not open another's", async () => {
  const t = await rig.table();
  const who = openHand(t, 17);
  const [foe, other] = await t.fight([who], { foes: 2 });
  await t.swing(who, foe, [15, 3], UNARMED);
  const wrong = await t.use(who, "Quivering Palm", { targetEnemyId: other.id });
  assert.equal(wrong.ok, false, "vibrations in a creature nobody hit");
  t.kit.nextRound?.();
  t.freshTurn();
  const late = await t.use(who, "Quivering Palm", { targetEnemyId: foe.id });
  assert.equal(late.ok, false, "vibrations a turn after the hit");
});

await test("An opportunity attack's unarmed hit opens Quivering Palm in that turn", async () => {
  const t = await rig.table();
  const who = openHand(t, 17);
  const [foe] = await t.fight([who]);
  t.foesTurn(foe);
  const walk = await t.invoke("move_token", { token: foe.id, x: 12, y: 5 }, [15, 3]);
  assert.equal(walk.ok, true, walk.error);
  assert.ok(t.enemy(foe).currentHp < 300, "the walk drew no opportunity attack that hit");
  const palm = await t.use(who, "Quivering Palm", { targetEnemyId: foe.id });
  assert.equal(palm.ok, true, palm.error);
});

await test("The Hand ends the vibrations: the action, a Constitution save, 0 hit points", async () => {
  const t = await rig.table();
  const who = openHand(t, 17);
  const [foe] = await t.fight([who]);
  assert.equal(hand.deal(t, who).card("feature:ki:quivering-palm:end"), null, "a card to end vibrations nobody has set");
  await t.swing(who, foe, [15, 3], UNARMED);
  const set = await hand.play(t, who, "feature:ki:quivering-palm", { aim: foe.id });
  assert.equal(set.ok, true, set.error);
  t.freshTurn();
  const dealt = hand.deal(t, who);
  const end = dealt.card("feature:ki:quivering-palm:end");
  assert.equal(end.disabled, null);
  assert.deepEqual(end.save, { ability: "CON", dc: 17 });
  const done = await hand.play(t, who, "feature:ki:quivering-palm:end", { aim: foe.id }, [3]);
  assert.equal(done.ok, true, done.error);
  assert.equal(t.enemy(foe).currentHp, 0);
});

await test("Diamond Soul rerolls a failed save under its own name, on a creature's turn", async () => {
  const t = await rig.table();
  const who = monk(t, 14);
  const [foe] = await t.fight([who]);
  t.foesTurn(foe);
  const failed = await t.roll(who, { kind: "saving_throw", ability: "wis", dc: 30 }, [3]);
  assert.equal(failed.ok, true, failed.error);
  assert.ok(hand.deal(t, who).card("feature:ki:diamond-soul"), "no Diamond Soul card");
  const out = await hand.play(t, who, "feature:ki:diamond-soul", {}, [12]);
  assert.equal(out.ok, true, out.error);
  assert.equal(t.used(who, "ki"), 1);
  const [reroll] = t.lastRolls(1);
  assert.match(said(reroll), /Diamond Soul/);
  assert.doesNotMatch(said(reroll) + JSON.stringify(out.result), /Indomitable|indomitable/);
});

await test("Empty Body is a card of the Hand: the action and 4 ki, invisible", async () => {
  const t = await rig.table();
  const who = monk(t, 18);
  await t.fight([who]);
  const out = await hand.play(t, who, "feature:ki:empty-body", {});
  assert.equal(out.ok, true, out.error);
  assert.equal(t.used(who, "ki"), 4);
  assert.ok(t.has(who, "invisible"));
  assert.equal(hand.deal(t, who).card("feature:ki:empty-body").spent, true, "the action is spent and the card stands open");
});

await test("The Hand throws a caught missile back for 1 ki", async () => {
  const t = await rig.table();
  const who = monk(t, 5);
  const [foe] = await t.fight([who]);
  t.kit.setEnemy(foe.id, { stats: { attacks: [BOW] } });
  t.kit.place(foe.id, 9, 5);
  t.foesTurn(foe);
  const shot = await t.strike(foe, who, [15, 1]);
  assert.equal(shot.ok, true, shot.error);
  const dealt = hand.deal(t, who);
  assert.ok(dealt.card(`reaction:deflect-missiles:${who.id}`), "no plain Deflect Missiles card");
  const out = await hand.play(t, who, `reaction:deflect-missiles-throw:${who.id}`, { aim: foe.id }, [10, 15, 4]);
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.throwBack?.hit, true, JSON.stringify(out.result));
  assert.equal(t.used(who, "ki"), 1);
  assert.equal(t.enemy(foe).currentHp, 300 - 7);
});

// ---- A save asked for while the enemies take their turns ----

// The player ends their turn: the pointer walks past the enemies to the next
// hero, whose turn is held while the enemies take theirs.
const enemiesDue = (t, who) => t.kit.endTurn(t.sheet(who).userId);
const { openSaves } = await import("../src/lib/dm/last-save.ts");
const recorded = (t) => openSaves(t.world.campaignId);
const watcher = (t) => t.hero({ class: "paladin", subclass: "Oath of the Watchers", level: 15, abilities: { cha: 16 } });

await test("A save asked for in the enemies' turns is put to the enemy whose turn it is, and Vigilant Rebuke answers it", async () => {
  const t = await rig.table();
  const who = watcher(t);
  const [foe, second] = await t.fight([who], { foes: 2 });
  enemiesDue(t, who);
  const first = t.world.encounter().order.find((entry) => [foe.id, second.id].includes(entry.enemyId)).enemyId;
  const made = await t.roll(who, { kind: "saving_throw", ability: "wis", dc: 5 }, [15]);
  assert.equal(made.ok, true, made.error);
  assert.deepEqual(recorded(t).map((save) => [save.forcer.id, save.success, save.ability]), [[first, true, "wis"]]);
  const out = await t.invoke("use_reaction", { characterId: who.id, feature: "Vigilant Rebuke" }, [4, 5]);
  assert.equal(out.ok, true, out.error);
  assert.equal(t.kit.enemy(first).currentHp, 300 - 12);
});

await test("Once the first enemy of the pass has acted, the save is the next one's", async () => {
  const t = await rig.table();
  const who = watcher(t);
  const foes = await t.fight([who], { foes: 2 });
  enemiesDue(t, who);
  const [first, next] = t.world.encounter().order.flatMap((entry) => foes.filter((foe) => foe.id === entry.enemyId));
  t.kit.place(first.id, 6, 5);
  const blow = await t.invoke("enemy_attack", { enemyId: first.id, targetCharacterId: who.id }, [2]);
  assert.equal(blow.ok, true, blow.error);
  await t.roll(who, { kind: "saving_throw", ability: "wis", dc: 5 }, [15]);
  assert.deepEqual(recorded(t).map((save) => save.forcer.id), [next.id]);
});

await test("With the player's own dice the save is recorded as it lands", async () => {
  const t = await rig.table({ gameSettings: { dicePolicy: "real_allowed" } });
  const who = watcher(t);
  const [foe] = await t.fight([who]);
  enemiesDue(t, who);
  hand.ownDice(t, who);
  const asked = await t.invoke("request_roll", { characterId: who.id, kind: "saving_throw", ability: "wis", dc: 5, reason: "test" });
  assert.equal(asked.ok, true, asked.error);
  assert.deepEqual(recorded(t), [], "recorded before the die is thrown");
  hand.land(t, [15]);
  assert.deepEqual(recorded(t).map((save) => [save.forcer.id, save.success, save.dc]), [[foe.id, true, 5]]);
});

await test("A save on the character's own turn still names nobody", async () => {
  const t = await rig.table();
  const who = watcher(t);
  await t.fight([who]);
  await t.roll(who, { kind: "saving_throw", ability: "wis", dc: 5 }, [15]);
  assert.deepEqual(recorded(t), []);
});

// ---- Bard ----

const DIE = "bardic inspiration (d8)";
const inspired = (t, who) => t.patch(who, { conditions: [DIE] });
const heldRolls = [
  ["a pass", 14, [], true],
  ["a roll the die cannot carry", 2, [], true],
  ["a roll the die carries", 9, [6], false],
];

await test("A companion spends the Bardic Inspiration die only on a roll it can carry", async () => {
  for (const kind of [{ kind: "saving_throw", ability: "int" }, { kind: "skill_check", skill: "arcana" }]) {
    for (const [what, face, more, kept] of heldRolls) {
      const t = await rig.table();
      const who = t.hero({ class: "fighter", level: 5, abilities: { int: 10 }, proficiencies: { saves: [], skills: [], expertise: [], languages: [], tools: [], armor: [], weapons: [] } });
      hand.companion(t, who);
      inspired(t, who);
      const rolled = await t.roll(who, { ...kind, dc: 12 }, [face, ...more]);
      assert.equal(rolled.ok, true, rolled.error);
      assert.equal(rolled.total, face + (more[0] ?? 0), `${what} (${kind.kind})`);
      assert.equal(t.has(who, DIE), kept, `${what}: the die is ${kept ? "spent" : "kept"}`);
    }
  }
});

await test("A companion whose player throws real dice spends it by the same rule as the roll lands", async () => {
  for (const [what, face, more, kept] of heldRolls) {
    const t = await rig.table({ gameSettings: { dicePolicy: "real_allowed" } });
    const who = t.hero({ class: "fighter", level: 5, abilities: { int: 10 } });
    hand.companion(t, who);
    hand.ownDice(t, who);
    inspired(t, who);
    const asked = await t.invoke("request_roll", { characterId: who.id, kind: "saving_throw", ability: "int", dc: 12, reason: "test" });
    assert.equal(asked.result.parked, true);
    hand.land(t, [face, ...more]);
    const [roll] = t.lastRolls(1);
    assert.equal(roll.total, face + (more[0] ?? 0), what);
    assert.equal(t.has(who, DIE), kept, `${what}: the die is ${kept ? "spent" : "kept"}`);
  }
});

const bard = (t, extra = {}) => t.hero({ class: "bard", subclass: "College of Lore", level: 5, abilities: { cha: 16, dex: 10, con: 10 }, spells: ["Healing Word"], ...extra });

await test("Cutting Words answers a hit on the bard: the card, and the die off the roll", async () => {
  const t = await rig.table();
  const who = bard(t, { ac: 15 });
  const [foe] = await t.fight([who]);
  t.foesTurn(foe);
  await t.strike(foe, who, [12, 4]);
  assert.equal(t.sheet(who).currentHp, 74, "the staging: 16 to hit against 15 for 6");
  const out = await hand.play(t, who, `reaction:cutting-words:${who.id}`, {}, [2]);
  assert.equal(out.ok, true, out.error);
  assert.equal(t.sheet(who).currentHp, 80, "16 less 2 misses");
  assert.equal(t.used(who, "bardic_inspiration"), 1);
});

await test("Cutting Words answers damage no attack came before: a creature's spell through a save", async () => {
  for (const [what, save, taken, back] of [["failed", 2, 12, 5], ["made, for half", 18, 6, 3]]) {
    const t = await rig.table();
    const who = bard(t);
    const friend = t.hero({ class: "fighter", level: 5, abilities: { dex: 10 } });
    const [foe] = await t.fight([who, friend]);
    t.foesTurn(foe);
    for (const victim of [who, friend]) {
      t.kit.freshRound();
      const cast = await t.invoke("cast_at_player", { characterId: victim.id, casterEnemyId: foe.id, saveAbility: "dex", dc: 14, damage: "3d6", damageType: "fire", halfOnSave: true }, [save, 6, 4, 2]);
      assert.equal(cast.ok, true, cast.error);
      assert.equal(t.sheet(victim).currentHp, 80 - taken, what);
    }
    const out = await hand.play(t, who, hand.deal(t, who).cards.find((card) => card.name === "Cutting Words" && card.answers?.characterId === friend.id), { aim: undefined }, [5]);
    assert.equal(out.ok, true, out.error);
    assert.equal(t.sheet(friend).currentHp, 80 - taken + back, `${what}: 12 less 5`);
    assert.equal(t.sheet(who).currentHp, 80 - taken, "another casting's dice were cut");
    const again = await t.invoke("use_reaction", { characterId: who.id, feature: "Cutting Words", targetCharacterId: friend.id });
    assert.equal(again.ok, false);
  }
});

await test("Cutting Words off an area's one damage roll helps everybody it caught, each by their share", async () => {
  const t = await rig.table();
  const who = bard(t);
  const friend = t.hero({ class: "fighter", level: 5, abilities: { dex: 10 } });
  const [foe] = await t.fight([who, friend]);
  t.foesTurn(foe);
  const blast = await t.invoke("aoe_damage", { casterEnemyId: foe.id, targets: `${who.id}, ${friend.id}`, damage: "3d6", type: "fire", saveAbility: "dex", dc: 14, halfOnSave: true, reason: "breath" }, [6, 5, 4, 2, 18]);
  assert.equal(blast.ok, true, blast.error);
  assert.deepEqual([t.sheet(who).currentHp, t.sheet(friend).currentHp].sort(), [65, 73], JSON.stringify(blast.rolled));
  const out = await t.invoke("use_reaction", { characterId: who.id, feature: "Cutting Words" }, [6]);
  assert.equal(out.ok, true, out.error);
  assert.deepEqual([t.sheet(who).currentHp, t.sheet(friend).currentHp].sort(), [71, 76]);
});

await test("Cutting Words has nothing to cut in harm no creature rolled", async () => {
  const t = await rig.table();
  const who = bard(t);
  await t.fight([who]);
  await t.damage(who, 10, "fire", { reason: "a burning beam" });
  assert.equal(hand.deal(t, who).cards.some((card) => card.name === "Cutting Words"), false);
  const out = await t.invoke("use_reaction", { characterId: who.id, feature: "Cutting Words" });
  assert.equal(out.ok, false);
  assert.equal(t.used(who, "bardic_inspiration"), 0);
});

// ---- Sight and light ----

const { getDatabase } = await import("../src/lib/db/core.ts");
const { upsertCurrentLocation, setLocationLinks } = await import("../src/lib/db/locations.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
// A pick is recorded after the sheet is made, as the builder does.
const picks = (t, who, ...names) => t.patch(who, { features: [...t.sheet(who).features, ...names.map((name) => ({ name, description: "" }))] });
const darkMap = (t, lights = []) => getDatabase().prepare("UPDATE battle_maps SET ambient = 'dark', outdoors = 0, lights_json = ? WHERE id = ?").run(JSON.stringify(lights), t.kit.map().id);
const bySight = { kind: "skill_check", skill: "perception", by: "sight", dc: 10 };
const seers = [["Devil's Sight", ["Invocation: Devil's Sight"], []], ["True Seeing", [], ["true seeing"]]];

await test("Off the board, one who sees in darkness makes a check by sight in a dark place", async () => {
  for (const [what, features, conditions] of [["plain eyes", [], []], ...seers]) {
    const t = await rig.table();
    const who = t.hero({ class: "warlock", level: 5 });
    picks(t, who, ...features);
    if (conditions.length) t.patch(who, { conditions });
    setLocationLinks(upsertCurrentLocation({ campaignId: t.world.campaignId, name: "The Crypt" }).id, { ambience: { bed: "crypt", music: "" } });
    const look = await t.roll(who, bySight, [12]);
    assert.equal(look.ok, true, look.error);
    assert.deepEqual(look.faces, what === "plain eyes" ? [] : [12], what);
  }
});

await test("On the board they see in ordinary darkness, for a check and through the fog of war", async () => {
  for (const [what, features, conditions] of [["plain eyes", [], []], ...seers]) {
    const t = await rig.table();
    const who = t.hero({ class: "warlock", level: 5 });
    picks(t, who, ...features);
    await t.fight([who]);
    if (conditions.length) t.patch(who, { conditions });
    darkMap(t);
    const look = await t.roll(who, bySight, [12]);
    assert.equal(look.ok, true, look.error);
    assert.deepEqual(look.faces, what === "plain eyes" ? [] : [12], what);
    const view = buildPlayerMapView(t.world.campaignId, t.sheet(who).userId);
    const far = 5 * t.kit.map().width + 15;
    assert.equal(view.visible.includes(far), what !== "plain eyes", `${what}: the square 50 feet off`);
  }
});

await test("One with Shadows works in the dim ring of a lamp and not in its bright light", async () => {
  // A torch at (12,5): bright to 20 feet, dim to 40.
  for (const [x, opens] of [[5, true], [9, false]]) {
    const t = await rig.table();
    const who = t.hero({ class: "warlock", level: 5 });
    picks(t, who, "Invocation: One with Shadows");
    await t.fight([who]);
    t.kit.place(who.id, x, 5);
    darkMap(t, [{ id: "lamp", x: 12, y: 5, brightRadius: 4, dimRadius: 8 }]);
    const card = hand.deal(t, who).named("One with Shadows")[0];
    assert.ok(card, "no card");
    assert.equal(card.disabled === null, opens, `at (${x},5) the card says ${card.disabled}`);
    const out = await t.use(who, "One with Shadows");
    assert.equal(out.ok, opens, out.error);
    assert.equal(t.has(who, "invisible"), opens);
  }
});

// ---- The warlock's Hand and pact ----

const pactCaster = (t, known = ["Hex"], extra = {}) =>
  t.hero({ class: "warlock", level: 5, equipment: worn("Component pouch"), spellcasting: { ability: "cha", slots: { 3: { max: 2, used: 0 } }, known, prepared: [], cantrips: [] }, ...extra, abilities: { cha: 18, ...(extra.abilities ?? {}) } });
const slotsUsed = (t, who) => t.sheet(who).spellcasting.slots[3].used;

await test("An invocation's at-will spells are on the Hand of a warlock who knows none of them, and play for no slot", async () => {
  const t = await rig.table();
  const who = pactCaster(t);
  picks(t, who, "Invocation: Armor of Shadows", "Invocation: Eldritch Sight", "Invocation: Fiendish Vigor", "Invocation: Chains of Carceri");
  const [foe] = await t.fight([who]);
  const slots = JSON.stringify(t.sheet(who).spellcasting);
  const { named, targets } = hand.deal(t, who);
  for (const spell of ["Mage Armor", "Detect Magic", "False Life", "Hold Monster"]) {
    assert.equal(named(spell).length, 1, `${spell}: ${named(spell).length} cards`);
    assert.equal(named(spell)[0].disabled, null, spell);
    assert.equal(named(spell)[0].resource, "Free · at will", spell);
  }
  assert.equal(named("Mage Armor")[0].target, "self", "Armor of Shadows is for the warlock alone");
  assert.ok(targets(named("Hold Monster")[0]).includes(foe.id));
  const out = await hand.play(t, who, "spell:mage armor");
  assert.equal(out.ok, true, out.error);
  assert.equal(t.has(who, "mage armor"), true);
  t.freshTurn();
  const sight = await t.invoke("use_spell_slot", { characterId: who.id, spell: "Detect Magic" });
  assert.equal(sight.ok, true, sight.error);
  assert.equal(JSON.stringify(t.sheet(who).spellcasting), slots, "a slot was spent");
});

await test("An invocation cast from a slot once a long rest is one card, the spell's, which spends both", async () => {
  const t = await rig.table();
  const who = pactCaster(t);
  picks(t, who, "Invocation: Thief of Five Fates");
  const [foe] = await t.fight([who]);
  const before = hand.deal(t, who);
  assert.equal(before.cards.some((card) => card.id.startsWith("feature:invocation_")), false, "a second card that only ticks the counter");
  assert.match(before.card("spell:bane").resource, /Uses 1\/1/);
  const out = await hand.play(t, who, "spell:bane", { aim: foe.id, choices: { shares: [foe.id] } }, [2]);
  assert.equal(out.ok, true, out.error);
  assert.equal(t.used(who, "invocation_thief_of_five_fates"), 1);
  assert.equal(slotsUsed(t, who), 1);
  t.freshTurn();
  assert.match(hand.deal(t, who).card("spell:bane").disabled ?? "open", /spent until a long rest/);
});

await test("An at-will invocation spares the slot of a warlock who has the spell on a list too, on themselves", async () => {
  const t = await rig.table();
  const who = pactCaster(t, ["Mage Armor"]);
  const friend = t.hero({ class: "fighter", level: 5 });
  picks(t, who, "Invocation: Armor of Shadows");
  const self = await t.invoke("cast_buff", { characterId: who.id, spell: "Mage Armor", targetCharacterIds: [who.id] });
  assert.equal(self.ok, true, self.error);
  assert.equal(slotsUsed(t, who), 0, "the slot paid for a casting at will");
  const other = await t.invoke("cast_buff", { characterId: who.id, spell: "Mage Armor", targetCharacterIds: [friend.id] });
  assert.equal(other.ok, true, other.error);
  assert.equal(slotsUsed(t, who), 1);
});

const SIMPLE = { weapons: ["simple"], armor: ["light"], tools: [], saves: [], skills: [], expertise: [], languages: [] };
const bladelock = (t, names, equipment = [{ name: "Longsword", qty: 1, equipped: true, pact: "bonded" }, { name: "Dagger", qty: 1, equipped: true }]) => {
  const who = t.hero({ class: "warlock", level: 5, proficiencies: SIMPLE, equipment, abilities: { str: 8, dex: 12, cha: 18 } });
  picks(t, who, "Pact Boon: Pact of the Blade", ...names);
  return who;
};

await test("The pact weapon's card shows the bonus the swing rolls: its proficiency and Hex Warrior's Charisma", async () => {
  // STR -1, proficiency +3, CHA +4.
  for (const [names, bonus] of [[[], 2], [["Hex Warrior"], 7]]) {
    const t = await rig.table();
    const who = bladelock(t, names);
    const [foe] = await t.fight([who]);
    const card = hand.deal(t, who).card("attack:longsword");
    assert.equal(card.toHit, bonus, `the card says ${card.toHit}`);
    const swing = await t.swing(who, foe, [12, 4], { weapon: "Longsword" });
    assert.equal(swing.ok, true, swing.error);
    assert.equal(swing.result.rolled, 12 + bonus, JSON.stringify(swing.result));

  }
});

await test("Thirsting Blade's second attack is the pact weapon's: no dagger, no shove, and none after a first attack with a dagger", async () => {
  const LONG = { weapon: "Longsword" };
  const KNIFE = { weapon: "Dagger" };
  for (const [what, first, second, opens] of [
    ["pact, pact", LONG, LONG, true],
    ["pact, dagger", LONG, KNIFE, false],
    ["dagger, pact", KNIFE, LONG, false],
  ]) {
    const t = await rig.table();
    const who = bladelock(t, ["Invocation: Thirsting Blade"]);
    const [foe] = await t.fight([who]);
    assert.equal((await t.swing(who, foe, [12, 4], first)).ok, true);
    const card = hand.deal(t, who).card(`attack:${second.weapon.toLowerCase()}`);
    assert.equal(card.disabled === null, opens, `${what}: the card says ${card.disabled}`);
    const swing = await t.swing(who, foe, [12, 4], second);
    assert.equal(swing.ok, opens, `${what}: ${swing.error}`);
    if (!opens) assert.match(swing.error, /Thirsting Blade/);
    if (opens) assert.equal((await t.swing(who, foe, [12, 4], LONG)).ok, false, "a third attack");
  }
  const t = await rig.table();
  const who = bladelock(t, ["Invocation: Thirsting Blade"]);
  const [foe] = await t.fight([who]);
  assert.equal((await t.swing(who, foe, [12, 4], LONG)).ok, true);
  const shove = await t.invoke("take_action", { characterId: who.id, action: "shove", targetEnemyId: foe.id }, [15, 2]);
  assert.equal(shove.ok, false, "a shove in place of the pact weapon's second attack");
  assert.equal((await t.swing(who, foe, [12, 4], LONG)).ok, true, "the refused shove took the pact weapon's attack");
});

await test("A fighter's Extra Attack still takes any weapon with Thirsting Blade beside it", async () => {
  const t = await rig.table();
  const who = t.hero({ class: "fighter", level: 10, classes: [{ id: "fighter", subclass: "", level: 5 }, { id: "warlock", subclass: "", level: 5 }], equipment: [{ name: "Longsword", qty: 1, equipped: true, pact: "bonded" }, { name: "Dagger", qty: 1, equipped: true }] });
  picks(t, who, "Pact Boon: Pact of the Blade", "Invocation: Thirsting Blade");
  t.patch(who, { features: [...t.sheet(who).features, { name: "Extra Attack", description: "" }] });
  const [foe] = await t.fight([who]);
  assert.equal((await t.swing(who, foe, [12, 4], { weapon: "Dagger" })).ok, true);
  const second = await t.swing(who, foe, [12, 4], { weapon: "Dagger" });
  assert.equal(second.ok, true, second.error);
});

await test("Every word of the pact's cards goes through the reader's language", async () => {
  const marked = (key, vars = {}) => `<${key.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "")}>`;
  for (const equipment of [undefined, []]) {
    const t = await rig.table();
    const who = bladelock(t, [], equipment);
    await t.fight([who]);
    const cards = hand.deal(t, who, marked).cards.filter((card) => card.id.startsWith("feature:pact-of-the-blade"));
    assert.ok(cards.length, "no pact card");
    for (const card of cards) {
      assert.equal(card.engineName, card.id.endsWith("dismiss") ? "Pact of the Blade (dismiss)" : "Pact of the Blade");
      for (const [field, words] of Object.entries({ name: card.name, dice: card.dice, rules: card.rules, range: card.range, roll: card.roll, ...(card.choice ? { label: card.choice.label } : {}) })) {
        assert.match(words, /^<.*>$/, `${card.id} ${field}: ${words}`);
      }
    }
  }
});

// ---- What the Hand shows of a roll ----

const { previewAdvantage } = await import("../src/lib/battlemap/hand-odds.ts");

await test("A Heavy weapon in Small hands shows its disadvantage, and the roll has it on the turn and off it", async () => {
  // The bundled list's own halfling: a plain "halfling" is a row of the content pack.
  for (const [race, features, small] of [["lightfoot_halfling", [], true], ["human", [], false], ["owlfolk", [{ name: "Size (Small)", source: "race" }], true]]) {
    const t = await rig.table();
    const who = t.hero({ class: "fighter", level: 1, race, equipment: worn("Greatsword") });
    if (features.length) t.patch(who, { features: [...t.sheet(who).features, ...features] });
    const [foe] = await t.fight([who]);
    const dealt = hand.deal(t, who);
    const card = dealt.card("attack:greatsword");
    assert.equal(previewAdvantage(card, dealt.chip(foe.id), []).advantage, small ? "disadvantage" : "none", `${race}: the preview`);
    assert.equal(/Small wielder: disadvantage/.test(card.description), small, `${race}: ${card.description}`);
    const swing = await t.swing(who, foe, small ? [15, 3, 2, 2] : [15, 2, 2], { weapon: "Greatsword" });
    assert.equal(swing.ok, true, swing.error);
    assert.equal(swing.result.hit, !small, `${race}: the roll`);
    t.foesTurn(foe);
    const walk = await t.invoke("move_token", { token: foe.id, x: 12, y: 5 }, small ? [18, 3, 2, 2] : [18, 2, 2]);
    assert.equal(walk.ok, true, walk.error);
    assert.equal(t.enemy(foe).currentHp < (small ? 300 : 300 - swing.result.damage), !small, `${race}: the opportunity attack`);
  }
});

// ---- Reflexive Resistance and a drake the damage dropped ----

const REFLEX = "Reflexive Resistance";
const drakeOf = (t, who) => t.sheet(who).pets.find((pet) => pet.kind === "drake");
// A Drakewarden of 15 with the drake out at this many hit points, on a creature's turn.
const drakewarden = async (t, hp, { ridden = false } = {}) => {
  const who = t.hero({ class: "ranger", subclass: "Drakewarden", level: 15, abilities: { wis: 16 } });
  const out = await t.invoke("summon_pet", { characterId: who.id, kind: "drake", form: "drake", essence: "fire" });
  assert.equal(out.ok, true, out.error);
  const [foe] = await t.fight([who]);
  if (ridden) {
    const up = await t.invoke("mount_up", { characterId: who.id, mount: drakeOf(t, who).name });
    assert.equal(up.ok, true, up.error);
  }
  t.patch(who, { pets: t.sheet(who).pets.map((pet) => ({ ...pet, hp })) });
  t.foesTurn(foe);
  return who;
};
const reflexCard = (t, who) => hand.deal(t, who).named(REFLEX)[0];
const { getMounts } = await import("../src/lib/db/mounts.ts");

await test("Reflexive Resistance saves a drake that half the damage would have left standing", async () => {
  const t = await rig.table();
  const who = await drakewarden(t, 10);
  const name = drakeOf(t, who).name;
  const hurt = await t.invoke("apply_damage", { characterId: who.id, petName: name, amount: 15, type: "slashing" });
  assert.equal(hurt.ok, true, hurt.error);
  assert.equal(drakeOf(t, who), undefined, "the drake is gone");
  const card = reflexCard(t, who);
  assert.ok(card, "no card for the damage that dropped the drake");
  const out = await hand.play(t, who, card.id);
  assert.equal(out.ok, true, out.error);
  assert.equal(drakeOf(t, who)?.hp, 10 - 7);
  assert.equal(t.used(who, "sub_reflexive_resistance"), 1);
  assert.equal(reflexCard(t, who), undefined, "the damage is answered");
});

await test("Reflexive Resistance offers nothing for a drake half the damage drops too", async () => {
  const t = await rig.table();
  const who = await drakewarden(t, 7);
  await t.invoke("apply_damage", { characterId: who.id, petName: drakeOf(t, who).name, amount: 15, type: "slashing" });
  assert.equal(drakeOf(t, who), undefined);
  assert.equal(reflexCard(t, who), undefined);
  const out = await t.invoke("use_reaction", { characterId: who.id, feature: REFLEX, petName: "Drake" });
  assert.equal(out.ok, false, "the reaction was spent on a drake it cannot save");
  assert.equal(t.used(who, "sub_reflexive_resistance"), 0);
});

await test("A drake saved under its rider carries them still, for the one reaction", async () => {
  const t = await rig.table();
  const who = await drakewarden(t, 10, { ridden: true });
  const { name } = drakeOf(t, who);
  await t.invoke("apply_damage", { characterId: who.id, petName: name, amount: 15, type: "slashing" });
  assert.equal(getMounts(t.world.campaignId)[who.id], undefined, "the rider came down");
  assert.ok(t.world.encounter().reactionsUsed.includes(who.id), "landing on their feet took their reaction");
  const card = reflexCard(t, who);
  assert.equal(card?.disabled, null, card ? card.disabled : "no card");
  const out = await hand.play(t, who, card.id);
  assert.equal(out.ok, true, out.error);
  assert.equal(drakeOf(t, who)?.hp, 3);
  assert.equal(getMounts(t.world.campaignId)[who.id]?.name, name);
  assert.ok(t.world.encounter().reactionsUsed.includes(who.id));
});

// ---- The Chain Master's invocations ----

const { owedBondLines } = await import("../src/lib/dm/pet-build.ts");
const chained = async (t, names, foes = 1) => {
  const who = pactCaster(t, ["Hex", "Find Familiar"], { level: 5, gold: 10, abilities: { cha: 20 } });
  picks(t, who, "Pact Boon: Pact of the Chain", ...names.map((name) => `Invocation: ${name}`));
  const bound = await t.invoke("cast_buff", { characterId: who.id, spell: "Find Familiar", variant: "quasit" });
  assert.equal(bound.ok, true, bound.error);
  const [foe] = await t.fight([who], foes);
  return { who, foe };
};
const claw = (t, who, foe, faces) => t.invoke("pet_attack", { characterId: who.id, targetEnemyId: foe.id, attack: "Claws" }, faces);

await test("Investment of the Chain Master: a bonus action bids the familiar strike, with a magical blow and the warlock's save DC", async () => {
  const t = await rig.table();
  const { who, foe } = await chained(t, ["Investment of the Chain Master"]);
  t.kit.setEnemy(foe.id, { stats: { resist: "bludgeoning, piercing, and slashing from nonmagical attacks" } });
  // A hit for 1d4 + 3, and a 10 on the save: past the quasit's DC 10, short of the warlock's 16.
  const out = await claw(t, who, foe, [15, 2, 10, 4, 4]);
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.economy, /bonus action/);
  const budget = t.world.encounter().turnBudget;
  assert.equal(budget.bonusUsed, true);
  assert.equal(budget.actionUsed, false, "the warlock's own action went with it");
  assert.match(JSON.stringify(out.result.onHit), /fails the CON save \(1\d vs DC 16\)/);
  assert.ok(300 - t.enemy(foe).currentHp >= 5, `the resistant creature halved a magical claw: ${JSON.stringify(out.result)}`);
  // Its reaction is still the pact's: one of the warlock's own attacks forgone.
  const again = await claw(t, who, foe, [2]);
  assert.equal(again.ok, true, again.error);
  assert.match(again.result.economy, /in place of one of/);
  assert.equal((await claw(t, who, foe, [2])).ok, false, "a third attack in one turn");
});

await test("Without the investment a familiar still strikes only for one of the warlock's attacks, by its own DC", async () => {
  const t = await rig.table();
  const { who, foe } = await chained(t, []);
  const out = await claw(t, who, foe, [15, 2, 10, 4, 4]);
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.economy, /in place of one of/);
  assert.equal(t.world.encounter().turnBudget.bonusUsed, false);
  assert.match(JSON.stringify(out.result.onHit), /vs DC 10\)/);
});

await test("GAME STATE says what Voice of the Chain Master gives a warlock whose familiar is out", async () => {
  const t = await rig.table();
  const { who } = await chained(t, ["Voice of the Chain Master"]);
  const [line, ...rest] = owedBondLines(t.sheet(who)).filter((entry) => /Chain Master/.test(entry));
  assert.match(line ?? "", /perceive through its senses and speak through it in their own voice, at any distance on the same plane/);
  assert.equal(rest.length, 0);
  t.patch(who, { pets: [] });
  assert.ok(!owedBondLines(t.sheet(who)).some((entry) => /telepathy/.test(entry)));
});

// ---- A creature sent through hell is not here ----

const { saveZones } = await import("../src/lib/dm/zone-store.ts");
const { zoneTurnStart } = await import("../src/lib/dm/zone-triggers.ts");

await test("Nothing reaches a creature Hurl Through Hell sent away, from any door, and the Hand offers it to nobody", async () => {
  const t = await rig.table();
  const fiend = t.hero({ class: "warlock", subclass: "The Fiend", level: 14, abilities: { cha: 18, str: 16 }, equipment: worn("Mace") });
  picks(t, fiend, "Hurl Through Hell");
  const wizard = t.hero({ class: "wizard", level: 9, spellcasting: { ability: "int", slots: { 3: { max: 3, used: 0 } }, known: [], prepared: ["Fireball", "Magic Missile"], cantrips: ["Fire Bolt"] }, equipment: worn("Component pouch") });
  const keeper = t.hero({ class: "fighter", level: 5, abilities: { str: 16 } });
  const [foe] = await t.fight([fiend, wizard, keeper]);
  assert.ok(hand.deal(t, wizard).targets(hand.deal(t, wizard).named("Fire Bolt")[0]).includes(foe.id), "the rig: Fire Bolt has no target");
  const hit = await t.swing(fiend, foe, [15, 3], { weapon: "Mace", hurlThroughHell: true });
  assert.equal(hit.ok, true, hit.error);
  assert.ok(t.foeHas(foe, "hurled through hell"));
  const { currentHp } = t.enemy(foe);
  const bound = await t.invoke("summon_pet", { characterId: keeper.id, kind: "other", form: "wolf", name: "Patch" });
  assert.equal(bound.ok, true, bound.error);
  t.kit.place(keeper.id, 6, 6);
  const doors = [
    [wizard, "cast_at_enemy", { characterId: wizard.id, spell: "Magic Missile", targetEnemyId: foe.id }],
    [wizard, "pc_attack", { characterId: wizard.id, spell: "Fire Bolt", targetEnemyId: foe.id }],
    [wizard, "aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", targets: foe.id }],
    [keeper, "pet_attack", { characterId: keeper.id, targetEnemyId: foe.id, petName: "Patch" }],
    [keeper, "take_action", { characterId: keeper.id, action: "shove", targetEnemyId: foe.id }],
    [keeper, "take_action", { characterId: keeper.id, action: "help", targetCharacterId: fiend.id, targetEnemyId: foe.id }],
    [keeper, "pc_attack", { characterId: keeper.id, weapon: "unarmed strike", targetEnemyId: foe.id }],
  ];
  for (const [who, tool, args] of doors) {
    t.kit.giveTurn(who.id);
    const out = await t.invoke(tool, args, [15, 5, 5, 5, 5, 5, 5, 5, 5]);
    assert.equal(out.ok, false, `${tool} ${args.action ?? args.spell ?? ""} reached it: ${JSON.stringify(out.result)}`);
    assert.match(out.error, /lower planes|out of reach/, `${tool}: ${out.error}`);
  }
  // Standing fire where it vanished burns nothing.
  const map = t.kit.map();
  const cells = [5 * map.width + 6];
  saveZones(map.id, [{ id: "fire", spell: "Wall of Fire", casterId: wizard.id, casterKind: "pc", casterName: wizard.name, origin: { x: 6, y: 5 }, cells, concentration: false, castRound: 1, slotLevel: 4, dc: 14 }]);
  zoneTurnStart(t.world.campaign(), t.world.encounter(), [foe.id]);
  assert.equal(t.enemy(foe).currentHp, currentHp, "the wall burned a creature in the lower planes");
  const dealt = hand.deal(t, wizard);
  assert.ok(!dealt.targets(dealt.named("Fire Bolt")[0]).includes(foe.id), "the aim bar offers it");
});

await test("A creature back from the lower planes can be struck again", async () => {
  const t = await rig.table();
  const wizard = t.hero({ class: "wizard", level: 9, spellcasting: { ability: "int", slots: {}, known: [], prepared: [], cantrips: ["Fire Bolt"] }, equipment: worn("Component pouch") });
  const [foe] = await t.fight([wizard]);
  t.kit.setEnemy(foe.id, { conditions: ["hurled through hell"] });
  const cast = () => t.invoke("pc_attack", { characterId: wizard.id, spell: "Fire Bolt", targetEnemyId: foe.id }, [15, 5, 5]);
  assert.equal((await cast()).ok, false);
  t.kit.setEnemy(foe.id, { conditions: [] });
  const out = await cast();
  assert.equal(out.ok, true, out.error);
});

const { patchEnemyConditions, saveEncounter } = await import("../src/lib/db/encounters.ts");
// Each held by the spell named, cast by the other side.
const holdBoth = (t, friend, foe, condition, spell) => {
  t.patch(friend, { conditions: [condition], conditionMeta: { [condition]: { spell, source: foe.id } } });
  patchEnemyConditions(foe.id, [condition], { [condition]: { spell, source: friend.id } });
};

await test("Dispel Magic ends a sphere or a prison that stands on the board, and reaches nobody banished or in a maze", async () => {
  for (const [condition, spell, ends] of [
    ["enclosed", "Resilient Sphere", true],
    ["imprisoned (burial)", "Imprisonment", true],
    ["banished", "Banishment", false],
    ["mazed", "Maze", false],
  ]) {
    const t = await rig.table();
    const wizard = t.hero({ class: "wizard", level: 20, spells: ["Dispel Magic"], slotMax: [4, 3, 3, 3, 3, 2, 2, 1, 2] });
    const friend = t.hero({ class: "fighter", level: 5 });
    const [foe] = await t.fight([wizard, friend]);
    holdBoth(t, friend, foe, condition, spell);
    const cast = { characterId: wizard.id, spell: "Dispel Magic", level: 9 };
    const onFriend = await t.invoke("cast_buff", { ...cast, targetCharacterIds: [friend.id] });
    t.freshTurn();
    const onFoe = await t.invoke("cast_at_enemy", { ...cast, targetEnemyId: foe.id });
    for (const out of [onFriend, onFoe]) assert.equal(out.ok, ends, `${spell}: ${out.error ?? JSON.stringify(out.result)}`);
    assert.deepEqual([t.has(friend, condition), t.foeHas(foe, condition)], [!ends, !ends], spell);
    assert.equal(t.sheet(wizard).spellcasting.slots[9].used, ends ? 2 : 0, "a refused casting spends nothing");
  }
});

await test("A creature that is away harms nobody here either, and two on the Ethereal Plane reach each other", async () => {
  for (const condition of ["enclosed", "mazed", "ethereal"]) {
    const t = await rig.table();
    const who = t.hero({ class: "fighter", level: 5 });
    const [foe] = await t.fight([who]);
    t.kit.setEnemy(foe.id, { conditions: [condition] });
    t.foesTurn(foe);
    const breath = await t.invoke("aoe_damage", { casterEnemyId: foe.id, characterIds: [who.id], damage: "2d6", type: "fire", saveAbility: "dex", dc: 14, reason: "breath" }, [2, 3, 3]);
    assert.equal(breath.ok, false, `${condition}: its breath came through`);
    assert.equal(t.sheet(who).currentHp, 80, condition);
  }
  const t = await rig.table();
  const cleric = t.hero({ class: "cleric", level: 9, spells: ["Healing Word"] });
  const friend = t.hero({ class: "fighter", level: 5 });
  await t.fight([cleric, friend]);
  t.patch(friend, { currentHp: 20, conditions: ["ethereal"] });
  const heal = () => t.invoke("heal", { characterId: friend.id, casterId: cleric.id, spell: "Healing Word", amount: 5 }, [4]);
  assert.equal((await heal()).ok, false, "a heal crossed the planes");
  t.patch(cleric, { conditions: ["ethereal"] });
  const beside = await heal();
  assert.equal(beside.ok, true, beside.error);
});

await test("The Hand offers no heal for a banished ally, and still offers the caster", async () => {
  const t = await rig.table();
  const cleric = t.hero({ class: "cleric", level: 9, spells: ["Healing Word"] });
  const friend = t.hero({ class: "fighter", level: 5 });
  await t.fight([cleric, friend]);
  const offered = () => {
    const dealt = hand.deal(t, cleric);
    return dealt.targets(dealt.named("Healing Word")[0]);
  };
  assert.deepEqual(offered().sort(), [cleric.id, friend.id].sort());
  t.patch(friend, { conditions: ["banished"] });
  assert.deepEqual(offered(), [cleric.id]);
});

// ---- What starts a turn, on the first turn of a fight ----

// A fight as the console opens it: `ahead` puts the foes' count before the
// heroes', and nothing gives anybody the floor by hand.
const open = (t, { ahead = false, foes = 1, ...args } = {}) =>
  t.world.beginFight([{ monster: "goblin", count: foes }], {
    enemyFace: ahead ? 20 : 1,
    heroFaces: Object.fromEntries(t.world.sheets().map((entry, at) => [entry.id, (ahead ? 10 : 20) - at])),
    ...args,
  });
const champion = (t, currentHp) => {
  const who = t.hero({ class: "fighter", level: 18, subclass: "Champion" });
  t.patch(who, { currentHp });
  return who;
};

await test("Survivor heals on the first turn of a fight, whoever goes first", async () => {
  for (const [ahead, hp, now] of [[false, 30, 37], [true, 30, 37], [false, 41, 41], [false, 0, 0]]) {
    const t = await rig.table();
    const who = champion(t, hp);
    t.hero({ name: "Friend" });
    await open(t, { ahead });
    assert.equal(t.sheet(who).currentHp, now, `${hp} hit points, ${ahead ? "a goblin" : "the hero"} first`);
  }
  // A second champion's turn has not come: theirs starts when the first ends.
  const t = await rig.table();
  const first = champion(t, 30);
  const second = champion(t, 30);
  await open(t);
  assert.deepEqual([t.sheet(first).currentHp, t.sheet(second).currentHp], [37, 30]);
  t.kit.endTurn(t.sheet(first).userId);
  assert.deepEqual([t.sheet(first).currentHp, t.sheet(second).currentHp], [37, 37]);
});

await test("A surprised party's lost round starts their turns too, and round 2 starts them again", async () => {
  const t = await rig.table();
  const who = champion(t, 10);
  await open(t, { surprised: "party" });
  assert.equal(t.world.encounter().round, 2);
  assert.equal(t.sheet(who).currentHp, 24, "one Survivor for the lost turn, one for round 2's");
});

await test("A foe its first turn burned to death is not told to act", async () => {
  const { resetInitiative } = await import("../src/lib/dm/initiative.ts");
  for (const surprised of [false, true]) {
    const t = await rig.table();
    const who = t.hero({ class: "fighter", level: 5 });
    await open(t, { ahead: true, foes: 2 });
    const [burning, other] = t.world.enemies();
    t.kit.setEnemy(burning.id, { currentHp: 1, conditions: ["burning"] });
    t.world.dice(20, 20);
    resetInitiative(t.world.campaign());
    if (surprised) saveEncounter({ ...t.world.encounter(), surprisedIds: [who.id] });
    const rolled = await t.roll(who, { kind: "initiative" }, [2]);
    assert.equal(rolled.ok, true, rolled.error);
    assert.equal(t.enemy(burning).status, "dead");
    const said = JSON.stringify(rolled.out.result);
    assert.match(said, new RegExp(`${other.displayName} acts (first|now)`));
    assert.doesNotMatch(said, new RegExp(`${burning.displayName} (and|acts?|each|comes?) `));
  }
});

await test("Shield cast at a foe ahead of them ends as their first turn begins, and the reaction is back", async () => {
  const t = await rig.table();
  const who = t.hero({ class: "wizard", level: 5, spells: ["Shield"], cantrips: ["Fire Bolt"] });
  await open(t, { ahead: true });
  const [foe] = t.world.enemies();
  t.kit.place(who.id, 5, 5);
  t.kit.place(foe.id, 6, 5);
  const held = await t.invoke("pc_attack", { characterId: who.id, targetEnemyId: foe.id, spell: "Fire Bolt" }, [15, 4]);
  assert.equal(held.ok, false, "a hero acts before the foe ahead of them has");
  const hit = await t.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: who.id }, [12, 3]);
  assert.equal(hit.ok, true, hit.error);
  const shield = await t.invoke("use_reaction", { characterId: who.id, feature: "Shield" });
  assert.equal(shield.ok, true, shield.error);
  assert.ok(t.has(who, "shielded"), "the Shield is up");
  assert.ok(t.world.encounter().reactionsUsed.includes(who.id));
  t.kit.handOnEnemies();
  assert.equal(t.has(who, "shielded"), false, "the Shield runs on through its caster's turn");
  assert.equal(t.world.encounter().reactionsUsed.includes(who.id), false, "the reaction is still spent");
});

await test("Heroism gives its temporary hit points on the first turn, and a rage begun before the fight outlives it", async () => {
  const t = await rig.table();
  const bard = t.hero({ class: "bard", level: 5, spells: ["Heroism"], abilities: { cha: 16 } });
  const who = t.hero({ class: "barbarian", level: 5 });
  const cast = await t.invoke("cast_buff", { characterId: bard.id, spell: "Heroism", targetCharacterIds: [bard.id] });
  assert.equal(cast.ok, true, cast.error);
  const rage = await t.use(who, "Rage");
  assert.equal(rage.ok, true, rage.error);
  await open(t);
  assert.equal(t.sheet(bard).tempHp, 3);
  assert.ok(t.has(who, "raging"), "nobody's turn had ended, and the rage was asked what fed it");
});

// ---- Spells with a range of Self ----

await test("A creature's Self spell is cast on nobody else: no save, no damage and no teleport under its name", async () => {
  const knows = (spell) => ({ spells: [spell], spellcasting: { ability: "int", dc: 15, attack: 7, casterLevel: 18, slots: { 1: 3, 2: 3, 4: 3, 6: 3 }, spells: [{ name: spell, level: null }] } });
  const area = { saveAbility: "wis", dc: 15, damage: "2d6" };
  const sent = { ...area, condition: "stunned" };
  for (const spell of ["Misty Step", "Shield", "Fire Shield", "Disguise Self"]) {
    const t = await rig.table();
    const who = t.hero({ level: 5 });
    const [foe, other] = await t.fight([who], { foes: 2, foe: knows(spell) });
    t.foesTurn(foe);
    for (const [tool, args] of [
      ["cast_at_player", { characterId: who.id, ...sent }],
      ["aoe_damage", { characterIds: [who.id], ...area }],
      ["aoe_damage", { enemyIds: [other.id], ...area }],
    ]) {
      const cast = await t.invoke(tool, { casterEnemyId: foe.id, spell, ...args }, [2, 3, 3]);
      assert.equal(cast.ok, false, `${spell} by ${tool}: ${JSON.stringify(cast.result)}`);
      assert.match(cast.error, /range of Self/);
    }
    assert.equal(t.sheet(who).currentHp, 80);
    assert.equal(t.has(who, "stunned"), false);
    assert.equal(t.enemy(foe).currentHp, 300);
    // Nothing was spent: its action is still there.
    const club = await t.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: who.id }, [16, 4]);
    assert.equal(club.ok, true, club.error);
  }
});

await test("A creature's Misty Step moves its caster alone, and a spell that turns on others still does", async () => {
  const t = await rig.table();
  const who = t.hero({ level: 5 });
  const [foe, other] = await t.fight([who], { foes: 2, foe: { spells: ["Misty Step", "Eyebite"], spellcasting: { ability: "int", dc: 15, attack: 7, casterLevel: 18, slots: { 2: 3, 6: 3 }, spells: [{ name: "Misty Step", level: 2 }, { name: "Eyebite", level: 6 }] } } });
  t.foesTurn(foe);
  // By the AI's own door: a person moves any token by hand.
  const gm = await aiEngine(t.world);
  const step = (token, x) => gm.invoke("move_token", { token, x, y: 9, teleport: true, casterEnemyId: foe.id, spell: "Misty Step" });
  for (const [id, x] of [[who.id, 9], [other.id, 14]]) {
    const moved = await step(id, x);
    assert.equal(moved.ok, false, "it moved another");
    assert.match(moved.error, /moves only its caster/);
  }
  const own = await step(foe.id, 9);
  assert.equal(own.ok, true, own.error);
  const eye = await t.invoke("cast_at_player", { characterId: who.id, casterEnemyId: foe.id, spell: "Eyebite" }, [2]);
  assert.equal(eye.ok, true, eye.error);
  assert.ok(t.has(who, "unconscious"));
});

await test("A hero's Self spell strikes nobody else either, and costs no slot when it is aimed at one", async () => {
  for (const spell of ["Misty Step", "Disguise Self"]) {
    const t = await rig.table();
    const who = t.hero({ class: "wizard", level: 9, spells: [spell] });
    const [foe] = await t.fight([who]);
    const at = { characterId: who.id, casterCharacterId: who.id, spell, saveAbility: "wis", damage: "2d6", condition: "stunned" };
    const one = await t.invoke("cast_at_enemy", { ...at, targetEnemyId: foe.id }, [2, 3, 3]);
    const area = await t.invoke("aoe_damage", { casterCharacterId: who.id, spell, saveAbility: "wis", damage: "2d6", enemyIds: [foe.id] }, [2, 3, 3]);
    for (const cast of [one, area]) {
      assert.equal(cast.ok, false, `${spell}: ${JSON.stringify(cast.result)}`);
      assert.match(cast.error, /range of Self/);
    }
    assert.equal(t.enemy(foe).currentHp, 300);
    assert.deepEqual(Object.values(t.sheet(who).spellcasting.slots).map((slot) => slot.used), [0, 0, 0, 0, 0]);
  }
});

await finish();
