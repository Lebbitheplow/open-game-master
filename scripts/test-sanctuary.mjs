// The sanctuary (src/app/sanctuary): the creatures a player's characters
// gather at the table, kept for the player across campaigns. The rules that
// shape it (a bond only grows, care counts a little a day, the story's own
// words are its owner's), and the three doors play brings creatures in by.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-sanctuary");
const world = await openWorld({ campaign: { maxPlayers: 12 } });
const logic = await import("../src/lib/sanctuary/sanctuary-logic.ts");
const { settleResident, adoptCurrentCreatures } = await import("../src/lib/db/sanctuary.ts");
const read = await import("../src/lib/db/sanctuary-read.ts");
const { setMount } = await import("../src/lib/db/mounts.ts");
const { patchSheet, getSheetById } = await import("../src/lib/db/sheets.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const friends = await import("../src/lib/db/friends.ts");
const { mayReadMedia } = await import("../src/lib/media-access.ts");
const { journaledTables, OUTSIDE_TABLES } = await import("../src/lib/db/turn-journal.ts");

const db = getDatabase();
const ownerOf = (sheetId) => getSheetById(sheetId).userId;
const residentsOf = (userId) => read.listResidents(userId, { self: true });
const named = (userId, name) => residentsOf(userId).find((resident) => resident.name === name);

// ---- the rules, pure ----

await test("a creature's family follows its form, then its kind", () => {
  assert.equal(logic.familyOf({ form: "Riding horse", kind: "mount" }), "steed");
  assert.equal(logic.familyOf({ form: "giant owl" }), "bird");
  assert.equal(logic.familyOf({ form: "owlbear cub" }), "bear", "an owlbear is no owl");
  assert.equal(logic.familyOf({ form: "pseudodragon", kind: "familiar" }), "drake");
  assert.equal(logic.familyOf({ form: "imp", kind: "familiar" }), "spirit");
  assert.equal(logic.familyOf({ form: "mastiff", kind: "other" }), "hound");
  assert.equal(logic.familyOf({ form: "frog" }), "water");
  assert.equal(logic.familyOf({ form: "giant lizard", kind: "mount" }), "reptile");
  assert.equal(logic.familyOf({ form: "essence", kind: "drake" }), "drake", "a drake by its kind when its form says nothing");
  assert.equal(logic.familyOf({ form: "glimmer", kind: "familiar", creatureType: "fey" }), "spirit");
  assert.equal(logic.familyOf({ form: "something odd", kind: "other" }), "beast");
  for (const family of logic.FAMILIES) {
    assert.ok(logic.ZONES.includes(logic.ZONE_OF[family]), `${family} has a corner of the vale`);
    assert.ok(logic.TREATS[family].label, `${family} has a treat`);
  }
});

await test("every line a creature answers with names it, and no line is left out", () => {
  for (const family of logic.FAMILIES) {
    for (const [key, lines] of Object.entries(logic.REACTIONS[family])) {
      assert.ok(lines.length >= 1, `${family}.${key} has a line`);
      for (const line of lines) assert.match(line, /\{name\}/, `${family}.${key}: ${line}`);
    }
    for (const action of logic.CARE_ACTIONS) {
      const first = logic.reactionLine(family, action, { turn: 1, tone: "calm" });
      assert.ok(first.includes("{name}"));
    }
  }
  // Pressing the same button twice reads two different answers where there are two.
  assert.notEqual(logic.reactionLine("hound", "play", { turn: 1 }), logic.reactionLine("hound", "play", { turn: 2 }));
  // A stroke's feel picks the pat.
  assert.equal(logic.reactionLine("cat", "pet", { tone: "brisk" }), logic.REACTIONS.cat.petBrisk[0]);
  assert.equal(logic.reactionLine("cat", "pet", { tone: "calm" }), logic.REACTIONS.cat.petCalm[0]);
});

await test("a stroke is long enough to be one, and slow or quick by its speed", () => {
  assert.equal(logic.strokeTone(20, 200), null, "a tap is no stroke");
  assert.equal(logic.strokeTone(200, 600), "calm");
  assert.equal(logic.strokeTone(300, 120), "brisk");
});

await test("a bond only grows, level by level, and care counts a little a day", () => {
  assert.deepEqual(logic.bondOf(0), { points: 0, level: 1, name: "New friend", progress: 0, toNext: 6 });
  assert.equal(logic.bondOf(16).name, "Trusting");
  assert.equal(logic.bondOf(9999).name, "Kindred spirits");
  assert.equal(logic.bondOf(9999).toNext, null);
  assert.equal(logic.bondOf(-5).points, 0, "nothing takes a bond below where it began");
  let last = 0;
  for (let points = 0; points < 200; points += 1) {
    const level = logic.bondOf(points).level;
    assert.ok(level >= last, "a level never falls as points rise");
    last = level;
  }
  assert.equal(logic.storyPoints({ met: 1, fought: 2, rode: 3 }), 3 + 6 + 3);
  assert.equal(logic.careLeft({ day: "2026-12-16", today: 2 }, "2026-12-16"), 1);
  assert.equal(logic.careLeft({ day: "2026-12-15", today: 3 }, "2026-12-16"), logic.CARE_PER_DAY, "a new day starts fresh");
  // A long absence is met with a welcome; there is nothing to lose by it.
  const now = new Date("2026-12-16T12:00:00Z");
  assert.equal(logic.welcomesBack("2026-12-01T12:00:00Z", now), true);
  assert.equal(logic.welcomesBack("2026-12-15T12:00:00Z", now), false);
  assert.equal(logic.welcomesBack(null, now), false);
});

await test("the story is read only for a given name, sentence by sentence", () => {
  assert.equal(logic.hasOwnName("Wolf", "wolf"), false, "a wolf called Wolf would match every wolf in the story");
  assert.equal(logic.hasOwnName("Biscuit", "mastiff"), true);
  const lines = logic.storyLinesAbout("Biscuit", [
    "The rain stops. **Biscuit** shakes himself dry and barks at the gate! Nobody answers.",
    "No. Biscuits are for later, said the cook.",
    "The innkeeper laughs. *Biscuit* shakes himself dry and barks at the gate!",
  ]);
  assert.deepEqual(lines, ["Biscuit shakes himself dry and barks at the gate!"], "markdown dropped, a word inside another word left, a repeat kept once");
  assert.equal(logic.storyLinesAbout("Bo", ["Bo runs."]).length, 0, "too short a name to search for");
});

await test("residents stand clear of each other, in their own corner while it has room", () => {
  const within = (spot, box) => spot.x >= box.x0 && spot.x <= box.x1 && spot.y >= box.y0 && spot.y <= box.y1;
  const hidden = (placed) => {
    const spots = [...placed.values()];
    return spots.flatMap((a, at) => spots.slice(at + 1).map((b) => logic.overlapOf(a, b))).filter((share) => share > 0).length;
  };
  const one = logic.ZONES.map((zone, index) => ({ id: `r${index}`, zone }));
  const spread = logic.placeResidents(one);
  assert.ok(within(spread.get("r0"), logic.ZONE_BOXES[logic.ZONES[0]]), "the first keeps its own corner");
  assert.deepEqual(logic.placeResidents(one), spread, "the same place on every load");
  for (const { id, zone } of one) {
    const spot = spread.get(id);
    assert.ok(within(spot, logic.ZONE_BOXES[zone]) || within(spot, logic.OPEN_GRASS), `${id} in ${zone} or on the open grass`);
  }
  // Four mounts and two drakes, each kind in one small corner: a face lay
  // over another's name.
  const herd = ["a", "b", "c", "d"].map((id) => ({ id, zone: "meadow" }));
  const drakes = ["e", "f"].map((id) => ({ id, zone: "hollow" }));
  for (let vale = 0; vale < 30; vale += 1) {
    const placed = logic.placeResidents([...herd, ...drakes].map((entry) => ({ ...entry, id: `${entry.id}${vale}` })));
    assert.equal(hidden(placed), 0, `vale ${vale}: every face and name in the clear`);
  }
  // One wandering keeps clear of the others.
  const placed = logic.placeResidents([{ id: "wolf", zone: "woods" }, { id: "badger", zone: "woods" }]);
  for (let walk = 1; walk < 20; walk += 1) {
    assert.equal(logic.overlapOf(logic.clearSpot("woods", `wolf:walk:${walk}`, [placed.get("badger")]), placed.get("badger")), 0, `walk ${walk} keeps clear`);
  }
  assert.ok(logic.depthScale(90) > logic.depthScale(40), "nearer is larger");
});

await test("a portrait is painted from the creature's form, never its name", () => {
  const prompt = logic.creaturePortraitPrompt({ form: "giant owl", family: "bird" });
  assert.match(prompt, /giant owl/);
  assert.match(prompt, /Head and shoulders/);
  assert.match(logic.creaturePortraitPrompt({ form: "imp", family: "spirit", creatureType: "fiend" }), /ember glow/);
});

// ---- the doors from play ----

const hero = world.addHero({ class: "ranger", level: 5 });
const player = ownerOf(hero.id);

await test("a creature bound at the table arrives in its player's sanctuary, met once", async () => {
  const bound = await world.invoke("summon_pet", { characterId: hero.id, kind: "other", form: "mastiff", name: "Biscuit" });
  assert.equal(bound.ok, true, bound.error);
  const biscuit = named(player, "Biscuit");
  assert.ok(biscuit, "Biscuit lives in the sanctuary");
  assert.equal(biscuit.kind, "other");
  assert.equal(biscuit.family, "hound");
  assert.equal(biscuit.counts.met, 1);
  assert.equal(biscuit.adventuring, true, "still with its character at the table");
  assert.equal(biscuit.characterName, getSheetById(hero.id).name);
  assert.equal(biscuit.campaignTitle, "Enforcement");
  assert.match(biscuit.plate, /^\/assets\/placeholders\//);
  // The sheet written again with the same creature changes nothing.
  patchSheet(hero.id, { pets: getSheetById(hero.id).pets });
  assert.equal(residentsOf(player).length, 1);
  assert.equal(named(player, "Biscuit").counts.met, 1);
});

await test("a fall is remembered, and a creature dismissed stays home", async () => {
  const pets = getSheetById(hero.id).pets;
  patchSheet(hero.id, { pets: pets.map((pet) => (pet.name === "Biscuit" ? { ...pet, hp: 0 } : pet)) });
  assert.equal(named(player, "Biscuit").counts.fell, 1);
  patchSheet(hero.id, { pets: [] });
  const biscuit = named(player, "Biscuit");
  assert.ok(biscuit, "dismissed at the table, still in the sanctuary");
  assert.equal(biscuit.adventuring, false, "resting at home now");
});

await test("a mount ridden arrives, and each day of riding is one memory", () => {
  const ride = { ref: "riding-horse", name: "Clover", speed: 60, controlled: true, size: "large" };
  setMount(world.campaignId, hero.id, ride);
  setMount(world.campaignId, hero.id, null);
  setMount(world.campaignId, hero.id, ride);
  const clover = named(player, "Clover");
  assert.ok(clover);
  assert.equal(clover.kind, "mount");
  assert.equal(clover.form, "Riding horse");
  assert.equal(clover.family, "steed");
  assert.equal(clover.counts.rode, 1, "two climbs in a day are one day's ride");
  assert.equal(clover.adventuring, true);
});

await test("an AI companion's creature belongs to no player", () => {
  const ally = world.addHero({ class: "fighter" });
  db.prepare(`UPDATE character_sheets SET is_companion = 1 WHERE id = ?`).run(ally.id);
  const before = residentsOf(ownerOf(ally.id)).length;
  patchSheet(ally.id, { pets: [{ ...getSheetById(hero.id).pets[0], name: "Nobody's Owl", form: "owl", kind: "other", hp: 1, maxHp: 1, ac: 11, speed: 5, attacks: [], notes: "" }].filter((pet) => pet.name) });
  assert.equal(residentsOf(ownerOf(ally.id)).length, before);
});

await test("creatures bound before the sanctuary existed are brought in on a visit", () => {
  const late = world.addHero({ class: "wizard" });
  const owl = { name: "Hoot", kind: "familiar", form: "owl", hp: 1, maxHp: 1, ac: 11, speed: 5, attacks: [], notes: "" };
  db.prepare(`UPDATE character_sheets SET pets_json = ? WHERE id = ?`).run(JSON.stringify([owl]), late.id);
  assert.equal(named(ownerOf(late.id), "Hoot"), undefined);
  adoptCurrentCreatures(ownerOf(late.id));
  adoptCurrentCreatures(ownerOf(late.id));
  const hoot = named(ownerOf(late.id), "Hoot");
  assert.ok(hoot);
  assert.equal(hoot.zone, "branches", "an owl keeps to the oak's branches");
  assert.equal(residentsOf(ownerOf(late.id)).filter((resident) => resident.name === "Hoot").length, 1, "brought in once");
});

await test("a fight it joined is one memory, and a foe it brought down is remembered by name", async () => {
  const { notePetFight } = await import("../src/lib/db/sanctuary.ts");
  const bound = await world.invoke("summon_pet", { characterId: hero.id, kind: "other", form: "wolf", name: "Fang" });
  assert.equal(bound.ok, true, bound.error);
  for (const swing of [1, 2]) {
    notePetFight({ campaignId: world.campaignId, ownerSheetId: hero.id, petName: "Fang", encounterId: "fight-1", ...(swing === 2 ? { felled: { id: "goblin-1", name: "Goblin" } } : {}) });
  }
  notePetFight({ campaignId: world.campaignId, ownerSheetId: hero.id, petName: "Fang", encounterId: "fight-2" });
  const fang = named(player, "Fang");
  assert.equal(fang.counts.fought, 2, "two fights, however many bites");
  assert.equal(fang.counts.felled, 1);
  const memories = read.residentMemories(fang.id, { self: true }).moments;
  assert.equal(memories.filter((moment) => moment.kind === "fought").length, 1, "the first fight is the memory; the rest are counted");
  assert.equal(memories.find((moment) => moment.kind === "felled").detail, "Goblin");
});

// ---- care, visits, letting go ----

await test("care deepens a bond three times a day, and every touch is still answered", () => {
  const biscuit = named(player, "Biscuit");
  const outcomes = [1, 2, 3, 4].map(() => read.careFor(biscuit.id, player));
  assert.deepEqual(outcomes.map((outcome) => outcome.gained), [1, 1, 1, 0]);
  assert.equal(outcomes[3].careLeft, 0);
  assert.equal(named(player, "Biscuit").bond.points, biscuit.bond.points + 3);
  assert.equal(read.careFor(biscuit.id, createUser(`stranger-${Date.now()}`, "x").id), null, "only its owner's care counts");
  // The points that cross a level say so.
  const levelled = read.getResident(biscuit.id);
  db.prepare(`UPDATE sanctuary_care SET points = ?, day = '' WHERE resident_id = ?`).run(logic.BOND_LEVELS[2].at - levelled.bond.points + (levelled.bond.points - 3) + 2, biscuit.id);
  const before = read.getResident(biscuit.id).bond;
  const crossed = read.careFor(biscuit.id, player);
  assert.equal(crossed.levelUp, crossed.bond.level > before.level);
});

await test("a friend may visit and is heard once a day; a stranger may not see in", () => {
  const friend = createUser(`friend-${Date.now()}`, "x");
  const playerName = db.prepare(`SELECT username FROM users WHERE id = ?`).get(player).username;
  friends.sendRequest(friend.id, playerName);
  assert.equal(friends.acceptRequest(player, friend.id), true);
  const biscuit = named(player, "Biscuit");
  assert.equal(read.noteVisit(biscuit.id, friend.id, "treat"), true);
  assert.equal(read.noteVisit(biscuit.id, friend.id, "pet"), false, "the day's first visit only");
  const memories = read.residentMemories(biscuit.id, { self: true });
  assert.equal(memories.visits.length, 1);
  assert.equal(memories.visits[0].action, "treat");
  // A friend sees the visitor's view: the moments, never the story's words.
  db.prepare(`INSERT INTO campaign_messages (id, campaign_id, seq, author_type, content, created_at) VALUES (?, ?, ?, 'dm', ?, ?)`).run(
    `msg-${Date.now()}`,
    world.campaignId,
    999_999,
    "Biscuit drags the bandit down by his cloak. The road is quiet again.",
    new Date().toISOString(),
  );
  assert.deepEqual(read.residentMemories(biscuit.id, { self: true }).story.map((line) => line.text), ["Biscuit drags the bandit down by his cloak."]);
  const seen = read.residentMemories(biscuit.id, { self: false });
  assert.deepEqual(seen.story, []);
  assert.deepEqual(seen.visits, []);
  assert.ok(seen.moments.some((moment) => moment.kind === "met"));
  // A painted portrait hangs where the owner's friends can see it, and no one else.
  const url = `/uploads/sanctuary-test-${Date.now()}.png`;
  assert.equal(read.setResidentCare(biscuit.id, player, { portraitUrl: url }), true);
  assert.equal(mayReadMedia({ id: friend.id }, url), true);
  assert.equal(mayReadMedia({ id: createUser(`nobody-${Date.now()}`, "x").id }, url), false);
  assert.equal(named(player, "Biscuit").portrait, url);
});

await test("a creature let go leaves for good, even while the table still has it", () => {
  const clover = named(player, "Clover");
  assert.equal(read.setResidentCare(clover.id, createUser(`thief-${Date.now()}`, "x").id, { released: true }), false, "only its owner can let it go");
  assert.equal(read.setResidentCare(clover.id, player, { released: true }), true);
  assert.equal(named(player, "Clover"), undefined);
  setMount(world.campaignId, hero.id, { ref: "riding-horse", name: "Clover", speed: 60, controlled: true, size: "large" });
  adoptCurrentCreatures(player);
  assert.equal(named(player, "Clover"), undefined, "the table riding it does not bring it back");
});

await test("favourites come first", () => {
  const second = settleResident({ userId: player, campaignId: world.campaignId, characterId: hero.id, characterName: "x", source: "pet", kind: "other", name: "Pebble", form: "frog" });
  read.setResidentCare(second, player, { favorite: true });
  assert.equal(residentsOf(player)[0].name, "Pebble");
});

await test("play's tables are journaled with the turn; care and visits are a person's own", () => {
  const journaled = journaledTables(["sanctuary_residents", "sanctuary_moments", "sanctuary_care", "sanctuary_visits"]);
  assert.deepEqual(journaled, ["sanctuary_residents", "sanctuary_moments"]);
  assert.ok("sanctuary_care" in OUTSIDE_TABLES && "sanctuary_visits" in OUTSIDE_TABLES);
});

world.close();
finish();
