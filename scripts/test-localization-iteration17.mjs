// Regressions for the seventeen UI reports, using the actual display paths.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const { classHealthText } = await import('../src/lib/i18n/game-terms-logic.ts');
const { contentName } = await import('../src/lib/content/names.ts');
const { itemTagLabel, itemRarityLabel, wornPlaceLabel, wornPlaceEntries } = await import('../src/lib/i18n/item-display-logic.ts');
const { ITEM_TAGS } = await import('../src/lib/schemas/item-tags.ts');
const { WORN_PLACES } = await import('../src/lib/srd/worn-places.ts');
const { RARITIES } = await import('../src/lib/homebrew/item-data.ts');
const { BEAT_KINDS, BEAT_LABELS } = await import('../src/lib/workshop/board.ts');
const { knownSoFarRows } = await import('../src/app/characters/builder/buildMath.ts');
const { swapQuestion } = await import('../src/app/characters/builder/spellDesk.ts');
const { spellFilterWords, NO_SPELL_FILTER } = await import('../src/components/sheet/spellFilters.ts');
const { parseRulesBlocks } = await import('../src/lib/help/rules-text.ts');
const { displayRulesText } = await import('../src/lib/i18n/rules-display-logic.ts');
const { formatPrice, formatPurse, purseCopper, coinCode } = await import('../src/lib/srd/currency.ts');
const { carriedWeight, encumbranceFor } = await import('../src/lib/srd/encumbrance.ts');
const { describeAuditEntry } = await import('../src/app/campaigns/[campaignId]/event-log-logic.ts');
const { languageDirective } = await import('../src/lib/dm/table-language-logic.ts');
const t = locale => Object.assign((key, vars) => translate(locale,key,vars),{locale});
const read = p => JSON.parse(fs.readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const { ruleQuantities } = await import('./lib/localization-rule-quantities.mjs');
assert.deepEqual(ruleQuantities('### Feature {#level-20}\n1d8'), ['1','8']);
const builtins=read('src/lib/srd/classes.json');
const book=read('src/lib/rulebook/srd-5.1.json');
const sha = text => createHash('sha256').update(text).digest('hex');
const display=read('src/lib/i18n/ru-display.json');
const byHash=new Map(Object.entries(display).map(([english,russian])=>[sha(english),{english,russian}]));
for(const row of read('docs/localization/iteration17-rules-bindings.json').bindings){const pair=byHash.get(row.englishSha256);assert.ok(pair,`${row.page}/${row.section}: original rule field retained`);assert.equal(sha(pair.russian),row.russianSha256);assert.deepEqual(ruleQuantities(pair.russian),ruleQuantities(pair.english),`${row.page}/${row.section}: all rule numbers retained`);}
const snapshot=JSON.stringify({ITEM_TAGS,WORN_PLACES,RARITIES,BEAT_KINDS,builtins});
for(const locale of ['ru','en','fr']){
 const say=t(locale);
 for(const hp of ['Very low','Low','Medium','High','Very high'])for(const die of [6,8,10,12]){const line=classHealthText(`${hp} HP, d${die}`,locale);assert.match(line,new RegExp(`d${die}$`));if(locale==='ru')assert.doesNotMatch(line,/HP|Very|Medium|High|Low/);}
 for(const ability of ['STR','DEX','CON','INT','WIS','CHA']) assert.ok(say(ability));
 const rows=knownSoFarRows({level:1,klass:{name:'Cleric',hitDie:8,saves:['wis','cha']},race:{name:'Dragonborn',speed:30},racialBonus:{str:2,cha:1},proficientSkills:['insight','persuasion'],t:say});
 const text=rows.map(row=>[row.label,row.value,row.working].join(' ')).join('\n');
 if(locale==='ru') { assert.doesNotMatch(text,/Cleric|Dragonborn|Wisdom|Charisma|Strength|Insight|Persuasion|\bft\b/);assert.match(text,/Мудрость, Харизма/);assert.match(text,/Сила \+2/); }
 assert.equal(rows.find(r=>r.id==='hit-die').value,'d8');
 assert.match(rows.find(r=>r.id==='speed').value,/30/);
 const question=swapQuestion({kind:'prepared',name:'Agonizing Mark'},say('Prepared list full'),locale);
 if(locale==='ru'){assert.doesNotMatch(question,/Swap|Agonizing Mark/);assert.match(question,/Мучительная метка/);}
 for(const spell of ['Machine Speech',"Machine's Load",'Lightless Torch']) if(locale==='ru') assert.notEqual(contentName('spells',spell,locale),spell);
 for(const kind of ['action','bonus','reaction','longer']){const words=spellFilterWords({...NO_SPELL_FILTER,castingTime:kind},locale);if(locale==='ru')assert.doesNotMatch(words,/[a-z]/i);}
 const tags=ITEM_TAGS.map(tag=>itemTagLabel(tag,locale));
 const rarity=['',...RARITIES].map(value=>itemRarityLabel(value,locale));
 const slots=wornPlaceEntries(locale);
 if(locale==='ru'){for(const label of [...tags,...rarity,...slots.map(s=>s.name),...BEAT_KINDS.map(k=>say(BEAT_LABELS[k]))])assert.doesNotMatch(label,/[a-z]/i);}
 assert.equal(new Set(rarity).size,7,'Mundane and common must be distinguishable');
 WORN_PLACES.forEach((id,i)=>assert.equal(slots[i].name,wornPlaceLabel(id,locale)));
 assert.equal(itemTagLabel('my_custom_tag',locale),'my_custom_tag');
 assert.equal(itemRarityLabel('my rarity',locale),'my rarity');
 for(const name of ['Aberrant Agreement','Absurdist Web']){
  if(locale==='ru')assert.notEqual(contentName('items',{name,source:'open5e',slug:name==='Absurdist Web'?'absurdist-web-a5e':'aberrant-agreement'},locale),name);
  assert.equal(contentName('items',{name,source:'homebrew'},locale),name);
 }
 const purse={gold:2927,copper:68};const saved=JSON.stringify(purse);
 assert.equal(formatPrice(purseCopper(purse),' ',locale),locale==='ru'?'2927 зм 6 см 8 мм':locale==='fr'?'2927 po 6 pa 8 pc':'2927 gp 6 sp 8 cp');
 assert.equal(JSON.stringify(purse),saved);
 assert.equal(coinCode('ep',locale),locale==='ru'?'эм':'ep','Only Russian projects denomination codes; other locales retain the upstream canonical code');
 assert.ok(formatPurse(purse,locale));
 const entry={kind:'modify_gold',delta:{delta:40,gold:2927,copper:4000,purseCopper:292768}};
 const line=describeAuditEntry(say,entry,'Персонаж');
 if(locale==='ru')assert.doesNotMatch(line,/\bgp\b|\bsp\b|\bcp\b/);
}
assert.equal(formatPrice(292768),'2927 gp 6 sp 8 cp','Machine/default currency stays English');
assert.deepEqual(carriedWeight([{name:'Unknown item',weight:14732},{name:'Unweighed'}]),{pounds:14732,unweighed:1});
assert.equal(encumbranceFor({strength:9,equipment:[{name:'Unknown item',weight:14732},{name:'Unweighed'}]}).capacityLb,135);
assert.match(languageDirective('russian'),/free-text reasons for money/);
assert.equal(languageDirective('english'),'');
const choiceRows=knownSoFarRows({level:1,klass:undefined,race:{name:'Half-Elf',speed:30,asi:{cha:2},asiChoice:{count:2,amount:1}},racialBonus:{cha:2},proficientSkills:[],t:t('ru')});
assert.doesNotMatch(choiceRows.find(r=>r.id==='ancestry-bonuses').value,/one|two|choice|more/);
const ownRows=knownSoFarRows({level:1,klass:{name:'Cleric',hitDie:8,saves:['wis'],source:'Homebrew'},race:{name:'Dragonborn',speed:30,source:'Homebrew'},racialBonus:{},proficientSkills:[],t:t('ru')});
assert.equal(ownRows.find(r=>r.id==='hit-die').working,'Cleric');assert.equal(ownRows.find(r=>r.id==='speed').working,'Dragonborn');
const inventory=read('src/lib/classes/item-tags.json').items;
const gaps=inventory.filter(([name,slug])=>contentName('items',{name,slug,source:'open5e'},'ru')===name).map(([name,slug])=>({name,slug}));
assert.deepEqual(gaps,read('docs/localization/iteration17-item-name-gaps.json').gaps,'A new missing item name must be reported, not silently allowed');
const anchor='preparing-and-casting-spells';
const headings=parseRulesBlocks(displayRulesText('ru',`#### Preparing and Casting Spells {#${anchor}}`));
assert.equal(headings[0].id,anchor);assert.doesNotMatch(headings[0].text,/\{#|Preparing/);
assert.equal(parseRulesBlocks('### Heading\n{#original-link}')[0].id,'original-link');
let classPages=0,englishParagraphs=[];
for(const page of book.pages.filter(p=>p.chapter==='classes')){
 classPages++;const translated=displayRulesText('ru',page.md);
 for(const block of parseRulesBlocks(translated))if(block.kind==='paragraph'&&/^(?:The |You |At |When |Beginning |Starting |Your |As |If |Once )/.test(block.text))englishParagraphs.push([page.id,block.text.slice(0,90)]);
}
assert.deepEqual(englishParagraphs,[],'Every class rules page uses its complete reviewed prose');
const table=displayRulesText('ru','| Cleric Level | Spells |\n|---|---|\n| 1st | *Bless*, *Cure Wounds* |');
assert.doesNotMatch(table,/Bless|Cure Wounds|Cleric Level/);assert.match(table,/1/);
assert.equal(JSON.stringify({ITEM_TAGS,WORN_PLACES,RARITIES,BEAT_KINDS,builtins}),snapshot);
console.log(`Iteration 17: 3 locales; ${ITEM_TAGS.length} tags, ${WORN_PLACES.length} slots, ${RARITIES.length} rarities + mundane, ${BEAT_KINDS.length} map types, ${classPages} class rules pages; canonical data intact.`);
