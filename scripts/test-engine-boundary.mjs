// The engine-boundary contract and the guard's ruling.
//
// The narration is read by a model in the table's language (src/lib/dm/
// claims.ts), which returns what it states as claims; the reading of hedges,
// quoted dialogue, negation, metaphor and attempts is that reader's job and
// is measured against a real model (the rule-10 evidence), not here. What is
// pinned here, deterministically, is everything after it: the turn's ground
// truth read from its tool results, and the ruling on which claims contradict
// it. The ruling is biased toward false negatives exactly as before:
// ambiguous creatures, mixed swings and any number the engine produced are
// never contradicted.
import assert from "node:assert/strict";

const {
  ENGINE_BOUNDARY_RULES,
  ENGINE_BOUNDARY_CHECK,
  fakeEncounterPrompt,
  buildCorrectionPrompt,
  collectExchanges,
  fightAnnounced,
  fightEnded,
  fleeingFoes,
  guardOutcomes,
  normalizeCreatureName,
  resolveOutcomes,
  ruleClaims,
  unrolledBlow,
  unrolledBlowAt,
  unrolledBlowPrompt,
  unrolledDamagePrompt,
  unrolledEnemyBlowPrompt,
  unrolledFigure,
  unendedFightPrompt,
  unfledFoePrompt,
} = await import("../src/lib/dm/engine-boundary.ts");
const { FIGHT_BEGUN_NOTE, THIS_FIGHT_HEADING } = await import("../src/lib/prompt-boundary.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

// One assistant message carrying every tool call, then one tool result each,
// exactly as src/lib/dm/turn.ts assembles a turn's conversation.
function conversationOf(calls) {
  const toolCalls = calls.map((call, index) => ({
    id: `call-${index}`,
    type: "function",
    function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
  }));
  return [
    { role: "system", content: "system prompt" },
    { role: "user", content: "[Kara | attempt] I swing at the goblin." },
    { role: "assistant", content: "", tool_calls: toolCalls },
    ...calls.map((call, index) => ({
      role: "tool",
      tool_call_id: `call-${index}`,
      content: JSON.stringify(call.result ?? { ok: true }),
    })),
  ];
}

// The ruling on what a reader claimed, against these calls' results.
function rule(claims, calls, live = null) {
  return ruleClaims(claims, guardOutcomes(conversationOf(calls), live, "english"));
}

// Claims as the reader returns them once checked (src/lib/dm/claims-logic.ts).
const about = (kind, target, quote = `${kind} ${target}`) => ({ kind, target, quote });
const amount = (value, of = "damage") => ({ kind: "amount", value, of, quote: `${value} ${of}` });
const cast = (caster, spell) => ({ kind: "cast", caster, spell, quote: `${caster} casts ${spell}` });

const kinds = (found) => found.map((entry) => entry.kind).sort();

// Realistic result payloads, shaped exactly like the engines produce them.
const attackMissed = {
  name: "pc_attack",
  args: { characterId: "c1", targetEnemyId: "e1", weapon: "longsword" },
  result: {
    attacker: "Kara",
    weapon: "longsword",
    rolled: 9,
    vsAc: 15,
    target: "Goblin 1",
    hit: false,
    note: "The attack misses; narrate the miss.",
  },
};
const attackHit = {
  name: "pc_attack",
  args: { characterId: "c1", targetEnemyId: "e1", weapon: "longsword" },
  result: {
    attacker: "Kara",
    weapon: "longsword",
    rolled: 17,
    vsAc: 15,
    target: "Goblin 1",
    hit: true,
    damage: 6,
    damageType: "slashing",
    ok: true,
    name: "Goblin 1",
    hp: "3/9",
    health: "badly wounded",
    note: "The server already applied this damage to Goblin 1.",
  },
};
const ogreWounded = {
  name: "damage_enemy",
  args: { enemyId: "e2", amount: 12 },
  result: { ok: true, name: "Ogre", hp: "47/59", health: "wounded" },
};
const ogreSlain = {
  name: "damage_enemy",
  args: { enemyId: "e2", amount: 60 },
  result: { ok: true, name: "Ogre", hp: "0/59", health: "slain", dead: true },
};
const enemyHitKara = {
  name: "enemy_attack",
  args: { enemyId: "e1", targetCharacterId: "c1" },
  result: {
    attack: "Scimitar",
    vsAc: 16,
    target: "Kara",
    swings: [{ rolled: 18, hit: true, damage: 5 }],
    hit: true,
    totalDamage: 5,
    damageType: "slashing",
    targetHp: "9/24",
  },
};

// ---------------------------------------------------------------------------
// Part 1: the contract block
// ---------------------------------------------------------------------------

test("the contract names every engine-owned fact family", () => {
  for (const owned of [
    "Dice outcomes",
    "Hit and miss",
    "Damage numbers",
    "HP and death",
    "Spell slots and resources",
    "Conditions and durations",
    "XP and level",
    "Gold and inventory",
  ]) {
    assert.ok(ENGINE_BOUNDARY_RULES.includes(owned), `contract is missing "${owned}"`);
  }
  assert.ok(ENGINE_BOUNDARY_RULES.startsWith("ENGINE BOUNDARY"));
});

test("the contract carries no em dashes and promises the check separately", () => {
  assert.ok(!ENGINE_BOUNDARY_RULES.includes("—"));
  assert.ok(!ENGINE_BOUNDARY_CHECK.includes("—"));
  // The promise that the server verifies the prose lives apart from the
  // contract so a table with the guard off is never told a lie.
  assert.ok(!ENGINE_BOUNDARY_RULES.includes("compares your finished narration"));
  assert.ok(ENGINE_BOUNDARY_CHECK.includes("compares your finished narration"));
});

test("the correction prompt states the truth, the wrong clause, and no tools", () => {
  const prompt = buildCorrectionPrompt([
    { kind: "hit", detail: "the attack on Goblin 1 MISSED", clause: "the blade hits the goblin" },
  ]);
  assert.ok(prompt.includes("the attack on Goblin 1 MISSED"));
  assert.ok(prompt.includes("the blade hits the goblin"));
  assert.ok(prompt.includes("Do not call any tool"));
  assert.ok(!prompt.includes("—"));
});

// ---------------------------------------------------------------------------
// Part 2: reading the turn's ground truth
// ---------------------------------------------------------------------------

test("exchanges pair each tool call with the result that answered it", () => {
  const exchanges = collectExchanges(conversationOf([attackHit, ogreWounded]));
  assert.equal(exchanges.length, 2);
  assert.equal(exchanges[0].name, "pc_attack");
  assert.equal(exchanges[0].result.hit, true);
  assert.equal(exchanges[1].name, "damage_enemy");
  assert.equal(exchanges[1].result.name, "Ogre");
});

test("a parked call keeps a null result instead of borrowing another's", () => {
  const conversation = [
    {
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "a", type: "function", function: { name: "pc_attack", arguments: "{}" } },
        { id: "b", type: "function", function: { name: "damage_enemy", arguments: "{}" } },
      ],
    },
    { role: "tool", tool_call_id: "b", content: JSON.stringify({ ok: true, name: "Ogre" }) },
  ];
  const exchanges = collectExchanges(conversation);
  assert.equal(exchanges[0].result, null);
  assert.equal(exchanges[1].result.name, "Ogre");
});

