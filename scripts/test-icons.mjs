// The painted icon set and the library that addresses it. The app computes an
// icon's path from its kind and name instead of loading a manifest, so the one
// thing that must never drift is the slug rule: this walks every icon the
// generator shipped and proves the library finds it.
// See docs/visual-overhaul-plan.md 8b.2.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { iconSlug, iconPath, familyIconPath, iconCandidates } = await import("../src/lib/icons.ts");
const { ABILITY_EFFECTS, SPELL_GLYPHS, spellGlyphSrc, spellGlyphLabel } = await import("../src/lib/battlemap/spell-glyph-logic.ts");
const { actionGlyph, abilityIcon, monsterEffectGlyph, withAbilityGlyph } = await import("../src/lib/battlemap/ability-glyphs.ts");
const { buildIconList, slugify } = await import("./icon-set.mjs");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ICONS = path.join(ROOT, "public", "assets", "icons");
const UI = path.join(ROOT, "public", "assets", "ui");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const folderBytes = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (sum, entry) => sum + (entry.isDirectory() ? folderBytes(path.join(dir, entry.name)) : statSync(path.join(dir, entry.name)).size),
    0,
  );

test("the library slugs a name exactly as the catalogue does", () => {
  for (const name of ["Fireball", "Tasha's Hideous Laughter", "Melf’s Acid Arrow", "Élan of the Fey", "Potion of Healing (Greater)", "  Bag  of Holding  ", "+1 Longsword", "Reflex Booster II"]) {
    assert.equal(iconSlug(name), slugify(name), name);
  }
});

test("paths are root relative and the fallback chain is own icon, then family", () => {
  assert.equal(iconPath("spell", "Magic Missile"), "/assets/icons/glyph/spell-force.webp");
  assert.equal(familyIconPath("spell-evocation"), "/assets/icons/family/spell-evocation.webp");
  assert.deepEqual(iconCandidates({ kind: "item", key: "Chain Mail", family: "item-armor" }), [
    "/assets/icons/inventory/armor-chain-mail.webp",
    // The armor family draws the breastplate's circular painting.
    "/assets/icons/inventory/armor-breastplate.webp",
  ]);
  // A name the catalogue never painted is not asked for: its family's icon
  // is the first and only try.
  assert.deepEqual(iconCandidates({ kind: "item", key: "Rope, hempen (50 feet)", family: "item-gear" }), [
    "/assets/icons/family/item-gear.webp",
  ]);
  assert.deepEqual(iconCandidates({ kind: "feat", key: "Athletic" }), ["/assets/icons/glyph/ability-move.webp"]);
  assert.deepEqual(iconCandidates({ kind: "feat", key: "Alert" }), ["/assets/icons/glyph/spell-detection.webp"]);
});

test("the glyph a page's header names ships in public/", () => {
  // A header whose picture is missing shows a broken image on every visit.
  // Read from the source, since the pages bring the browser with them: the
  // three character pages draw their own header, and the rest hand the glyph
  // to PageShell.
  const named = [];
  const pages = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) pages(full);
      else if (entry.name === "page.tsx") {
        const source = readFileSync(full, "utf8");
        for (const [, key] of source.matchAll(/kind: "glyph", key: "([a-z0-9-]+)" \}\} size="size-12" className="page-glyph"/g)) named.push(key);
        for (const [, key] of source.matchAll(/<PageShell\b[^>]*?\bglyph="([a-z0-9-]+)"/g)) named.push(key);
      }
    }
  };
  pages(path.join(ROOT, "src", "app"));
  assert.ok(named.length >= 10, `found ${named.length} page glyphs`);
  assert.deepEqual(named.filter((key) => !existsSync(path.join(ROOT, "public", "assets", "icons", "glyph", `${key}.webp`))), []);
});

