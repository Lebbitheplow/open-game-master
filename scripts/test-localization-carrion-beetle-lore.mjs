import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {register} from 'node:module';
import {assertCarrionBeetleLore} from './lib/localization-carrion-beetle-lore.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ogm-truncated-lore-test-'));
process.env.ODM_ENV_FILE = path.join(scratch, 'absent.env');
process.env.SQLITE_DB_PATH = path.join(scratch, 'test.sqlite');
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async () => { throw Error('This regression never calls an external service'); };
let close = () => {};
process.once('exit', () => { close(); fs.rmSync(scratch, {recursive:true, force:true}); });
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {referenceDescriptionText} = await import('../src/lib/i18n/reference-display-logic.ts');
const {describeContentEntry} = await import('../src/lib/help/index.ts');
const {displayRulesText} = await import('../src/lib/i18n/rules-display-logic.ts');
const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const review=read('docs/localization/upgrades/v0.45.0/carrion-beetle-lore-recovery-review.json'),registry=read('src/lib/i18n/published-creature-descriptions-ru.json'),printed=read('src/lib/i18n/printed-abilities-ru.json');
const integrity=assertCarrionBeetleLore(review,registry,printed),row=review.entries[0];let protectedCases=0,reviewNegatives=0;
for(const mutate of [x=>x.entries.pop(),x=>x.entries[0].origin.heading='My creature',x=>x.entries[0].english+=' More',x=>x.entries[0].russian+=' My text',x=>x.entries[0].sourceRecovery.fields.hit_points++,x=>x.entries[0].origin.document='tob',x=>x.entries[0].origin.fragment.desc+=' My words',x=>x.previous733BindingsSha256='changed']){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertCarrionBeetleLore(changed,registry,printed));reviewNegatives++;}
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;let entry=structuredClone(row.canonicalEntry),initial;
if(fixture){assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));initial=hash(fs.readFileSync(fixture));assert.equal(initial,review.publicPackSha256);const {getEntryDetail}=await import('../src/lib/content/index.ts');entry=getEntryDetail('monsters',row.slug);assert.deepEqual(entry,row.canonicalEntry);assert.deepEqual(getEntryDetail('monsters',row.origin.slug),row.origin.canonicalEntry);close=(await import('../src/lib/db/core.ts')).closeDatabaseForRestore;}
const {translate}=await import('../src/lib/i18n/translate.ts');
const frozen=JSON.stringify(entry),reader=describeContentEntry(entry.data);assert.equal(reader,'False');assert.equal(referenceDescriptionText('monsters',entry,reader,'ru'),row.russian);assert.equal(displayRulesText('ru',referenceDescriptionText('monsters',entry,reader,'ru')),row.russian);
for(const locale of ['en','fr','es','de','zh'])assert.equal(referenceDescriptionText('monsters',entry,reader,locale),reader);
for(const update of [{source:'homebrew'},{name:'My creature'},{slug:'my-copy'},{documentSlug:'tob'},{data:{...entry.data,desc:'My description'}}]){assert.equal(referenceDescriptionText('monsters',{...entry,...update},reader,'ru'),reader);protectedCases++;}
for(const field of Object.keys(row.sourceRecovery.fields))for(const missing of [false,true]){const changed=structuredClone(entry);if(missing)delete changed.data[field];else changed.data[field]='My value';assert.equal(referenceDescriptionText('monsters',changed,reader,'ru'),translate('ru','No description in the source.'));protectedCases++;}
assert.equal(referenceDescriptionText('monsters',entry,'My authored text','ru'),'My authored text');assert.equal(referenceDescriptionText('items',entry,reader,'ru'),reader);protectedCases+=2;assert.equal(JSON.stringify(entry),frozen);if(fixture)assert.equal(hash(fs.readFileSync(fixture)),initial);
console.log(JSON.stringify({...integrity,protectedCases,reviewNegatives,actualPublicSource:!!fixture,canonicalDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
