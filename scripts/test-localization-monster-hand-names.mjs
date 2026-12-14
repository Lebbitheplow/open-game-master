import assert from 'node:assert/strict';
import {register} from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const {monsterNameDisplay}=await import('../src/lib/i18n/monster-hand-display-logic.ts');
const {contentName}=await import('../src/lib/content/names.ts');
let checks=0;
for(const [slug,name,russian]of [['wolf','Wolf','Волк'],['harpy','Harpy','Гарпия']]){
 const canonical={slug,name};const before=JSON.stringify(canonical);
 assert.equal(monsterNameDisplay(canonical,'ru'),russian);checks++;
 for(const authored of [{name},{name,slug:'custom'},{name,slug:'homebrew:'+slug},{name,slug:'missing-id'}, {...canonical,name:'Captain_Willow · Искра Лесная'}, {...canonical,name:name+' 1'}, {...canonical,name:'My '+name}, {...canonical,name:name+' — моё имя'}, {...canonical,name:name.toUpperCase()}, {...canonical,name:' '+name}]){
  assert.equal(monsterNameDisplay(authored,'ru'),authored.name,'An unproven/edited book identity stays exactly authored');checks++;
 }
 const other={slug:slug==='wolf'?'harpy':'wolf',name};assert.equal(monsterNameDisplay(other,'ru'),name);checks++;
 for(const locale of ['en','fr','es','de','zh']){
  assert.equal(monsterNameDisplay(canonical,locale),contentName('monsters',name,locale));
  assert.equal(monsterNameDisplay(other,locale),contentName('monsters',name,locale));checks+=2;
 }
 assert.equal(JSON.stringify(canonical),before);
}
console.log(JSON.stringify({checks,canonicalNames:2,sourceIdRequired:true,renamedReskinsUntouched:true,fiveForeignLocalesKeepTheirExistingBehavior:true,canonicalDataUnchanged:true}));
