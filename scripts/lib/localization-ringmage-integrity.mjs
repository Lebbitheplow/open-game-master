import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {assertPublishedSourceFormatting} from './localization-source-formatting.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
// One complete, published2023 source. No generic completion of authored prose.
export function assertRingmageIntegrity(review,repairs){
 assert.equal(review.verifiedAgainstUpstreamTag,'v0.45.2');
 assert.deepEqual(review.counts,{fields:2,creatures:1,publications:1,titles:2,missingMagicOptions:4,missingDisplayActions:1});
 assert.equal(review.entries.length,2);assert.equal(review.repairs.length,2);
 const[magic,multi]=review.entries,witness=review.sourceWitness,block=review.canonicalBlock;
 assert.equal(hash(JSON.stringify(block)),'c66ec94ba294b763f8edbb662bad80b387ca67c647b99fbf9696fd91c3906b38');
 assert.equal(review.canonicalBlockSha256,hash(JSON.stringify(block)));
 assert.equal(witness.url,'https://5esrd.old.opengamingnetwork.com/database/creature/dwarven-ringmage-3pp/');
 assert.equal(witness.role,'same-publication-independent-open-game-content-transcription-not-publisher-site');
 assert.equal(witness.license,'OGL-1.0a');assert.equal(witness.publication,'Tome of Beasts 2023');
 assert.deepEqual(witness.identity,{armor_class:16,hit_points:136,strength:10,dexterity:14,constitution:15,intelligence:18,wisdom:12,charisma:9,cr:7});
 assert.equal(witness.availableCanonicalPrefix,block.actions[1].desc);
 assert.equal(hash(witness.availableCanonicalPrefix),'1647fd51b625632add05ea2d81323f2f8f627f2e8e143a4b0716c01947d22ca9');
 assert.equal(witness.canonicalPrefixSha256,hash(witness.availableCanonicalPrefix));
 assert.equal(hash(witness.verifiedMissingTail),'9010d29d7236537a2386290f817b9ef9be2d56062f7ac0f232f8e4094bc32d6b');
 assert.equal(witness.verifiedMissingTailSha256,hash(witness.verifiedMissingTail));
 assert.equal(magic.english,witness.availableCanonicalPrefix+witness.verifiedMissingTail);
 assert.equal(hash(magic.english),'a9dba46833c14f561425d4027e0cf3c442e98f77affb70c66ca7469eb5411205');
 assert.equal(hash(multi.english),'27db59e2b63603705fd7db15a13591de052c48ebae4e85928982e8a25842a970');
 for(const row of review.entries){
  assert.equal(row.slug,'dwarvenringmage-tob1-2023');assert.equal(row.name,'Dwarven Ringmage');assert.equal(row.document,'tob-2023');assert.equal(row.sourceTitle,'Tome of Beasts 2023');assert.equal(row.registryKey,'pack:tob-2023:dwarvenringmage-tob1-2023');assert.equal(row.sourceLocation,'same-publication-independent-open-game-content-witness');assert.equal(row.sourceEngine,'text');
  assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);assertPublishedSourceFormatting(row);
 }
 assert.equal(magic.ability,'Ring Magic');assert.equal(magic.russianName,'Магия колец');assert.equal(magic.canonicalField,'printed.actions[1]');assert.equal(magic.field,'publishedWitness.actions[2]');
 assert.equal(multi.ability,'Multiattack');assert.equal(multi.russianName,'Мультиатака');assert.equal(multi.field,'publishedWitness.actions[0]');
 const parts=parseRulesBlocks(magic.russian);assert.deepEqual(parts.map(x=>x.kind),['paragraph','list']);assert.equal(parts[1].items.length,4);
 const englishNames=['Rings of Binding','Rings of Bravery','Rings of Protection','Rings of Retribution'],russianNames=['Кольца сковывания','Кольца храбрости','Кольца защиты','Кольца возмездия'];
 assert.equal(magic.optionTerms.length,4);
 for(const[index,term]of magic.optionTerms.entries()){assert.equal(term.english,englishNames[index]);assert.equal(term.russian,russianNames[index]);assert.ok(parts[1].items[index].startsWith(term.russian+'.'));assert.ok(term.rationale);}
 assert.ok(parts[0].text.includes('одному существу, которое видит в пределах 30 футов'));
 assert.ok(parts[1].items[0].includes('спасброске Силы со Сл 15'));assert.ok(parts[1].items[0].includes('опутанной'));assert.ok(parts[1].items[0].includes('до конца своего следующего хода'));
 assert.ok(parts[1].items[1].includes('не может быть испугана'));assert.ok(parts[1].items[1].includes('рукопашных атак оружием с преимуществом'));assert.ok(parts[1].items[1].includes('до конца своего следующего хода'));
 assert.ok(parts[1].items[2].includes('+2 к КД до конца своего следующего хода'));assert.doesNotMatch(parts[1].items[2],/спасброс|настройк/);
 for(const clause of ['Всякий раз','какое-либо существо попадает по цели','до начала следующего хода мага колец','это существо получает 4 (1d8)','кислотой, холодом, огнём, электричеством или звуком','по выбору мага колец'])assert.ok(parts[1].items[3].includes(clause));assert.doesNotMatch(parts[1].items[3],/спасброс|реакци|раз за ход/);
 for(const clause of ['может использовать Магию колец','Затем','три атаки Посохом с кольцами','заменить одну атаку использованием Колдовства'])assert.ok(multi.russian.includes(clause));
 const expected=[
  {id:multi.id,sourceName:magic.name,sourceDocument:magic.sourceTitle,section:'actions',mode:'append',completeSection:true,fragments:block.actions,requires:block.traits.map(fragment=>({section:'traits',fragment})),translation:{name:multi.russianName,desc:multi.russian}},
  {id:magic.id,sourceName:magic.name,sourceDocument:magic.sourceTitle,section:'actions',mode:'replace',fragments:[block.actions[1]],requires:[...block.actions.filter((_,index)=>index!==1).map(fragment=>({section:'actions',fragment})),...block.traits.map(fragment=>({section:'traits',fragment}))],translation:{name:magic.russianName,desc:magic.russian}},
 ];
 assert.deepEqual(review.repairs,expected);assert.deepEqual(repairs.filter(row=>expected.some(want=>want.id===row.id)),expected);
 assert.equal(review.engineCompatibility.status,'upstream-source-gap-not-claimed-fixed-by-display-recovery');
 assert.ok(review.engineCompatibility.remaining.includes('one swing'));
}
