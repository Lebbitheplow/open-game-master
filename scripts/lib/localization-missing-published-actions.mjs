import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
const definitions={
  "Tentacle": {
    "id": "tob3:akkorokamui:missing-published-action:1",
    "field": "publishedWitness.actions[0]",
    "russianName": "Щупальце",
    "englishSha256": "dcbf52b00347c6740621ff48733f6dc2348843b73e20cb4d5c061340271a7585",
    "rawEnglishSha256": "dcbf52b00347c6740621ff48733f6dc2348843b73e20cb4d5c061340271a7585"
  },
  "Radiant Wave (Recharge 6)": {
    "id": "tob3:akkorokamui:missing-published-action:2",
    "field": "publishedWitness.actions[1]",
    "russianName": "Волна излучения (перезарядка 6)",
    "englishSha256": "cf9f5e7e2e4ec262b4b3bf530a682ae275ddeac44af61f45a69ee2449db497ca",
    "rawEnglishSha256": "cf9f5e7e2e4ec262b4b3bf530a682ae275ddeac44af61f45a69ee2449db497ca"
  },
  "Healing Touch (3/Day)": {
    "id": "tob3:akkorokamui:missing-published-action:3",
    "field": "publishedWitness.actions[2]",
    "russianName": "Исцеляющее прикосновение (3/день)",
    "englishSha256": "3fc13323b5fc2118c6eb718ba7a78de982b34bb1da750b5cbc92a9edf4f39a34",
    "rawEnglishSha256": "3fc13323b5fc2118c6eb718ba7a78de982b34bb1da750b5cbc92a9edf4f39a34"
  },
  "Spellcasting": {
    "id": "tob3:akkorokamui:missing-published-action:4",
    "field": "publishedWitness.actions[3]",
    "russianName": "Колдовство",
    "englishSha256": "d39899135440c3280d1a3181de09dd42b1d07ee4f04c24e42bb61593f8442914",
    "rawEnglishSha256": "64ae4d0629c034e5b3252e88383632d9af44d9d89c0f6cb71c41b2e93a870b1c"
  }
};
export function assertMissingPublishedAction(row,repair){
 const hash=text=>createHash('sha256').update(text).digest('hex');
 assert.equal(row.slug,'akkorokamui');assert.equal(row.document,'tob3');
 assert.equal(row.name,'Akkorokamui');assert.equal(row.sourceTitle,'Tome of Beasts 3');
 assert.equal(row.registryKey,'pack:tob3:akkorokamui');
 const expected=definitions[row.ability];assert.ok(expected,'Only the four specifically reviewed missing published actions may use this display appendix');
 assert.equal(row.id,expected.id);assert.equal(row.field,expected.field);assert.equal(row.russianName,expected.russianName);
 assert.equal(row.sourceLocation,'same-publication-independent-open-game-content-witness');
 assert.equal(row.expectedCanonicalAbsence,true);assert.equal(row.canonicalSourceEngine,null);assert.equal(row.sourceEngine,'text');
 assert.equal(row.completeSection,true);
 assert.equal(row.sourceWitness.url,'https://www.5esrd.com/database/creature/akkorokamui/');
 assert.equal(row.sourceWitness.role,'same-publication-independent-open-game-content-transcription-not-publisher-site');
 assert.equal(row.sourceWitness.publication,row.sourceTitle);assert.equal(row.sourceWitness.license,'OGL-1.0a');
 assert.deepEqual(row.sourceWitness.identity,{armor_class:17,hit_points:189,strength:21,dexterity:16,constitution:16,intelligence:19,wisdom:20,charisma:15});
 assert.equal(hash(row.sourceWitness.english),expected.rawEnglishSha256);
 assert.equal(row.sourceWitness.englishSha256,expected.rawEnglishSha256);
 assert.equal(row.sourceWitness.english.replace(/\s+/g,' ').trim(),row.english);
 assert.equal(hash(row.english),expected.englishSha256);assert.equal(row.sourceSha256,expected.englishSha256);
 assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 assert.deepEqual(ruleQuantities(row.russianName),ruleQuantities(row.ability));
 assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 assert.equal(hash(JSON.stringify(row.canonicalActionFragments)),"1baa0c51792b0b39885e909cd388c4e924008afe5f9aa6329c326baacf271fb0");
 assert.equal(row.canonicalActionSectionSha256,"1baa0c51792b0b39885e909cd388c4e924008afe5f9aa6329c326baacf271fb0");
 assert.equal(row.canonicalActionFragments.length,1);
 assert.equal(row.canonicalActionFragments[0].name,'Multiattack');
 assert.equal(row.canonicalActionFragments[0].desc,'Three Tentacles. Can replace one with Spellcasting or Healing Touch.');
 assert.equal(hash(JSON.stringify(row.canonicalRequirements)),"6bb8d3fd5fe253d6b64ea4b95c8d540590fd65656a55c5bd6d251397eb968ee7");
 assert.equal(row.canonicalRequirementsSha256,"6bb8d3fd5fe253d6b64ea4b95c8d540590fd65656a55c5bd6d251397eb968ee7");
 assert.equal(row.canonicalRequirements.length,12);
 const blocks=parseRulesBlocks(row.russian);
 assert.deepEqual(blocks.map(part=>part.kind),Array(row.ability==='Spellcasting'?4:1).fill('paragraph'));
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:'actions',mode:'append',completeSection:true,fragments:row.canonicalActionFragments,requires:row.canonicalRequirements,translation:{name:row.russianName,desc:row.russian}});
}
