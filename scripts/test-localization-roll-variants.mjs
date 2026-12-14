import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const {translate}=await import('../src/lib/i18n/translate.ts');
const {rollKindLabel,rollOutcomeLabel,rollDetailLabel,rollCardLabel,rollToastLead,rollChronicleLead}=await import('../src/lib/roll-labels.ts');
const {skillLabel}=await import('../src/lib/srd/index.ts');
const {HERO_NAME,TARGET_NAME,ROLL_CASES}=await import('./fixtures/roll-localization-cases.ts');
const skills=JSON.parse(fs.readFileSync(new URL('../src/lib/srd/skills.json',import.meta.url))).skills;
let labels=0;
for(const locale of ['ru','en','fr']){
 const t=Object.assign((key,vars)=>translate(locale,key,vars),{locale});
 for(const row of ROLL_CASES){
  const before=JSON.stringify(row.roll);
  for(const build of [rollCardLabel,rollToastLead,rollChronicleLead]){
   const line=build(t,row.roll,HERO_NAME);assert.ok(line);
   if(locale==='ru'){
    if(!row.authored)assert.doesNotMatch(line,/[A-Za-z]{3,}/,`${row.id}: ${line}`);
    if(row.skill){assert.ok(line.includes(skillLabel(row.skill,locale)));assert.ok(line.includes(TARGET_NAME));}
   }
   if(row.authored)assert.ok(line.includes(row.roll.detail),'Custom text is verbatim in every locale/surface');
   labels++;
  }
  const verdict=rollOutcomeLabel(t,row.roll);
  if(row.roll.success===null)assert.equal(verdict,rollKindLabel(t,row.roll.kind));
  else if(row.roll.kind==='attack')assert.equal(verdict,row.roll.success?t('Hit',{context:'cine.verdict.hit'}):t('Miss'));
  else assert.equal(verdict,row.roll.success?t('Success'):t('Failed',{context:'cine.verdict.failed'}));
  if(!row.roll.success&&row.roll.success!==null&&row.roll.kind!=='attack')assert.notEqual(verdict,t('Miss'),'A failed check/save is not a missed attack');
  assert.equal(JSON.stringify(row.roll),before,'Display never changes face, total, DC, success or canonical detail');
  assert.equal(rollCardLabel(t,{...row.roll,createdAt:'2099-12-01T00:00:00Z'},HERO_NAME),rollCardLabel(t,row.roll,HERO_NAME),'Historical and new records use the same labels');
 }
 if(locale==='ru'){
  assert.equal(rollKindLabel(t,'custom'),'Бросок');assert.equal(rollKindLabel(t,'unknown-kind'),'Бросок');
  for(const [id,russian]of [['persuasion','Убеждение'],['intimidation','Запугивание'],['deception','Обман']])assert.ok(rollCardLabel(t,ROLL_CASES.find(r=>r.id===`${id}-failure`).roll,HERO_NAME).includes(russian));
  for(const key of ['Success!','Failure!','Natural 20','Natural 20!','Natural 1','rolled behind the screen'])assert.match(t(key),/[А-Яа-яЁё]/);
  for(const hero of ['Hero_Name: scout','Hero: deception toward Old_name'])for(const target of ['Captain_Name: on vs STR','Captain: deception toward Old_name'])for(const skill of skills){
   const roll={kind:'skill_check',detail:`${hero}: ${skill.id} toward ${target}`,attacker:null,requestedBy:'dm'};
   const expected=`${hero}: ${skillLabel(skill.id,locale)} · цель: ${target}`;
   assert.equal(rollDetailLabel(t,roll.kind,roll.detail,hero),expected);
   for(const build of [rollCardLabel,rollToastLead,rollChronicleLead])assert.ok(build(t,roll,hero).includes(expected));
  }
  assert.equal(rollDetailLabel(t,'skill_check',`${HERO_NAME}: unknown_skill toward ${TARGET_NAME}`,HERO_NAME),`${HERO_NAME}: unknown_skill toward ${TARGET_NAME}`);
  assert.equal(rollDetailLabel(t,'custom','My intimidation toward Captain_Name'),'My intimidation toward Captain_Name');
 }
}
assert.equal(skills.length,18);
assert.equal(new Set(ROLL_CASES.map(r=>r.roll.kind)).size,7);
console.log(`Roll localization: ${skills.length} skills, 6 abilities, 7 roll kinds, ${ROLL_CASES.length} stored-result cases, ${labels} labels; success/failure/natural 20/natural 1/unjudged/hidden, ru/en/fr and names preserved.`);
