// A passage the reader files as a cast, holding no word of casting, casts
// nothing (play test 2026-12-19, Qwen3.6-35B as narrator and reader).
//
// At a German table the reader read "Sera sichtet die spärlichen
// Habseligkeiten der Goblins ... findet sie das kleine, in Leder gewickelte
// Päckchen" as Sera casting Detect Thoughts with no slot spent. The guard
// asked for a rewrite, the rewrite came back empty, and the turn cut the two
// sentences that found the stolen heirloom: the table read only "Als sie es
// an sich nimmt, ...". A passage with no word of magic in the table's
// language or in English, and none of the spell's own name, now stands as
// written; a cast told in words of casting is still caught.
//
// Whole DM turns against the scripted fake model (scripts/lib/
// enforce-narrator.mjs), so what is pinned is the correction call the guard
// makes or does not make, and the story the table reads.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { castInWords } from "../src/lib/dm/cast-words-logic.ts";

const { test, finish } = suite("test-enforce-cast-needs-magic-words");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true, tableLanguage: "german" } });
const model = await fakeModel();
model.pointAt(world);
// The German names, as the server installs them at start (instrumentation.ts).
await import("../src/lib/i18n/de-catalog.ts");

const sera = world.addHero({
  name: "Sera", class: "wizard", level: 5, abilities: { int: 16 },
  spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, prepared: ["Detect Thoughts", "Shield"], known: ["Detect Thoughts", "Shield"], cantrips: ["Light"] },
});

const FOUND = "Sera sichtet die spärlichen Habseligkeiten der Goblins und findet zwischen Knochen und Lumpen das kleine, in Leder gewickelte Päckchen – das gestohlene Familienerbstück.";
const AFTER = " Als sie es an sich nimmt, spürt sie das vertraute Gewicht in der Hand, und draußen vor der Höhle ruft ein Käuzchen in die kalte Nacht.";

async function turn(narration, claims, rewrite) {
  model.script([reply({ text: narration }), ...(rewrite === undefined ? [] : [reply({ text: rewrite })])]);
  model.claims([claims]);
  const message = await model.turn(world, "Ich durchsuche die Sachen der Goblins.", sera.id);
  return { message, served: model.served() };
}

await test("A search read as Detect Thoughts stands as written: no correction call, nothing cut", async () => {
  const claim = { kind: "cast", caster: sera.id, spell: "Detect Thoughts", quote: FOUND };
  const { message, served } = await turn(FOUND + AFTER, [claim], "");
  assert.equal(served, 1, "a correction call was made for a cast no word tells");
  assert.match(message?.content ?? "", /Familienerbstück/, "the sentence that found the heirloom was cut");
  assert.equal(world.sheet(sera.id).spellcasting.slots[2].used, 0, "a slot was spent");
});

await test("A cast told in words of casting is still caught", async () => {
  const cast = "Sera wirkt einen Zauber und lauscht den Gedanken des Goblins.";
  const rewrite = "Sera lauscht an der Tür, doch hinter dem Holz bleibt alles still, und der Goblin schläft weiter in seiner Ecke. Erst als der Docht knistert und zu rußen beginnt, zieht sie den Umhang enger und lässt die Klinke wieder los.";
  const { message, served } = await turn(cast + AFTER, [{ kind: "cast", caster: sera.id, spell: "Detect Thoughts", quote: cast }], rewrite);
  assert.equal(served, 2, "no correction call was made");
  assert.equal(message?.content, rewrite);
});

// A narrator at a German table names a spell as the German rules print it.
// "Schlaf" is no stem of casting and no word of "Sleep", so the cast stood as
// told: only the English name was read.
await test("A cast told by the spell's own name in the table's language is still caught", async () => {
  const cast = "Sera legt Schlaf über die beiden Wachen am Tor, und sie sinken lautlos zu Boden.";
  const rewrite = "Sera mustert die beiden Wachen am Tor aus dem Schatten heraus, doch keiner von ihnen wendet den Blick von der Straße ab. Ein Karren rollt vorbei, schwer mit Rüben beladen, und der Fuhrmann hebt müde die Hand zum Gruß.";
  const { message, served } = await turn(cast + AFTER, [{ kind: "cast", caster: sera.id, spell: "Sleep", quote: cast }], rewrite);
  assert.equal(served, 2, "a Sleep nothing paid for stood as told");
  assert.equal(message?.content, rewrite);
});

