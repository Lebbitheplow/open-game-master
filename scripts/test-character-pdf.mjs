// The character-sheet PDF builder in Node: a fighter comes out as a real PDF
// with a fillable form. The portrait path is the browser's job (WebP is
// transcoded there, see src/lib/pdf/download.ts); here the sheet has none,
// which is the common case for a fresh character anyway.
import assert from "node:assert/strict";
import { register } from "node:module";
import { PDFDocument } from "pdf-lib";

register("./lib/register-alias.mjs", import.meta.url);

const { buildCharacterSheetPdf, libraryToPdfCharacter } = await import(
  "../src/lib/pdf/character-sheet-pdf.ts"
);
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

const sheet = createSheetSchema.parse({
  name: "Brunhilde Ironvow",
  race: "human",
  class: "fighter",
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  maxHp: 12,
  ac: 16,
  hitDice: { die: "d10", total: 1, spent: 0 },
  proficiencies: {
    saves: ["str", "con"],
    skills: ["athletics", "perception"],
    languages: ["common"],
    tools: [],
    armor: ["all armor", "shields"],
    weapons: ["simple weapons", "martial weapons"],
  },
  equipment: [{ name: "Longsword", qty: 1 }, { name: "Chain mail", qty: 1 }],
  features: [{ name: "Second Wind", source: "class", level: 1 }],
});

// The purse prints whole: the field held String(gold), so 3 gp 4 sp 7 cp
// printed "3", and a library character saved before copper was kept still
// prints its gold.
await test("the purse prints all its coin, and a sheet with no copper prints its gold", async () => {
  const texts = async (purse) => {
    const doc = await PDFDocument.load(await buildCharacterSheetPdf(libraryToPdfCharacter({ name: sheet.name, race: sheet.race, class: sheet.class, subclass: "", background: "soldier", level: 1, sheet: { ...sheet, ...purse } })));
    return doc.getForm().getFields().map((field) => (typeof field.getText === "function" ? field.getText() : ""));
  };
  assert.ok((await texts({ gold: 3, copper: 47 })).includes("3 gp 4 sp 7 cp"));
  const old = { ...sheet, gold: 50 };
  delete old.copper;
  const doc = await PDFDocument.load(await buildCharacterSheetPdf(libraryToPdfCharacter({ name: sheet.name, race: sheet.race, class: sheet.class, subclass: "", background: "soldier", level: 1, sheet: old })));
  assert.ok(doc.getForm().getFields().some((field) => typeof field.getText === "function" && field.getText() === "50 gp"));
});

await test("a library character saved before backstory and notes were kept still prints", async () => {
  const old = { ...sheet };
  delete old.backstory;
  delete old.notes;
  const bytes = await buildCharacterSheetPdf(libraryToPdfCharacter({ name: sheet.name, race: sheet.race, class: sheet.class, subclass: "", background: "soldier", level: 1, sheet: old }));
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString("latin1"), "%PDF-");
});

await test("a fighter builds to a PDF with a fillable form", async () => {
  const character = libraryToPdfCharacter({
    name: sheet.name,
    race: sheet.race,
    class: sheet.class,
    subclass: "",
    background: "soldier",
    level: 1,
    sheet,
  });
  const bytes = await buildCharacterSheetPdf(character);
  assert.ok(bytes.length > 1000, "PDF has substance");
  const head = Buffer.from(bytes.subarray(0, 5)).toString("latin1");
  assert.equal(head, "%PDF-");
  const doc = await PDFDocument.load(bytes);
  const fields = doc.getForm().getFields();
  assert.ok(fields.length > 1, `expected several AcroForm fields, got ${fields.length}`);
  assert.equal(doc.getPageCount(), 1, "a non-caster gets one page");
});

await test("pre-fetched portrait bytes are embedded without a fetch", async () => {
  // Smallest valid PNG: 1x1 transparent pixel.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  const character = libraryToPdfCharacter({
    name: sheet.name,
    race: sheet.race,
    class: sheet.class,
    subclass: "",
    background: "",
    level: 1,
    sheet: { ...sheet, portrait: { url: "/uploads/nonexistent.png" } },
  });
  const bytes = await buildCharacterSheetPdf(character, { portraitBytes: new Uint8Array(png) });
  const doc = await PDFDocument.load(bytes);
  // pdf-lib registers every embedded image as an XObject in the page tree.
  const text = Buffer.from(bytes).toString("latin1");
  assert.ok(text.includes("/Subtype /Image"), "an image XObject is present");
  assert.equal(doc.getPageCount(), 1);
});

// The browser half: a character nobody has painted a portrait for (or whose
// picture is gone) has the plate the app shows for them, not an empty frame.
await test("with no portrait of its own, the sheet has the picture the app shows", async () => {
  const { sheetPicture } = await import("../src/lib/pdf/download.ts");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const real = globalThis.fetch;
  try {
    for (const [own, found, wanted] of [[null, "/plate.png", ["/plate.png"]], ["/mine.png", "/mine.png", ["/mine.png"]], ["/gone.png", "/plate.png", ["/gone.png", "/plate.png"]]]) {
      const asked = [];
      globalThis.fetch = async (url) => {
        asked.push(url);
        return url === found ? new Response(png) : new Response("", { status: 404 });
      };
      assert.deepEqual(Buffer.from((await sheetPicture(own, "/plate.png")) ?? []), png, `${own}: the sheet has a picture`);
      assert.deepEqual(asked, wanted);
    }
  } finally {
    globalThis.fetch = real;
  }
});

