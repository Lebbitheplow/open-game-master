import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
import {ruleQuantities} from './localization-rule-quantities.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const sources=new Map([
 ['menagerie:coven-winter-hag-a5e:wall-of-ice-continuation',{slug:'coven-winter-hag-a5e',document:'menagerie',source:'17a490853217cb00b30df36597202b480206500712f151e225bbe748c4cf34d9',fragments:'599c570be348d2fb3727c50f4bf41a9bb25b1e4d3cff73e8f26e40e17491e8ee',requirements:'66089e44390b84b068ceac6d815b401bad288942ce2d9545534d4df595c2f74b',block:'4667912139058b02782f7e43c321e053ea85dda832b2cf3ba196d30c7f74551c',title:'Стена льда (6-й уровень; В, С, концентрация)',paragraphs:2}],
 ['cc:crypt-spider:create-zombie-recovery',{slug:'crypt-spider',document:'cc',source:'2502e00b9d41c442b4be0d277ed64a5da811f8fb5811e12b5a3a3c3ea824acc0',fragments:'dea0250f7355567316fc759ce59c9a522b695bfff0fac9117b07afe331f402d1',requirements:'bd37b45b4872dfb75fdba02d1accbb9fb6c3bf43f600b727e95ce943ed1a6f45',block:'1210d820401a24a43bbee2d3f5f180158b83729885b798266bd1a91fbb098807',title:'Создание зомби',paragraphs:1}],
]);
// Closed, same-publication recoveries. A clipped continuation and an absent
// paragraph have different evidence; neither is a general prose translator.
export function assertWallZombieIntegrity(row,repair){
 const source=sources.get(row.id);assert.ok(source);
 assert.equal(row.slug,source.slug);assert.equal(row.document,source.document);assert.equal(row.russianName,source.title);
 assert.equal(hash(row.english),source.source);assert.equal(row.sourceSha256,source.source);
 for(const[field,expected]of[['canonicalFragments',source.fragments],['canonicalRequirements',source.requirements],['canonicalBlock',source.block]]){assert.equal(hash(JSON.stringify(row[field])),expected);assert.equal(row[field+'Sha256'],expected);}
 assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));assert.deepEqual(ruleQuantities(row.russianName),ruleQuantities(row.ability));
 assert.deepEqual(parseRulesBlocks(row.russian).map(x=>x.kind),Array(source.paragraphs).fill('paragraph'));
 assert.deepEqual(parseRulesBlocks(row.english).map(x=>x.kind),Array(source.paragraphs).fill('paragraph'));
 assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 assert.equal(row.ability,row.canonicalFragments[0].name);assert.equal(row.sourceEngine,row.canonicalFragments[0].engine);
 assert.equal(row.section,'actions');assert.equal(row.mode,'replace');
 assert.equal(row.canonicalBlock.source.name,row.name);assert.equal(row.canonicalBlock.source.document,row.sourceTitle);
 const requires=row.canonicalRequirements,fragments=structuredClone(row.canonicalFragments),witness=row.sourceWitness;
 if(row.slug==='crypt-spider'){
  assert.equal(witness.role,'independent-open-game-content-witness');assert.equal(witness.publication,'Creature Codex');assert.equal(witness.license,'Open Game License 1.0a');assert.equal(witness.url,'https://5esrd.old.opengamingnetwork.com/database/creature/spider-crypt/');
  assert.deepEqual(witness.identity,{size:'Medium',type:'Beast',armor_class:15,hit_points:38,hit_dice:'7d8+7',challenge_rating:'2',strength:14,dexterity:16,constitution:12,intelligence:10,wisdom:11,charisma:8});
  assert.deepEqual(witness.matchingSiblingNames,requires.map(x=>x.fragment.name));assert.equal(requires.length,6);
  for(const clause of ['гуманоидного существа, которое убил своим ядом','Восставший труп','1d4 дня','или при уничтожении зомби','сотни детёнышей','параметры Роя пауков','не более четырёх зомби'])assert.ok(row.russian.includes(clause),clause);
  assert.doesNotMatch(row.russian,/мгновенно|24 часа|костяк|скелет/);
 }else{
  assert.equal(witness.role,'complete-canonical-raw-heading-and-same-publication-confirmation');assert.equal(witness.url,'https://www.a5e.tools/node/1682');assert.equal(witness.publication,row.sourceTitle);
  assert.equal(hash(JSON.stringify(witness.rawContinuation)),witness.rawContinuationSha256);
  assert.equal(witness.rawContinuation.name,'If the wall enters a creatures space when it appears, the creature is pushed to one side of the wall (hags choice)');
  assert.equal(witness.rawContinuationName,witness.rawContinuation.name);assert.equal(witness.printedContinuationName,fragments[1].name);assert.equal(witness.rawContinuation.desc.replace(/\s+/g,' ').trim(),fragments[1].desc);
  assert.deepEqual(witness.savedContinuationNames,[witness.rawContinuationName,fragments[1].name.trim()]);
  fragments[1].savedNames=witness.savedContinuationNames;
  assert.equal(row.english,fragments[0].desc+'\n\n'+witness.rawContinuationName+'. '+fragments[1].desc);
  for(const clause of ['твёрдой поверхности','видит в пределах 120 футов','толщиной 1 фут','50 футов','20 футов','10 минут','КД 12, 30 хитов','10-футовой секции','впервые за ход','спасбросок Телосложения','17 (5d6)','одну из сторон стены по выбору карги','спасбросок Ловкости','35 (10d6)'])assert.ok(row.russian.includes(clause),clause);
  assert.doesNotMatch(row.russian,/полусфер|полусферы|Сл 15|17-го|панелей/);
 }
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:'actions',mode:'replace',fragments,requires,translation:{name:row.russianName,desc:row.russian}});
 assert.deepEqual(row.repair,repair);
}