test("resumed-turn results with no matching call id are still read", () => {
  const conversation = [
    { role: "tool", content: JSON.stringify({ ok: true, name: "Ogre", hp: "47/59" }) },
  ];
  const outcomes = resolveOutcomes(collectExchanges(conversation), null, "english");
  assert.equal(outcomes.creatures.get("ogre").hp, 47);
});

test("names normalize to what a narrator would actually write", () => {
  assert.equal(normalizeCreatureName("Goblin 1", "english"), "goblin");
  assert.equal(normalizeCreatureName("the Ogre", "english"), "ogre");
  assert.equal(normalizeCreatureName("Goblin A", "english"), "goblin");
  assert.equal(normalizeCreatureName("Bugbear Chief", "english"), "bugbear chief");
});

test("resolved outcomes carry attacks, hit points, numbers, and spells", () => {
  const outcomes = resolveOutcomes(
    collectExchanges(
      conversationOf([
        attackHit,
        { name: "use_spell_slot", args: { characterId: "c2", level: 3, spell: "Fireball" }, result: { ok: true, slot: "level 3: 1/2 left" } },
      ]),
    ),
    null,
    "english",
  );
  assert.equal(outcomes.attacks.get("goblin").hit, true);
  assert.equal(outcomes.creatures.get("goblin").hp, 3);
  assert.equal(outcomes.creatures.get("goblin").dead, false);
  assert.ok(outcomes.numbers.has(6));
  assert.ok(outcomes.numbers.has(17));
  assert.ok(outcomes.spells.has("fireball"));
});

test("an errored tool result contributes no ground truth", () => {
  const outcomes = resolveOutcomes(
    collectExchanges(
      conversationOf([
        { name: "use_spell_slot", args: { spell: "Fireball", level: 1 }, result: { error: "no slot" } },
      ]),
    ),
    null,
    "english",
  );
  assert.equal(outcomes.spells.size, 0);
  assert.equal(outcomes.toolResultCount, 0);
});

test("what each character spent is named by any tool's own arguments; refused and parked calls spent nothing", () => {
  const exchanges = collectExchanges(
    conversationOf([
      { name: "use_resource", args: { characterId: "c1", resource: "Hexblade's Curse", targetEnemyId: "e1", reason: "the cleric mocked her" }, result: { ok: true, resource: "Hexblade's Curse" } },
      { name: "use_item", args: { characterId: "c2", item: "Potion of Healing" }, result: { ok: true, healed: 7 } },
      { name: "take_action", args: { characterId: "c2", action: "hide", bonus: true }, result: { ok: true } },
      { name: "use_reaction", args: { characterId: "c3", feature: "Slow Fall" }, result: { ok: true } },
      { name: "use_resource", args: { characterId: "c3", resource: "Rage" }, result: { error: "no uses left" } },
      { name: "set_scene", args: { title: "The crypt" }, result: { ok: true } },
      { name: "use_resource", args: { characterId: "c4", resource: "Wild Shape", form: "dire wolf", formHp: 37 }, result: { ok: true } },
      { name: "take_action", args: { characterId: "c4", action: " ", bonus: true }, result: { ok: true } },
    ]),
  );
  // A physical-dice attack parked: no result came back.
  exchanges.push({ name: "pc_attack", arguments: JSON.stringify({ characterId: "c3", weapon: "Greataxe" }), result: null });
  assert.deepEqual(resolveOutcomes(exchanges, null, "english").spends, [
    { characterId: "c1", name: "Hexblade's Curse" },
    { characterId: "c2", name: "Potion of Healing" },
    { characterId: "c2", name: "hide" },
    { characterId: "c3", name: "Slow Fall" },
    { characterId: "c4", name: "Wild Shape / dire wolf" },
  ]);
});

test("a reaction spell use_reaction cast is accounted; the enemy spell a Counterspell names is not", () => {
  const outcomes = resolveOutcomes(
    collectExchanges(
      conversationOf([
        { name: "use_reaction", args: { characterId: "c2", feature: "Shield" }, result: { ok: true } },
        { name: "use_reaction", args: { characterId: "c2", feature: "Counterspell", targetEnemyId: "e1", spell: "Fireball" }, result: { ok: true } },
        { name: "use_reaction", args: { characterId: "c2", feature: "Hellish Rebuke" }, result: { error: "no reaction left" } },
      ]),
    ),
    null,
    "english",
  );
  assert.deepEqual([...outcomes.spells].sort(), ["counterspell", "shield"]);
  assert.deepEqual(ruleClaims([{ kind: "cast", caster: "Mira", spell: "shield", quote: "Mira casts Shield" }], outcomes), []);
  assert.equal(ruleClaims([{ kind: "cast", caster: "Mira", spell: "fireball", quote: "Mira casts Fireball" }], outcomes).length, 1);
});

// A call carrying a declaration's parts (pc_attack's attacks, cast_at_enemy's
// targets) is read part by part, each as the one-part call it stands for.
const missedPart = { targetEnemyId: "e1", weapon: "longsword" };
const partsMissed = {
  name: "pc_attack",
  args: { characterId: "c1", endTurn: true, attacks: [missedPart, { targetEnemyId: "e9", weapon: "longsword" }] },
  result: { attacks: [attackMissed.result, { error: "The ogre is already dead.", retry: true }] },
};

