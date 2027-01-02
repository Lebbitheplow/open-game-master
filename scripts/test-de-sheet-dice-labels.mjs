import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";

register("./lib/register-alias.mjs", import.meta.url);

const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { LocaleProvider } = await import("../src/lib/locale.tsx");
const { EquipmentChips, ProficiencyLegend, SkillRows } = await import("../src/components/sheet/SheetParts.tsx");
const { alignmentLabel } = await import("../src/lib/characters/alignment-labels.ts");
const { carriedItemLabel } = await import("../src/lib/content/item-labels.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { SRD_SKILLS, skillLabel } = await import("../src/lib/srd/skill-labels.ts");
const { pendingReason, pendingWords, rollCardLabel, rollChronicleLead } = await import("../src/lib/roll-labels.ts");
const { askedParts, checkParts, checkSaid, saidCheckParts, skillUsed } = await import("../src/lib/roll-parts.ts");
const { rollSentence, rollWords } = await import("../src/lib/roll-words.ts");

const tr = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const de = tr("de");
const en = tr("en");
const render = async (locale, element) => {
  const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: locale }, element));
  return new Response(stream).text();
};
const skillRows = await render("de", createElement(SkillRows, { skills: {}, proficient: ["athletics"] }));
const englishRows = await render("en", createElement(SkillRows, { skills: {}, proficient: [] }));

const legend = await render("de", createElement(ProficiencyLegend));
assert.ok(legend.includes(de("Proficient")) && legend.includes(de("Not proficient")));
assert.equal(skillRows.match(/sheet-pip-on/g)?.length, 1);
assert.equal(skillRows.match(/aria-haspopup="dialog"/g)?.length, SRD_SKILLS.length);
for (const skill of SRD_SKILLS) {
  assert.ok(skill.description, skill.id);
  assert.notEqual(de(skill.description), skill.description, skill.id);
  const name = skillLabel(skill.id, "de");
  assert.ok(skillRows.includes(`>${name}</span>`), skill.id);
  assert.ok(englishRows.includes(`>${skill.name}</span>`), skill.id);
  const parts = askedParts("skill_check", checkParts({ skill: skill.id }));
  const detail = rollSentence({ parts });
  const pending = { kind: "skill_check", detail, reason: detail, parts };
  assert.equal(pendingWords(de, pending), name);
  assert.equal(pendingReason(de, pending, false), name);
  assert.match(rollCardLabel(de, pending, "Aria"), new RegExp(`\\(${name}\\)`));
  assert.equal(rollChronicleLead(de, pending, "Aria"), name);
  assert.equal(pendingWords(en, pending), detail);
}
assert.equal(skillLabel("athletics", "de"), "Athletik");
assert.equal(skillLabel("perception", "de"), "Wahrnehmung");

const old = { kind: "skill_check", detail: "Athletics", reason: "Athletics" };
assert.equal(pendingWords(de, old), "Athletik");
assert.equal(pendingReason(de, old, true), "");
assert.equal(pendingReason(de, old, false), "Athletik");
assert.equal(pendingReason(de, { ...old, reason: "Athletics to haul the rope" }, false), "Athletics to haul the rope");
assert.equal(rollChronicleLead(de, { ...old, detail: "Aria asked for Athletics to climb" }, "Aria"), "Aria asked for Athletics to climb");
assert.equal(rollChronicleLead(de, { ...old, kind: "custom" }, "Aria"), "Athletics");

// French has skill names too, and an older card read them in English while
// German read its own. Spanish has no skill names yet and reads the English,
// as its sheet does; English keeps the card's own words.
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const fr = tr("fr");
const es = tr("es");
assert.equal(pendingWords(fr, old), "Athlétisme");
assert.equal(pendingReason(fr, old, false), "Athlétisme");
assert.equal(rollChronicleLead(fr, old, "Aria"), "Athlétisme");
assert.equal(rollChronicleLead(fr, { ...old, kind: "attack", detail: "Longsword vs Goblin" }, "Aria"), "Épée longue c/ Goblin", "a French row that is no bare skill still reads its weapon in French");
assert.equal(pendingWords(es, old), "Athletics");
assert.equal(pendingWords(en, { ...old, detail: "athletics" }), "athletics");

const contest = saidCheckParts(
  checkParts({ skill: "athletics" }),
  checkSaid("against_skill", { from: skillUsed("acrobatics") }),
  null,
);
assert.match(rollWords(de, contest), /Athletik.*Akrobatik/);
const future = { ...contest, used: { kind: "skill", key: "future_skill", name: "Future Skill" } };
assert.match(rollWords(de, future), /Future Skill/);

const equipment = [
  { name: "Handaxe", qty: 1 },
  { name: "Handaxe +1", qty: 1 },
  { name: "Rope, Hempen (50 feet)", qty: 2 },
  { name: "Leather", qty: 1 },
  { name: "Named Blade", srdName: "Handaxe", qty: 1 },
  { name: "Handaxe", slug: "homebrew:made-up", qty: 1 },
];
const firstFive = equipment.slice(0, 5);
const inventory = await render("de", createElement(EquipmentChips, { equipment: firstFive }));
for (const name of ["Handaxt", "Handaxt +1", "Hanfseil (50 Fuß) x2", "Lederrüstung", "Named Blade"]) {
  assert.ok(inventory.includes(`>${name}</`), name);
}
assert.equal(carriedItemLabel(equipment.at(-1), "de"), "Handaxe");
assert.equal(carriedItemLabel({ name: "Handaxe", identified: false }, "de"), "Handaxe");
assert.equal(carriedItemLabel({ name: "Unknown gear" }, "de"), "Unknown gear");
assert.equal(carriedItemLabel({ name: "Longsword", slug: "world:custom-sword", gear: {} }, "de"), "Longsword");
assert.equal(carriedItemLabel(equipment[0], "en"), "Handaxe");
assert.equal(contentName("backgrounds", "Guild Artisan", "de"), "Gildenhandwerker");
assert.equal(alignmentLabel(de, "NG"), "Neutral gut");
assert.equal(alignmentLabel(de, "Custom alignment"), "Custom alignment");
assert.equal(alignmentLabel(fr, "NG"), "Neutre bon");

// The sheet's armor class line names the worn armor as its gear row does,
// and the ability codes as the reader's language writes them.
const { localizeAcParts } = await import("../src/app/characters/builder/derivedReasons.ts");
assert.deepEqual(localizeAcParts(["Chain Mail 16", "Shield +2", "DEX -1"], de, "de"), ["Kettenpanzer 16", "Schild +2", "GE -1"]);
assert.deepEqual(localizeAcParts(["Chain Mail +1 17", "STR +2", "WIS +1", "DEX +2"], fr, "fr"), ["Cotte de mailles +1 17", "FOR +2", "SAG +1", "DEX +2"]);
assert.deepEqual(localizeAcParts(["Chain Mail 16", "WIS +1"], es, "es"), ["Chain Mail 16", "SAB +1"]);
assert.deepEqual(localizeAcParts(["Named Mail 16", "DEX +2"], en, "en"), ["Named Mail 16", "DEX +2"]);
assert.equal(alignmentLabel(es, "NG"), "Neutral bueno");
assert.deepEqual(equipment[0], { name: "Handaxe", qty: 1 }, "rendering must not mutate inventory");

console.log("German sheet and dice labels: 18 skills, dice surfaces and legacy reasons, catalog equipment, and custom labels passed.");
