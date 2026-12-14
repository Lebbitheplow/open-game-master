import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';

export function assertPrintedSourceSidebar(row,repair) {
 const hash=text=>createHash('sha256').update(text).digest('hex');
 assert.equal(row.id,'mold-zombie-iumenta-pox-sidebar');
 assert.equal(row.slug,'mold-zombie');assert.equal(row.document,'cc');
 assert.equal(row.name,'Mold Zombie');assert.equal(row.sourceTitle,'Creature Codex');
 assert.equal(row.registryKey,'pack:cc:mold-zombie');assert.equal(row.canonicalDesc,'');
 assert.equal(row.reconstruction,'same-publication-missing-disease-sidebar');
 assert.equal(row.mode,'append');assert.equal(row.section,'traits');
 assert.equal(row.fragments.length,1);assert.equal(row.requires.length,1);
 assert.equal(row.fragments[0].name,'Spore Death');assert.equal(row.fragments[0].engine,'runs');
 assert.equal(row.requires[0].section,'actions');assert.equal(row.requires[0].fragment.name,'Plague Breath (Recharge 6)');assert.equal(row.requires[0].fragment.engine,'runs');
 for(const [raw,fragment]of [[row.rawTrigger,row.fragments[0]],[row.rawRequirement,row.requires[0].fragment]]) {
  assert.equal(raw.name,fragment.name);assert.equal(raw.desc.replace(/\s+/g,' ').trim(),fragment.desc);
  assert.ok(fragment.desc.includes('iumenta pox (see Iumenta Pox sidebar)'));
 }
 assert.equal(hash(JSON.stringify(row.requires)),row.requiresSha256);
 assert.equal(row.sourceWitness.url,'https://tavernbag.com/library/rules/iumenta-pox');
 assert.equal(row.sourceWitness.corroboratingUrl,'https://kpogl.wikidot.com/monster%3Amold-zombie');
 assert.equal(row.sourceWitness.publication,row.sourceTitle);assert.equal(row.sourceWitness.license,'OGL-1.0a');
 assert.equal(row.sourceWitness.role,'same-publication-independent-open-game-content-transcription-not-publisher-site');
 assert.deepEqual(row.sourceWitness.identity,{armor_class:13,hit_points:75,strength:17,dexterity:8,constitution:16,intelligence:3,wisdom:6,charisma:5});
 assert.equal(row.english,row.sourceWitness.english);assert.equal(hash(row.english),row.sourceSha256);assert.equal(row.sourceSha256,row.sourceWitness.englishSha256);
 assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.equal(row.russianName,'Оспа юменты');assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 assert.match(row.english,/1d4 days.*infected humanoid/);
 assert.match(row.english,/end of each long rest.*DC 13 Constitution saving throw.*7 \(2d6\) necrotic damage/);
 assert.match(row.english,/hp maximum.*damage taken.*until the disease is cured.*maximum to 0/);
 assert.match(row.english,/corpse rises as a mold zombie 1d4 hours after death.*two successful saving throws/);
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:row.section,mode:'append',fragments:row.fragments,requires:row.requires,translation:{name:row.russianName,desc:row.russian}});
}