test("a miss inside a call's parts is read: a hit claimed on it is caught, with no live turn to fall back on", () => {
  const found = rule([about("hit", "goblin", "the blade bites the goblin")], [partsMissed]);
  assert.deepEqual(kinds(found), ["hit"]);
  // The refused part landed nothing on the creature it named.
  const live = { enemies: [{ id: "e9", name: "Ogre", hp: 59, maxHp: 59, status: "alive" }] };
  assert.deepEqual(kinds(rule([about("hit", "ogre")], [partsMissed], live)), ["hit"]);
  const outcomes = resolveOutcomes(collectExchanges(conversationOf([partsMissed])), null, "english");
  assert.deepEqual(outcomes.spends, [{ characterId: "c1", name: "longsword" }], "the parts' one spend is named once");
});

test("a spell cast in a call's parts is accounted, and a refused part's spell is not", () => {
  const outcomes = resolveOutcomes(
    collectExchanges(
      conversationOf([
        {
          name: "pc_attack",
          args: { characterId: "c2", attacks: [{ targetEnemyId: "e1", spell: "Scorching Ray", level: 2 }, { targetEnemyId: "e2", spell: "Scorching Ray", level: 2 }] },
          result: { attacks: [{ ...attackHit.result, weapon: "Scorching Ray" }, { ...attackMissed.result, weapon: "Scorching Ray", target: "Goblin 2" }] },
        },
        {
          name: "cast_at_enemy",
          args: { characterId: "c3", spell: "Hold Person", level: 3, targets: [{ targetEnemyId: "e3" }, { targetEnemyId: "e4" }] },
          result: { targets: [{ error: "The bandit is already dead.", retry: true }, { ok: true, target: "Bandit 2" }] },
        },
        {
          name: "pc_attack",
          args: { characterId: "c4", attacks: [{ targetEnemyId: "e1", spell: "Guiding Bolt" }] },
          result: { error: "The goblin is already dead.", retry: true },
        },
      ]),
    ),
    null,
    "english",
  );
  assert.deepEqual([...outcomes.spells].sort(), ["hold person", "scorching ray"]);
  assert.deepEqual(ruleClaims([{ kind: "cast", caster: "Iris", spell: "scorching ray", quote: "Iris casts Scorching Ray" }], outcomes), []);
});

// ---------------------------------------------------------------------------
// Part 3: the ruling catches real contradictions
// ---------------------------------------------------------------------------

test("a hit claimed on a resolved miss is caught", () => {
  const found = rule([about("hit", "goblin", "Kara's blade hits the goblin")], [attackMissed]);
  assert.deepEqual(kinds(found), ["hit"]);
  assert.ok(found[0].detail.includes("MISSED"));
  assert.equal(found[0].clause, "Kara's blade hits the goblin");
});

test("a miss claimed on a resolved hit is caught", () => {
  assert.deepEqual(kinds(rule([about("miss", "goblin")], [attackHit])), ["miss"]);
});

test("a death claimed against live hit points is caught", () => {
  const found = rule([about("dies", "ogre")], [ogreWounded]);
  assert.deepEqual(kinds(found), ["death"]);
  assert.ok(found[0].detail.includes("47/59"));
});

test("a character claimed down while still up is caught", () => {
  const found = rule([about("downed", "kara")], [enemyHitKara]);
  assert.deepEqual(kinds(found), ["death"]);
  assert.ok(found[0].detail.includes("9/24"));
});

test("per-victim rows inside an area effect are read as creature state", () => {
  const fireball = {
    name: "aoe_damage",
    args: { spell: "Fireball", enemyIds: ["e1"], characterIds: ["c1"] },
    result: {
      ok: true,
      damageRolled: 24,
      dc: 15,
      saveAbility: "dex",
      results: [
        { target: "Goblin 1", save: 8, success: false, damage: 24, hp: "0/9", dead: true },
        { target: "Kara", save: 17, success: true, damage: 12, hp: "12/24" },
      ],
    },
  };
  // The goblin really died; only the claim about Kara contradicts the rows.
  assert.deepEqual(rule([about("dies", "goblin")], [fireball]), []);
  assert.deepEqual(kinds(rule([about("downed", "kara")], [fireball])), ["death"]);
});

test("a damage figure no die produced is caught", () => {
  const found = rule([amount(11)], [attackHit]);
  assert.deepEqual(kinds(found), ["number"]);
  assert.ok(found[0].detail.includes("11 damage"));
  // The rewrite is asked for words, so the real figure does not take the
  // wrong one's place (issue #1092).
  assert.match(found[0].detail, /tell the harm in words, with no figure$/);
  assert.match(rule([amount(11, "healing")], [attackHit])[0].detail, /tell the healing in words, with no figure$/);
});

test("a leveled spell cast with nothing spent is caught", () => {
  const found = rule([cast("Lyra", "fireball")], [attackHit]);
  assert.deepEqual(kinds(found), ["spell"]);
  assert.ok(found[0].detail.includes("Lyra casts fireball"));
});

test("several contradictions all surface, once each", () => {
  const found = rule(
    [about("hit", "goblin", "first"), amount(11), about("hit", "goblin", "again")],
    [attackMissed],
  );
  assert.deepEqual(kinds(found), ["hit", "number"]);
});

test("a hit on an attack the engine refused, and a kill with no call, are caught against the live encounter", () => {
  const live = { enemies: [{ id: "e1", name: "Goblin 1", hp: 7, maxHp: 7, status: "alive" }] };
  const refused = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e1", weapon: "longsword" },
    result: { error: "Kara is 30 ft from Goblin 1 and cannot reach them." },
  };
  assert.deepEqual(kinds(rule([about("hit", "goblin")], [refused], live)), ["hit"]);
  assert.deepEqual(kinds(rule([about("dies", "goblin")], [], live)), ["death"]);
  // In a running fight a figure needs a roll behind it, tool or none.
  assert.deepEqual(kinds(rule([amount(14)], [], live)), ["number"]);
});

