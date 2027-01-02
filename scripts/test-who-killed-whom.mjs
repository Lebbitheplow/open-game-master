// Who killed whom, where and with what comes from the fight's own record. In
// a full campaign (2027-01-01) the last arrow of a fight on a ship's deck was
// Fen's; the next turn recorded it as Vesper's spell, and the chapter's
// summary, the act's ending and the plan of the next act all took it from
// there. The act's ending was, besides, three sentences of a chapter summary
// with one of its own. The run's own lines are the fixtures.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { copiedSentences, fightsIn, recordBlock, wrongKills } = await import("../src/lib/dm/recap-record-logic.ts");

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};

const HEROES = ["Hedda Karrow", "Fen Oakapple", "Vesper Ilmarin", "Jory Quill"];
const DECK = [
  { foe: "Grey Oilskin Agent", by: "Fen Oakapple", with: "Longbow" },
  { foe: "Grey Passage deck hand 1", by: "Vesper Ilmarin", with: "Fire Bolt" },
  { foe: "Grey Passage deck hand 2", by: "Aldous Peen", with: "Longbow" },
];
const RUN = "Vesper killed the Grey Oilskin Agent at the rail of the Grey Passage with Fire Bolt, taking Teague's buyer off the sea for good.";
const wrong = (text, falls = DECK, language = "english") => wrongKills(text, falls, HEROES, language).map((entry) => entry.wrong);

{
  assert.deepEqual(wrong(RUN), [RUN], "the run's own line");
  assert.deepEqual(wrongKills(RUN, DECK, HEROES, "english")[0].falls, [DECK[0]]);
  assert.equal(wrong("The Grey Oilskin Agent was killed by Vesper Ilmarin.").length, 1);
  assert.equal(wrong("The crew broke. Hedda cut down the Grey Oilskin Agent, and Fen lowered the bow.").length, 1);
  assert.equal(wrong("Vesper tötete den Grey Oilskin Agent an der Reling.", DECK, "german").length, 1);
  assert.equal(wrong("Vesper a tué le Grey Oilskin Agent au bastingage.", DECK, "french").length, 1);
  assert.equal(wrong("Веспер стоит у борта. Vesper убила Grey Oilskin Agent.", DECK, "russian").length, 1);
  assert.deepEqual(wrong("Hedda's handaxe took out the last crossbowman; Vesper killed the Grey Oilskin Agent with Fire Bolt; Jory's mockery finished the crew."), ["Vesper killed the Grey Oilskin Agent with Fire Bolt;"], "the others' deeds in the same list stand");

  for (const fine of [
    "Fen killed the Grey Oilskin Agent at the rail with an arrow.",
    "Hedda held the rail while Fen killed the Grey Oilskin Agent, Vesper close behind.",
    "Vesper and Fen killed the Grey Oilskin Agent between them.",
    "The Grey Oilskin Agent nearly killed Vesper before the bow sang.",
    "Vesper's brother was killed by the Grey Oilskin Agent years ago.",
    "Vesper killed a deck hand of the Grey Passage with Fire Bolt.",
    "Hedda killed the lamp on the rail, and the deck went dark.",
    "Vesper searched the Grey Oilskin Agent and took the ledger from the coat.",
    "You killed the Grey Oilskin Agent and took the ship.",
    "Jory sang over the dead. The Grey Oilskin Agent lay where the arrow had left them.",
  ]) {
    assert.deepEqual(wrong(fine), [], fine);
  }
  assert.deepEqual(wrong("Hedda killed a Grey Passage deck hand.").length, 1, "two killers on record, and Hedda is neither");
  assert.deepEqual(wrong(RUN, [{ foe: "Grey Oilskin Agent", by: "", with: "" }]), [], "a fall with no name to it corrects nobody");
  assert.deepEqual(wrong("Hedda killed a cultist.", [{ foe: "Cultist 1", by: "Fen Oakapple", with: "" }, { foe: "Cultist 2", by: "", with: "" }]), [], "nor one of a kind where one is unknown");
  ok("a kill told of the wrong hero is found, and a true or a silent sentence is left alone");
}
{
  const fight = { foes: DECK.map((fall) => fall.foe), rounds: 4, slain: 3, fled: 0, place: "The working anchorage", falls: DECK };
  assert.match(recordBlock({ fights: [fight], met: [], deeds: [] }), /A fight of 4 rounds at The working anchorage with .*: 3 slain, 0 driven off, 0 still standing or spared at its end\. Fen Oakapple killed Grey Oilskin Agent with Longbow; Vesper Ilmarin killed Grey Passage deck hand 1 with Fire Bolt; Aldous Peen killed Grey Passage deck hand 2 with Longbow\.$/m);
  assert.deepEqual(fightsIn("The Grey Oilskin Agent raises a crossbow.", [fight], "english"), [fight]);
  assert.deepEqual(fightsIn("They share bread in the basin.", [fight], "english"), []);
  const chapter = "The party boarded the Grey Passage at dusk and held the rail against her crew. Hedda took the wheel.";
  assert.deepEqual(copiedSentences("The party boarded the Grey Passage at dusk, and held the rail against her crew. You turned her for home.", chapter), ["The party boarded the Grey Passage at dusk, and held the rail against her crew."]);
  assert.deepEqual(copiedSentences("Hedda took the wheel. You boarded the Grey Passage and held her rail until the crew broke.", chapter), [], "a few words are nobody's sentence");
  ok("the writer is told who killed whom, where and with what, and a sentence copied whole is found");
}

