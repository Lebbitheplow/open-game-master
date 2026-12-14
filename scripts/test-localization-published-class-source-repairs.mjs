import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {register} from 'node:module';
import {assertClassSourceRepairs} from './lib/localization-class-source-repairs.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-truncated-lore-test-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('This regression never calls an external service'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, {recursive:true, force:true}); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review=read('docs/localization/upgrades/v0.45.0/published-class-source-repairs-review.json'),registry=read('src/lib/i18n/published-class-source-repairs-ru.json'),original=read('docs/localization/upgrades/v0.43.1/v2-class-prose-review.json');
const counts=assertClassSourceRepairs(review,registry,original),{publishedClassRules}=await import('../src/lib/i18n/published-class-display-logic.ts');let reviewNegatives=0,protectedCases=0,actualSources=0;
for(const mutate of [x=>x.entries.pop(),x=>x.witnesses.mechanist.rows[19][2]='10',x=>x.entries[1].replacement.desc=x.entries[1].replacement.desc.replace('| 20 | +6 | 9 | 7 |','| 20 | +6 |  | 7 |'),x=>x.entries[0].features[0].levels=[5],x=>x.entries[0].replacement.desc=x.entries[0].replacement.desc.replace('Убеждения','Запугивания'),x=>x.entries[1].features[2].name='Different column',x=>x.entries[0].documentSlug='srd']){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertClassSourceRepairs(changed,changed.entries,original));reviewNegatives++;}
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;let getEntryDetail,initial;if(fixture){assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));initial=hash(fs.readFileSync(fixture));assert.equal(initial,review.publicPackSha256);getEntryDetail=(await import('../src/lib/content/index.ts')).getEntryDetail;close=(await import('../src/lib/db/core.ts')).closeDatabaseForRestore;}
for(const repair of registry){
 const entry=getEntryDetail?getEntryDetail('classes',repair.sourceSlug):{source:'open5e',slug:repair.sourceSlug,name:repair.sourceName,documentSlug:repair.documentSlug,data:{name:repair.sourceName,desc:'',features:structuredClone(repair.features)}};const frozen=JSON.stringify(entry);const shown=publishedClassRules(entry,'ru');assert.ok(shown.includes(repair.replacement.desc));assert.doesNotMatch(shown,/\[Данные столбца\]|чтобы…/);
 if(repair.sourceSlug==='mechanist'){const blocks=(await import('../src/lib/help/rules-text.ts')).parseRulesBlocks(shown).filter(block=>block.kind==='table');assert.equal(blocks.length,1);assert.equal((await import('../src/lib/help/rules-text.ts')).parseRulesBlocks(shown).filter(block=>block.kind==='heading'&&block.text==='Развитие механиста').length,1);}
 for(const locale of ['en','fr','es','de','zh'])assert.equal(publishedClassRules(entry,locale),null);
 for(const change of [{source:'homebrew'},{slug:'my-copy'},{documentSlug:'my-book'}]){assert.equal(publishedClassRules({...entry,...change},'ru'),null);protectedCases++;}
 for(const copy of [{...entry,name:'My authored class'},{...entry,data:{...entry.data,name:'My authored class'}}]){assert.ok(!publishedClassRules(copy,'ru').includes(repair.replacement.desc));protectedCases++;}
 for(const offset of repair.features.keys())for(const field of ['name','desc','levels']){const copy=structuredClone(entry),row=copy.data.features[entry.data.features.findIndex(row=>JSON.stringify(row)===JSON.stringify(repair.features[0]))+offset];assert.ok(row);row[field]=field==='levels'?[99]:'My authored text';const display=publishedClassRules(copy,'ru');assert.ok(!display.includes(repair.replacement.desc));if(field==='desc')assert.ok(display.includes('My authored text'));protectedCases++;}
 assert.equal(JSON.stringify(entry),frozen);if(getEntryDetail)actualSources++;
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(reviewNegatives,7);assert.equal(protectedCases,22);
console.log(JSON.stringify({...counts,reviewNegatives,protectedCases,actualSources,canonicalClassFieldsUnchanged:true,fiveForeignLocalesUnchanged:true}));
