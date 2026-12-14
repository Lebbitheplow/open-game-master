import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { referenceDescriptionText } = await import("../src/lib/i18n/reference-display-logic.ts");
const { displayRulesText } = await import("../src/lib/i18n/rules-display-logic.ts");
const { describeContentEntry } = await import("../src/lib/help/index.ts");
const { parseRulesBlocks, normalizeRulesText } = await import("../src/lib/help/rules-text.ts");
const read=file=>JSON.parse(fs.readFileSync(new URL(`../${file}`,import.meta.url)));
const review=read("docs/localization/upgrades/v0.45.0/creature-lore-review.json"),registry=read("src/lib/i18n/published-creature-descriptions-ru.json");
const hash=text=>createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length,23);assert.equal(new Set(review.entries.map(row=>row.document)).size,4);
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);}
const getEntryDetail=fixture?(await import("../src/lib/content/index.ts")).getEntryDetail:null;
let actualFields=0;
for(const row of review.entries){
 assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);
 assert.deepEqual(registry[row.registryKey],{sourceName:row.name,documentSlug:row.document,slug:row.slug,english:row.english,russian:row.russian});
 assert.doesNotMatch(row.english,/Open Game License$/);assert.doesNotMatch(row.russian,/[A-Za-z]{3,}/);
 assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 assert.deepEqual(parseRulesBlocks(row.russian).map(x=>x.kind),parseRulesBlocks(row.english.replace(/ {2}\n/g,"\n\n")).map(x=>x.kind));
 const entry=getEntryDetail?getEntryDetail("monsters",row.slug):{source:"open5e",name:row.name,slug:row.slug,documentSlug:row.document,data:{desc:row.english,type:"canonical"}};
 const before=JSON.stringify(entry);assert.equal(entry.data.desc,row.english);
 for(const source of [row.english,normalizeRulesText(row.english),describeContentEntry(entry.data)])assert.equal(referenceDescriptionText("monsters",entry,source,"ru"),row.russian);
 const assembled=describeContentEntry(entry.data);
 const actualDisplay=referenceDescriptionText("monsters",entry,displayRulesText("ru",assembled),"ru");
 assert.equal(actualDisplay,row.russian,`${row.slug}: actual assembled reference reader`);
 for(const locale of ["en","fr","es","de","zh"])assert.equal(referenceDescriptionText("monsters",entry,assembled,locale),assembled);
 for(const change of [{source:"homebrew"},{documentSlug:"My own book"},{slug:"my-copy"},{name:"My own creature"},{data:{...entry.data,desc:row.english+" My own paragraph."}}]){
  assert.equal(referenceDescriptionText("monsters",{...entry,...change},assembled,"ru"),assembled);
 }
 assert.equal(referenceDescriptionText("items",entry,assembled,"ru"),assembled);
 assert.equal(referenceDescriptionText("monsters",entry,"My own replacement paragraph.","ru"),"My own replacement paragraph.");
 assert.equal(JSON.stringify(entry),before);
 if(getEntryDetail)actualFields++;
}
const row=slug=>review.entries.find(row=>row.slug===slug);
assert.match(row("ghoul-bat").russian,/три фута/);assert.match(row("ghoul-bat").russian,/даракхулов/);
assert.match(row("skydancer").russian,/небесных парусах.*стр\. 45/);
assert.match(row("stoneguard").russian,/Хранители стихии земли/);
assert.match(row("hantu-penanggal").russian,/превращающее их в исчадий/);
assert.match(row("hantu-penanggal").russian,/часто принимают за нежить/);
assert.doesNotMatch(row("hantu-penanggal").russian,/с преимуществом|броск/);
assert.doesNotMatch(row("resinous-frog").russian,/уровень истощения|состояние/);
assert.match(row("giant-mongoose").russian,/устойчивостью к ядам/);
assert.doesNotMatch(row("giant-mongoose").russian,/сопротивление урону|иммунитет/);
console.log(`Creature lore:23 complete source descriptions/4publications;raw and assembled readers,paragraph preservation,existing glossary,exact published provenance,custom records and five foreign locales passed. Actual fields:${actualFields}.`);