// ---- at the table: the blow that fells is kept as it lands ------------------------------------------
const { caster, closeTables, enemyOf, FIGHTER, table } = await import("./lib/enforce-spell-kit.mjs");
const { listFalls, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { withActor } = await import("../src/lib/dm/acting-party.ts");
const { hurtEnemy } = await import("../src/lib/dm/spell-aura.ts");
const { deedPutRight, killsPutRight } = await import("../src/lib/dm/recap-record.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
try {
  const { world, sheets: [fen, vesper], enemies } = await table([{ ...FIGHTER, name: "Fen Oakapple" }, { ...caster("wizard", "int", [], ["Fire Bolt"], 5), name: "Vesper Ilmarin" }], 4);
  const names = ["Grey Oilskin Agent", "Deck Hand 1", "Deck Hand 2", "Harbour Cutter"];
  enemies.forEach((foe, at) => getDatabase().prepare(`UPDATE encounter_enemies SET display_name = ? WHERE id = ?`).run(names[at], foe.id));
  const fight = world.encounter().id;
  const falls = () => Object.fromEntries(listFalls(fight).map((fall) => [fall.foe, [fall.by, fall.with]]));

  patchEnemyHp(enemies[0].id, 1, "alive");
  world.dice(19, 8);
  const struck = await world.invoke("pc_attack", { characterId: fen.id, targetEnemyId: enemies[0].id, weapon: "Longsword" });
  world.clearDice();
  assert.equal(struck.ok, true, struck.error);
  assert.equal(enemyOf(world, enemies[0].id).status, "dead");
  assert.deepEqual(falls(), { "Grey Oilskin Agent": ["Fen Oakapple", "Longsword"] });
  assert.doesNotMatch(JSON.stringify(enemyOf(world, enemies[0].id)), /felled/i, "the players' board has no use for it");

  patchEnemyHp(enemies[1].id, 1, "alive");
  withActor({ kind: "sheet", ref: vesper.id }, () => hurtEnemy(world.campaign(), world.encounter(), enemyOf(world, enemies[1].id), 5, "fire", "Wall of Fire"));
  assert.deepEqual(falls()["Deck Hand 1"], ["Vesper Ilmarin", "Wall of Fire"], "a running spell falls under its own name");

  withActor({ kind: "sheet", ref: fen.id, using: "Longbow" }, () => withActor({ kind: "enemy", ref: "Harbour Cutter" }, () => patchEnemyHp(enemies[2].id, 0, "dead")));
  assert.deepEqual(falls()["Deck Hand 2"], ["Harbour Cutter", ""], "an answer inside a blow is not dealt with the blow's weapon");
  patchEnemyHp(enemies[2].id, 5, "alive");
  assert.equal(falls()["Deck Hand 2"], undefined);
  patchEnemyHp(enemies[2].id, 0, "dead");
  assert.deepEqual(falls()["Deck Hand 2"], ["", ""], "one that stood up again is not the first one's kill");
  ok("each fall keeps who dealt it and with what, and forgets it when the foe stands again");

  const record = (characterId, summary) => world.invoke("record_event", { characterId, kind: "story", summary });
  const refused = await record(vesper.id, "Vesper killed the Grey Oilskin Agent at the rail with Fire Bolt.");
  const error = String(refused.error ?? refused.result?.error);
  assert.match(error, /Fen Oakapple killed Grey Oilskin Agent with Longsword/);
  const rows = () => getDatabase().prepare(`SELECT summary FROM character_events WHERE campaign_id = ?`).all(world.campaignId).map((row) => row.summary);
  assert.ok(!rows().some((line) => /Fire Bolt/.test(line)), "nothing false is recorded");
  assert.equal((await record(fen.id, "Fen Oakapple killed the Grey Oilskin Agent at the rail.")).ok, true);
  assert.equal((await record(vesper.id, "Vesper took the ledger from the Grey Oilskin Agent's coat.")).ok, true);
  assert.equal(rows().filter((line) => /Grey Oilskin Agent/.test(line)).length, 2);

  const { endEncounter } = await import("../src/lib/db/encounters.ts");
  endEncounter(fight, "victory");
  assert.match(String((await record(vesper.id, "Vesper slew the Grey Oilskin Agent.")).error ?? ""), /Fen Oakapple/, "and after the fight as in it");
  assert.equal(deedPutRight(world.campaign(), "Vesper killed the Grey Oilskin Agent. She kept the ledger."), "Fen Oakapple killed Grey Oilskin Agent with Longsword. She kept the ledger.");
  assert.equal(killsPutRight(world.campaign(), "Fen killed the Grey Oilskin Agent.", listFalls(fight)), "Fen killed the Grey Oilskin Agent.");
  ok("a deed recorded against the fight is refused with what happened, and an old one is put right");
} finally {
  closeTables();
}

console.log(`test-who-killed-whom: ${passed} passed`);
