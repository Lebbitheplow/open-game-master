// Faults of SRD 5.1 class play, each staged through the tools the GM and the
// Hand call: the monk's palm, reroll and thrown-back missile, the bard's
// dice, the warlock's sight, pact and invocations, and what starts a turn.
//
// Every die that decides an assertion is fed: `t` from the clause rig feeds
// them in order, and the Hand's cards are dealt as the page deals them.
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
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

await finish();
