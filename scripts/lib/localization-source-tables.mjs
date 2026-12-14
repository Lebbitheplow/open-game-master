import {assertTrollSourceTable} from './localization-cave-troll-source-table.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';

export function assertPrintedSourceTable(row,repair) {
 if(row.document==='menagerie')return assertTrollSourceTable(row,repair);
 const hash=text=>createHash('sha256').update(text).digest('hex');
 assert.equal(row.id,'tob-2023:rift-swine:chaos-mutations-table');
 assert.equal(row.slug,'riftswine-tob1-2023');assert.equal(row.document,'tob-2023');
 assert.equal(row.name,'Rift Swine');assert.equal(row.sourceTitle,'Tome of Beasts 2023');
 assert.equal(row.registryKey,'pack:tob-2023:riftswine-tob1-2023');
 assert.equal(row.reconstruction,'same-publication-missing-mutation-table');
 assert.equal(row.mode,'append');assert.equal(row.section,'traits');
 assert.equal(row.fragments.length,1);assert.equal(row.requires.length,1);
 assert.equal(row.fragments[0].name,'Chaos Mutations');assert.equal(row.fragments[0].engine,'text');
 assert.equal(row.requires[0].section,'traits');assert.equal(row.requires[0].fragment.name,'Dozens of Eyes');assert.equal(row.requires[0].fragment.engine,'text');
 for(const [raw,fragment]of [[row.rawTrigger,row.fragments[0]],[row.rawRequirement,row.requires[0].fragment]]) {
  assert.equal(raw.name,fragment.name);assert.equal(raw.desc.replace(/\s+/g,' ').trim(),fragment.desc);
 }
 assert.equal(hash(JSON.stringify(row.requires)),row.requiresSha256);
 const witness=row.sourceWitness;
 assert.equal(witness.url,'https://kpogl.wikidot.com/monster:rift-swine');
 assert.equal(witness.publication,row.sourceTitle);assert.equal(witness.license,'OGL-1.0a');
 assert.equal(witness.role,'same-matching-publication-open-game-content-transcription-not-publisher-site');
 assert.deepEqual(witness.identity,{armor_class:15,hit_points:127,strength:18,dexterity:10,constitution:17,intelligence:4,wisdom:12,charisma:5});
 assert.equal(witness.matchedPage,307);
 assert.deepEqual(witness.originalEditionComparison,{slug:'rift-swine',publication:'Tome of Beasts',hitPoints:110,page:326});
 assert.equal(witness.canonicalMatchingDefinitions.length,6);
 for(const definition of witness.canonicalMatchingDefinitions)assert.equal(hash(definition.english),definition.sourceSha256);
 assert.equal(row.english,witness.english);assert.equal(hash(row.english),row.sourceSha256);assert.equal(row.sourceSha256,witness.englishSha256);
 assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.equal(row.russianName,'Варианты мутаций хаоса');assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 assert.deepEqual(row.variants.map(item=>item.index),[1,2,3,4,5,6]);
 assert.deepEqual(row.variants.map(item=>item.englishTitle),['Acid Boils','Acid Saliva','Extra Eyes','Extra Hooves','Second Heart','Toughened Hide']);
 for(const variant of row.variants)assert.deepEqual(ruleQuantities(variant.russian),ruleQuantities(variant.english));
 for(const [text,locale]of [[row.english,'english'],[row.russian,'russian']]){
  const blocks=parseRulesBlocks(text);assert.equal(blocks.length,1);assert.equal(blocks[0].kind,'table');assert.equal(blocks[0].rows.length,8);
  const cells=blocks[0].rows.slice(2).map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()));
  assert.deepEqual(cells.map(item=>item.length),[2,2,2,2,2,2]);assert.deepEqual(cells.map(item=>Number(item[0])),[1,2,3,4,5,6]);
  for(const[index,variant]of row.variants.entries())assert.equal(cells[index][1],`**${variant[locale+'Title']}.** ${variant[locale]}`);
 }
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:row.section,mode:'append',fragments:row.fragments,requires:row.requires,translation:{name:row.russianName,desc:row.russian}});
}
