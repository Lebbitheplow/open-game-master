import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseRulesBlocks} from '../../src/lib/help/rules-text.ts';
import {ruleQuantities} from './localization-rule-quantities.mjs';

const hash = text=>createHash('sha256').update(text).digest('hex');

export function assertClassSourceRepairs(review, registry, originalReview) {
  assert.deepEqual(review.counts,{classes:2,repairs:2,restoredParagraphs:2,tableRows:20,tableColumns:4});
  assert.deepEqual(registry,review.entries);
  assert.equal(registry.length,2);
  const [marshal,mechanist]=registry;
  assert.deepEqual([marshal.sourceName,marshal.sourceSlug,marshal.documentSlug],['Marshal','marshal','a5e-ag']);
  assert.deepEqual([mechanist.sourceName,mechanist.sourceSlug,mechanist.documentSlug],['Mechanist','mechanist','bfrd']);
  const original=originalReview.entries.find(row=>row.id==='C013');
  assert.equal(marshal.features.length,1);
  assert.deepEqual(marshal.features[0],{name:'Marshal Renown',desc:original.english,levels:[6]});
  assert.equal(hash(original.russian),review.witnesses.marshal.previousC013RussianSha256);
  assert.equal(hash(marshal.replacement.desc),review.witnesses.marshal.russianSha256);
  assert.deepEqual(ruleQuantities(marshal.replacement.desc),ruleQuantities(original.english));
  const fragment='Когда вы прибываете в поселение и раскрываете, кто вы, местные представители власти разыскивают вас, чтобы…';
  assert.ok(original.russian.includes(fragment));
  const replacement=marshal.replacement.desc.slice(marshal.replacement.desc.indexOf('## Знаменитость\n')+'## Знаменитость\n'.length,marshal.replacement.desc.indexOf('\n\n## Дурная слава'));
  assert.equal(original.russian.replace(fragment,replacement),marshal.replacement.desc,'Every other approved paragraph remains byte-exact');
  assert.match(replacement,/познакомиться.*трапезу.*выпить/);
  assert.match(replacement,/кость экспертности к проверкам Убеждения/);
  assert.match(review.witnesses.marshal.englishFamous,/introductions and invite you to share a meal or drink/);
  assert.match(review.witnesses.marshal.englishFamous,/expertise die on Persuasion checks/);
  assert.equal(review.witnesses.marshal.pdfPage,72);
  assert.deepEqual(mechanist.features,[{name:'Proficiency Bonus',desc:'[Column data]',levels:[]},{name:'Augment Effects Known',desc:'[Column data]',levels:[]},{name:'Augment Effects Known',desc:'[Column data]',levels:[]}]);
  assert.equal(mechanist.replacement.name,'Развитие механиста');
  assert.equal(hash(mechanist.replacement.desc),review.witnesses.mechanist.russianSha256);
  const tables=parseRulesBlocks(mechanist.replacement.desc).filter(block=>block.kind==='table');assert.equal(tables.length,1);
  const lines=mechanist.replacement.desc.split('\n');assert.equal(lines.length,22);
  assert.deepEqual(review.witnesses.mechanist.headers,['Level','PB','Augment Effects Known','Augmented Items','Features']);
  assert.equal(review.witnesses.mechanist.rows.length,20);
  for(const [index,row]of review.witnesses.mechanist.rows.entries()){
    assert.equal(row.length,5);
    assert.equal(parseInt(row[0]),index+1);
    const cells=lines[index+2].split('|').slice(1,-1).map(text=>text.trim());
    assert.deepEqual(cells,[String(index+1),...row.slice(1,4)],'Every original progression cell is preserved');
  }
  for(const repair of registry)assert.doesNotMatch(repair.replacement.desc,/[A-Za-z]{2,}|…/);
  return review.counts;
}
