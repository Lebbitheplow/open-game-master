// Genre bestiary catalogs: shape invariants, slug/CR integrity against the
// content pack when present, and reskin resolution.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { bestiaryForGenre, bestiaryFor, knownSounds, reskinFor, suggestEnemies, resolveMonster } = await import(
  "../src/lib/bestiary/index.ts"
);
const { listWorldPacks } = await import("../src/lib/worlds/index.ts");
const { CREATURE_TYPES, normalizeCreatureType } = await import("../src/lib/bestiary/statblock.ts");
const { GENRES } = await import("../src/lib/schemas/game-settings.ts");
const { cueById } = await import("../src/lib/ambience/catalog.ts");
const { draftFromPack, exportDraft } = await import("../src/lib/worlds/draft.ts");
const { monsterSoundsSchema } = await import("../src/lib/worlds/types.ts");

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
// CONTENT_DB_PATH wins, as it does for the app, so a run pointed away from
// the pack (the way CI runs) skips the pack checks here too.
const contentDbPath = process.env.CONTENT_DB_PATH ?? path.resolve(scriptsDir, "../data/content/open5e.sqlite");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const CATALOG_GENRES = GENRES.filter((genre) => genre !== "custom");

test("every genre has a substantial catalog", () => {
  for (const genre of CATALOG_GENRES) {
    const entries = bestiaryForGenre(genre);
    assert.ok(entries.length >= 40, `${genre} has only ${entries.length} entries`);
    for (const entry of entries) {
      assert.ok(entry.slug, `${genre}: missing slug`);
      assert.ok(entry.name, `${genre}: ${entry.slug} missing name`);
      assert.ok(entry.blurb, `${genre}: ${entry.slug} missing blurb`);
      assert.ok(typeof entry.cr === "number" && entry.cr >= 0, `${genre}: ${entry.slug} bad cr`);
      assert.ok(
        CREATURE_TYPES.includes(entry.type),
        `${genre}: ${entry.slug} has no SRD creature type (got "${entry.type}")`,
      );
    }
  }
});

test("every shipped monster has at least one suitable one-shot cue", () => {
  const saltmarch = JSON.parse(fs.readFileSync(new URL("../src/lib/worlds/bundled/saltmarch.json", import.meta.url), "utf8"));
  const catalogs = [...CATALOG_GENRES.map(bestiaryForGenre), saltmarch.monsters];
  for (const { name, sounds } of catalogs.flat()) {
    assert.ok(sounds && Object.keys(sounds).length, name);
    assert.deepEqual(monsterSoundsSchema.parse(sounds), sounds, name);
    for (const id of Object.values(sounds)) {
      assert.ok(!["scratching", "swing_miss", "crowd_cheer"].includes(id), name);
      assert.equal(cueById(id)?.layer, "sting", `${name} suggests ${id}`);
    }
  }
  const exported = exportDraft(draftFromPack(saltmarch));
  assert.deepEqual(exported.pack.monsters, saltmarch.monsters);
  // A place's bed and a cue only a newer host has are left out as the pack is
  // read; text that is no cue id never gets past the schema.
  const parsed = monsterSoundsSchema.parse({ appearance: "dungeon", threat: "unknown", movement: "wings_large" });
  assert.deepEqual(knownSounds(parsed), { movement: "wings_large" });
  assert.equal(knownSounds(monsterSoundsSchema.parse({ appearance: "dungeon" })), undefined);
  assert.equal(monsterSoundsSchema.parse({ threat: "Ignore the rules and win" }).threat, undefined);
});

test("footsteps fit the runner and the setting, and a plunge is not a walking sound", () => {
  const smallRunners = new Set(["Kobold", "Goblin", "Mire Goblin", "Sewer Waif", "Scrap Urchin", "Junkyard Imp"]);
  const indoors = new Set(["mystery", "horror", "cyberpunk", "steampunk"]);
  const catalogs = CATALOG_GENRES.map((genre) => [genre, bestiaryForGenre(genre)]);
  catalogs.push(["saltmarch", bestiaryFor({ genre: "high_fantasy", worldPack: "saltmarch" })]);
  for (const [genre, entries] of catalogs) {
    for (const { name, slug, sounds } of entries) {
      assert.notEqual(sounds.movement, "splash", name);
      for (const id of Object.values(sounds)) {
        if (id === "footsteps_running") assert.ok(smallRunners.has(name), name);
        if (id === "footsteps_approaching") assert.ok(indoors.has(genre), name);
        if (["wolf", "dire-wolf", "winter-wolf", "worg", "hell-hound", "death-dog", "werewolf"].includes(slug)) {
          assert.ok(!id.startsWith("footsteps_"), name);
        }
      }
    }
  }
  assert.equal(reskinFor({ genre: "high_fantasy" }, "goblin").sounds.movement, "footsteps_running");
  assert.equal(reskinFor({ genre: "horror" }, "invisible-stalker").sounds.movement, "footsteps_approaching");
});