// ---- what the sheet says ----
const textsOf = (doc) => doc.getForm().getFields().map((field) => (typeof field.getText === "function" ? (field.getText() ?? "") : ""));
const build = async (over = {}, play = {}, options = {}) =>
  PDFDocument.load(await buildCharacterSheetPdf({ ...libraryToPdfCharacter({ name: sheet.name, race: sheet.race, class: sheet.class, subclass: "", background: "soldier", level: 1, ...over, sheet: { ...sheet, ...(over.sheet ?? {}) } }), ...play }, options));
const wizard = { race: "high-elf", class: "wizard", subclass: "Evocation", level: 5, sheet: { race: "high-elf", class: "wizard", abilities: { str: 8, dex: 14, con: 12, int: 18, wis: 10, cha: 10 }, equipment: [{ name: "Dagger", qty: 1 }], spellcasting: { ability: "int", slots: { 1: { max: 4, used: 1 } }, known: [], cantrips: ["Fire Bolt"], prepared: ["Magic Missile"], spellbook: ["Magic Missile", "Detect Magic"] } } };

await test("attacks carry their numbers, a thrown one its long range, and an unarmed one never less than none", async () => {
  const said = textsOf(await build({ sheet: { equipment: [{ name: "Longsword", qty: 1 }, { name: "Handaxe", qty: 2 }] } }));
  for (const line of ["Longsword", "+5", "1d8+3 slashing", "Handaxe", "20/60 ft", "Unarmed strike", "4 bludgeoning"]) assert.ok(said.includes(line), `${line} in ${said.join(" | ")}`);
  assert.ok(textsOf(await build(wizard)).includes("0 bludgeoning"), "1-1 reads 0");
});

await test("what play has done is on the sheet: hit points, conditions, resources, death saves and Inspiration", async () => {
  const doc = await build({}, { currentHp: 7, tempHp: 3, conditions: ["poisoned"], exhaustion: 2, resources: { second_wind: { max: 1, used: 1 }, inspiration: { max: 1, used: 0 } }, deathSaves: { successes: 2, failures: 0, stable: false, dead: false } });
  const said = textsOf(doc);
  for (const line of ["7", "3", "Poisoned, Exhaustion 2", "Second Wind"]) assert.ok(said.includes(line), line);
  assert.ok(!said.includes("Inspiration"), "Inspiration is a box, not a resource row");
  const ticked = (built) => built.getForm().getFields().filter((field) => typeof field.isChecked === "function" && field.isChecked()).length;
  // Two death saves, Second Wind spent and Inspiration held.
  assert.equal(ticked(doc) - ticked(await build()), 4);
});

await test("a caster's page has the slots, the save DC and every spell once with what it costs", async () => {
  const doc = await build(wizard, {}, { texts: { features: new Map(), feats: new Map(), items: new Map(), spells: new Map([["Detect Magic", { level: 1, time: "1 action", range: "Self", components: "V, S", duration: "Up to 10 minutes", concentration: true, ritual: true }]]) } });
  assert.equal(doc.getPageCount(), 2);
  const said = textsOf(doc);
  for (const line of ["15", "+7", "Fire Bolt", "Magic Missile", "Detect Magic", "120 ft", "Concentration, Ritual", "Up to 10 minutes"]) assert.ok(said.includes(line), line);
  assert.equal(said.filter((line) => line === "Magic Missile").length, 1);
});

await test("the pages after the sheet hold what features and gear do and the story, and none come without any", async () => {
  const doc = await build({ sheet: { backstory: "Raised by the river.", equipment: [{ name: "Cloak of Protection", qty: 1 }] } }, {}, { texts: { features: new Map([["Second Wind", "Regain 1d10 + 1 hit points."]]), feats: new Map(), items: new Map([["Cloak of Protection", "+1 to AC and saves."]]), spells: new Map() } });
  assert.equal(doc.getPageCount(), 2);
  assert.equal((await build()).getPageCount(), 1);
});

await test("what a player told the app in private is never printed", async () => {
  const bytes = await buildCharacterSheetPdf({ ...libraryToPdfCharacter({ name: sheet.name, race: sheet.race, class: sheet.class, subclass: "", background: "soldier", level: 1, sheet }), hopes: "A quiet death for Velle", openToPacts: true });
  const { readPdfInNode } = await import("./lib/pdf-read-node.mjs");
  const words = (await readPdfInNode(bytes)).pages.flatMap((page) => page.runs.map((run) => run.s)).join(" ") + textsOf(await PDFDocument.load(bytes)).join(" ");
  assert.ok(words.includes("Brunhilde"));
  assert.ok(!/Velle|pact/i.test(words));
});

await test("a field has no box of its own over the paper, and is set in the sheet's font", async () => {
  const doc = await build();
  for (const field of doc.getForm().getFields()) {
    if (typeof field.getText !== "function") continue;
    const widget = field.acroField.getWidgets()[0];
    assert.equal(widget.getAppearanceCharacteristics()?.getBorderColor(), undefined);
    assert.ok(!/Helv/.test(field.acroField.getDefaultAppearance() ?? ""));
  }
});

console.log(`test-character-pdf: ${passed} passed`);
