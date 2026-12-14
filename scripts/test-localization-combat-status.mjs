import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const read=file=>JSON.parse(fs.readFileSync(new URL(`../${file}`,import.meta.url)));
const review=read("docs/localization/upgrades/v0.45.0/combat-status-ui-review.json");
const hash=text=>createHash("sha256").update(text).digest("hex");
const placeholderKeys=text=>[...text.matchAll(/\{([^{}]+)\}/g)].map(match=>match[1]).sort();
const name="Captain_Willow · Искра Лесная",hp="17/30";
assert.equal(review.entries.length,3);
for(const row of review.entries){
 assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);
 assert.deepEqual(placeholderKeys(row.russian),placeholderKeys(row.english));
 assert.equal(translate("ru",row.english,{name,hp}),row.russian.replaceAll("{name}",name).replaceAll("{hp}",hp));
 for(const locale of ["en","fr"]){
  const expected=locale==="fr"?read("src/lib/i18n/fr.json").messages[row.english]??row.english:row.english;
  assert.equal(translate(locale,row.english,{name,hp}),expected.replaceAll("{name}",name).replaceAll("{hp}",hp));
 }
}
assert.equal(translate("ru","{hp}/{max} hp",{hp:17,max:30}),"17/30 хитов");
assert.equal(translate("ru"," · AC {ac}",{ac:19})," · КД 19");
console.log("Combat status:3 exact Russian templates,HP/AC shared labels,unchanged authored name/numbers and existing English/French fallbacks passed. Interactive state/API/language switching covered by localization-combat-status browser profile.");