if (existsSync(path.join(ICONS, "manifest.json"))) {
  const manifest = JSON.parse(readFileSync(path.join(ICONS, "manifest.json"), "utf8"));

  const catalogue = new Map((await buildIconList()).map((entry) => [entry.id, entry]));
  test("the generator preserves the authored class, school, item, score and skill icons", () => {
    const { subjects } = JSON.parse(readFileSync(path.join(ROOT, "docs/art/identity-icons/prompts.json"), "utf8"));
    const identities = manifest.icons.filter(({ id }) => /^(family-(class|spell|item)|glyph-(ability|skill))-/.test(id));
    assert.deepEqual(identities.map(({ id }) => id).sort(), Object.keys(subjects).sort());
    for (const icon of identities) {
      const entry = catalogue.get(icon.id);
      assert.ok(entry?.externalArt, icon.id);
      assert.equal(entry.subject, subjects[icon.id], icon.id);
      assert.equal(icon.generator, "image_gen", icon.id);
      assert.equal(icon.bytes, statSync(path.join(ROOT, "public", icon.src)).size, icon.id);
      assert.deepEqual([icon.width, icon.height], [128, 128], icon.id);
    }
  });

  test("every shipped icon is where the library looks for it", () => {
    const lost = [];
    for (const icon of manifest.icons) {
      if (iconPath(icon.group, icon.key) !== icon.src) lost.push(`${icon.id}: ${iconPath(icon.group, icon.key)} is not ${icon.src}`);
      else if (!existsSync(path.join(ROOT, "public", icon.src))) lost.push(`${icon.id}: no file at ${icon.src}`);
    }
    assert.deepEqual(lost.slice(0, 8), []);
  });

  test("the fallback families the app names all exist", () => {
    for (const family of ["item-gear", "item-weapon", "item-armor", "item-magic_item", "class-wizard", "class-fighter", "class-netrunner", "spell-evocation", "damage-fire"]) {
      assert.ok(existsSync(path.join(ROOT, "public", familyIconPath(family))), family);
    }
  });

  test("every name-free description belongs to an icon in the set", () => {
    const subjects = JSON.parse(readFileSync(path.join(ROOT, "scripts", "icon-subjects.json"), "utf8")).subjects;
    const ids = new Set(manifest.icons.map((icon) => icon.id));
    assert.deepEqual(Object.keys(subjects).filter((id) => !ids.has(id)), []);
  });

  test("every glyph a screen names by hand is painted", () => {
    // GameIcon renders nothing for a missing file, so a typo or a glyph
    // that was never rendered shows an empty plate and no error.
    const named = new Set();
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name)) {
          const source = readFileSync(full, "utf8");
          for (const m of source.matchAll(/\bglyph[:=]\s*"([a-z0-9]+-[a-z0-9-]+)"|kind: "glyph", key: "([a-z0-9]+-[a-z0-9-]+)"/g)) named.add(m[1] ?? m[2]);
        }
      }
    };
    walk(path.join(ROOT, "src"));
    const missing = [...named].filter((key) => !existsSync(path.join(ICONS, "glyph", `${key}.webp`)));
    assert.deepEqual(missing, []);
  });

  test("the icon set and the UI furniture fit the budgets the apps carry them under", () => {
    // Compact items share their inventory paintings. Keep the savings
    // inside the existing budget for the apps that bundle this folder.
    assert.ok(folderBytes(ICONS) <= 15 * 1024 * 1024, `icons are ${(folderBytes(ICONS) / 1048576).toFixed(1)} MB`);
    if (existsSync(UI)) assert.ok(folderBytes(UI) <= 3 * 1024 * 1024, `ui is ${(folderBytes(UI) / 1048576).toFixed(1)} MB`);
  });
}

test("retired spell and ability paintings stay out of the app and its indexes", () => {
  const manifest = JSON.parse(readFileSync(path.join(ICONS, "manifest.json")));
  const painted = JSON.parse(readFileSync(path.join(ROOT, "src/lib/painted-icons.json")));
  for (const group of ["feat", "feature", "option", "spell"]) {
    const dir = path.join(ICONS, group);
    if (existsSync(dir)) assert.deepEqual(readdirSync(dir), []);
    assert.ok(!manifest.icons.some((icon) => icon.group === group));
    assert.ok(!(group in painted));
  }
  assert.deepEqual(iconCandidates({ kind: "spell", key: "Magic Missile", family: "spell-evocation" }), ["/assets/icons/glyph/spell-force.webp"]);
  assert.deepEqual(iconCandidates({ kind: "feature", key: "Chef's Treats" }), ["/assets/icons/glyph/spell-guard.webp"]);
  assert.equal(iconPath("feature", "Second Wind"), iconPath("spell", "Cure Wounds"));
  assert.equal(iconPath("option", "Maneuver: Trip Attack"), iconPath("feature", "Trip Attack"));
});

