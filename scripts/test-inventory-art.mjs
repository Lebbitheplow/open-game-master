import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import path from "node:path";
import sharp from "sharp";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
register("./lib/register-alias.mjs", import.meta.url);
const { inventoryItemIcon, stockItemIcon } = await import("../src/lib/inventory-art-logic.ts");
const { carriedItemLabel } = await import("../src/lib/content/item-labels.ts");
const { lineNamed } = await import("../src/lib/srd/item-row.ts");
const { iconCandidates } = await import("../src/lib/icons.ts");
const { equipmentArtwork } = await import("../src/lib/equipment-art-logic.ts");
const { cardArtwork } = await import("../src/lib/battlemap/card-art.ts");
const { SRD_WEAPONS } = await import("../src/lib/srd/weapons.ts");
const { SRD_ARMOR } = await import("../src/lib/srd/armor-table.ts");
const { SRD_GEAR } = await import("../src/lib/srd/adventuring-gear.ts");
const { GameIcon } = await import("../src/components/ui/GameIcon.tsx");
const { EquipmentArtProvider } = await import("../src/components/ui/EquipmentArtProvider.tsx");
const { EquipmentChips } = await import("../src/components/sheet/SheetParts.tsx");
const { SheetGearRow } = await import("../src/components/sheet/SheetGearRow.tsx");
const { SheetPaperdoll } = await import("../src/components/sheet/SheetPaperdoll.tsx");
const { buildIconList, slugify } = await import("./icon-set.mjs");
const { buildInventoryGenreScales } = await import("./generate-inventory-genre-scales.mjs");
const root = path.resolve(import.meta.dirname, "..");
const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const report = read("docs/art/inventory-2026-11-16.json").records;
const meta = read("src/lib/inventory-art.json");
const manifest = read("public/assets/icons/manifest.json").icons;
const catalogue = await buildIconList();
assert.deepEqual(read("src/lib/inventory-genre-scales.json"), await buildInventoryGenreScales());
const resolve = (name, extra = {}) => inventoryItemIcon({ name, ...extra });
const expect = (name, key, extra) => assert.equal(resolve(name, extra).key, key, name);
// The two lanterns used to have different URLs but byte-identical art.
const lanterns = [["Lantern, Hooded", "gear-hooded-lantern"], ["Lantern, Bullseye", "magic-lantern"]];
const lanternArt = lanterns.map(([name, key]) => {
  const icon = resolve(name);
  assert.equal(icon.key, key);
  assert.deepEqual(stockItemIcon({ itemName: name }), icon);
  return readFileSync(path.join(root, "public", iconCandidates(icon)[0]));
});
assert.ok(!lanternArt[0].equals(lanternArt[1]), "Bullseye and hooded lanterns need distinct silhouettes");
expect("Bullseye lantern", "magic-lantern");
expect("Hooded lantern", "gear-hooded-lantern");
for (const name of [
  "Plate", "+2 Plate", "Plate +3", "Adamantine Plate", "Mithral Plate +2", "Plate of Fire Resistance", "Armor of Resistance (Plate)",
  "Splint", "+2 Splint", "Splint +3", "Adamantine Splint", "Mithral Splint +2", "Splint of Fire Resistance", "Armor of Resistance (Splint)",
]) {
  const label = carriedItemLabel({ name }, "en");
  assert.equal(label, name.replace("Plate", "Full Plate").replace("Splint", "Splint Mail"));
  assert.deepEqual(resolve(label), resolve(name), name);
  assert.deepEqual(stockItemIcon({ itemName: label }), resolve(name));
  assert.equal(lineNamed([{ name }], label), 0);
}
for (const name of ["Full Plate", "Half Plate", "Dwarven Plate", "Breastplate", "Dinner plate", "Scrap Plate", "Plate of Soup", "Splint Mail", "Medical Splint"]) {
  assert.equal(carriedItemLabel({ name }, "en"), name);
}
assert.equal(carriedItemLabel({ name: "Plate", gear: {} }, "en"), "Plate");
assert.equal(carriedItemLabel({ name: "Splint", gear: {} }, "en"), "Splint");
assert.equal(carriedItemLabel({ name: "Splint Armor" }, "en"), "Splint Mail");
assert.equal(lineNamed([{ name: "Splint" }, { name: "Splint Mail" }], "Splint Mail"), 1);
assert.equal(carriedItemLabel({ name: "Plate", identified: false }, "en"), "Plate");
assert.equal(carriedItemLabel({ name: "Plate", srdName: "Shield" }, "en"), "Plate");
assert.equal(lineNamed([{ name: "Plate" }, { name: "Full Plate" }], "Full Plate"), 1);
assert.equal(lineNamed([{ name: "Plate +1" }, { name: "Plate +2" }], "Full Plate"), -1);
const frostIcon = resolve("Shield of Cold Resistance +3");
for (const size of ["size-8", "size-16"]) {
  const markup = renderToStaticMarkup(createElement(GameIcon, { icon: frostIcon, size }));
  assert.equal(markup.includes('data-compact="true"'), size === "size-8");
}