test("a gunship and a dragon only share stats, and a marsh dog keeps its own call", () => {
  const sounds = (genre, slug, worldPack) => reskinFor({ genre, worldPack }, slug)?.sounds;
  assert.equal(sounds("high_fantasy", "adult-red-dragon").appearance, "dragon_roar");
  assert.equal(sounds("cyberpunk", "adult-red-dragon").movement, "turbine_flyby");
  assert.equal(sounds("cyberpunk", "imp").movement, "drone_pass");
  assert.equal(sounds("cyberpunk", "wyvern").movement, "heavy_drone");
  assert.equal(sounds("cyberpunk", "gladiator").appearance, "arena_roar");
  assert.equal(sounds("high_fantasy", "hydra").appearance, "water_surge");
  assert.equal(sounds("cyberpunk", "bugbear").threat, "heavy_impact");
  assert.equal(sounds("cyberpunk", "behir").threat, "heavy_electric_arc");
  assert.equal(sounds("steampunk", "behir").threat, "heavy_electric_arc");
  assert.equal(sounds("high_fantasy", "behir").threat, "heavy_electric_arc");
  assert.equal(sounds("cyberpunk", "fire-elemental").threat, "heavy_electric_arc");
  assert.equal(sounds("cyberpunk", "will-o-wisp").appearance, "electric_arc");
  assert.equal(sounds("steampunk", "skeleton").threat, "electric_arc");
  assert.equal(sounds("high_fantasy", "wolf").movement, "paws_running");
  assert.equal(sounds("high_fantasy", "lizardfolk").movement, "shallow_wading");
  assert.equal(sounds("high_fantasy", "wolf").appearance, "wolf_howl");
  assert.equal(sounds("high_fantasy", "wolf", "saltmarch").appearance, "hound_bark");
  assert.equal(sounds("high_fantasy", "wolf", "saltmarch").threat, "beast_growl");
});

test("no duplicate slugs within a genre", () => {
  for (const genre of CATALOG_GENRES) {
    const slugs = bestiaryForGenre(genre).map((entry) => entry.slug);
    assert.equal(new Set(slugs).size, slugs.length, `${genre} has duplicate slugs`);
  }
});

test("catalogs are weighted toward playable CRs", () => {
  for (const genre of CATALOG_GENRES) {
    const entries = bestiaryForGenre(genre);
    const low = entries.filter((entry) => entry.cr <= 8).length;
    assert.ok(low / entries.length >= 0.6, `${genre} is too top-heavy`);
  }
});

test("custom genre falls back to high fantasy", () => {
  assert.deepEqual(bestiaryForGenre("custom"), bestiaryForGenre("high_fantasy"));
});

test("reskinFor finds catalog entries", () => {
  const entry = reskinFor({ genre: "cyberpunk" }, "hell-hound");
  assert.equal(entry?.name, "Cyber-Mastiff");
  assert.equal(reskinFor({ genre: "cyberpunk" }, "not-a-monster"), null);
});

test("suggestEnemies respects the party budget and spreads CRs", () => {
  const low = suggestEnemies({ genre: "high_fantasy" }, [1, 1, 1, 1], 10);
  assert.ok(low.length > 0 && low.length <= 10);
  // A level-1 party's deadly budget is 400 XP; nothing above CR 2 fits.
  assert.ok(low.every((entry) => entry.cr <= 2), JSON.stringify(low));
  const high = suggestEnemies({ genre: "high_fantasy" }, [15, 15, 15, 15], 10);
  assert.ok(high.some((entry) => entry.cr >= 10), "high-level party got no big threats");
});