test("a name nobody listed keeps its class emblem or a feat's own glyph, never a question mark", () => {
  const emblem = "/assets/icons/family/class-cleric.webp";
  assert.deepEqual(iconCandidates({ kind: "feature", key: "A Gift From the Story", family: "class-cleric" }), [emblem]);
  assert.deepEqual(iconCandidates(abilityIcon("feature", "A Gift From the Story", [], "class-cleric")), [emblem]);
  assert.deepEqual(iconCandidates(abilityIcon("feature", "A Gift From the Story", [{ steps: [] }], "class-cleric")), [emblem], "an action still being written");
  assert.equal(iconPath("feat", "An unwritten feat"), "/assets/icons/glyph/rest-inspiration.webp");
  assert.ok(existsSync(path.join(ROOT, "public", iconPath("feat", "An unwritten feat"))));
  assert.equal(iconPath("feature", "An unwritten feature"), iconPath("glyph", "spell-unknown"));
  const card = { icon: { kind: "feature", key: "A Gift From the Story", family: "class-cleric" } };
  assert.equal(withAbilityGlyph(card, (s) => s).glyph, undefined, "its card keeps the emblem too");
  assert.equal(withAbilityGlyph({ ...card, glyph: "unknown" }, (s) => s).glyph, undefined);
});

test("an icon kept from an older version, by name or by the old file's own id, still draws a picture", () => {
  for (const [kind, key] of [["feature", "sneak-attack"], ["feature", "Sneak Attack"], ["option", "maneuver-trip-attack"], ["feat", "athletic"], ["spell", "fireball"], ["spell", "heroes-feast"], ["family", "option-maneuver"]]) {
    const [src] = iconCandidates({ kind, key });
    assert.ok(src?.startsWith("/assets/icons/glyph/"), `${kind}/${key}: ${src}`);
    assert.ok(existsSync(path.join(ROOT, "public", src)), src);
    assert.notEqual(src, iconPath("glyph", "spell-unknown"), `${kind}/${key}`);
  }
});

// What the SRD 5.1 text of each does, so a later sort of the table by eye
// cannot quietly swap them.
test("SRD abilities wear the glyph of what their text does", () => {
  for (const [glyph, names] of Object.entries({
    guard: ["Danger Sense", "Steel Will", "Aura of Courage", "Aura of Devotion", "Relentless Rage", "Divine Health", "Purity of Body", "Purity of Spirit", "Tranquility", "Mindless Rage", "Elusive", "Slippery Mind", "Fey Ancestry", "Countercharm", "Sculpt Spells", "Metamagic: Careful Spell", "Evasion", "Uncanny Dodge"],
    move: ["Natural Explorer", "Land's Stride", "Fast Movement"],
    stealth: ["Empty Body", "Hide in Plain Sight", "Vanish"],
    detection: ["Feral Senses", "Divine Sense"],
    buff: ["Feral Instinct", "Favored Enemy", "Foe Slayer", "Stroke of Luck", "Jack of All Trades", "Remarkable Athlete", "Primal Champion", "Overchannel", "Empowered Evocation", "Bardic Inspiration"],
    heal: ["Survivor", "Lay on Hands", "Second Wind"],
    recover: ["Superior Inspiration", "Sorcerous Restoration", "Arcane Recovery", "Natural Recovery"],
    reroll: ["Indomitable"],
    extra: ["Action Surge", "Extra Attack"],
    transform: ["Wild Shape", "Circle Forms", "Archdruid"],
    turn: ["Channel Divinity: Turn Undead", "Destroy Undead (CR 1/2)"],
    knockdown: ["Open Hand Technique"],
    choice: ["Draconic Ancestry"],
  })) {
    for (const name of names) assert.equal(iconPath("feature", name), spellGlyphSrc(glyph), name);
  }
});

