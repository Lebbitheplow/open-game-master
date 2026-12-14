// QA reports 1–13 and relationship-roll detail: real pure display paths.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import ts from 'typescript';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const { displayRulesText, reviewedRulesText } = await import('../src/lib/i18n/rules-display-logic.ts');
const { parseRulesBlocks, normalizeRulesText } = await import('../src/lib/help/rules-text.ts');
const { contentName, subclassName, speciesTraitName } = await import('../src/lib/content/names.ts');
const { workshopSystemText, workshopPublishedText, workshopGrantText, workshopOptionLabel, workshopSpeciesSpells, workshopSpeciesChoice, workshopSubclassChoice, workshopHomebrewSummary } = await import('../src/lib/i18n/workshop-display-logic.ts');
const { featGrantWords } = await import('../src/lib/rulesets/validate-options.ts');
const { speciesSpellsSummary } = await import('../src/lib/content/species-spells.ts');
const { variantSummary } = await import('../src/lib/content/species-variants.ts');
const { subclassChoiceSummary } = await import('../src/lib/content/subclass-choices.ts');
const { spellMetadataValueText } = await import('../src/lib/i18n/spell-display-logic.ts');
const { effectiveSpellPreview } = await import('../src/lib/workshop/spell-preview.ts');
const { CASTING_TIMES, SPELL_RANGES, SPELL_DURATIONS, SPELL_COMPONENTS, PREREQUISITE_SUGGESTIONS } = await import('../src/lib/workshop/pickers.ts');
const { blankDraft, draftFindings } = await import('../src/app/workshop/homebrew/draft.ts');
const { HOMEBREW_EDITOR_KINDS, KIND_LABELS } = await import('../src/app/workshop/homebrew/types.ts');
const { SRD_SKILLS, skillLabel } = await import('../src/lib/srd/index.ts');
const { SRD_ARMOR } = await import('../src/lib/srd/armor-table.ts');
const { SRD_WEAPONS } = await import('../src/lib/srd/weapons.ts');
const { buildItemSheet } = await import('../src/lib/help/item-sheet.ts');
const { itemSystemText, itemEffectText } = await import('../src/lib/i18n/item-display-logic.ts');
const { describeHomebrew, describeEffect } = await import('../src/lib/homebrew/gear.ts');
const { castingNumbers, capLines } = await import('../src/app/characters/builder/spellDesk.ts');
const { preparedCapLine } = await import('../src/app/characters/builder/casting.ts');
const { formatPrice } = await import('../src/lib/srd/currency.ts');
const { rollCardLabel, rollToastLead, rollChronicleLead } = await import('../src/lib/roll-labels.ts');
const read = p => JSON.parse(fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const sha = value => createHash('sha256').update(value).digest('hex');
const catalog = read('src/lib/i18n/ru.json');
const classes = read('scripts/fixtures/qa13-srd-class-variants.json').classes;
const subclasses = read('scripts/fixtures/qa13-srd-subclass-variants.json').subclasses;
const traits = read('scripts/fixtures/qa13-species-traits.json').traits;
const names = read('docs/localization/qa13-catalog-name-review.json').entries;
const t = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const alphabetic = text => /\b[a-zA-Z]{3,}\b/.test(text.replace(/\{#[^}]+\}/g, '').replace(/Deep Magic for 5th Edition/g, ''));
const cells = row => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(x => x.trim());
const body = block => block.kind === 'list' ? block.items.join('\n') : block.kind === 'table' ? block.rows.join('\n') : block.text;
let tables = 0, paragraphs = 0, listItems = 0;
for (const row of [...classes,...subclasses]) {
 const source = [row.data.desc,row.data.table].filter(Boolean).join('\n\n');
 const ru = displayRulesText('ru', source, row.classId ?? row.slug);
 const sourceLists = parseRulesBlocks(source).filter(b=>b.kind==='list').map(b=>b.items.length);
 assert.deepEqual(parseRulesBlocks(ru).filter(b=>b.kind==='list').map(b=>b.items.length),sourceLists,`${row.name}: no lost list items`);
 for (const block of parseRulesBlocks(ru)) {
  assert.ok(!alphabetic(body(block)), `${row.name}/${block.kind}: ${body(block).slice(0,200)}`);
  if (block.kind === 'paragraph') paragraphs++;
  if (block.kind === 'list') listItems += block.items.length;
 }
 const originalTables = parseRulesBlocks(source).filter(b => b.kind === 'table');
 const translatedTables = parseRulesBlocks(ru).filter(b => b.kind === 'table');
 assert.equal(translatedTables.length, originalTables.length, `${row.name}: table count`);
 originalTables.forEach((table, i) => {
  tables++;
  const translated = translatedTables[i];
  assert.equal(translated.rows.length, table.rows.length, `${row.name}: no lost table row`);
  table.rows.forEach((line, j) => {
   const before = cells(line), after = cells(translated.rows[j]);
   assert.equal(after.length, before.length, `${row.name}/${i}/${j}: column count`);
   before.forEach((cell, k) => {
    if (cell && !/^:?-+:?$/.test(cell)) assert.ok(after[k], `${row.name}/${i}/${j}/${k}: no emptied cell`);
    if (/^[+\d\s/d.-]+$/i.test(cell)) assert.equal(after[k], cell, `${row.name}: pure numeric/dice cell unchanged`);
   });
   assert.doesNotMatch(translated.rows[j], /\{#|#{2,}/, 'No heading markup in table cells');
  });
 });
 for (const locale of ['en','fr']) assert.equal(displayRulesText(locale,source,row.slug),source,'Other languages retain source fallback');
}
const cleric = classes.find(x => x.slug === 'cleric');
const clericBlocks = parseRulesBlocks(displayRulesText('ru',cleric.data.desc,'cleric'));
const undead = clericBlocks.find(b => b.kind === 'table' && b.rows[0].includes('Уничтожает нежить'));
assert.ok(undead, 'Destroy Undead table exists');
assert.deepEqual(undead.rows.slice(2).map(cells), [['5-й','1/2 или ниже'],['8-й','1 или ниже'],['11-й','2 или ниже'],['14-й','3 или ниже'],['17-й','4 или ниже']]);
const sourceUndead=parseRulesBlocks(cleric.data.desc).find(b=>b.kind==='table'&&b.rows[0].includes('Destroys Undead'));
const damagedTable=sourceUndead.rows.join('\n').replace(/4 or lower(?=\s*\|?\s*$)/,'');
assert.notEqual(damagedTable,sourceUndead.rows.join('\n'));
assert.match(displayRulesText('ru',damagedTable),/17-й\s*\|\s*4 или ниже/,'Known missing threshold restored from 2014 SRD');
assert.equal(displayRulesText('en',damagedTable),damagedTable,'Only the reviewed Russian display repairs this exact source variant');
assert.match(displayRulesText('ru',cleric.data.desc), /Начиная с 6-го уровня[^\n]+Божественный канал[^\n]+18-го/,'Page-break sentence rejoined');
assert.equal(parseRulesBlocks('> ### Sidebar\n>\n> First.\n>\n> Second.').filter(b=>b.kind==='paragraph').length,2);
for(const source of ['### Spellcasting {#spellcasting}','### Preparing and Casting Spells\n{#preparing-and-casting-spells}','**Preparing and Casting Spells {#preparing-and-casting-spells}**']){
 const originalIds=parseRulesBlocks(source).filter(b=>b.kind==='heading').map(b=>b.id);
 for(const locale of ['ru','en','fr']){const blocks=parseRulesBlocks(displayRulesText(locale,source,'cleric'));assert.deepEqual(blocks.filter(b=>b.kind==='heading').map(b=>b.id),originalIds,'Rule anchors survive localized heading rendering');assert.ok(blocks.every(b=>!body(b).includes('{#')),'Anchor markup never becomes visible text');}
}
for (const trait of traits) {
 assert.equal(speciesTraitName(trait.slug,trait.name,'ru'),trait.label);
 assert.ok(!alphabetic(displayRulesText('ru',trait.text)), `${trait.slug}/${trait.name}: own complete trait definition`);
}
for(const row of read('docs/localization/qa13-species-trait-review.json').entries){assert.equal(sha(row.text),row.englishTextSha256);assert.equal(sha(row.russianText),row.russianTextSha256);assert.equal(displayRulesText('ru',row.text),row.russianText);}
const displayValues=read('src/lib/i18n/ru-display.json');const valuesBySourceHash=new Map(Object.entries(displayValues).map(([key,value])=>[sha(key),value]));
for(const row of read('docs/localization/qa13-source-field-bindings.json').bindings)assert.equal(sha(valuesBySourceHash.get(row.englishSha256)),row.russianSha256,`${row.kind}/${row.slug}/${row.field}: reviewed full field`);
for (const row of names) {
 const shown = row.category === 'subclasses' ? subclassName(row.classId,row.name,'ru') : contentName(row.category,{name:row.name,slug:row.slug,source:'open5e'},'ru');
 assert.equal(shown,row.ru,`${row.source}/${row.slug}`);
 assert.equal(contentName(row.category === 'subclasses' ? 'classes' : row.category,{name:row.name,slug:row.slug,source:'homebrew'},'ru'),row.name);
}
for (const locale of ['ru','en','fr']) {
 for (const [field,options] of [['casting_time',CASTING_TIMES],['range',SPELL_RANGES],['duration',SPELL_DURATIONS],['components',SPELL_COMPONENTS]]) for (const value of options) {
  const label = spellMetadataValueText(locale,field,value);
  if (locale === 'ru') assert.notEqual(label,value,`${field}: ${value}`);
  assert.equal(spellMetadataValueText(locale,field,'Custom author syntax V XYZ'),'Custom author syntax V XYZ');
 }
 for (const kind of HOMEBREW_EDITOR_KINDS) {
  const draft = blankDraft(kind), before = JSON.stringify(draft);
  for (const finding of draftFindings(draft,{})) {
   const line = workshopSystemText(finding.text,locale);
   if (locale === 'ru') assert.notEqual(line,finding.text,`${kind}: ${finding.text}`);
  }
  assert.equal(JSON.stringify(draft),before,'Diagnostics never edit the draft');
  if (locale === 'ru') assert.ok(!alphabetic(translate(locale,KIND_LABELS[kind],{context:'homebrew.kind.label'})),kind);
  const summary=workshopHomebrewSummary(kind,draft.data,locale);if(locale==='ru')assert.ok(!alphabetic(summary),`${kind}: shelf ${summary}`);else assert.equal(summary,describeHomebrew(kind,draft.data));
 }
 for (const skill of SRD_SKILLS) { if (locale === 'ru') assert.notEqual(skillLabel(skill.id,locale),skill.name); if (locale === 'fr') assert.equal(skillLabel(skill.id,locale),skill.fr ?? skill.name); }
 const source={desc:'Each creature must make a Dexterity saving throw, taking 3d6 fire damage on a failed save, or half as much on a successful one.',level:1};
 const before=JSON.stringify(source);const preview=effectiveSpellPreview(source,locale);
 assert.match(preview.line,/3d6/);if(locale==='ru')assert.ok(!alphabetic(preview.line),preview.line);assert.equal(JSON.stringify(source),before);
 const numbers=castingNumbers({spellSaveDc:13,spellAttack:5,spellSlots:{1:{max:2},3:{max:1}},locale});
 assert.deepEqual(numbers.slots.map(s=>[s.level,s.max]),[[1,2],[3,1]]);
 if(locale==='ru')assert.doesNotMatch(numbers.slots.map(s=>s.label).join(' '),/1st|3rd/);
 const caps=capLines({className:'Cleric',level:1,cantripCap:3,spellbookCap:null,spellCap:{label:'spells prepared',count:4,sum:{ability:'wis',mod:3,level:1,levelPart:1}},known:false,locale});
 if(locale==='ru')assert.doesNotMatch(JSON.stringify(caps),/Cleric|WIS|level/);
 assert.match(preparedCapLine('Paladin',{ability:'cha',mod:3,level:5,levelPart:2},5,locale),/= 5$/);
 assert.match(formatPrice(1500,' ',locale),locale==='ru'?/15 зм/:locale==='fr'?/15 po/:/15 gp/);
 const saved={source:'homebrew',copiedFrom:{source:'homebrew'},desc:'You have resistance to fire damage.'};
 assert.equal(workshopPublishedText(saved,saved.desc,locale),saved.desc,'Authored text is never projected');
 const roll={kind:'skill_check',detail:'Тестовый герой: persuasion toward Капитан Ива',attacker:null,requestedBy:'dm'};
 const lines=[rollCardLabel(t(locale),roll,'Тестовый герой'),rollToastLead(t(locale),roll,'Тестовый герой'),rollChronicleLead(t(locale),roll,'Тестовый герой')];
 if(locale==='ru')for(const line of lines){assert.doesNotMatch(line,/persuasion|toward/);assert.match(line,/Убеждение/);assert.match(line,/Капитан Ива/);}
 assert.equal(roll.detail,'Тестовый герой: persuasion toward Капитан Ива');
 const target='Captain_Willow: on vs STR',hero='Hero_Name: First';const detail=`${hero}: sleight_of_hand toward ${target}`;
 assert.match(rollCardLabel(t(locale),{...roll,detail},hero),locale==='ru'?/Hero_Name: First: Ловкость рук · цель: Captain_Willow: on vs STR/:/sleight.of.hand toward/);
 assert.match(rollCardLabel(t(locale),{...roll,kind:'custom',detail:'My persuasion toward Author_name'},hero),locale==='ru'?/My persuasion toward Author_name/:/My persuasion toward/);
 const speciesSpells={ability:'cha',spells:[{spell:'Fire Bolt',level:1,circle:0},{spell:'Hellish Rebuke',level:3,circle:1,uses:1,rest:'long',slots:true}]};
 const option={id:'brass',name:'Custom author choice',asi:{str:1},skills:['persuasion'],languages:['Draconic'],resistances:['fire'],breath:{shape:'line',save:'dex',damageType:'fire'},spells:speciesSpells};
 const subclassOption={id:'fire',name:'Custom author option',damageType:'fire',skills:['arcana'],spells:{3:['Burning Hands','Fireball']}};
 const shown=[workshopSpeciesSpells(speciesSpells,locale),workshopSpeciesChoice(option,locale,{con:2}),workshopSubclassChoice(subclassOption,locale)];
 if(locale==='ru')for(const label of shown)assert.ok(!alphabetic(label),label);
 else assert.deepEqual(shown,[speciesSpellsSummary(speciesSpells),variantSummary(option,{con:2}),subclassChoiceSummary(subclassOption)]);
 assert.equal(workshopOptionLabel('My custom skill',locale),'My custom skill');
}
const grantExamples=[
 '+1 to an ability score of the player\'s choice','+1 to Strength or Dexterity','proficiency in Arcana, Insight and Persuasion',
 "proficiency with Carpenter's tools and Smith's tools",'one skill of the player\'s choice','two tools of the player\'s choice','three languages of the player\'s choice',
 'expertise','Dwarvish and Elvish','light armor, medium armor and shields training','4 weapons','one weapon of the player\'s choice',
 'two skill or tool in any combination','the Fire Bolt and Light cantrips','two cantrips of the player\'s choice',
 'the Magic Missile spell','one level 1 spell of the player\'s choice','a choice of fire or cold damage',
 ...featGrantWords('Increase your Strength or Dexterity by 1. You gain proficiency in the Arcana and Stealth skills. You learn two languages of your choice.'),
];
for(const grant of grantExamples){assert.ok(!alphabetic(workshopGrantText(grant,'ru')),grant+' => '+workshopGrantText(grant,'ru'));for(const locale of ['en','fr'])assert.equal(workshopGrantText(grant,locale),grant);}
for(const armor of SRD_ARMOR){
 const sheet=buildItemSheet(armor.name,[]);if(!sheet?.armor)continue;
 const before=JSON.stringify(sheet);
 for(const field of [sheet.type,sheet.weight,sheet.armor.ac,sheet.armor.dex].filter(Boolean)){const label=itemSystemText(field,'ru');assert.ok(!alphabetic(label),`${armor.name}: ${field}`);assert.doesNotMatch(label,/\b(?:lb|ft)\b/i,`${armor.name}: units`);}
 assert.equal(JSON.stringify(sheet),before);
 assert.ok(!alphabetic(workshopHomebrewSummary('item',{armor},'ru')),armor.name+': saved armor summary');
}
for(const weapon of SRD_WEAPONS){const sheet=buildItemSheet(weapon.name,[]);if(sheet?.type)assert.ok(!alphabetic(itemSystemText(sheet.type,'ru')),weapon.name);assert.ok(!alphabetic(workshopHomebrewSummary('item',{weapon},'ru')),weapon.name+': saved weapon summary');}
const itemEffects=read('src/lib/classes/magic-items.json').items.flatMap(item=>item.effects);
for(const effect of itemEffects){const before=JSON.stringify(effect);assert.ok(!alphabetic(itemEffectText(effect,'ru')),JSON.stringify(effect)+' => '+itemEffectText(effect,'ru'));for(const locale of ['en','fr'])assert.equal(itemEffectText(effect,locale),describeEffect(effect));assert.equal(JSON.stringify(effect),before);}
assert.equal(workshopHomebrewSummary('hazard',{hazardKind:'trap',trap:{summary:'Custom author DC 13 DEX'}},'ru'),'Ловушка: Custom author DC 13 DEX');
for(const key of read('src/lib/i18n/workshop-system-templates.json'))assert.ok(catalog.contexts[key]?.['workshop.system'],`New generated diagnostic needs a reviewed translation: ${key}`);
// New generated findings/errors must enter the registry. This scans only
// diagnostic fields, never strings from user descriptions or API identifiers.
const diagnosticTemplates=read('src/lib/i18n/workshop-system-templates.json');
const validationFiles=['src/lib/rulesets/validate.ts','src/lib/rulesets/validate-options.ts',...fs.readdirSync(new URL('../src/lib/homebrew/',import.meta.url)).filter(p=>p.endsWith('.ts')).map(p=>'src/lib/homebrew/'+p)];
let diagnosticExpressions=0;
for(const file of validationFiles){
 const text=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
 const visit=node=>{
  if(ts.isPropertyAssignment(node)&&['error','text'].includes(node.name.getText(ast).replace(/^['"]|['"]$/g,''))){
   const value=node.initializer;let key;
   if(ts.isStringLiteral(value)||ts.isNoSubstitutionTemplateLiteral(value))key=value.text;
   if(ts.isTemplateExpression(value))key=value.head.text+value.templateSpans.map((span,i)=>`{v${i}}`+span.literal.text).join('');
   if(key&&/[a-zA-Z]{3,}/.test(key)){assert.ok(diagnosticTemplates.includes(key)||translate('ru',key)!==key,`${file}: diagnostic missing translation: ${key}`);diagnosticExpressions++;}
  }
  ts.forEachChild(node,visit);
 };visit(ast);
}
for(const row of read('docs/localization/qa13-class-prose-review.json').bindings){assert.equal(sha(row.english),row.englishSha256);assert.equal(sha(row.russian),row.russianSha256);assert.equal(reviewedRulesText('ru',row.english),row.russian);}
const prerequisites=read('docs/localization/qa13-feat-prerequisites-review.json');assert.equal(prerequisites.entries.length+prerequisites.withoutPrerequisite,prerequisites.definitionsChecked);
for(const row of prerequisites.entries){assert.equal(sha(row.text),row.englishSha256);assert.equal(sha(row.ru),row.russianSha256);assert.equal(workshopPublishedText({copiedFrom:{source:'published'}},row.text,'ru'),row.ru);assert.ok(!alphabetic(row.ru));assert.equal(workshopPublishedText({copiedFrom:{source:'homebrew'}},row.text,'ru'),row.text);for(const locale of ['en','fr'])assert.equal(workshopPublishedText({copiedFrom:{source:'published'}},row.text,locale),row.text);}
for(const value of PREREQUISITE_SUGGESTIONS)assert.notEqual(reviewedRulesText('ru',value),value,value);
assert.equal(normalizeRulesText('***Feature.*** Text'), '**Feature.** Text');
console.log(`QA13: ${classes.length} full source class descriptions + ${subclasses.length} subclasses, ${tables} tables, ${paragraphs} paragraphs, ${listItems} list items; ${traits.length} source trait instances; ${names.length} new catalog names; ${diagnosticExpressions} diagnostic expressions; eight editor kinds; ru/en/fr; item stats, spell metadata, formulas and social rolls pass.`);
