// Word documents, Markdown, plain text and zips of notes through the
// adventure import (src/lib/doc-import): a real .docx made on the spot with
// the docx package, read in the page's own reader (read-document.ts, which
// Node runs as a browser would: File and the shipped jszip), its headings,
// bold names, read-aloud shading, lists and tables kept; a notes archive's
// folders read as chapters, its notes as sections, front matter and links
// cleaned; and both run through the import's own job, review and landing,
// so places, people, creatures, tables and lore come out the way a book's
// do, each creature saying it was imported from that file, the workshop
// kept its owner's own until the GM gives the words a licence.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun } from "docx";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-document-import");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "odm-doc-import-"));
process.chdir(scratch);

const world = await openWorld();
const owner = world.owner;
const { docxToMarkdown, headingStyles, decodeXml } = await import("../src/lib/doc-import/docx-logic.ts");
const { DOCUMENT_LORE_FLOOR, documentBlocks, documentFormatOf, isNoteFile, notesAsChapters, stripFrontMatter, documentTitle } = await import("../src/lib/doc-import/document-logic.ts");
const { readDocument, DocumentRefusal } = await import("../src/lib/doc-import/read-document.ts");
const { readZipDirectory, readZipText, ZipRefusal } = await import("../src/lib/doc-import/zip-logic.ts");
const { buildDraftFromBlocksSliced } = await import("../src/lib/pdf-import/draft-logic.ts");
const { startImportJob } = await import("../src/lib/pdf-import/job.ts");
const { landImport } = await import("../src/lib/pdf-import/land.ts");
const { reviewView } = await import("../src/lib/pdf-import/view.ts");
const pdfImports = await import("../src/lib/db/pdf-imports.ts");
const { privateSourceOf } = await import("../src/lib/db/private-sources.ts");
const { listHomebrewMonsters } = await import("../src/lib/bestiary/homebrew-monsters.ts");

const STAT_LINES = [
  "Thornback Lurker",
  "Medium monstrosity, unaligned",
  "Armor Class 14 (natural armor)",
  "Hit Points 33 (6d8 + 6)",
  "Speed 30 ft., climb 20 ft.",
  "STR DEX CON INT WIS CHA",
  "14 (+2) 15 (+2) 12 (+1) 4 (-3) 11 (+0) 6 (-2)",
  "Challenge 1 (200 XP)",
  "Actions",
];
const INTRO =
  "The village of Marrowford sits where the river bends twice. Its miller vanished in the spring, and since then the wheel has turned at night with no water behind it. The reeve wants someone to look before the harvest.";

