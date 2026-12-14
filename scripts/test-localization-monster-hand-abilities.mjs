import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
const directory=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-hand-abilities-"));
process.env.ODM_ENV_FILE=path.join(directory,"absent.env");process.env.SQLITE_DB_PATH=path.join(directory,"test.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("This display profile must not call network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(directory,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {monsterHandDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts");
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {parseMonster}=await import("../src/lib/bestiary/statblock.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash=value=>createHash("sha256").update(value).digest("hex"),t=(key,vars)=>translate("ru",key,vars);
t.locale="ru";
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const mechanics=card=>Object.fromEntries(Object.entries(card).filter(([key])=>!["name","rules","description","conditionLabel","resourceLabel","disabledLabel"].includes(key)));
let creatures=0,cardsChecked=0,abilityCards=0,translatedAbilities=0,translatedResources=0,negativeCases=0;
const proofs=[],browserCases=[],documents=new Set();
const repairedOptions=new Map([
 ['archfey-a5e',{ability:'Evil Eye (Gaze)',name:'Дурной глаз (взгляд)',manual:[['The target falls asleep','Цель засыпает'],['The target is frightened','Цель испугана'],['The target is poisoned','Цель отравлена']]}],
 ['aridni-tob1-2023',{ability:'Enchanted Arrows',name:'Зачарованные стрелы',manual:[['Enchanted Arrows','Зачарованные стрелы'],['Confusion','Смятение'],['Fear','Страх'],['Sleep','Сон']]}],
]);
let repairedOptionCases=0;
const unknown={id:"synthetic-enemy",slug:"custom",name:"Test_Hero · Тестовый герой",status:"alive",conditions:[],actions:{speed:"30 ft.",attacks:[],abilities:[],refusal:null,acted:false,manual:[]}};
assert.strictEqual(monsterHandDisplay([],unknown,"ru").manual,unknown.actions.manual);
const {parseAbilityText}=await import("../src/lib/dm/monster-abilities.ts");
const {enemyAbilityFacts,enemyAbilityResource}=await import("../src/lib/dm/enemy-ability-facts.ts");
const registry=JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/printed-abilities-ru.json",import.meta.url)));
const [sourceKey,sourceOwner]=Object.entries(registry).find(([,owner])=>owner.sourceName==="Adult Red Dragon"&&owner.sourceDocument==="5e Core Rules");
const [sourceDefinition,words]=Object.entries(sourceOwner.abilities).find(([key])=>key.startsWith("Fire Breath (Recharge 5-6)\0"));
const [rawName,desc]=sourceDefinition.split("\0"),parsed=parseAbilityText(rawName,desc);
const slug=sourceOwner.sourceSlug??sourceKey.slice(sourceKey.indexOf(":",5)+1);
const option={...enemyAbilityFacts(parsed),resource:enemyAbilityResource(parsed),refusal:null};
const synthetic={...unknown,slug,actions:{...unknown.actions,abilities:[option]}};
const canonical=deriveMonsterHand(t,synthetic,{enemyActions:true});const card=canonical.find(row=>row.intent.action==="ability");assert.ok(card);
const shown=monsterHandDisplay([card],synthetic,"ru").cards[0];assert.equal(shown.name,words.name);assert.equal(shown.resourceLabel,"Перезарядка 5-6");assert.equal(shown.resource,"Recharge 5-6");assert.strictEqual(shown.intent,card.intent);
for(const locale of ["en","fr","es","de","zh"])assert.strictEqual(monsterHandDisplay([card],synthetic,locale).cards[0],card);
for(const field of ["name","resource","dice","condition"]){const edited={...card,[field]:"My own text"};assert.strictEqual(monsterHandDisplay([edited],synthetic,"ru").cards[0],edited);}
const changed=structuredClone(synthetic);changed.actions.abilities[0].dc++;const editedCard=deriveMonsterHand(t,changed,{enemyActions:true}).find(row=>row.intent.action==="ability");assert.strictEqual(monsterHandDisplay([editedCard],changed,"ru").cards[0],editedCard);
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initialHash=hash(fs.readFileSync(fixture));
 const baseline=JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.45.0/monster-attack-projection-baseline.json",import.meta.url)));
 assert.equal(initialHash,baseline.publicPackSha256);
 const require=createRequire(import.meta.url),Database=require("better-sqlite3-multiple-ciphers"),db=new Database(fixture,{readonly:true,fileMustExist:true});
 const slugs=db.prepare("select slug from monsters order by slug").all().map(row=>row.slug);db.close();
 const encounter={orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"My own NPC",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",legendary:{pools:{},lair:false,lairUsedRound:0}};
 for(const slug of slugs){
  const entry=getEntryDetail("monsters",slug),cr=typeof entry.data.cr==="number"?entry.data.cr:1,stats=parseMonster(entry.data,cr);
  const enemy={id:"synthetic-enemy",encounterId:"synthetic-encounter",campaignId:"synthetic-campaign",slug,displayName:"Captain_Willow · Искра Лесная",maxHp:200,currentHp:200,ac:20,initiative:12,status:"alive",cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:"",updatedAt:""};
  const actions=enemyActionsView(encounter,enemy),publicEnemy={id:enemy.id,name:enemy.displayName,slug,status:enemy.status,conditions:[],actions};
  assert.equal(hash(JSON.stringify(actions)),baseline.projections.find(row=>row.slug===slug).sha256,`${slug}: canonical public API remains byte-identical`);
  const canonical=deriveMonsterHand(t,publicEnemy,{legendaryCards:true,enemyActions:true}),before=JSON.stringify({entry,enemy,publicEnemy,canonical});
  const displayed=monsterHandDisplay(canonical,publicEnemy,"ru");creatures++;cardsChecked+=canonical.length;
  const repaired=repairedOptions.get(slug);
  if(repaired){
   const index=canonical.findIndex(card=>card.intent.action==='ability'&&card.name===repaired.ability);assert.ok(index>=0);
   assert.equal(displayed.cards[index].name,repaired.name,'A restored published option uses the same localized title in the real ability card');
   for(const[english,russian]of repaired.manual){const at=actions.manual.indexOf(english);assert.ok(at>=0);assert.equal(displayed.manual[at],russian,'Legacy exported effect labels share the source-bound translation');}
   repairedOptionCases++;
  }
  for(const locale of ["en","fr","es","de","zh"]){const other=monsterHandDisplay(canonical,publicEnemy,locale);assert.strictEqual(other.cards,canonical);assert.strictEqual(other.manual,actions.manual);}
  assert.equal(displayed.cards.length,canonical.length);assert.equal(JSON.stringify({entry,enemy,publicEnemy,canonical}),before);
  for(const[index,card]of canonical.entries()){
   const result=displayed.cards[index];assert.deepEqual(mechanics(result),mechanics(card));assert.strictEqual(result.intent,card.intent);
   assert.deepEqual(monsterCalls(result,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}),monsterCalls(card,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}));
   if(card.intent.card!=="monster"||card.intent.action!=="ability")continue;
   abilityCards++;if(result.name===card.name)continue;
   translatedAbilities++;if(result.resourceLabel)translatedResources++;documents.add(entry.documentSlug);
   assert.equal(result.description,card.description);assert.equal(result.rules,card.rules,"Source prose never overwrites an author field");
   assert.equal(result.resource,card.resource,"Canonical resource stays unchanged");assert.doesNotMatch(result.name,/[A-Za-z]{3,}/);
   if(result.resourceLabel)assert.doesNotMatch(result.resourceLabel,/[A-Za-z]{3,}/);
   proofs.push({slug,document:entry.documentSlug,ability:card.intent.ability.name,russian:result.name,resource:card.resource,resourceLabel:result.resourceLabel});
   const category=card.resource.startsWith("Recharge")?"recharge":card.resource.includes("/day")?"daily":card.resource.includes("/rest")?"rest":card.resource?"limited":"unlimited";
   if(!repairedOptions.get(slug)?.ability || repairedOptions.get(slug).ability!==card.name){if(browserCases.some(row=>row.document===entry.documentSlug&&row.category===category))continue;}
   browserCases.push({slug,document:entry.documentSlug,category,enemy:publicEnemy,canonical:card,expected:result,expectedManual:displayed.manual});
   for(const[field,value]of[["save","author-save"],["dc",card.intent.ability.dc+1],["damage","999d99"],["damageType","author-type"],["halfOnSave",!card.intent.ability.halfOnSave],["condition","author-condition"],["rounds",1234],["resource","My own resource"]]){
    const changed=structuredClone(publicEnemy),option=changed.actions.abilities.find(row=>row.name===card.intent.ability.name);option[field]=value;
    const originals=deriveMonsterHand(t,changed,{legendaryCards:true}),shown=monsterHandDisplay(originals,changed,"ru");const at=originals.findIndex(row=>row.id===card.id);
    assert.equal(shown.cards[at].name,originals[at].name,`${slug}: changed ${field} cannot use published title`);assert.equal(shown.cards[at].resourceLabel,undefined);negativeCases++;
   }
   for(const field of ["name","resource","dice","condition"]){const changed={...card,[field]:"My own text"};assert.strictEqual(monsterHandDisplay([changed],publicEnemy,"ru").cards[0],changed);negativeCases++;}
   for(const save of [null,{...card.save,dc:card.save.dc+1},{...card.save,ability:"author-save"}]){const changed={...card,save};assert.strictEqual(monsterHandDisplay([changed],publicEnemy,"ru").cards[0],changed);negativeCases++;}
   const authored={...card,rules:"My custom story",description:"My complete text"},shown=monsterHandDisplay([authored],publicEnemy,"ru").cards[0];assert.equal(shown.rules,authored.rules);assert.equal(shown.description,authored.description);negativeCases++;
   for(const slug of ["custom",`homebrew:${publicEnemy.slug}`,undefined]){const changed={...publicEnemy,slug};assert.strictEqual(monsterHandDisplay([card],changed,"ru").cards[0],card);negativeCases++;}
   const duplicate=structuredClone(publicEnemy);duplicate.actions.abilities.push({...duplicate.actions.abilities.find(row=>row.name===card.intent.ability.name)});assert.strictEqual(monsterHandDisplay([card],duplicate,"ru").cards[0],card);negativeCases++;
  }
 }
 assert.equal(repairedOptionCases,2);assert.equal(creatures,3207);assert.ok(abilityCards>1000);assert.ok(translatedAbilities>100);assert.ok(translatedResources>50);assert.equal(hash(fs.readFileSync(fixture)),initialHash);
 if(process.env.OGM_ABILITY_HAND_PROOF)fs.writeFileSync(process.env.OGM_ABILITY_HAND_PROOF,JSON.stringify({publicPackSha256:initialHash,creatures,cardsChecked,abilityCards,translatedAbilities,translatedResources,negativeCases,publications:[...documents],proofs,browserCases},null,2)+"\n");
}
console.log(JSON.stringify({creatures,cardsChecked,abilityCards,translatedAbilities,translatedResources,negativeCases,publications:documents.size,repairedOptionCases,sourceProseOverwritten:false,canonicalCallsUnchanged:true,fiveForeignLocalesUnchanged:true,networkServicesUsed:false}));
