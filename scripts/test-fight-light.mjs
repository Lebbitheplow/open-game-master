// One light for the story, the rules, the storyteller and the board (player
// report, 2026-12-31: the light was not the same from one moment to the next,
// and the AI said a character could not see something it had just described).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-fight-light");
const { hasLineOfSight, visibleTiles } = await import("../src/lib/battlemap/los.ts");
const { foeLights } = await import("../src/lib/dm/fight-light.ts");
const { tilesBetweenSides } = await import("../src/lib/battlemap/generate.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { endEncounter, getActiveEncounter } = await import("../src/lib/db/encounters.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { attackSight, characterSenses } = await import("../src/lib/dm/attack-light.ts");
const { inTheDarkWords, lightTold, skyWords } = await import("../src/lib/dm/notice-logic.ts");
const { lightOverParty, offBoardAmbient, rollerLight, sightInTheDark } = await import("../src/lib/dm/place-light.ts");
const { boardAmbient } = await import("../src/lib/dm/square-light.ts");
const { buildMapText } = await import("../src/lib/dm/turn-encounter-state.ts");

const world = await openWorld();
const torch = [{ name: "Torch", qty: 9 }];
const wren = world.addHero({ name: "Wren", class: "rogue", level: 5, maxHp: 40, race: "human", equipment: torch });
const isk = world.addHero({ name: "Isk", class: "fighter", level: 5, maxHp: 40, race: "human", equipment: torch });
const SHOWN = /^(all|clear)$/;
const NONE = { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0, devilsSight: 0 };
const setHour = (hour) => setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + hour * 60);
const go = (name, scene, layoutDescription = "") => world.invoke("move_party", { name, scene, visionClear: false, layoutDescription });
const tell = (content) => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", userId: null, characterId: null, content });
const carry = (equipment) => [wren, isk].forEach((hero) => world.patch(hero.id, { equipment }));

// A fight there at that hour: its board, who each hero sees by the rules and on
// their own screen, and what the storyteller is told.
async function fight(hour, args = {}) {
  setHour(hour);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const before = offBoardAmbient(world.campaignId);
  const opened = await world.invoke("start_encounter", { enemies: [{ monster: "bandit", count: 3 }], difficultyOverride: true, ...args });
  assert.equal(opened.ok, true, opened.error);
  const encounter = getActiveEncounter(world.campaignId);
  const map = getBattleMapForEncounter(encounter.id);
  const tokens = listTokens(map.id);
  const foes = tokens.filter((token) => token.kind === "enemy");
  const seenBy = (hero) => foes.filter((foe) => attackSight({ campaignId: world.campaignId, encounterId: encounter.id, attacker: { refId: hero.id, senses: characterSenses(world.sheet(hero.id)) }, target: { refId: foe.refId, senses: NONE } }).attackerSees).length;
  const view = buildPlayerMapView(world.campaignId, wren.userId);
  const onScreen = new Set(view.tokens.map((token) => token.id));
  const mine = tokens.find((token) => token.refId === wren.id);
  const out = {
    before,
    map,
    light: boardAmbient(map),
    feet: tilesBetweenSides(tokens.filter((token) => token.kind === "pc"), foes) * 5,
    seen: seenBy(wren),
    // Of the foes no wall or tree stands before, whether the screen shows all,
    // some or none.
    shown: ((list) => (list.length === 0 ? "clear" : list.every((foe) => onScreen.has(foe.id)) ? "all" : list.some((foe) => onScreen.has(foe.id)) ? "some" : "none"))(foes.filter((foe) => hasLineOfSight(map.terrain, map.width, mine.x, mine.y, foe.x, foe.y))),
    told: buildMapText(encounter.id, [world.sheet(wren.id), world.sheet(isk.id)]),
    over: lightOverParty(world.campaignId),
  };
  endEncounter(encounter.id, "test over");
  return out;
}