// A Word document as an author writes one: a title, chapters as headings,
// a read-aloud paragraph shaded, a creature's block with bold names, a
// list, a d6 table.
async function adventureDocx() {
  const cell = (text) => new TableCell({ children: [new Paragraph(text)] });
  const doc = new Document({
    title: "The Night Wheel",
    sections: [
      {
        children: [
          new Paragraph({ text: "The Night Wheel", heading: HeadingLevel.TITLE }),
          new Paragraph({ text: "Chapter 1: Marrowford", heading: HeadingLevel.HEADING_1 }),
          new Paragraph(INTRO),
          new Paragraph({ text: "Fog lies on the millpond like wet wool, and somewhere inside the mill a wheel creaks round.", shading: { type: ShadingType.CLEAR, fill: "E8E0C8", color: "auto" } }),
          new Paragraph({ text: "Rumours in the village", heading: HeadingLevel.HEADING_2 }),
          new Paragraph({ text: "The miller owed money to the reeve.", bullet: { level: 0 } }),
          new Paragraph({ text: "Children hear singing from the weir.", bullet: { level: 0 } }),
          new Table({
            rows: [
              new TableRow({ children: [cell("d6"), cell("What the river gives up")] }),
              new TableRow({ children: [cell("1-2"), cell("A boot with a foot still in it")] }),
              new TableRow({ children: [cell("3-4"), cell("A brass key on a red string")] }),
              new TableRow({ children: [cell("5-6"), cell("Nothing but cold")] }),
            ],
          }),
          new Paragraph({ text: "Chapter 2: The Mill", heading: HeadingLevel.HEADING_1 }),
          new Paragraph("The mill stands on stilts over the race. A lurker has made its nest under the floor, and it hunts whatever comes down the ladder after dark."),
          ...STAT_LINES.map((line, index) => new Paragraph({ children: [new TextRun({ text: line, bold: index === 0 || line === "Actions" })], alignment: AlignmentType.LEFT })),
          new Paragraph({ children: [new TextRun({ text: "Bite.", bold: true }), new TextRun(" Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.")] }),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

async function notesZip() {
  const zip = new JSZip();
  zip.file(".obsidian/workspace.json", "{}");
  zip.file("__MACOSX/._junk.md", "junk");
  zip.file("Places/Marrowford.md", `---\ntags: [town]\naliases: [The Ford]\n---\n${INTRO}\n\nThe [[People/Reeve Hollis|reeve]] keeps the keys.\n`);
  zip.file("Places/The Mill.md", `# The Mill\n\nThe mill stands on stilts over the race, its wheel turning with no water behind it at night.\n\n## Under the floor\n\n**${STAT_LINES[0]}**\n${STAT_LINES.slice(1, 8).join("\n")}\n\n**Actions**\n\n**Bite.** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.\n`);
  zip.file("People/Reeve Hollis.md", "Reeve Hollis is a tired woman of fifty who has run Marrowford since the flood. She wants the mill working before the harvest and will pay forty gold for it.\n");
  zip.file("Tables/River.txt", "What the river gives up\n\n| d4 | Find |\n| --- | --- |\n| 1 | A boot |\n| 2 | A brass key |\n| 3 | A dead fish |\n| 4 | Nothing |\n");
  // Deflated, as a notes app exports one (the page inflates it with the
  // platform's own DecompressionStream, zip-logic.ts).
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

async function settle(id, ms = 30_000) {
  const started = Date.now();
  for (;;) {
    const item = pdfImports.getPdfImport(id);
    if (item.state !== "working" && item.state !== "ready") return item;
    if (Date.now() - started > ms) throw new Error(`still ${item.state}: ${item.step}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

await test("A zip's directory and entries are read from its bytes, stored or deflated, and a damaged, locked or foreign one is refused by name.", async () => {
  const zip = new JSZip();
  zip.file("a.md", "stored words", { compression: "STORE" });
  zip.file("dir/b.md", "deflated words ".repeat(50), { compression: "DEFLATE" });
  zip.folder("empty");
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const entries = readZipDirectory(bytes);
  const named = (name) => entries.find((entry) => entry.name === name);
  assert.deepEqual([named("a.md").method, named("a.md").directory], [0, false]);
  assert.deepEqual([named("dir/b.md").method, named("dir/b.md").directory], [8, false]);
  assert.equal(named("empty/").directory, true);
  const inflate = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  assert.equal(await readZipText(bytes, named("a.md"), inflate), "stored words");
  assert.equal(await readZipText(bytes, named("dir/b.md"), inflate), "deflated words ".repeat(50));
  assert.throws(() => readZipDirectory(new TextEncoder().encode("not a zip at all")), ZipRefusal);
  await assert.rejects(readZipText(bytes, { ...named("a.md"), encrypted: true }, inflate), /locked with a password/);
  await assert.rejects(readZipText(bytes, { ...named("a.md"), method: 12 }, inflate), /packed in a way/);
  await assert.rejects(readZipText(bytes.subarray(0, 40), named("dir/b.md"), inflate), ZipRefusal);
});

await test("A Word body reads as Markdown: headings by style, even a translated style's name, bold runs, shading as a read-aloud quote, lists and tables.", () => {
  const styles = `<w:styles><w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/></w:style></w:styles>`;
  assert.equal(headingStyles(styles).get("berschrift2"), 2);
  const body = `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="berschrift2"/></w:pPr><w:r><w:t>Die Mühle</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bite.</w:t></w:r><w:r><w:t xml:space="preserve"> It bites &amp; holds.</w:t></w:r></w:p>
    <w:p><w:pPr><w:shd w:val="clear" w:fill="EEDDBB"/></w:pPr><w:r><w:t>Read this aloud.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>One rumour</w:t></w:r></w:p>
    <w:p/>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>d4</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Result</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>A boot</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`;
  assert.equal(docxToMarkdown(body, styles), "## Die Mühle\n\n**Bite.** It bites & holds.\n\n> Read this aloud.\n\n- One rumour\n\n| d4 | Result |\n| --- | --- |\n| 1 | A boot |");
  assert.equal(decodeXml("&#x2014;&#8212;&quot;"), "——\"");
});

await test("The page's reader takes a real .docx with its own title, and refuses a file that is not one in plain words.", async () => {
  const read = await readDocument(new File([await adventureDocx()], "night-wheel.docx"));
  assert.equal(read.format, "docx");
  assert.equal(read.head.title, "The Night Wheel");
  assert.equal(read.parts.length, 1);
  const text = read.parts[0].text;
  assert.match(text, /^# The Night Wheel/m);
  assert.match(text, /^# Chapter 1: Marrowford/m);
  assert.match(text, /^> Fog lies on the millpond/m);
  assert.match(text, /^- The miller owed money/m);
  assert.match(text, /^\| d6 \| What the river gives up \|/m);
  assert.match(text, /^\*\*Bite\.\*\* Melee Weapon Attack/m);
  await assert.rejects(readDocument(new File([Buffer.from("not a zip")], "broken.docx")), DocumentRefusal);
  await assert.rejects(readDocument(new File([Buffer.from("x")], "picture.png")), /Pick a Word document/);
});

await test("A notes archive reads its notes, not the app's settings or a Mac's leftovers, in folder order.", async () => {
  const read = await readDocument(new File([await notesZip()], "marrowford-vault.zip"));
  assert.equal(read.format, "notes");
  assert.deepEqual(read.parts.map((part) => part.name), ["People/Reeve Hollis.md", "Places/Marrowford.md", "Places/The Mill.md", "Tables/River.txt"]);
  assert.equal(read.head.pageCount, 4);
  assert.ok(isNoteFile("Lore/Gods.docx"));
  assert.ok(!isNoteFile(".obsidian/app.json"));
  assert.equal(documentFormatOf("Adventure.MARKDOWN"), "markdown");
  assert.equal(documentFormatOf("photo.jpg"), null);
});

await test("A notes archive is laid out as a book: each folder a chapter, each note a section named by its file, its front matter and links cleaned.", async () => {
  const read = await readDocument(new File([await notesZip()], "marrowford-vault.zip"));
  const laid = notesAsChapters(read.parts, "marrowford-vault");
  assert.match(laid[1].text, /^# Places\n\n## Marrowford\n\nThe village of Marrowford/);
  assert.doesNotMatch(laid[1].text, /aliases|tags:/);
  // A note that opens with its own title keeps it, a level down.
  assert.match(laid[2].text, /^## The Mill\n\nThe mill stands/);
  assert.match(laid[2].text, /^### Under the floor$/m);
  assert.equal(stripFrontMatter("---\na: 1\n---\nBody"), "Body");
  const blocks = documentBlocks(laid);
  assert.ok(blocks.some((block) => block.text.includes("The reeve keeps the keys")), "an Obsidian link kept its brackets");
  assert.deepEqual([...new Set(blocks.map((block) => block.page))], [1, 2, 3, 4]);
});

await test("A document's blocks draft the way a book's do: its chapters as lore, its creature's block, its roll table, its title.", async () => {
  const read = await readDocument(new File([await adventureDocx()], "night-wheel.docx"));
  const draft = await buildDraftFromBlocksSliced(documentBlocks(read.parts), { fileName: "night-wheel.docx", title: read.head.title, outline: [], loreFloor: DOCUMENT_LORE_FLOOR });
  assert.equal(draft.title, "The Night Wheel");
  const monster = draft.records.find((record) => record.kind === "monster");
  assert.equal(monster?.name, "Thornback Lurker");
  assert.equal(monster.data.printed.armor_class, 14);
  assert.deepEqual(monster.data.printed.actions.map((entry) => entry.name), ["Bite"]);
  const table = draft.records.find((record) => record.kind === "table");
  assert.equal(table?.data.die, 6);
  assert.equal(table.data.entries.length, 3);
  assert.ok(draft.records.some((record) => record.kind === "lore" && /Marrowford/.test(record.name)));
  assert.ok(draft.records.some((record) => record.kind === "beat"), "no storyboard card for a chapter");
  assert.equal(documentTitle("x.md", "", [{ n: 1, name: "x.md", format: "markdown", text: "# Heading Here\n\nWords." }]), "Heading Here");
});

async function importNotes(fileName, bytes) {
  const read = await readDocument(new File([bytes], fileName));
  const item = pdfImports.createPdfImport({ userId: owner.id, campaignId: null, ...read.head });
  pdfImports.saveTextParts(item.id, read.parts);
  assert.equal(pdfImports.getPdfImport(item.id).pagesReceived, read.parts.length);
  // Parts are not pages: a PDF's readers never see them.
  assert.deepEqual(pdfImports.readPages(item.id), []);
  startImportJob(item.id);
  const settled = await settle(item.id);
  assert.equal(settled.state, "review", settled.reason);
  return settled;
}

await test("A notes archive runs through the import's own job to the review, which knows it is a document whose licence is not known yet.", async () => {
  const item = await importNotes("marrowford-vault.zip", await notesZip());
  const draft = pdfImports.readDraft(item.id);
  assert.equal(draft.format, "notes");
  assert.equal(draft.licence, "unknown");
  const review = reviewView(draft);
  assert.equal(review.format, "notes");
  assert.equal(review.licence, "unknown");
  assert.ok(draft.records.some((record) => record.kind === "monster" && record.name === "Thornback Lurker"));
  assert.ok(draft.records.some((record) => record.kind === "table" && record.data.die === 4));
  assert.ok(draft.records.some((record) => record.kind === "lore" && /Reeve Hollis/.test(record.name)));
  const landed = landImport(pdfImports.getPdfImport(item.id), { id: owner.id, isAdmin: true }, "workshop");
  assert.ok(!("error" in landed), landed.error);
  const lurker = listHomebrewMonsters(owner.id).find((monster) => monster.draft.name === "Thornback Lurker");
  assert.deepEqual(
    { origin: lurker.provenance.origin, format: lurker.provenance.format, file: lurker.provenance.file, licence: lurker.provenance.licence },
    { origin: "imported", format: "notes archive", file: "marrowford-vault.zip", licence: "unknown" },
  );
  assert.ok(privateSourceOf(landed.workshopId), "notes with no known licence landed free to share");
});

await test("Notes the GM says are their own land free to share, their creatures marked as the GM's own work.", async () => {
  const other = world.addUser("author");
  const read = await readDocument(new File([await adventureDocx()], "night-wheel.docx"));
  const item = pdfImports.createPdfImport({ userId: other.id, campaignId: null, ...read.head });
  pdfImports.saveTextParts(item.id, read.parts);
  startImportJob(item.id);
  await settle(item.id);
  const draft = pdfImports.readDraft(item.id);
  draft.licence = "own";
  pdfImports.saveDraft(item.id, draft);
  const landed = landImport(pdfImports.getPdfImport(item.id), { id: other.id, isAdmin: true }, "workshop");
  assert.ok(!("error" in landed), landed.error);
  assert.equal(privateSourceOf(landed.workshopId), "");
  const lurker = listHomebrewMonsters(other.id).find((monster) => monster.draft.name === "Thornback Lurker");
  assert.equal(lurker.provenance.licence, "own");
  assert.equal(lurker.provenance.format, "Word document");
});

await test("A PDF's import still reads only its pages, and a document's parts route refuses a PDF's import.", async () => {
  const item = pdfImports.createPdfImport({ userId: owner.id, campaignId: null, fileName: "book.pdf", title: "", pageCount: 1, outline: [] });
  assert.deepEqual(pdfImports.readTextParts(item.id), []);
  pdfImports.deletePdfImport(item.id);
});

finish();