// Play-test 2026-12-18: Kara's crossbow shot was refused (a shield in her
// other hand), and the prose fired the bolt anyway: "Ein Pfeil pfeift durch
// die Luft, aber das Goblin weicht im letzten Moment aus." A refused attack
// rolled nothing, so a miss told on it is a shot that never happened.
test("a miss told on an attack the engine refused is caught: no attack was rolled", () => {
  const live = { enemies: [{ id: "e1", name: "Goblin 1", hp: 7, maxHp: 7, status: "alive" }] };
  const refused = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e1", weapon: "light crossbow" },
    result: { error: "Kara holds a shield; the Light Crossbow needs two hands." },
  };
  const found = rule([about("miss", "goblin")], [refused], live);
  assert.deepEqual(kinds(found), ["miss"]);
  assert.match(found[0].detail, /refused/);
  // A retried shot that missed is the truth then.
  const missed = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e1", weapon: "light crossbow" },
    result: { attacker: "Kara", target: "Goblin 1", rolled: 6, vsAc: 13, hit: false },
  };
  assert.deepEqual(rule([about("miss", "goblin")], [refused, missed], live), []);
  // The rewrite is told what to tell instead of the shot.
  assert.match(found[0].detail, /could not be made.*no hit and no miss$/);
});

// A spell that asks a save answers no hit or miss, so a refusal before it
// stayed the only fact about its target: the flames the second call rolled
// were sent back as a blow nothing rolled, hit or miss, and a narrator that
// cannot unsay what the dice did has the sentence cut.
test("a refused cast that was then cast, or sent through the other tool, is no refused attack", () => {
  const live = { enemies: [{ id: "e1", name: "Goblin 1", hp: 2, maxHp: 7, status: "alive" }] };
  const refused = {
    name: "cast_at_enemy",
    args: { characterId: "c1", targetEnemyId: "e1", spell: "Sacred Flame", level: 1 },
    result: { error: "Sacred Flame is a cantrip: leave level out.", retry: true },
  };
  const saved = {
    name: "cast_at_enemy",
    args: { characterId: "c1", targetEnemyId: "e1", spell: "Sacred Flame" },
    result: { spell: "Sacred Flame", caster: "Kara", target: "Goblin 1", dc: 13, saved: true, damage: 0, targetHp: "7/7" },
  };
  const burned = {
    name: "cast_at_enemy",
    args: { characterId: "c1", targetEnemyId: "e1", spell: "Sacred Flame" },
    result: { spell: "Sacred Flame", caster: "Kara", target: "Goblin 1", dc: 13, saved: false, damage: 5, targetHp: "2/7" },
  };
  assert.deepEqual(rule([about("miss", "goblin")], [refused, saved], live), [], "the goblin that saved was told dodging the flame");
  assert.deepEqual(rule([about("hit", "goblin")], [refused, burned], live), [], "the goblin that failed its save was told burned");
  const blast = {
    name: "aoe_damage",
    args: { spell: "Burning Hands", enemyIds: ["e1"] },
    result: { ok: true, damageRolled: 5, dc: 13, saveAbility: "dex", results: [{ target: "Goblin 1", save: 8, success: false, damage: 5, hp: "2/7" }] },
  };
  assert.deepEqual(rule([about("hit", "goblin")], [{ ...refused, args: { ...refused.args, spell: "Burning Hands" } }, blast], live), []);
  // The refusal alone is still the fact, for the spell as for the swing.
  assert.deepEqual(kinds(rule([about("hit", "goblin")], [refused], live)), ["hit"]);
  assert.deepEqual(kinds(rule([about("miss", "goblin")], [refused], live)), ["miss"]);
});

test("a hit on one of two same-named enemies is caught when nothing hit either of them", () => {
  // Qwen3.6-35B at Q2 on a BC-250: Avery's swing at Bandit 2 was refused as
  // out of reach, and the prose drove the shortsword into "his side" anyway.
  const live = {
    enemies: [
      { id: "e1", name: "Bandit 1", hp: 12, maxHp: 12, status: "alive" },
      { id: "e2", name: "Bandit 2", hp: 12, maxHp: 12, status: "alive" },
    ],
  };
  const refused = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e2", weapon: "shortsword" },
    result: { error: "Avery is 35 ft from Bandit 2, out of melee reach (5 ft)." },
  };
  assert.deepEqual(kinds(rule([about("hit", "bandit")], [refused], live)), ["hit"]);
  // One of them really was hit: which one the prose means cannot be told, so
  // the clause stands.
  const hitOne = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e1", weapon: "shortsword" },
    result: { attacker: "Avery", target: "Bandit 1", rolled: 17, vsAc: 12, hit: true, damage: 5, hp: "7/12" },
  };
  assert.deepEqual(rule([about("hit", "bandit")], [refused, hitOne], live), []);
});

test("a corpse from an earlier turn does not stand in for its living namesake", () => {
  // The live table of 2026-12-12: Sprite 2 lay dead from the round before, a
  // mace blow on Sprite 1 that no call rolled was told as a kill, and it
  // stood with Sprite 1 alive on the board.
  const live = {
    enemies: [
      { id: "e1", name: "Sprite 1", hp: 1, maxHp: 2, status: "alive" },
      { id: "e2", name: "Sprite 2", hp: 0, maxHp: 2, status: "dead" },
    ],
  };
  const ended = { name: "end_turn", args: { characterId: "c1" }, result: { ok: true, nextTurn: "Vex", round: 2 } };
  const found = rule([about("hit", "sprite"), about("dies", "sprite")], [ended], live);
  assert.deepEqual(kinds(found), ["death", "hit"]);
  assert.match(found.find((entry) => entry.kind === "hit").detail, /no attack on Sprite 1 was rolled this turn/);
  assert.match(found.find((entry) => entry.kind === "death").detail, /Sprite 1 is alive at 1\/2 HP, but the narration kills it/);
  // Killed by a call of this very turn: the death told is that one's, and the
  // clause stands as it did.
  const kill = {
    name: "pc_attack",
    args: { characterId: "c1", targetEnemyId: "e2", weapon: "mace" },
    result: { attacker: "Sera", target: "Sprite 2", rolled: 18, vsAc: 15, hit: true, damage: 4, hp: "0/2", dead: true },
  };
  assert.deepEqual(rule([about("hit", "sprite"), about("dies", "sprite")], [kill], live), []);
  // With every one of the name dead, a blow told on it is a blow on nobody, as before.
  const corpses = { enemies: live.enemies.map((enemy) => ({ ...enemy, hp: 0, status: "dead" })) };
  assert.deepEqual(rule([about("hit", "sprite"), about("dies", "sprite")], [ended], corpses), []);
});

// ---------------------------------------------------------------------------
// Part 4: the ruling's deliberate false negatives
// ---------------------------------------------------------------------------

