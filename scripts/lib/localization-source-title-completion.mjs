import assert from'node:assert/strict';import{createHash}from'node:crypto';
const hash=text=>createHash('sha256').update(text).digest('hex');

// Only four publisher-verified Shield headings lost their suffix in this
// export. Keep the incomplete canonical name as the lookup and command ID.
export function assertPrintedTitleCompletion(entry,row,registry){
 const sources=new Map([['forest-gnome-illusionist-a5e','https://www.a5e.tools/node/1864'],['necromancer-a5e','https://www.a5e.tools/node/1865'],['shadow-elf-mage-a5e','https://www.a5e.tools/node/1866'],['vampire-mage-a5e','https://www.a5e.tools/node/1816']]);
 assert.ok(sources.has(row.slug));assert.equal(row.document,'menagerie');assert.equal(row.sourceTitle,'Level Up Advanced 5e Monstrous Menagerie');assert.equal(row.ability,'Shield (1st-Level; V');assert.equal(entry.definitionBinding.kind,'printed-title-completion');assert.equal(entry.definitionBinding.sourceTitle,row.ability);assert.equal(entry.definitionBinding.registryKey,row.registryKey);assert.equal(entry.definitionBinding.sourceSha256,row.sourceSha256);
 const completion=row.sourceTitleCompletion;assert.equal(completion.kind,'clipped-published-heading');assert.equal(completion.canonicalFieldName,row.ability);assert.equal(completion.publishedEnglishTitle,'Shield (1st-Level; V, S)');assert.equal(completion.russianTitle,'Щит (1-й уровень; В, С)');assert.equal(entry.english,completion.publishedEnglishTitle);assert.equal(entry.russian,completion.russianTitle);assert.equal(row.russianName,entry.russian);assert.deepEqual(entry.sourceTitleCompletion,completion);
 const vampire=row.slug==='vampire-mage-a5e';assert.equal(hash(row.english),vampire?'5b7714c180f66b34689549de443cdbbb67d47bf439e576b272542b09d8e0a191':'61219347a3bc290c8ee2f52681e12c3242287abe6f97c71425d6abab9c2f2538');assert.equal(hash(row.english),row.sourceSha256);assert.equal(completion.sourceBodySha256,row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(hash(row.russianName),row.russianNameSha256);
 assert.equal(completion.witness.url,sources.get(row.slug));assert.equal(completion.witness.role,'primary-publisher-source');assert.deepEqual(completion.witness.identity,vampire?{armor_class:16,hit_points:142,strength:20,dexterity:18,constitution:20,intelligence:16,wisdom:16,charisma:18,cr:13}:{armor_class:12,hit_points:67,strength:10,dexterity:14,constitution:16,intelligence:16,wisdom:12,charisma:10,cr:6});
 assert.ok(row.field.startsWith('printed.reactions['));
 const approvedOwner=registry['pack:menagerie:apprentice-mage-a5e'];assert.equal(approvedOwner.sourceDocument,row.sourceTitle);
 const approved=Object.entries(approvedOwner.abilities).filter(([key])=>key.startsWith('Shield (1st-Level; V\0')&&hash(key.slice(key.indexOf('\0')+1))==='61219347a3bc290c8ee2f52681e12c3242287abe6f97c71425d6abab9c2f2538');assert.equal(approved.length,1);
 assert.equal(row.russianName,approved[0][1].name);assert.equal(row.russian,vampire?approved[0][1].desc.replace('по магу','по вампиру'):approved[0][1].desc,'Reuse the complete approved same-publication definition; only the exact vampire actor differs');
 assert.ok(row.russian.includes('+5 к КД'));assert.ok(row.russian.includes('до начала его следующего хода'));assert.doesNotMatch(row.russian,/до конца|1 минуту|сопротивление|концентраци/);

 const owner=registry[row.registryKey];assert.equal(owner.sourceName,row.name);assert.equal(owner.sourceDocument,row.sourceTitle);assert.deepEqual(owner.abilities[row.ability+'\0'+row.english],{name:row.russianName,desc:row.russian});
}