await test("Dim light hides nobody on the board; darkness and thick weather still do.", () => {
  const see = (ambient, extra = {}, lights = []) => visibleTiles({ terrain: ".".repeat(40 * 3), width: 40, height: 3, ambient, ...extra }, { x: 1, y: 1, darkvisionTiles: 0 }, [], lights).has(40 + 30);
  assert.equal(see("dim"), true);
  assert.equal(see("dark"), false);
  assert.equal(see("dark", {}, [{ x: 30, y: 1, brightRadius: 4, dimRadius: 8 }]), true);
  assert.equal(see("dim", { obscureBeyond: 12 }), false);
  assert.equal(see("bright", { obscureBeyond: 12 }), false);
});

await test("A town's lamps, a lit inn and a house in the town light the fight as they lit the scene before it.", async () => {
  carry([]);
  await go("Lantern Street", "town", "A cobbled street of shuttered shops.");
  const street = await fight(23);
  assert.deepEqual([street.before, street.light, street.over, street.seen], ["dim", "dim", "dim", 3]);
  assert.match(street.shown, SHOWN);
  assert.match(street.told, /Ambient light: dim\./);
  assert.doesNotMatch(street.told, /cannot see/);

  await go("The Gull Inn", "tavern", "A low common room.");
  const inn = await fight(23);
  assert.deepEqual([inn.before, inn.light], ["bright", "bright"]);

  await go("The Widow's House", "town", "A parlour with a clean floor.");
  const house = await fight(23);
  assert.deepEqual([house.before, house.light, house.seen], ["bright", "bright", 3]);
  assert.match(house.shown, SHOWN);
});

await test("The open country by night is dark for the storyteller too, and the fight opens near enough for a torch.", async () => {
  carry(torch);
  await go("The Drovers' Road", "plains", "Open grass.");
  const night = await fight(23);
  assert.equal(night.light, "dark");
  assert.match(night.told, /Ambient light: dark\./, "the board's own daylight was told at midnight");
  assert.equal(night.feet, 30);
  // On about one board in 200 the field's rocks stand between Wren and all
  // three: those are hidden by the rock, not by the night.
  assert.ok(night.seen >= 1 || night.shown === "clear", "nobody could see the bandits they had just met");
  const day = await fight(12);
  assert.deepEqual([day.light, day.feet, day.seen], ["bright", 60, 3]);
  assert.match(day.shown, SHOWN);
});

await test("Enemies the story put at a fire, or under a moon, are seen by it from any distance; with nothing said, the night hides them and the storyteller is told from whom.", async () => {
  carry([]);
  const dark = await fight(23, { distanceFeet: 120 });
  assert.equal(dark.seen, 0);
  assert.match(dark.shown, /^(none|clear)$/);
  assert.match(dark.told, /In the dark Wren cannot see any enemy; Isk cannot see any enemy: tell those only as sounds/);
  const fire = await fight(23, { distanceFeet: 120, foeLight: "bright" });
  assert.deepEqual([fire.light, fire.feet, fire.seen], ["dark", 120, 3]);
  assert.match(fire.shown, SHOWN);
  assert.doesNotMatch(fire.told, /cannot see/);
  const moon = await fight(23, { distanceFeet: 120, foeLight: "dim" });
  assert.deepEqual([moon.light, moon.seen], ["dim", 3]);
  assert.match(moon.shown, SHOWN);
  const noon = await fight(12, { foeLight: "dark" });
  assert.equal(noon.light, "bright", "words made a night of noon");
});

await test("A fire the story gave the enemies reaches every one of them, a rock between two of them or not.", () => {
  const onFoes = { level: "dark", over: null, onFoes: true, inside: null };
  const foes = [{ x: 2, y: 1 }, { x: 4, y: 1 }];
  assert.equal(foeLights(onFoes, foes, { terrain: ".".repeat(21), width: 7 }).length, 1);
  const walled = foeLights(onFoes, foes, { terrain: "...#......#......#...", width: 7 });
  assert.deepEqual(walled.map((fire) => [fire.x, fire.y]), [[2, 1], [4, 1]]);
});