test("claims that agree with the dice are no contradiction", () => {
  assert.deepEqual(rule([about("miss", "goblin")], [attackMissed]), []);
  assert.deepEqual(rule([about("hit", "goblin"), amount(6)], [attackHit]), []);
  assert.deepEqual(rule([about("dies", "ogre")], [ogreSlain]), []);
});

test("summed damage across two hits is allowed", () => {
  const second = {
    ...attackHit,
    result: { ...attackHit.result, rolled: 19, damage: 5, hp: "1/9" },
  };
  assert.deepEqual(rule([amount(11)], [attackHit, second]), []);
});

test("d20 totals do not inflate the allowed damage figures", () => {
  // A roll total is allowed on its own (a deliberate false negative), but it
  // must not join the subset sums, or a busy round would allow almost any
  // two-digit figure.
  const d20 = {
    name: "request_roll",
    args: { characterId: "c1", kind: "skill_check", skill: "athletics" },
    result: { total: 18, dice: [], dc: 15, success: true },
  };
  assert.deepEqual(kinds(rule([amount(24)], [d20, attackHit])), ["number"]);
});

test("a number the engine produced anywhere is allowed", () => {
  // 17 was the attack roll, not the damage. Allowing it is a deliberate false
  // negative: mistaking a real number for an invented one is the worse error.
  assert.deepEqual(rule([amount(17)], [attackHit]), []);
});

test("with no numeric ground truth a figure is not checked", () => {
  const bookkeepingOnly = {
    name: "move_party",
    args: { name: "The Cellar" },
    result: { ok: true, location: "The Cellar", note: "Recorded." },
  };
  assert.deepEqual(rule([amount(30)], [bookkeepingOnly]), []);
});

test("two creatures sharing a name make a blow on it unattributable, and a death only when one of them could be the one meant", () => {
  const goblinTwoHit = {
    ...attackHit,
    result: { ...attackHit.result, target: "Goblin 2", name: "Goblin 2", hp: "4/9" },
  };
  assert.deepEqual(rule([about("hit", "goblin")], [attackMissed, goblinTwoHit]), []);
  // Every goblin this turn's calls touched still stands, so whichever the
  // prose means, it is not dead (the drowned sailors, below).
  assert.deepEqual(kinds(rule([about("dies", "goblin")], [attackMissed, goblinTwoHit])), ["death"]);
  const goblinTwoKilled = { ...attackHit, result: { ...attackHit.result, target: "Goblin 2", name: "Goblin 2", hp: "0/9", dead: true } };
  assert.deepEqual(rule([about("dies", "goblin")], [attackMissed, goblinTwoKilled]), [], "one of them died: the claim may be that one");
});

test("a Multiattack whose swings disagree is never checked", () => {
  const mixed = {
    ...enemyHitKara,
    result: {
      ...enemyHitKara.result,
      multiattack: "2 attacks",
      swings: [
        { rolled: 8, hit: false },
        { rolled: 18, hit: true, damage: 5 },
      ],
    },
  };
  assert.deepEqual(rule([about("miss", "kara"), about("hit", "kara")], [mixed]), []);
});

test("a creature the turn actually killed can be claimed dead", () => {
  assert.deepEqual(rule([about("dies", "ogre")], [ogreSlain]), []);
  // Even when an earlier result in the same turn showed it alive.
  assert.deepEqual(rule([about("dies", "ogre")], [ogreWounded, ogreSlain]), []);
});

test("a spell whose slot was spent, or that a ritual or another tool accounted for, is no contradiction", () => {
  const slot = {
    name: "use_spell_slot",
    args: { characterId: "c2", level: 3, spell: "Fireball" },
    result: { ok: true, slot: "level 3: 1/2 left" },
  };
  assert.deepEqual(rule([cast("Lyra", "fireball")], [slot]), []);
  const ritual = {
    name: "use_spell_slot",
    args: { characterId: "c2", spell: "Detect Magic", ritual: true },
    result: { ok: true, note: "Detect Magic cast as a ritual: no slot spent." },
  };
  assert.deepEqual(rule([cast("Lyra", "detect magic")], [ritual]), []);
  const buff = {
    name: "cast_buff",
    args: { characterId: "c2", spell: "Bless", level: 1 },
    result: { ok: true, applied: "bless", rounds: 10 },
  };
  assert.deepEqual(rule([cast("Lyra", "bless")], [buff]), []);
});

test("a decorated spell name in the tool call still accounts for the cast", () => {
  // Models write "Hunter's Mark" with either apostrophe and tack the slot level
  // onto the name; none of that means the slot went unspent.
  const curly = {
    name: "use_spell_slot",
    args: { characterId: "c2", level: 1, spell: "Hunter’s Mark" },
    result: { ok: true, slot: "level 1: 3/4 left" },
  };
  assert.deepEqual(rule([cast("Avery", "hunter's mark")], [curly]), []);
  const decorated = {
    name: "cast_at_enemy",
    args: { characterId: "c2", spell: "Fireball (3rd level)", enemyIds: ["e1"] },
    result: { ok: true, damage: 21 },
  };
  assert.deepEqual(rule([cast("Avery", "fireball")], [decorated]), []);
});

test("a claim about a creature the turn knows nothing of is not checked", () => {
  assert.deepEqual(rule([about("dies", "dragon"), about("hit", "dragon")], [attackHit]), []);
  assert.deepEqual(rule([], [attackMissed]), []);
});

test("a fight start and a roll ask are not the guard's to rule on", () => {
  assert.deepEqual(
    rule([{ kind: "fight_start", quote: "Roll initiative!" }, { kind: "roll_ask", character: "all", check: "initiative", quote: "Roll initiative!" }], [attackHit]),
    [],
  );
});

// ---------------------------------------------------------------------------
// Part 5: fights announced, and blows landed, in prose alone
// ---------------------------------------------------------------------------

test("a fight announced is a fight_start claim", () => {
  assert.equal(fightAnnounced([{ kind: "fight_start", quote: "Roll for initiative!" }]), true);
  assert.equal(fightAnnounced([about("hit", "goblin")]), false);
  assert.equal(fightAnnounced([]), false);
});

