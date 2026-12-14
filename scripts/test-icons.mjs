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
const { slugify, SPELL_PAINTINGS_WORN } = await import("./icon-set.mjs");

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
  assert.equal(iconPath("spell", "Magic Missile"), "/assets/icons/spell/magic-missile.webp");
  assert.equal(familyIconPath("spell-evocation"), "/assets/icons/family/spell-evocation.webp");
  assert.deepEqual(iconCandidates({ kind: "item", key: "Chain Mail", family: "item-armor" }), [
    "/assets/icons/item/chain-mail.webp",
    // The armor family draws the breastplate's circular painting.
    "/assets/icons/inventory/armor-breastplate.webp",
  ]);
  // A name the catalogue never painted is not asked for: its family's icon
  // is the first and only try.
  assert.deepEqual(iconCandidates({ kind: "item", key: "Rope, hempen (50 feet)", family: "item-gear" }), [
    "/assets/icons/family/item-gear.webp",
  ]);
  assert.deepEqual(iconCandidates({ kind: "feat", key: "Athletic" }), ["/assets/icons/feat/athletic.webp"]);
  assert.deepEqual(iconCandidates({ kind: "feat", key: "Alert" }), [], "no painting, no family: nothing is asked for");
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
    // The 115 additional base paintings (re-encoded at q80 with q80 alpha,
    // 1.24 MiB) and the 42 legacy paths, which point at their circular
    // paintings and keep no copy, leave the folder at 14.5 MiB. Cards are
    // unchanged.
    assert.ok(folderBytes(ICONS) <= 15 * 1024 * 1024, `icons are ${(folderBytes(ICONS) / 1048576).toFixed(1)} MB`);
    if (existsSync(UI)) assert.ok(folderBytes(UI) <= 3 * 1024 * 1024, `ui is ${(folderBytes(UI) / 1048576).toFixed(1)} MB`);
  });
}

// A spell is drawn as its glyph everywhere (spell-glyph-logic.ts), so the
// per-spell paintings were retired after 0.35.0; only the ones a class
// feature still wears through ICON_ALIASES stay. The generator's list, the
// folder, the manifest and the painted index all name exactly those, so a
// new alias to a spell painting fails here until its file is kept, and a
// generator run never paints the retired ones back.
test("the spell paintings kept are exactly the ones a class feature wears", () => {
  const source = readFileSync(path.join(ROOT, "src", "lib", "icons.ts"), "utf8");
  const worn = [...source.matchAll(/\{ kind: "spell", slug: "([a-z0-9-]+)" \}/g)].map((match) => match[1]).sort();
  assert.ok(worn.length > 0, "icons.ts has spell aliases to read");
  assert.deepEqual([...SPELL_PAINTINGS_WORN].sort(), [...new Set(worn)], "icon-set.mjs SPELL_PAINTINGS_WORN matches the spell aliases in icons.ts");
  const files = readdirSync(path.join(ICONS, "spell")).map((file) => file.replace(/\.webp$/, "")).sort();
  assert.deepEqual(files, [...SPELL_PAINTINGS_WORN].sort(), "public/assets/icons/spell holds the worn paintings and nothing else");
  const manifest = JSON.parse(readFileSync(path.join(ICONS, "manifest.json"), "utf8"));
  const listed = manifest.icons.filter((icon) => icon.group === "spell").map((icon) => icon.src.split("/").pop().replace(/\.webp$/, "")).sort();
  assert.deepEqual(listed, files, "the manifest lists the same spell paintings");
  const painted = JSON.parse(readFileSync(path.join(ROOT, "src", "lib", "painted-icons.json"), "utf8"));
  assert.deepEqual([...painted.spell].sort(), files, "painted-icons.json lists the same spell paintings");
  // A spell with no painting asks for none: its card falls to the school.
  assert.deepEqual(iconCandidates({ kind: "spell", key: "Magic Missile", family: "spell-evocation" }), ["/assets/icons/family/spell-evocation.webp"]);
  assert.deepEqual(iconCandidates({ kind: "feature", key: "Chef's Treats" }), ["/assets/icons/spell/heroes-feast.webp"]);
});

test("Cyrillic-only custom item names use their family without an empty artwork request", () => {
  assert.equal(iconSlug("Дорожный плащ хранителя"), "");
  assert.deepEqual(iconCandidates({ kind: "item", key: "Дорожный плащ хранителя", family: "item-gear" }), [familyIconPath("item-gear")]);
  assert.deepEqual(iconCandidates({ kind: "item", key: "Дорожный плащ хранителя" }), []);
});

console.log(`icons: ${passed} checks passed`);
