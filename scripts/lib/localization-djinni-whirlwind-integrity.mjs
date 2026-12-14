import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
import {ruleQuantities} from './localization-rule-quantities.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const sources=new Map([
 ['menagerie:djinni-noble-a5e:giant-form-title-condition',{
  source:'45f66265e0270696eea0f4e36aa8dd653fc797a791e7d9b95ae0875f7484e744',
  fragments:'e8bc1f74342e3775f9cc1677e8d80ac55bd2bcaf9f4e788b4b1c6c9c071700bb',
  requirements:'f1fbe51e0923f49f61c802873d100ec5d95fc842a5075c0a664a1c6445f26f2a',
  title:'Гигантский облик (1/день; только пока джинн не окровавлен)',indices:[0],paragraphs:1,
 }],
 ['menagerie:djinni-noble-a5e:whirlwind-movement-continuation',{
  source:'663caed57c99f264922d7a2a26bb8c9f149ad94d9e526e16a53be4c9b9e7e8d6',
  fragments:'3c29adf96381ac115464b1612c52ce04abd347cb7c26ff5f58f3e2d3dd8bfac6',
  requirements:'b23aa6821cc6a1fa3e952d3dea60e3a979a2aed71d6045292cf3ff23412bb6cf',
  title:'Вихрь (1/день)',indices:[1,2],paragraphs:2,
 }],
]);
// Only this publisher-confirmed A5E source family receives the missing text.
// Every original fragment, engine marker and sibling remains an exact guard.
export function assertDjinniWhirlwindIntegrity(row,repair){
 const source=sources.get(row.id);assert.ok(source);
 assert.equal(row.slug,'djinni-noble-a5e');assert.equal(row.document,'menagerie');assert.equal(row.name,'Djinni Noble');
 assert.equal(row.sourceTitle,'Level Up Advanced 5e Monstrous Menagerie');assert.equal(row.registryKey,'pack:menagerie:djinni-noble-a5e');
 assert.equal(row.russianName,source.title);assert.equal(row.section,'bonus');assert.equal(row.mode,'replace');assert.equal(row.sourceEngine,'runs');
 assert.equal(hash(row.english),source.source);assert.equal(row.sourceSha256,source.source);
 for(const [field,expected]of[['canonicalFragments',source.fragments],['canonicalRequirements',source.requirements],['canonicalBlock','28f447772d6e20caa56966e2e9bbf4df9ed55a7d044372a60c4c8abd93b3cce3']]){assert.equal(hash(JSON.stringify(row[field])),expected);assert.equal(row[field+'Sha256'],expected);}
 assert.deepEqual(row.canonicalFragments,source.indices.map(i=>row.canonicalBlock.bonus[i]));
 const requirements=['traits','actions','bonus','reactions','legendary'].flatMap(section=>(row.canonicalBlock[section]??[]).flatMap((fragment,index)=>section==='bonus'&&source.indices.includes(index)?[]:[{section,fragment}]));
 assert.deepEqual(row.canonicalRequirements,requirements);
 assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));assert.deepEqual(ruleQuantities(row.russianName),ruleQuantities(row.ability));
 const witness=row.sourceWitness;assert.equal(witness.role,'same-publication-primary-publisher-srd');assert.equal(witness.url,'https://www.a5e.tools/node/1622');assert.equal(witness.publication,row.sourceTitle);
 assert.equal(witness.license,'Open Gaming License; pinned public pack publication attribution');assert.equal(witness.completeTitle,row.ability);
 assert.equal(row.english,witness.englishParagraphs.join(' '));assert.equal(row.russian,witness.russianParagraphs.join('\n\n'));
 assert.equal(witness.englishParagraphs.length,source.paragraphs);assert.equal(witness.russianParagraphs.length,source.paragraphs);
 assert.deepEqual(parseRulesBlocks(row.russian).map(x=>x.kind),Array(source.paragraphs).fill('paragraph'));
 for(let i=0;i<source.paragraphs;i++)assert.deepEqual(ruleQuantities(witness.russianParagraphs[i]),ruleQuantities(witness.englishParagraphs[i]));
 assert.equal(witness.englishParagraphs[0],row.canonicalFragments[0].desc);
 if(source.indices.length===1){
  assert.equal(row.ability,'Giant Form (1/Day, While Not Bloodied)');assert.equal(row.canonicalFragments[0].name,'Giant Form (1/Day');
  assert.equal(witness.missingTitleCondition,'While Not Bloodied');assert.equal(witness.bloodiedGlossaryKey,'upgrade-v0441:a5e:bloodied');
  for(const clause of ['Огромного размера','сопротивление немагическому урону','Скимитаром составляет 10 футов','через 1 минуту или раньше, если','недееспособным или окровавленным'])assert.ok(row.russian.includes(clause),clause);
 }else{
  assert.equal(row.ability,'Whirlwind (1/Day)');assert.equal(row.canonicalFragments[1].name,'As a bonus action');
  assert.equal(witness.missingMovement,'As a bonus action, the djinni can move the whirlwind up to 30 feet, moving a restrained creature with it.');
  assert.equal(witness.englishParagraphs[1],witness.missingMovement+' '+row.canonicalFragments[1].desc);
  for(const clause of ['шириной 5 футов и высотой 30 футов','впервые за ход входит в пространство существа','проверку Силы со Сл 18','только одно существо','включая опутанное существо','Бонусным действием','перемещая вместе с ним опутанное существо','теряет его из виду','рассеивает вихрь действием'])assert.ok(row.russian.includes(clause),clause);
  assert.doesNotMatch(row.russian,/спасброс|рассеивает вихрь бонусным|не провоцирует/);
 }
 assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:'bonus',mode:'replace',fragments:row.canonicalFragments,requires:row.canonicalRequirements,translation:{name:row.russianName,desc:row.russian}});
 assert.deepEqual(row.repair,repair);
}