test("the fake-encounter correction quotes what read as a fight, says what to call and what not to restate, and lets the model say nobody attacked", () => {
  const prompt = fakeEncounterPrompt([{ kind: "fight_start", quote: "jabbing a thick finger at Bram's purse." }]);
  assert.match(prompt, /\("jabbing a thick finger at Bram's purse\."\)/);
  assert.match(prompt, /start_encounter/);
  assert.match(prompt, /no encounter exists/);
  assert.match(prompt, /If nobody has attacked anyone, call no tool and give the same narration again/);
  assert.match(prompt, /encounter panel/);
});

test("a fight ended in prose is a fight_end claim (issue 1316)", () => {
  assert.equal(fightEnded([{ kind: "fight_end", quote: "The exercise is stopped." }]), true);
  assert.equal(fightEnded([{ kind: "fight_start", quote: "Roll initiative!" }]), false);
  assert.equal(fightEnded([]), false);
});

test("the unended-fight correction quotes the end, names end_encounter and a truce for a fight called off, and lets the model keep the fight on", () => {
  const prompt = unendedFightPrompt([{ kind: "fight_end", quote: "The exercise is stopped." }]);
  assert.match(prompt, /\("The exercise is stopped\."\)/);
  assert.match(prompt, /never called end_encounter, so the encounter is still running/);
  assert.match(prompt, /truce when both sides stop or it is called off/);
  assert.match(prompt, /victory only when every foe is beaten/);
  assert.match(prompt, /If the fight is not over, call no tool and tell the moment again with the fight still on/);
});

test("a foe run off in prose names the foes still standing under its key, and none that fell or fled", () => {
  const live = {
    enemies: [
      { id: "g1", name: "Goblin 1", hp: 7, maxHp: 7, status: "alive" },
      { id: "g2", name: "Goblin 2", hp: 0, maxHp: 7, status: "alive" },
      { id: "w1", name: "Wolf", hp: 11, maxHp: 11, status: "alive" },
      { id: "o1", name: "Orc", hp: 15, maxHp: 15, status: "fled" },
    ],
  };
  const flees = (target) => ({ kind: "flees", target, quote: `the ${target} runs` });
  assert.deepEqual(fleeingFoes([flees("goblin")], live, "english"), [{ name: "Goblin 1", enemyIds: ["g1"], quote: "the goblin runs" }]);
  assert.deepEqual(fleeingFoes([flees("orc")], live, "english"), []);
  assert.deepEqual(fleeingFoes([flees("wolf"), flees("wolf")], live, "english").map((foe) => foe.enemyIds), [["w1"]]);
  assert.deepEqual(fleeingFoes([flees("goblin")], { enemies: [...live.enemies, { id: "g3", name: "Goblin 3", hp: 7, maxHp: 7, status: "alive" }] }, "english")[0].enemyIds, ["g1", "g3"]);
  assert.deepEqual(fleeingFoes([flees("goblin")], null, "english"), []);
  assert.deepEqual(fleeingFoes([{ kind: "fight_end", quote: "It is over." }], live, "english"), []);
});

test("the unfled-foe correction quotes the going, names enemy_flees and its rules, and lets the foe stay", () => {
  const one = unfledFoePrompt([{ name: "Wolf", enemyIds: ["w1"], quote: "The wolf bolts." }]);
  assert.match(one, /takes Wolf out of the fight \("The wolf bolts\."\), but you never called enemy_flees, so it is still on the board, with its turn/);
  assert.match(one, /a foe goes on its own turn, and a blow on the way out may stop it/);
  assert.match(one, /For one that stays, or that the result keeps in the fight, call no tool for it/);
  assert.match(unfledFoePrompt([{ name: "goblin", enemyIds: ["g1", "g3"], quote: "The goblins scatter." }]), /so they are still on the board, with their turns/);
});

test("a figure no tool rolled and the model was never shown is a blow landed in prose", () => {
  const quiet = conversationOf([]);
  assert.equal(unrolledFigure([{ ...amount(8), quote: "Hit! 8 damage." }], quiet, "english"), "Hit! 8 damage.");
  assert.equal(unrolledFigure([], quiet, "english"), null);
  // A figure the model was shown (a table note, an earlier line) is no blow.
  const noted = [...quiet, { role: "user", content: "[Table] The spikes deal 8 damage to Kara." }];
  assert.equal(unrolledFigure([amount(8)], noted, "english"), null);
  // A turn that rolled damage leaves a misquoted figure to the rewrite.
  assert.equal(unrolledFigure([amount(8)], conversationOf([attackHit]), "english"), null);
  // The fight's rules are no figure shown: in their own message after the
  // rules, or in the note when the fight began mid-turn (PR #1405 moved them
  // out of the system prompt, and 5, 10, 12, 20 and 30 damage passed).
  const rules = `${THIS_FIGHT_HEADING}\nMove up to 30 feet; a DC 10 check; 20 on the die.`;
  assert.equal(unrolledFigure([amount(10)], [...quiet, { role: "user", content: rules }], "english"), amount(10).quote);
  assert.equal(unrolledFigure([amount(30)], [...quiet, { role: "user", content: `${FIGHT_BEGUN_NOTE}${rules}` }], "english"), amount(30).quote);
});

// #932: a d20 check's total is no healing. The GM asked request_roll for a
// "hit die", the check came up 8, and "healing 8 hit points" passed because
// 8 was a number the turn produced; nobody was healed.
test("a healing figure is held to what the effects produced, never a check's total", () => {
  const check = { name: "request_roll", args: { kind: "ability_check", ability: "con" }, result: { ok: true, total: 8, rolls: [7], modifier: 1 } };
  const rest = { name: "take_rest", args: { kind: "short" }, result: { ok: true, kind: "short", results: "No hit dice spent by the server." } };
  assert.deepEqual(kinds(rule([amount(8, "healing")], [rest, check])), ["number"]);
  assert.deepEqual(kinds(rule([amount(8, "damage")], [check])), [], "a damage figure keeps the old leeway");
  const spent = { name: "take_rest", args: { kind: "short" }, result: { ok: true, kind: "short", results: [{ name: "Jason", diceSpent: 1, healed: 8, hp: "20/20" }] } };
  assert.deepEqual(kinds(rule([amount(8, "healing")], [spent])), []);
});

// ---------------------------------------------------------------------------
// Issue 931: an enemy's blow on the hero, told with no call or against one
// ---------------------------------------------------------------------------