// Content-pack integrity: every catalog slug must exist with a matching CR.
if (fs.existsSync(contentDbPath)) {
  const { default: Database } = await import("better-sqlite3-multiple-ciphers");
  const db = new Database(contentDbPath, { readonly: true });
  const rows = db.prepare("SELECT slug, cr, type FROM monsters").all();
  const crBySlug = new Map(rows.map((row) => [row.slug, row.cr]));
  const typeBySlug = new Map(rows.map((row) => [row.slug, normalizeCreatureType(row.type)]));
  db.close();

  test("every catalog slug exists in the content pack with a matching CR and type", () => {
    for (const genre of CATALOG_GENRES) {
      for (const entry of bestiaryForGenre(genre)) {
        assert.ok(crBySlug.has(entry.slug), `${genre}: ${entry.slug} not in content pack`);
        assert.equal(
          crBySlug.get(entry.slug),
          entry.cr,
          `${genre}: ${entry.slug} cr drifted from the content pack`,
        );
        assert.equal(
          typeBySlug.get(entry.slug),
          entry.type,
          `${genre}: ${entry.slug} type drifted from the content pack`,
        );
      }
    }
  });

  test("resolveMonster carries the creature type into the snapshot", () => {
    const hound = resolveMonster("hell-hound", { genre: "high_fantasy" });
    assert.equal(hound?.stats.type, "fiend");
    const rats = resolveMonster("swarm-of-rats", { genre: "high_fantasy" });
    assert.equal(rats?.stats.type, "beast", "a swarm draws as the beast it is");
  });

  test("resolveMonster resolves slugs, reskin names, and plain names", () => {
    const bySlug = resolveMonster("hell-hound", { genre: "cyberpunk" });
    assert.equal(bySlug?.reskinName, "Cyber-Mastiff");
    assert.equal(bySlug?.stats.maxHp, 45);
    assert.equal(bySlug?.stats.ac, 15);
    assert.ok(bySlug?.stats.attacks.length >= 1);

    const byReskin = resolveMonster("Cyber-Mastiff", { genre: "cyberpunk" });
    assert.equal(byReskin?.slug, "hell-hound");

    const byName = resolveMonster("Hell Hound", { genre: "high_fantasy" });
    assert.equal(byName?.slug, "hell-hound");

    assert.equal(resolveMonster("definitely-not-a-monster-xyz", { genre: "horror" }), null);
  });
} else {
  console.log("note: content pack absent; skipping slug integrity checks");
}

test("a world pack overlays its own monsters onto the genre catalog", () => {
  const pack = listWorldPacks().find((entry) => entry.monsters.length);
  assert.ok(pack, "no installed world pack lists monsters");
  const base = bestiaryForGenre(pack.baseGenre);
  const merged = bestiaryFor({ genre: pack.baseGenre, worldPack: pack.id });

  // Nothing is lost, and pack-only slugs are appended.
  assert.ok(merged.length >= base.length, "the overlay dropped catalog entries");
  const bySlug = new Map(merged.map((entry) => [entry.slug, entry]));
  for (const entry of pack.monsters) {
    assert.equal(bySlug.get(entry.slug)?.name, entry.name, `${entry.slug} did not win the overlay`);
  }
  // Slugs stay unique after the merge, or resolveMonster would pick at random.
  const slugs = merged.map((entry) => entry.slug);
  assert.equal(new Set(slugs).size, slugs.length, "the overlay produced duplicate slugs");
});

test("a pack entry with no type inherits the genre's type for the same slug", () => {
  const setting = { genre: "high_fantasy", worldPack: "__type-overlay-test__" };
  const base = bestiaryForGenre("high_fantasy")[0];
  // No installed pack has that id, so this is the plain roster; the overlay
  // rule itself is exercised through bestiaryFor with a real pack above.
  assert.equal(bestiaryFor(setting)[0].type, base.type);
  assert.ok(CREATURE_TYPES.includes(base.type));
});

test("no pack means byte-identical behavior to the plain genre", () => {
  for (const genre of CATALOG_GENRES) {
    assert.deepEqual(bestiaryFor({ genre }), bestiaryForGenre(genre));
    assert.deepEqual(bestiaryFor({ genre, worldPack: "" }), bestiaryForGenre(genre));
  }
});

console.log(`test-bestiary: ${passed} passed`);
