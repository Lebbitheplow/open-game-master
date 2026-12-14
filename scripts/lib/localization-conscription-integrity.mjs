import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
const hash=value=>createHash('sha256').update(value).digest('hex');
// One verified missing source ending; not a general completion of prose.
export function assertConscriptionIntegrity(row,repair){
 assert.equal(row.id,'tob2:darakhul-captain:imperial-conscription-ending-recovery');assert.equal(row.slug,'darakhul-captain');assert.equal(row.document,'tob2');assert.equal(row.name,'Darakhul Captain');assert.equal(row.sourceTitle,'Tome of Beasts 2');
 assert.equal(row.registryKey,'pack:tob2:darakhul-captain');assert.equal(row.ability,'Imperial Conscription (Recharge 6)');assert.equal(row.russianName,'Имперский призыв (перезарядка 6)');assert.equal(row.sourceEngine,'runs');
 for(const[field,expected]of[['canonicalFragment','61278f25a662469585cb34715de124d6dfa121f4175d8022f0a57fb17787d81a'],['canonicalRequirements','bef44c7481e14ca6793f3259d2745a4daec521eedad4245e05e970e710230f4f'],['canonicalBlock','eb830d3c5113d1004757570693ebaf7d46d1f5df5a2d29b9763856cc50d92757']]){assert.equal(hash(JSON.stringify(row[field])),expected);assert.equal(row[field+'Sha256'],expected);}
 const witness=row.sourceWitness;assert.equal(witness.role,'same-publication-independent-open-game-content-witness');assert.equal(witness.url,'https://5esrd.old.opengamingnetwork.com/database/creature/ghoul-darakhul-captain/');assert.equal(witness.publication,'Tome of Beasts 2');assert.equal(witness.license,'Open Game License 1.0a');
 assert.deepEqual(witness.identity,{size:'Medium',type:'Undead',armor_class:16,hit_points:165,hit_dice:'22d8+66',challenge_rating:'9',strength:18,dexterity:16,constitution:17,intelligence:14,wisdom:14,charisma:18});
 assert.equal(witness.missingEnding,' or its body is destroyed.');assert.equal(row.english,row.canonicalFragment.desc+witness.missingEnding);assert.equal(row.sourceSha256,'d8dc4fd87e6a9b929216e379307820906dae645e711a023ee30263777189a4c3');assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));assert.deepEqual(ruleQuantities(row.russianName),ruleQuantities(row.ability));assert.deepEqual(parseRulesBlocks(row.russian).map(x=>x.kind),['paragraph']);assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
 for(const clause of ['недееспособное существо','видит в пределах 30 футов','Мудрости со Сл 15','27 (5d10) некротического','Максимум хитов','нельзя устранить, пока она не исцелится от болезни','до 0','через 1d4 часа','в виде вурдалака','под контролем капитана','не вернут к жизни или его тело не будет уничтожено'])assert.ok(row.russian.includes(clause),clause);
 assert.doesNotMatch(row.russian,/1d4 дня|в виде упыря|скелета|воскрешает немедленно/);
 assert.deepEqual(repair,{id:row.id,sourceName:row.name,sourceDocument:row.sourceTitle,section:'actions',mode:'replace',fragments:[row.canonicalFragment],requires:row.canonicalRequirements,translation:{name:row.russianName,desc:row.russian}});assert.deepEqual(row.repair,repair);
}