// The fight of the report: one guard, and Jason fighting for the party.
const guardFight = {
  enemies: [{ id: "g1", name: "Rogue Guard", hp: 11, maxHp: 11, status: "alive" }],
  party: [{ id: "jason-sheet", name: "Jason" }],
};
const guardMissedJason = {
  name: "enemy_attack",
  args: { enemyId: "g1", targetCharacterId: "jason-sheet" },
  result: { attack: "Shortsword", vsAc: 15, target: "Jason", swings: [{ rolled: 9, hit: false }], hit: false },
};
const outRefused = {
  name: "enemy_attack",
  args: { enemyId: "g1", targetCharacterId: "jason-sheet" },
  result: { error: "Rogue Guard's turn has not come yet this round: it is Jason's turn.", retry: true, stop: "turn" },
};

test("a hit the prose lands on the hero after the enemy's recorded swing missed is a MISSED contradiction", () => {
  const found = rule([about("hit", "jason", "the guard's blade bites into you")], [guardMissedJason], guardFight);
  assert.deepEqual(kinds(found), ["hit"]);
  assert.match(found[0].detail, /the attack on Jason MISSED, but the narration lands it/);
  assert.deepEqual(rule([about("miss", "jason")], [guardMissedJason], guardFight), [], "the miss told as a miss stands");
});

// Play test 2026-12-19: move_token's walk drew an opportunity attack, which
// the server rolled and returned as a line; the prose told the miss, and the
// guard asked for a correction of "no attack on Lament Greaves was rolled".
test("an opportunity attack a walk drew is a blow rolled on the walker", () => {
  const fight = { ...guardFight, party: [{ id: "lament-sheet", name: "Lament Greaves" }] };
  const walked = {
    name: "move_token",
    args: { token: "Lament Greaves", x: 15, y: 9 },
    result: { ok: true, opportunityAttacks: ["Rogue Guard takes an opportunity attack as Lament Greaves pulls away and misses (8 vs AC 19)."], opportunityNote: "The server already rolled and applied these; narrate them." },
  };
  const outcomes = guardOutcomes(conversationOf([walked]), fight, "english");
  const claims = [about("miss", "lament greaves", "The guard's blade whistles past Lament as he pulls back.")];
  assert.equal(unrolledBlow(claims, outcomes), null, "the rolled opportunity attack reads as a blow nobody rolled");
});

test("an enemy's blow on the hero with no enemy call this turn is a blow the prose alone resolved, and its correction sends the model to enemy_attack", () => {
  const outcomes = guardOutcomes(conversationOf([outRefused]), guardFight, "english");
  const claims = [about("hit", "jason", "The guard's blade catches you for 6 damage.")];
  assert.deepEqual(unrolledBlowAt(claims, outcomes), { quote: "The guard's blade catches you for 6 damage.", onParty: true });
  assert.equal(unrolledBlow(claims, outcomes), "The guard's blade catches you for 6 damage.");
  assert.deepEqual(kinds(ruleClaims(claims, outcomes)), ["hit"]);
  // A blow on a foe is still the player's attack to resolve.
  assert.deepEqual(unrolledBlowAt([about("hit", "rogue guard")], outcomes), { quote: "hit rogue guard", onParty: false });
  // The enemy's real swing this turn covers it, hit or miss.
  assert.equal(unrolledBlowAt([about("miss", "jason")], guardOutcomes(conversationOf([guardMissedJason]), guardFight, "english")), null);
  // A walk's opportunity attack names the hero as its target: touched, so the
  // prose may tell it whatever its hit points say.
  const walked = { name: "move_token", args: { token: "jason-sheet", x: 3, y: 4 }, result: { ok: true, opportunityAttacks: [{ attacker: "Rogue Guard", target: "Jason", hit: false }] } };
  assert.equal(unrolledBlowAt([about("miss", "jason")], guardOutcomes(conversationOf([walked]), guardFight, "english")), null);
  // Out of a fight there is nothing to hold it against.
  assert.equal(unrolledBlowAt(claims, guardOutcomes(conversationOf([]), null, "english")), null);
  const prompt = unrolledEnemyBlowPrompt("The guard's blade catches you for 6 damage.");
  assert.match(prompt, /call enemy_attack for the enemy end_turn handed you, then narrate from its result; otherwise leave its turn out/i);
  assert.match(prompt, /The guard's blade catches you for 6 damage\./);
  assert.doesNotMatch(prompt, /\u2014/);
  // Neither correction leaves room for a figure the server did return
  // (issue #1092).
  assert.match(prompt, /Never state a hit or a miss the server did not return, and never a figure\.$/);
  assert.match(unrolledDamagePrompt("Hit! 8 damage."), /Never state a hit or a miss the server did not return, and never a figure\.$/);
  assert.match(unrolledBlowPrompt("x"), /pc_attack/, "the foe's prompt is unchanged");
});

// ---------------------------------------------------------------------------
// Foes that share a name (full arc run 2026-12-26: three drowned sailors)
// ---------------------------------------------------------------------------

const sailors = (third) => ({
  enemies: [
    { id: "s1", name: "Drowned Sailor 1", hp: 21, maxHp: 25, status: "alive" },
    { id: "s2", name: "Drowned Sailor 2", hp: 0, maxHp: 25, status: "dead" },
    { id: "s3", name: "Drowned Sailor 3", ...third },
  ],
});
const arrowAt = (result) => [{ name: "pc_attack", args: { characterId: "pip", targetEnemyId: "s3", weapon: "Shortbow" }, result }];

test("a death told of a shared name is ruled against the namesake this turn's calls touched", () => {
  // Sailor 3 took the arrow and stands at 5; an older corpse shares its name.
  const found = rule(
    [{ kind: "dies", target: "drowned sailor", quote: "it folds into the silt, one last drag of net and hair, then stills" }],
    arrowAt({ ok: true, name: "Drowned Sailor 3", hp: "5/25", hit: true, target: "Drowned Sailor 3", damage: 9 }),
    sailors({ hp: 5, maxHp: 25, status: "alive" }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, "death");
  assert.match(found[0].detail, /Drowned Sailor 3 at 5\/25 HP is still up, but the narration kills one of them/);
  assert.doesNotMatch(found[0].detail, /Drowned Sailor 1|Drowned Sailor 2/, "only the one the turn touched is named");
});

test("a drop told of a shared name is ruled the same way", () => {
  const found = rule(
    [{ kind: "downed", target: "drowned sailor", quote: "It staggers, half out of its mind with pain, and drops." }],
    arrowAt({ ok: true, name: "Drowned Sailor 3", hp: "4/25", hit: true, target: "Drowned Sailor 3", damage: 7 }),
    sailors({ hp: 4, maxHp: 25, status: "alive" }),
  );
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /but the narration drops one of them/);
});

test("the namesake this turn killed is told as dead with no contradiction", () => {
  const found = rule(
    [{ kind: "dies", target: "drowned sailor", quote: "The drowned sailor folds into the silt and does not rise again." }],
    arrowAt({ ok: true, name: "Drowned Sailor 3", hp: "0/25", hit: true, dead: true, target: "Drowned Sailor 3", damage: 12 }),
    sailors({ hp: 0, maxHp: 25, status: "dead" }),
  );
  assert.deepEqual(found, []);
});

test("on a turn that touched none of them, a death told of the name is told of the ones standing", () => {
  // A corpse from an earlier turn does not stand in for its namesakes (the
  // sprites of 2026-12-12): the prose tells of the living, and both stand.
  const found = rule(
    [{ kind: "dies", target: "drowned sailor", quote: "The drowned sailor folds into the silt and stills." }],
    [],
    sailors({ hp: 25, maxHp: 25, status: "alive" }),
  );
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /Drowned Sailor 1 at 21\/25 HP and Drowned Sailor 3 at 25\/25 HP are still up/);
});

