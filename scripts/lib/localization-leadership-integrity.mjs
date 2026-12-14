import assert from'node:assert/strict';
import{createHash}from'node:crypto';
import{ruleQuantities}from'./localization-rule-quantities.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
// Closed proof for a source sentence exported as a second ability heading.
// A different, edited or incomplete publication never receives this ending.
export function assertLeadershipIntegrity(review,repairs){
 assert.deepEqual(review.counts,{fields:2,canonicalFields:3,creatures:2,publications:2,titles:2,sourceRepairs:1,correctedExistingProjections:3});
 const family=review.sourceFamily,rows=family.canonicalBlock.actions.slice(4,6);
 assert.equal(family.slug,'centaur-chieftain');
 assert.equal(hash(JSON.stringify(family.canonicalBlock)),'00126b4fcae87325886270b135ceffae308a8a73564665cb6f82945e7b1d82fe');
 assert.equal(hash(JSON.stringify(rows)),'834db51251e8f4a83009ef200d32c8ea485a62fa3a195c1b1eb822837c294c9d');
 assert.deepEqual(rows,family.canonicalFragments);
 assert.equal(family.english,rows[0].desc+' '+rows[1].name+'. '+rows[1].desc);
 assert.equal(hash(family.english),'19da77739fda4c8bb716cf119ba05e55f6e722b9bb827c22308bfc0894c0e419');
 assert.equal(hash(JSON.stringify(family.canonicalRequirements)),'f94f06fb7010060d789e7737a9d22f4bca58b4fff9d331d26cd801b8e58c4807');
 const requirements=['traits','actions','bonus','reactions','legendary'].flatMap(section=>(family.canonicalBlock[section]??[]).flatMap((fragment,index)=>section==='actions'&&[4,5].includes(index)?[]:[{section,fragment}]));
 assert.deepEqual(family.canonicalRequirements,requirements);
 const rule=review.entries[0];assert.equal(rule.registryKey,'pack:cc:centaur-chieftain');assert.equal(rule.sourceTitle,'Creature Codex');assert.equal(rule.sourceIndex,902);assert.equal(rule.english,family.english);assert.equal(rule.russian,family.russian);
 assert.deepEqual(review.repairs,[{id:'cc:centaur-chieftain:leadership-split-heading',sourceName:'Centaur Chieftain',sourceDocument:'Creature Codex',section:'actions',mode:'replace',fragments:rows,requires:requirements,translation:{name:rule.russianName,desc:rule.russian}}]);
 assert.deepEqual(repairs.filter(row=>row.id==='cc:centaur-chieftain:leadership-split-heading'),review.repairs);
 const spells=review.entries[1];assert.equal(spells.sourceIndex,893);assert.equal(spells.sourceEngine,'text');assert.equal(rule.sourceEngine,rows[0].engine);assert.equal(spells.registryKey,'pack:tob3:cave-sovereign');assert.equal(spells.ability,'Spellcasting (Psionics)');
 assert.equal(spells.english,'Cha (DC 18) no spell components: At will: detect thoughts mage hand (the hand is invisible)3/day ea: dimension door telekinesis1/day: hallucinatory terrain (as an action)');
 for(const row of review.entries){assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));assert.deepEqual(ruleQuantities(row.russianName),ruleQuantities(row.ability));assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);}
 assert.ok(rule.russian.includes('невраждебное существо'));assert.ok(rule.russian.includes('одну кость Лидерства'));assert.doesNotMatch(rule.russian,/с преимуществом|реакци[яейю]/);
 const correction=review.correction;assert.equal(correction.registryKey,'knight');assert.equal(hash(correction.russianBefore),'1cd058fdae3ba5b0bd3628ab3b37fd2d08c55621ddfaba1c872daa5416058f4d');assert.equal(hash(correction.russianAfter),'3a0a2dc080df76910f74eac6fb195e7964d4ef5ebc0172f883016d7f845a3fc7');assert.deepEqual(ruleQuantities(correction.russianAfter),ruleQuantities(correction.english));assert.ok(correction.russianAfter.includes('невраждебное существо'));assert.doesNotMatch(correction.russianAfter,/преимуществ|дружественное/);
}