await test("Under ground the place's own lamps and the story's words light the board.", async () => {
  await go("The Bone Hall", "crypt", "Torches burn in iron rings along the wall.");
  const lit = await fight(12);
  assert.deepEqual([lit.before, lit.light, lit.seen], ["dim", "dim", 3]);
  assert.match(lit.shown, SHOWN);
  const out = await fight(12, { foeLight: "dark" });
  assert.equal(out.light, "dark");
});

await test("A house drawn round the party is lit inside while the yard has the night.", async () => {
  carry([]);
  await go("The Heath Farm", "plains", "A farmstead on the heath.");
  const { map } = await fight(23, { building: { enemySide: "east", openings: 2 } });
  assert.equal(boardAmbient(map), "dark");
  assert.deepEqual(map.zones.map((zone) => zone.ambient), ["bright"]);
  const heroes = listTokens(map.id).filter((token) => token.kind === "pc");
  assert.ok(heroes.every((token) => token.x >= map.zones[0].x0 && token.x <= map.zones[0].x1 && token.y >= map.zones[0].y0 && token.y <= map.zones[0].y1));
});

await test("Off the board the storyteller hears who sees nothing before it writes, and no more once a light is lit.", async () => {
  await go("The Sealed Vault", "crypt", "A low vault of black stone.");
  carry([]);
  const blind = () => sightInTheDark(world.campaignId)?.blind.sort() ?? [];
  assert.deepEqual(blind(), ["Isk", "Wren"]);
  assert.match(inTheDarkWords({ blind: ["Isk", "Wren"], darkvision: [], clear: [] }), /Nothing is lit here: Isk and Wren see nothing\. Give Isk and Wren only what they hear, smell and touch/);
  assert.equal(inTheDarkWords(null), "");
  carry(torch);
  assert.equal((await world.invoke("use_item", { characterId: isk.id, item: "Torch" })).ok, true);
  assert.deepEqual(blind(), []);
  assert.notEqual(rollerLight(world.campaignId, world.sheet(wren.id)), "dark");
  // A light the last passage has burning is the table's light, lit by a tool
  // or not: "In the torchlight four ghouls lift their heads" was followed by
  // "Nothing is lit here", and the hero swung at nothing.
  carry([]);
  tell("The slab grinds shut. In the torchlight four ghouls lift their heads from a coffin.");
  assert.deepEqual(blind(), []);
  tell("The last torch goes out with a hiss, and the cellar is pitch black.");
  assert.deepEqual(blind(), ["Isk", "Wren"]);
  assert.match(skyWords("outdoors", "dark", "", "dim"), /lamps, fires or lit windows give dim light here/);
  assert.match(skyWords("outdoors", "dark", "", "dark"), /^It is dark;/);
});

await test("The light a passage tells is read at its newest word, and a light put out is out.", () => {
  for (const lit of [
    "The gallery opens into a black cavern, water dripping somewhere. Avery's lamp finds two hook horrors on the far side.",
    "Cora's lantern shows the gallery for thirty feet and no more.",
    "The raiders are asleep around the embers.",
    "Avery holds the lantern up against the dark, and something cold moves past its light.",
    "The lamp burns with a steady light.",
    "Torches gutter in their brackets along the wall.",
    "The passage opens on a cavern so wide that the lamplight finds no far wall.",
  ]) assert.equal(lightTold(lit, "english"), true, lit);
  for (const dark of [
    "The stairs go down into the black. Something drips.",
    "The last torch goes out with a hiss, and the cellar is pitch black.",
    "In the torchlight the ghouls rise. Then the torch dies.",
    "Bram blows out the candle.",
    "The lanterns go dark one by one.",
    "An unlit lantern hangs on a hook.",
    "There is no light here at all.",
    "Her face lights up.",
  ]) assert.equal(lightTold(dark, "english"), false, dark);
  assert.equal(lightTold("Im Fackelschein heben vier Ghule den Kopf.", "german"), false);
});

world.close();
finish();