// A shop asks by name, the sheet by row. Both should draw one file, and
// regenerating the icons must neither repaint it nor restore retired copies.
for (const [key, name] of Object.entries(read("src/lib/named-item-art.json"))) {
  const src = `/assets/icons/item/${key}.webp`;
  const shop = stockItemIcon({ itemName: name });
  for (const ref of [shop, resolve(name), resolve("Treasure", { srdName: name })]) {
    assert.equal(iconCandidates(ref)[0], src, name);
    const html = renderToStaticMarkup(createElement(GameIcon, { icon: ref }));
    assert.ok(html.includes(src) && /transform:[^";]*scale\(/.test(html), name);
  }
  expect("Treasure", "item-gear", { identified: false, srdName: name });
  assert.ok(catalogue.find(row => row.id === `item-${key}`)?.externalArt, name);
  const bytes = readFileSync(path.join(root, "public", src));
  assert.equal(manifest.find(row => row.src === src)?.bytes, bytes.length);
  assert.ok((await sharp(bytes).metadata()).hasAlpha, name);
}
for (const [alias, key] of Object.entries(read("src/lib/legacy-inventory-art.json"))) {
  const [kind, slug] = alias.split("/");
  const src = `/assets/icons/${alias}.webp`;
  const shop = { kind, key: slug };
  assert.equal(iconCandidates(shop)[0], `/assets/icons/inventory/${key}.webp`, src);
  assert.equal(existsSync(path.join(root, "public", src)), false, src);
  assert.ok(!manifest.some(row => row.src === src), src);
  assert.ok(!catalogue.some(row => row.id === `${kind}-${slug}`), src);
}

for (const [name, expected] of [
  ["+2 Wand of the War Mage", "item/wand-of-the-war-mage-1-2-or-3"],
  ["Wand of the War Mage +1", "item/wand-of-the-war-mage-1-2-or-3"],
  ["Dagger +1", "inventory/weapon-dagger"],
  ["Carquois efficace", "item/efficient-quiver"],
  ["Poudre dessiccative", "item/dust-of-dryness"],
]) {
  for (const ref of [stockItemIcon({ itemName: name }), resolve(name)]) {
    assert.equal(iconCandidates(ref)[0], `/assets/icons/${expected}.webp`, name);
  }
}

const namedPaintings = read("docs/art/magic-items-2026-12-30.json").records;
assert.equal(namedPaintings.length, 187);
assert.equal(new Set(namedPaintings.map(row => row.export.sha256)).size, namedPaintings.length);
for (const { name, id, export: image } of namedPaintings) {
  const src = iconCandidates(resolve(name))[0];
  assert.equal(src, image.src, name);
  assert.equal(iconCandidates(resolve("Treasure", { slug: id, srdName: name }))[0], src, name);
  const bytes = readFileSync(path.join(root, "public", src));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), image.sha256, name);
  const info = await sharp(bytes).metadata();
  assert.equal(info.width, image.width, name);
  assert.equal(info.height, image.height, name);
}

const standardWeapons = SRD_WEAPONS.filter(r => meta[`weapon-${slugify(r.name)}`]);
assert.equal(standardWeapons.length, 37);
for (const row of standardWeapons) {
  expect(row.name, `weapon-${slugify(row.name)}`);
  expect(`${row.name} +1`, `weapon-${slugify(row.name)}`);
}
for (const row of SRD_ARMOR.filter(r => meta[`armor-${slugify(r.name)}`])) expect(row.name, `armor-${slugify(row.name)}`);