test("with every namesake standing and none touched, a death told of the name contradicts", () => {
  const live = { enemies: [
    { id: "g1", name: "Goblin 1", hp: 7, maxHp: 7, status: "alive" },
    { id: "g2", name: "Goblin 2", hp: 3, maxHp: 7, status: "alive" },
  ] };
  const found = rule([{ kind: "dies", target: "goblin", quote: "The goblin crumples, dead." }], [], live);
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /Goblin 1 at 7\/7 HP and Goblin 2 at 3\/7 HP are still up/);
});

// ---------------------------------------------------------------------------
// A grapple the prose breaks
// ---------------------------------------------------------------------------

const { brokenGrapples } = await import("../src/lib/dm/engine-boundary.ts");
const thrallHeld = { enemies: [{ id: "t1", name: "The thrall in Orsk's face", hp: 13, maxHp: 27, status: "alive", heldBy: "Grusha Ashtusk" }] };

test("a grapple told as broken while the board holds it is a contradiction", () => {
  for (const sentence of [
    "The thrall's hands come free of Grusha's grip in a burst of black water and barnacle.",
    "The thing in Orsk's face strikes Grusha twice with its dagger, one cut opens a shallow wound, the second goes wide, then slips free of her grip and drops to the shingle.",
    "Vesh's spear goes wide, and the thrall in Orsk's face staggers free of Grusha's grip, bleeding from Ilvane's bolt and still blackened.",
  ]) {
    const found = brokenGrapples(sentence, thrallHeld, "english");
    assert.equal(found.length, 1, sentence);
    assert.equal(found[0].kind, "hold");
    assert.match(found[0].detail, /still grappled by Grusha Ashtusk on the board and no escape was rolled/);
    assert.equal(found[0].clause, sentence);
  }
});

test("a grapple that holds, a try and a denial break nothing", () => {
  for (const sentence of [
    "It cannot break loose easily, and it cannot reach anyone but her.",
    "Grusha's hold is true, her axe still on its strap at her feet.",
    "The thrall strains to pull free of Grusha's grip, legs buckling.",
    "It is holding her too, and she is holding it.",
    "Pip slips free of the crowd and comes up beside Grusha.".replace("of the crowd", "past the crowd"),
    "\"It will slip free of Grusha's grip if she lets it,\" Vesh warns.",
  ]) {
    assert.deepEqual(brokenGrapples(sentence, thrallHeld, "english"), [], sentence);
  }
});

test("no grapple on the board, or another table language, reads nothing", () => {
  const free = { enemies: [{ id: "t1", name: "The thrall in Orsk's face", hp: 13, maxHp: 27, status: "alive" }] };
  const told = "The thrall staggers free of Grusha's grip.";
  assert.deepEqual(brokenGrapples(told, free, "english"), [], "an escape that was rolled took the hold off the board");
  assert.deepEqual(brokenGrapples(told, null, "english"), []);
  assert.deepEqual(brokenGrapples(told, thrallHeld, "german"), []);
});

const { foesHeldInWords } = await import("../src/lib/dm/engine-boundary.ts");
const curatorFree = { enemies: [{ id: "c", name: "The Curator", hp: 110, maxHp: 227, status: "alive" }], party: [{ id: "o", name: "Ode Marrash" }] };

test("a foe told as held, frozen or asleep while nothing holds one is sent back (full arc run 2026-12-28, #60)", () => {
  for (const sentence of [
    "The hold took after all.",
    "The bronze figure stands frozen in her niche of converging light, the pen still lifted in one hand.",
    "Ode's hold has her by the throat of the binding, and a held creature does not swing.",
    "Ode's fingers twist, and the fog fills with slow turning colours that catch two of the soldiers' eyes and holds them.",
    "Soldier 5 is still paralyzed beside him.",
  ]) {
    assert.equal(foesHeldInWords(sentence, curatorFree, "english").length, 1, sentence);
    const held = { ...curatorFree, enemies: [{ ...curatorFree.enemies[0], bound: true }] };
    assert.deepEqual(foesHeldInWords(sentence, held, "english"), [], "one is held on the board");
  }
});

test("a pause, a denial, a hero, a thing said and a scene with no foe are no held foe", () => {
  for (const sentence of [
    "The soldier stands frozen for a breath, then lifts his spear.",
    "The Curator is not held, and she knows it.",
    "Ode stands frozen where the light catches her.",
    "\"The hold took,\" Ode says, and does not believe it.",
    "The Warden's cracked face catches the pillar's light and holds it.",
    "Vigil holds the flank.",
    "The lake is frozen from bank to bank, and the boats sit where the ice caught them.",
    "Above the yard the village is still asleep.",
  ]) {
    assert.deepEqual(foesHeldInWords(sentence, curatorFree, "english"), [], sentence);
  }
  assert.deepEqual(foesHeldInWords("The hold took after all.", null, "english"), []);
  assert.deepEqual(foesHeldInWords("The hold took after all.", curatorFree, "german"), []);
});

console.log(`engine boundary: ${passed} tests passed`);
