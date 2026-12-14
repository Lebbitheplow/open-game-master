import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './localization-rule-quantities.mjs';
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');

// Prove the same-owner definitions now available for old short references.
// Restoring the five old bodies must reproduce the entire prior registry.
export function assertOwnAttackReferences(proof,registry,reviews){
 assert.deepEqual(proof.counts,{parentDefinitions:5,sameOwnerReferences:13,retainedHistoricalTitleWitnesses:210,previousBindings:19030});
 assert.equal(proof.entries.length,5);assert.equal(proof.promoted.length,13);assert.equal(proof.reviews.length,2);
 assert.equal(Object.values(registry).reduce((sum,owner)=>sum+Object.keys(owner.abilities).length,0),19030);
 const restored=structuredClone(registry),restoredReviews=new Map([...reviews].map(([key,value])=>[key,structuredClone(value)]));
 for(const row of proof.entries){
  const owner=registry[row.registryKey];assert.equal(owner.sourceName,row.sourceName);assert.equal(owner.sourceDocument,row.sourceDocument);assert.equal(row.ability,'Multiattack');
  assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.previousRussian),row.previousRussianSha256);assert.equal(hash(row.russian),row.russianSha256);
  let expected=row.previousRussian;
  for(const reference of row.references){const words=owner.abilities[reference.ability+'\0'+reference.english];assert.ok(words);assert.equal(words.name,reference.russianTitle);const before='«'+reference.previousTitle+'»';assert.equal(expected.split(before).length,2);expected=expected.replace(before,'«'+words.name+'»');}
  assert.equal(row.russian,expected,'Only quoted same-owner attack titles change');assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.previousRussian));assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
  assert.deepEqual(owner.abilities['Multiattack\0'+row.english],{name:'Мультиатака',desc:row.russian});restored[row.registryKey].abilities['Multiattack\0'+row.english].desc=row.previousRussian;
  const current=reviews.get(row.reviewFile).entries.filter(value=>value.registryKey===row.registryKey&&value.english===row.english);assert.equal(current.length,1);assert.equal(current[0].russian,row.russian);assert.equal(current[0].russianSha256,row.russianSha256);
  const old=restoredReviews.get(row.reviewFile).entries.find(value=>value.registryKey===row.registryKey&&value.english===row.english);old.russian=row.previousRussian;old.russianSha256=row.previousRussianSha256;
 }
 assert.equal(hash(restored),proof.previousRegistrySha256,'All other19025definitions and every owner field remain byte-exact in canonical JSON');
 for(const row of proof.promoted){
  const owner=registry[row.registryKey],words=owner.abilities[row.ability+'\0'+row.english];assert.ok(words);assert.equal(words.name,row.russianName);assert.equal(hash(words.desc),row.russianFullDefinitionSha256);assert.equal(hash(row.english),row.sourceSha256);
  const current=reviews.get(row.reviewFile).entries.find(value=>value.registryKey===row.registryKey&&value.slug===row.slug);assert.ok(current);const ref=current.parts[row.partIndex].reference;assert.equal(ref.ability,row.ability);assert.equal(ref.english,row.english);assert.equal(ref.russianName,row.russianName);assert.equal(ref.priorInferredRussianName,row.previousRussianName);assert.equal(ref.approval,'same-owner-full-definition');assert.ok(ref.titleWitness,'Keep the original witness as historical provenance');
  const old=restoredReviews.get(row.reviewFile).entries.find(value=>value.registryKey===row.registryKey&&value.slug===row.slug).parts[row.partIndex].reference;old.russianName=row.previousRussianName;old.approval='same-owner-exact-action-with-approved-title';delete old.priorInferredRussianName;
 }
 let historical=0;
 for(const original of proof.reviews){
  const actual=reviews.get(original.file),copy=restoredReviews.get(original.file);assert.ok(actual&&copy);
  for(const row of actual.entries){assert.deepEqual(row.choices.flat(),row.parts);historical+=row.parts.filter(part=>part.reference?.titleWitness).length;}
  for(const row of copy.entries){const lengths=row.choices.map(choice=>choice.length);let offset=0;row.choices=lengths.map(length=>{const parts=row.parts.slice(offset,offset+length);offset+=length;return parts});assert.equal(offset,row.parts.length);}
  assert.equal(hash(copy),original.previousReviewSha256,'All prior source, quantities, choices and witnesses are preserved');
 }
 assert.equal(historical,210);return proof.counts;
}