// Enchantments are rendered on one base file, also through stock renames.
for (const { name } of [...standardWeapons, ...SRD_ARMOR, { name: "Wooden Shield" }]) {
  const plain = resolve(name);
  assert.equal(plain.enchantment, undefined, name);
  for (const [bonus, itemName] of [[1, `+1 ${name}`], [2, `${name} (+2)`], [3, `${name}, +3`]]) {
    const icon = stockItemIcon({ itemName });
    assert.deepEqual(icon, resolve(itemName), itemName);
    assert.deepEqual(iconCandidates(icon), iconCandidates(plain), itemName);
    assert.deepEqual(icon.enchantment, { bonus, glow: "#ffffff" }, itemName);
  }
}
for (const [name, key, glow, bonus, srdName] of [
  ["Vicious Mace", "weapon-mace", "#ff5360"],
  ["Giant Slayer (Greataxe)", "weapon-greataxe", "#ffffff", 1],
  ["Frost Brand (Greatsword) +3", "weapon-greatsword", "#65e5ff", 3, "Frost Brand"],
  ["+3 Icebrand", "frost-brand", "#65e5ff", 3],
  ["Ice Brand (Dagger) +2", "weapon-dagger", "#65e5ff", 2],
  ["Icebrand +3", "weapon-longsword", "#65e5ff", 3, "Longsword"],
  ["Flame Tongue Scimitar", "weapon-scimitar", "#ff742d"],
  ["Mithral Chain Shirt", "armor-chain-shirt"],
  ["Mithril Plate", "armor-plate"],
  ["Adamantine Half Plate", "armor-half-plate"],
  ["Mithral Shield", "armor-shield"],
  ["Adamantine Longsword", "weapon-longsword"],
  ["Adamantine Plate of Fire Resistance +3", "armor-plate", "#ff742d", 3],
  ["Plate of Fire Resistance +2", "armor-plate", "#ff742d", 2],
  ["Shield of Cold Resistance +3", "armor-shield", "#65e5ff", 3],
  ["Aegis +1", "armor-wooden-shield", "#ffffff", 1, "Wooden Shield"],
  ["Dagger of Venom", "dagger-of-venom", "#64ec86", 1],
  ["Hammer of Thunderbolts", "hammer-of-thunderbolts", "#929bff", 1],
  ["Dwarven Plate", "dwarven-plate", "#ffffff", 2],
  ["Weapon +3", "cue-sword-clash", "#ffffff", 3],
  ["Armor +2", "item-armor", "#ffffff", 2],
]) {
  const icon = stockItemIcon({ itemName: name, srdName });
  assert.deepEqual(icon, resolve(name, { srdName }), name);
  assert.equal(icon.key, key, name);
  assert.equal(icon.enchantment?.glow, glow, name);
  assert.equal(icon.enchantment?.bonus, bonus, name);
  assert.ok(existsSync(path.join(root, "public", iconCandidates(icon)[0])), name);
  assert.deepEqual(resolve(name, { srdName, identified: false }), { kind: "glyph", key: "item-gear" });
}
expect("Mace +1", "weapon-mace", { slug: "weapon-1-2-or-3" });
expect("Vicious Mace", "weapon-mace", { slug: "vicious-weapon" });
for (const name of ["Weapon, +1, +2, or +3", "Arrow-Catching Shield", "Rations (+1 day)", "Potion of Healing +1"]) {
  assert.equal(resolve(name).enchantment, undefined, name);
}
const enchanted = resolve("Dagger +1", { enhanced: { weaponRiders: { bonus: 3, extra: [{ type: "cold", dice: "1d6" }] } } });
assert.deepEqual(enchanted.enchantment, { bonus: 3, glow: "#65e5ff", element: "cold" });
assert.deepEqual(resolve("Shield +2", { enhanced: { effects: [{ kind: "resistance", types: ["fire"] }] } }).enchantment, { bonus: 2, glow: "#ff742d", element: "fire" });
for (const [name, material] of [["Mithral Armor", "mithral"], ["Mithril Plate", "mithral"], ["Adamantine Armor", "adamantine"], ["Adamantine Half Plate", "adamantine"]]) {
  const icon = resolve(name);
  assert.equal(icon.material, material);
  assert.equal(icon.enchantment, undefined);
  const html = renderToStaticMarkup(createElement(GameIcon, { icon }));
  assert.ok(html.includes(`data-material="${material}"`));
  assert.doesNotMatch(html, /data-element|<text/);
}
const forged = resolve("Mithral Plate +2");
assert.equal(forged.material, "mithral");
assert.deepEqual(forged.enchantment, { glow: "#ffffff", bonus: 2 });
assert.equal(resolve("Mace", { tags: ["adamantine"] }).material, "adamantine");
assert.equal(resolve("Aegis", { srdName: "Mithral Shield" }).material, "mithral");
assert.equal(resolve("Adamantine Plate of Fire Resistance +3").material, "adamantine");
for (const [name, key] of [["Mithral Icebrand (Dagger) +3", "weapon-dagger"], ["Mithral Shield of Cold Resistance +3", "armor-shield"]]) {
  const frost = stockItemIcon({ itemName: name });
  assert.deepEqual(frost, resolve(name));
  assert.equal(frost.key, key);
  assert.equal(frost.material, "mithral");
  assert.deepEqual(frost.enchantment, { bonus: 3, glow: "#65e5ff", element: "cold" });
}
assert.equal(resolve("Adamantine Ingot").material, undefined);
assert.equal(resolve("Adamantine Shield +2", { identified: false }).material, undefined);
const variant = equipmentArtwork(enchanted, "cyberpunk", "inventory");
assert.equal(variant.key, "cyberpunk-dagger");
assert.deepEqual(variant.enchantment, enchanted.enchantment);
const icy = renderToStaticMarkup(createElement(EquipmentArtProvider, { genre: "cyberpunk" }, createElement(GameIcon, { icon: enchanted, size: "size-8" })));
assert.match(icy, /cyberpunk-dagger.webp/);
assert.match(icy, /data-element="cold"/);
assert.match(icy, /data-base="cyberpunk-dagger"/);
assert.match(icy, />\+3<\/text>/);
assert.match(icy, /#65e5ff/);
assert.doesNotMatch(icy, /#ffffff/i);

for (const [name, key] of [
  ["Bracers of Defense", "magic-bracers"], ["Bracers of Archery", "bracers-of-archery"],
  ["Aurochs Bracers", "magic-bracers"], ["Alliance Rings", "magic-ring"],
  ["Dagger of Venom", "dagger-of-venom"], ["Oathbow", "oathbow"],
  ["Dwarven Plate", "dwarven-plate"], ["Elven Chain", "elven-chain"],
  ["Wooden Shield", "armor-wooden-shield"], ["Staff of Power", "staff-of-power"],
  ["Wand of Magic Missiles", "wand-of-magic-missiles"], ["Cloak of Protection", "cloak-of-protection"],
  ["Ring of Protection", "magic-ring"], ["Ring Mail", "armor-ring-mail"],
  ["Crossbow, light", "weapon-light-crossbow"], ["Longswords", "weapon-longsword"],
  ["Épée longue", "weapon-longsword"], ["Cotte de mailles", "armor-chain-mail"],
  ["Rope, hempen (50 feet)", "gear-rope"], ["Lantern, Hooded", "gear-hooded-lantern"],
  ["Manacles", "magic-shackles"], ["Potion of Healing (Greater)", "gear-potion-of-healing"],
  ["Spell Scroll (3rd level)", "gear-spell-scroll"], ["Crystal Ball", "magic-orb"],
  ["Dimensional Shackles", "magic-shackles"], ["Wind Fan", "magic-fan"],
  ["Quiver", "gear-quiver"], ["Efficient Quiver", "efficient-quiver"],
  ["Lute", "gear-lute"], ["Drum", "gear-drum"],
  ["Lute of Echoes", "gear-lute"], ["Drum of Thunder", "gear-drum"],
  ["Dust of Disappearance", "dust-of-disappearance"], ["Dust of Dryness", "dust-of-dryness"],
  ["Dust of Sneezing and Choking", "dust-of-sneezing-and-choking"],
  ["Carquois", "gear-quiver"], ["Carquois efficace", "efficient-quiver"],
  ["Luth", "gear-lute"], ["Tambour", "gear-drum"],
  ["Poudre dessiccative", "dust-of-dryness"], ["Poudre à éternuer", "dust-of-sneezing-and-choking"],
  ["Poussière de disparition", "dust-of-disappearance"],
  ["Arcane Focus", "magic-gem"], ["Crystal", "magic-gem"],
  ["Arcane Focus (orb)", "magic-orb"], ["Arcane Focus (rod)", "magic-rod"],
  ["Arcane Focus (staff)", "magic-staff"], ["Arcane Focus (wand)", "magic-wand"],
  ["Wooden Staff (druidic focus)", "magic-staff"], ["Yew Wand", "magic-wand"],
  ["Spellbook", "magic-book"], ["Robes", "magic-robe"], ["Vestments", "magic-robe"],
  ["Playing Card Set", "magic-deck"], ["Deck of playing cards", "magic-deck"],
  ["Sack", "magic-bag"], ["Little Bag of Sand", "magic-bag"],
  ["Ink (1 ounce bottle)", "magic-bottle"], ["Glass bottle", "magic-bottle"],
  ["Amulet", "gear-holy-symbol"], ["Cubic Gate", "cubic-gate"],
  ["Glove of Swift Return", "magic-gloves"], ["Clockwork Gauntlet", "magic-gauntlets"],
  ["Clockwork Pendant", "magic-amulet"], ["Girdle of Traveling Alchemy", "magic-belt"],
  ["Crafter’s Codex", "magic-book"], ["Resolute Bracer", "magic-bracers"],
  ["Backpack", "gear-backpack"], ["Thieves' Tools", "gear-thieves-tools"],
  ["Holy Symbol", "gear-holy-symbol"], ["Component Pouch", "gear-component-pouch"],
  ["Rations (1 day)", "gear-rations"], ["Trail rations", "gear-rations"],
  ["Waterskin", "gear-waterskin"], ["Bedroll", "gear-bedroll"],
  ["Sac à dos", "gear-backpack"], ["Outils de voleur", "gear-thieves-tools"],
  ["Symbole sacré", "gear-holy-symbol"], ["Sacoche à composantes", "gear-component-pouch"],
  ["Outre", "gear-waterskin"], ["Sac de couchage", "gear-bedroll"],
]) expect(name, key);
// Bare staves are weapon aliases; an explicitly named focus keeps its own art.
expect("Staff", "weapon-quarterstaff");
expect("Wooden Staff", "weapon-quarterstaff");
expect("Unknown focus", "item-gear", { identified: false, srdName: "Arcane Focus" });
expect("Sparkles", "dust-of-disappearance", { srdName: "Dust of Disappearance" });
expect("Ember", "magic-staff", { srdName: "Staff of Fire", gear: { looks: "magic-staff" } });
expect("Dagger of Venom", "weapon-rapier", { slug: "homebrew:example", gear: { weapon: { name: "Rapier", kind: "melee" } } });
expect("Potion of Power", "gear-potion-of-healing");
expect("Unknown powder", "item-gear", { identified: false, srdName: "Dust of Disappearance" });
expect("Diamond dust", "item-gear");
expect("Flour", "item-gear");
expect("Moonblade", "weapon-longsword", { srdName: "Longsword" });
expect("Blue Wrists", "magic-bracers", { srdName: "Bracers of Defense" });
expect("Unknown trinket", "item-gear", { identified: false, srdName: "Bracers of Defense", slug: "bracers-of-defense" });
expect("Dinner Plate", "item-gear");
expect("Signet Ring", "gear-signet-ring");
// A leading form word that only describes the next word is not the item:
// these drew boots, an ioun stone, a belt, gloves and a horn before.
for (const name of ["Boot knife", "Stone tablet", "Belt buckle", "Glove puppet", "Horn bow", "Candle holder"]) expect(name, "item-gear");
expect("Stone Staff", "magic-staff");
// A magic staff may be swung as a quarterstaff; its picture stays the staff.
expect("Splinter Staff", "magic-staff");
expect("Feather Token", "magic-feather");
for (const [name, key] of [["Ring of keys", "magic-ring"], ["Bag of flour", "magic-bag"], ["Gem (50 gp)", "magic-gem"], ["Bottle, glass", "magic-bottle"], ["Cape de voyage", "magic-cloak"]]) expect(name, key);
// The potion's name comes first or last as the GM writes it.
for (const name of ["Healing potion", "Greater healing potion", "Potion of Healing", "Potion de soins"]) expect(name, "gear-potion-of-healing");
expect("Moonblade", "weapon-rapier", { slug: "homebrew:example", gear: { weapon: { name: "Rapier", kind: "melee" } } });
expect("Amber ring blade", "item-melee", { slug: "homebrew:example", gear: { weapon: { name: "Amber ring blade", kind: "melee" } } });

const steel = resolve("Shield");
assert.equal(equipmentArtwork(steel, "steampunk", "inventory").key, "steampunk-shield");
assert.equal(equipmentArtwork(resolve("Dagger +1"), "cyberpunk", "inventory").key, "cyberpunk-dagger");
assert.equal(equipmentArtwork(steel, "high_fantasy", "inventory"), steel);
expect("Ballistic Shield", "Ballistic Shield");
// Card calls never receive the inventory kind and still choose the same wide art.
for (const [name, key] of [["Longsword", "weapon-longsword"], ["Dagger", "weapon-dagger"], ["Potion of Healing", "gear-potion-of-healing"]]) {
  const card = cardArtwork({ kind: "item", key: name, family: "item-gear" });
  assert.equal(card.kind, "action"); assert.equal(card.key, key);
  assert.ok(iconCandidates(card)[0].startsWith("/assets/icons/action/"));
}

// Genre-only gear must keep its approved override even without a base painting.
let genreChecks = 0;
for (const genre of Object.keys(read("src/lib/equipment-art.json"))) for (const gear of SRD_GEAR) {
  const base = { kind: "item", key: gear.name, family: "item-gear" };
  const expected = equipmentArtwork(base, genre, "inventory");
  if (expected === base) continue;
  const actual = equipmentArtwork(resolve(gear.name), genre, "inventory");
  assert.equal(actual.kind, expected.kind, `${genre}: ${gear.name}`);
  assert.equal(actual.key, expected.key, `${genre}: ${gear.name}`);
  const hidden = equipmentArtwork(resolve("Unknown item", { identified: false, srdName: gear.name }), genre, "inventory");
  assert.equal(hidden.key, "item-gear");
  genreChecks++;
}
assert.ok(genreChecks > 100);
assert.equal(report.length, 119);
for (const row of report) {
  const bytes = readFileSync(path.join(root, "public", row.export.src));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), row.export.sha256);
  const info = await sharp(bytes).metadata();
  assert.equal(info.width, 256); assert.equal(info.height, 256); assert.ok(info.hasAlpha);
  const entries = catalogue.filter(r => r.id === `inventory-${row.id}`);
  assert.equal(entries.length, 1); assert.equal(entries[0].externalArt, true);
  assert.equal(manifest.find(r => r.id === entries[0].id)?.bytes, bytes.length);
  assert.ok(meta[row.id].scale > 0 && meta[row.id].scale <= 1.8);
}
const image = renderToStaticMarkup(createElement(GameIcon, { icon: resolve("Bracers of Defense") }));
assert.match(image, /\/inventory\/magic-bracers.webp/);
assert.match(image, /transform:scale\(/);
assert.ok(!image.includes("scale-[1.7]"));
const genreImage = renderToStaticMarkup(createElement(EquipmentArtProvider, { genre: "steampunk" }, createElement(GameIcon, { icon: steel })));
assert.match(genreImage, /\/item\/steampunk-shield.webp/);
assert.match(genreImage, /transform:scale\(/);
assert.ok(!genreImage.includes("scale-[1.7]"));
const item = { name: "Bracers of Defense", qty: 1, equipped: true, attuned: true };
const sheet = { name: "Art Preview", equipment: [item], features: [], class: "fighter", level: 5, conditions: [], resources: {} };
const wrap = node => renderToStaticMarkup(createElement(EquipmentArtProvider, { genre: "high_fantasy" }, node));
const chest = createElement(EquipmentArtProvider, { genre: "cyberpunk" }, createElement(EquipmentChips, { equipment: [{ name: "Chest", qty: 1 }] }));
assert.match(renderToStaticMarkup(chest), /\/item\/cyberpunk-chest.webp/);
const privateChest = createElement(EquipmentArtProvider, { genre: "cyberpunk" }, createElement(EquipmentChips, { equipment: [{ name: "Unknown item", srdName: "Chest", identified: false, qty: 1 }] }));
assert.ok(!renderToStaticMarkup(privateChest).includes("cyberpunk-chest.webp"));
for (const node of [
  createElement(EquipmentChips, { equipment: [item] }),
  createElement(SheetGearRow, { sheet, item, worn: true, onGear() {} }),
  createElement(SheetPaperdoll, { sheet, armor: { armorName: null, shieldName: null }, mine: true, pending: null, onPending() {}, onGear() {} }),
]) assert.match(wrap(node), /\/inventory\/magic-bracers.webp/);
for (const name of ["Quiver", "Lute", "Drum", "Dust of Disappearance", "Potion of Poison", "Oathbow", "Backpack", "Thieves' Tools", "Holy Symbol", "Component Pouch", "Rations (1 day)", "Waterskin", "Bedroll"]) {
  const added = { name, qty: 1 };
  const src = iconCandidates(resolve(name))[0];
  for (const node of [createElement(EquipmentChips, { equipment: [added] }), createElement(SheetGearRow, { sheet, item: added, worn: false, onGear() {} })]) {
    assert.ok(wrap(node).includes(`src="${src}"`), name);
  }
}
console.log(`inventory art: base equipment, magic categories, identity, privacy, ${genreChecks} gear/genre overrides, card isolation, 119 base exports, ${namedPaintings.length} new paintings and three rendered surfaces passed`);
