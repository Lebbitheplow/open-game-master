import assert from'node:assert/strict';
import{createHash}from'node:crypto';
import{ruleQuantities}from'./localization-rule-quantities.mjs';
import{parseRulesBlocks}from'../../src/lib/help/rules-text.ts';
const hash=value=>createHash('sha256').update(value).digest('hex');
// A closed display-only recovery from the complete same-edition witness.
// Facts, not an invented English source paragraph, pin the three choices.
export function assertCityWatchOrders(review,repairs){
 assert.deepEqual(review.counts,{canonicalFields:1,completeRulesRestored:1,restoredChoiceItems:3,sourceRepairs:1,newRegistryBindings:1,canonicalMachineActionsAdded:0,fields:1,creatures:1,publications:1,titles:1,legacyIntroductionBindings:1});
 assert.equal(review.entries.length,1);const legacy=review.entries[0];assert.equal(legacy.english,review.canonicalFragment.desc);assert.equal(legacy.russian,review.russianIntroduction);assert.equal(legacy.russianName,review.russianName);assert.equal(legacy.definitionScope,'legacy-truncated-published-introduction-only-not-a-complete-ability');assert.equal(hash(legacy.english),legacy.sourceSha256);assert.equal(hash(legacy.russian),legacy.russianSha256);assert.deepEqual(ruleQuantities(legacy.russian),ruleQuantities(legacy.english));
 assert.equal(review.sourceIndex,983);assert.equal(review.slug,'citywatchcaptain-tob1-2023');assert.equal(review.document,'tob-2023');assert.equal(review.sourceTitle,'Tome of Beasts 2023');assert.equal(review.registryKey,'pack:tob-2023:citywatchcaptain-tob1-2023');
 assert.equal(hash(JSON.stringify(review.canonicalBlock)),'b9cee0569717cf3964f490ad7e649311244b7d723088a471eb260facfe3448fd');
 const source=review.canonicalBlock.actions[3];assert.deepEqual(source,review.canonicalFragment);assert.equal(source.name,'Issue Orders');assert.equal(source.engine,'text');assert.equal(hash(source.desc),'7b090ca7808946fc1fa8991c581d0545e18edcd35c7fa697d9eb2f900c95e34c');assert.ok(source.desc.endsWith('as a reaction:'));assert.equal(review.rawActions.length,4);assert.equal(review.rawActions[3].desc.replace(/\s+/g,' ').trim(),source.desc);assert.equal(review.canonicalDataDesc,'False');
 const requirements=['traits','actions','bonus','reactions','legendary'].flatMap(section=>(review.canonicalBlock[section]??[]).flatMap((fragment,index)=>section==='actions'&&index===3?[]:[{section,fragment}]));
 assert.deepEqual(review.canonicalRequirements,requirements);assert.equal(hash(JSON.stringify(requirements)),'11139556651d5d193f1bdf4d9454d6fe7a05edeb54bf6cdd7ecec8654b868afc');
 assert.deepEqual(review.options.map(row=>[row.englishName,row.russianName,row.facts]),[
  ['Attack','Атака',{weaponAttackCount:1,advantage:true}],
  ['Defend','Защита',{armorClassBonus:2,ends:'start-of-captains-next-turn'}],
  ['Reposition','Смена позиции',{movement:'up-to-half-target-speed',opportunityAttacks:false}],
 ]);
 assert.equal(review.sourceWitness.url,'https://5esrd.old.opengamingnetwork.com/database/creature/city-watch-captain-3pp/');assert.deepEqual([review.sourceWitness.armorClass,review.sourceWitness.hitPoints,review.sourceWitness.challengeRating],[15,91,'4']);
 const parts=parseRulesBlocks(review.russian);assert.deepEqual(parts.map(row=>row.kind),['paragraph','list']);assert.equal(parts[0].text,review.russianIntroduction);assert.deepEqual(ruleQuantities(review.russianIntroduction),ruleQuantities(source.desc));assert.ok(review.russianIntroduction.includes('дружественным'));assert.ok(review.russianIntroduction.includes('которых видит'));assert.ok(review.russianIntroduction.includes('реакцией'));assert.doesNotMatch(review.russianIntroduction,/слыш|враждебным/);
 assert.equal(parts[1].items.length,3);for(const[index,option]of review.options.entries()){assert.equal(parts[1].items[index],option.russianName+'. '+option.russian);}
 assert.ok(review.options[0].russian.includes('одну атаку оружием с преимуществом'));assert.deepEqual(ruleQuantities(review.options[0].russian),[]);
 assert.ok(review.options[1].russian.includes('бонус +2 к КД до начала следующего хода капитана'));assert.deepEqual(ruleQuantities(review.options[1].russian),['2']);
 assert.ok(review.options[2].russian.includes('до половины своей скорости, не провоцируя атаки'));assert.deepEqual(ruleQuantities(review.options[2].russian),[]);
 assert.equal(hash(review.russian),review.russianSha256);assert.doesNotMatch(review.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 const expected={id:'tob-2023:citywatchcaptain-tob1-2023:missing-order-choices',sourceName:'City Watch Captain',sourceDocument:'Tome of Beasts 2023',section:'actions',mode:'replace',fragments:[source],requires:requirements,translation:{name:'Отдача приказов',desc:review.russian}};
 assert.deepEqual(review.repairs,[expected]);assert.deepEqual(repairs.filter(row=>row.id===expected.id),[expected]);
}
