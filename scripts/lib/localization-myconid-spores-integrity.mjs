import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
const hash=value=>createHash('sha256').update(value).digest('hex');
// Closed 2023 source recovery. The 2016 spores are different definitions.
export function assertMyconidSporesIntegrity(row,repair){
 assert.equal(row.id,'tob-2023:deathcapmyconid-tob1-2023:eject-spores-options-recovery');assert.equal(row.slug,'deathcapmyconid-tob1-2023');assert.equal(row.document,'tob-2023');assert.equal(row.name,'Deathcap Myconid');assert.equal(row.sourceTitle,'Tome of Beasts 2023');assert.equal(row.registryKey,'pack:tob-2023:deathcapmyconid-tob1-2023');assert.equal(row.ability,'Eject Spores');assert.equal(row.russianName,'Выброс спор');assert.equal(row.sourceEngine,'text');
 for(const[field,expected]of[['canonicalFragment','b1310be7cd2706b9a6114e0c4a92c5ba15ad09dcefd649f3ccbd457d65bb7ba0'],['canonicalRequirements','ceab7ea1b9af5f8bb1d4828bf62d6cb7c5058c629ba9f260b1257c2abc6f8165'],['canonicalBlock','848e8b0250b3f2a5f91b2152d1818babcabe4928349c42e9ee0e2c6c3bc9959c']]){assert.equal(hash(JSON.stringify(row[field])),expected);assert.equal(row[field+'Sha256'],expected);}
 assert.equal(row.canonicalRequirements.length,3);assert.equal(row.sourceSha256,'da2a925a6676d34aa1755d8b9fa76182c89c8cc71c6334ccbb073f5fddfc35e0');assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 const witness=row.sourceWitness;assert.equal(witness.role,'same-publication-independent-open-game-content-witness');assert.equal(witness.url,'https://5esrd.old.opengamingnetwork.com/database/creature/myconid-deathcap-3pp');assert.equal(witness.publication,'Tome of Beasts 2023');assert.equal(witness.license,'Open Game License 1.0a');assert.equal(witness.missingChoices,2);
 assert.deepEqual(witness.identity,{size:'Medium',type:'Plant',armor_class:15,hit_points:90,hit_dice:'12d8 + 36',challenge_rating:'4',strength:14,dexterity:10,constitution:16,intelligence:10,wisdom:11,charisma:9});
 assert.equal(row.options.length,2);assert.deepEqual(row.options.map(x=>x.englishTitle),['Deathcap Spores','Slumber Spores']);assert.deepEqual(row.options.map(x=>x.russianTitle),['Споры бледной поганки','Усыпляющие споры']);
 assert.equal(row.english,row.canonicalFragment.desc+'\n\n'+row.options.map(x=>'- '+x.englishTitle+'. '+x.english).join('\n'));assert.equal(row.russian,row.russianIntro+'\n\n'+row.options.map(x=>'- '+x.russianTitle+'. '+x.russian).join('\n'));
 assert.deepEqual(ruleQuantities(row.russianIntro),ruleQuantities(row.canonicalFragment.desc));assert.ok(row.russianIntro.includes('одно существо, которое видит в пределах 15 футов'));
 for(const choice of row.options){assert.deepEqual(ruleQuantities(choice.russian),ruleQuantities(choice.english));assert.ok(choice.russian.includes('спасброске Телосложения со Сл 13'));assert.ok(choice.russian.includes('на 1 минуту'));}
 assert.ok(row.options[0].russian.includes('будет отравлена'));assert.ok(row.options[0].russian.includes('в конце каждого своего хода'));assert.doesNotMatch(row.options[0].russian,/урона|3 раунда|в начале/);
 assert.ok(row.options[1].russian.includes('теряет сознание'));assert.ok(row.options[1].russian.includes('если получает урон или другое существо действием расталкивает'));assert.doesNotMatch(row.options[1].russian,/отрав|опрокин|ничком|повторять спасбросок/);
 assert.doesNotMatch(row.russian,/3\/день|3 раза|4d4|3 раунда/);assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 const parts=parseRulesBlocks(row.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,2);assert.deepEqual(parseRulesBlocks(row.english).map(x=>x.kind),['paragraph','list']);
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:'actions',mode:'replace',fragments:[row.canonicalFragment],requires:row.canonicalRequirements,translation:{name:row.russianName,desc:row.russian}});assert.deepEqual(row.repair,repair);
}