// An agent program in the GM's seat has its narration read by the same
// reader, and a contradiction is refused back to it with "resolve the action
// with its tool first": a search read as a spell has no tool to resolve.
await test("An agent program's narration is not refused for a cast no word tells, and is for one its player asked for", async () => {
  const { readAgentNarration } = await import("../src/lib/dm/agent-turn.ts");
  const campaigns = await import("../src/lib/db/campaigns.ts");
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  const campaign = () => campaigns.getCampaignById(world.campaignId);
  const cast = (quote) => [{ kind: "cast", caster: sera.id, spell: "Detect Thoughts", quote }];
  const search = "Sera durchsucht die Kisten im Lager und findet unter altem Sackleinen die Karte des Händlers.";
  model.claims([cast(search)]);
  assert.equal((await readAgentNarration(campaign(), search + AFTER)).problem, null, "a search read as a spell was refused");
  const told = "Sera wirkt einen Zauber und liest die Gedanken des Wächters am Lagertor.";
  model.claims([cast(told)]);
  assert.match((await readAgentNarration(campaign(), told + AFTER)).problem ?? "", /Sera casts Detect Thoughts/, "a cast told in words of casting is still refused");
  insertCampaignMessage({ campaignId: world.campaignId, seq: campaigns.allocateSeq(world.campaignId), authorType: "player", userId: sera.userId, characterId: sera.id, content: "I cast Detect Thoughts on the guard at the gate." });
  const stare = "Sera sieht dem Wächter am Lagertor lange in die Augen, bis er unruhig den Blick senkt.";
  model.claims([cast(stare)]);
  assert.match((await readAgentNarration(campaign(), stare + AFTER)).problem ?? "", /Sera casts Detect Thoughts/, "the spell her player asked for was told with no cast behind it");
});

await test("The reading: words of casting or of the spell's name, by language", () => {
  assert.equal(castInWords(FOUND, "Detect Thoughts", "german"), false);
  assert.equal(castInWords("Sera murmelt eine Formel.", "Detect Thoughts", "german"), true);
  assert.equal(castInWords("Ihre Hände leuchten auf.", "Cure Wounds", "german"), true, "a glow is told as magic");
  assert.equal(castInWords("Sera casts Detect Thoughts.", "Detect Thoughts", "german"), true, "the English spell name");
  assert.equal(castInWords("Sera fouille les affaires des gobelins.", "Detect Thoughts", "french"), false);
  assert.equal(castInWords("Sera lance un sort.", "Detect Thoughts", "french"), true);
  assert.equal(castInWords("Sera rebusca entre las cosas de los goblins.", "Detect Thoughts", "spanish"), false);
  assert.equal(castInWords("Sera searches the goblins' packs.", "Detect Thoughts", "english"), false);
  assert.equal(castInWords("Sera mutters an incantation.", "Detect Thoughts", "english"), true);
  assert.equal(castInWords("Sera cerca tra le cose dei goblin.", "Detect Thoughts", "italian"), null, "a language with no list leaves the claim standing");
  // A spell told by what it throws, and one read off a scroll.
  assert.equal(castInWords("Mira hurls a ball of fire into the goblins.", "Fireball", "english"), true);
  assert.equal(castInWords("A bolt of fire leaps from her hand.", "Scorching Ray", "english"), true);
  assert.equal(castInWords("Sera unrolls the scroll and reads it aloud.", "Identify", "english"), true);
  assert.equal(castInWords("Sera schleudert einen Feuerball auf die Goblins.", "Fireball", "german"), true);
  assert.equal(castInWords("Ein Blitz zuckt aus ihren Fingern.", "Lightning Bolt", "german"), true);
  assert.equal(castInWords("Sera projette une boule de feu sur les gobelins.", "Fireball", "french"), true);
  assert.equal(castInWords("Sera arroja una bola de fuego contra los goblins.", "Fireball", "spanish"), true);
  // The spell's name as the table's language prints it.
  const asleep = "Sera legt Schlaf über die beiden Wachen am Tor.";
  assert.equal(castInWords(asleep, "Sleep", "german"), false);
  assert.equal(castInWords(asleep, "Sleep", "german", "Schlaf"), true);
  // A class feature told with no word of magic is no spell, and is left as told.
  assert.equal(castInWords("Bram lays his hands on the gash and it closes.", "Cure Wounds", "english"), false);
  assert.equal(castInWords("Her body twists, fur sprouting, and a wolf stands where she stood.", "Polymorph", "english"), false);
});

model.close();
finish();