test("every published ability has a unique key, an accessible effect and a shipped glyph", () => {
  const table = {};
  for (const file of ["hand-glyph-table.json", "ability-glyph-table.json"]) {
    const rows = JSON.parse(readFileSync(path.join(ROOT, "src/lib/battlemap", file)));
    for (const [glyph, names] of Object.entries(rows)) (table[glyph] ??= []).push(...names);
  }
  const known = new Set([...SPELL_GLYPHS, ...Object.keys(ABILITY_EFFECTS)]);
  const keys = new Set();
  for (const [glyph, names] of Object.entries(table)) {
    assert.ok(known.has(glyph) && spellGlyphLabel(glyph), glyph);
    const src = spellGlyphSrc(glyph);
    assert.ok(existsSync(path.join(ROOT, "public", src)), src);
    for (const name of names) {
      assert.ok(!keys.has(name), name);
      keys.add(name);
      assert.equal(iconPath("feature", name), src, name);
      const bare = name.replace(/^(channel-divinity|maneuver|gadget|discipline|invocation|rune|infusion|metamagic|arcane-shot)-/, "");
      if (bare !== name && !/^\d/.test(bare)) assert.equal(iconPath("feature", bare), src, name);
    }
  }
  for (const glyph of Object.keys(ABILITY_EFFECTS)) assert.ok(table[glyph]?.length, glyph);
  const { options, kinds } = JSON.parse(readFileSync(path.join(ROOT, "src/lib/srd/options.json")));
  for (const kind of Object.keys(kinds)) assert.ok(keys.has(iconSlug(`option-${kind}`)), kind);
  for (const { k, n } of options) assert.ok(keys.has(iconSlug(`${k}-${n}`)), n);
});

test("a weapon-dependent ability uses its damage type when the card supplies one", () => {
  const effect = (key, damageType) => withAbilityGlyph({ icon: { kind: "feature", key }, damageType, targetWords: "" }, (s) => s).glyph;
  const wielded = { icon: { kind: "feature", key: "Workshop strike" }, glyph: "physical", damageType: "slashing" };
  assert.deepEqual(withAbilityGlyph(wielded, (s) => s), { ...wielded, glyph: "slashing" });
  assert.equal(monsterEffectGlyph("bludgeoning/cold", "prone"), "bludgeoning");
  assert.equal(effect("Maneuver: Quick Toss"), "physical");
  assert.equal(effect("Maneuver: Quick Toss", "piercing"), "piercing");
  assert.equal(effect("Maneuver: Sweeping Attack", "slashing"), "slashing");
  assert.equal(effect("Maneuver: Trip Attack", "bludgeoning"), "knockdown");
  // A monk's blows land as claws or as force on some tables: the glyph follows
  // the card's dice, and a fist without a type stays a fist.
  assert.equal(effect("Flurry of Blows"), "bludgeoning");
  assert.equal(effect("Flurry of Blows", "slashing"), "slashing");
  assert.equal(effect("Martial Arts", "force"), "force");
  assert.equal(iconPath("feature", "Claws (1d4 slashing unarmed strike)"), spellGlyphSrc("slashing"));
  assert.equal(iconPath("feature", "Iron Jaw"), spellGlyphSrc("guard"));
  assert.equal(iconPath("feat", "Polearm Master"), spellGlyphSrc("bludgeoning"));
  assert.equal(iconPath("feat", "Slasher"), spellGlyphSrc("slashing"));
  assert.equal(iconPath("feature", "Hungry Jaws"), spellGlyphSrc("piercing"));
});

test("workshop steps override the published name on cards and chips", () => {
  for (const [steps, glyph] of [
    [[{ kind: "move", direction: "pull" }], "push"],
    [[{ kind: "condition", condition: "prone" }], "knockdown"],
    [[{ kind: "condition", condition: "frightened" }], "fear"],
    [[{ kind: "damage", type: "acid" }], "acid"],
    [[{ kind: "damage", type: "piercing" }], "piercing"],
    [[{ kind: "attack", wielded: true }], "physical"],
    [[{ kind: "heal" }], "heal"],
    [[{ kind: "temp_hp" }], "guard"],
  ]) {
    const icon = abilityIcon("feat", "Action Surge", [{ steps }]);
    assert.deepEqual(iconCandidates(icon), [spellGlyphSrc(glyph)]);
    const card = { icon: { kind: "feature", key: "Action Surge" }, glyph: actionGlyph(steps) };
    assert.equal(withAbilityGlyph(card, (s) => s).glyph, glyph);
  }
});

console.log(`icons: ${passed} checks passed`);
