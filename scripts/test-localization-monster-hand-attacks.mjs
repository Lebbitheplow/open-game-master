import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
const directory=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-hand-attacks-"));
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
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const mechanics=card=>Object.fromEntries(Object.entries(card).filter(([key])=>!["name","rules","description","conditionLabel","resourceLabel","disabledLabel"].includes(key)));
let creatures=0,cardsChecked=0,attackCards=0,translatedAttacks=0,manualLabels=0,translatedManual=0,negativeCases=0;
const proofs=[],browserCases=[],documents=new Set();
const unknown={id:"synthetic-enemy",slug:"custom",name:"Captain_Willow · Искра Лесная",status:"alive",conditions:[],actions:{speed:"30 ft.",attacks:[],abilities:[],refusal:null,acted:false,manual:["My own trait called Magic Resistance"]}};
assert.deepEqual(monsterHandDisplay([],unknown,"ru"),{cards:[],manual:unknown.actions.manual});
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
  assert.equal(hash(JSON.stringify(actions)),baseline.projections.find(row=>row.slug===slug).sha256);
  const canonical=deriveMonsterHand(t,publicEnemy,{legendaryCards:true,enemyActions:true}),before=JSON.stringify({entry,enemy,publicEnemy,canonical});
  const displayed=monsterHandDisplay(canonical,publicEnemy,"ru");creatures++;cardsChecked+=canonical.length;
  for(const locale of ["en","fr","es","de","zh"]){const other=monsterHandDisplay(canonical,publicEnemy,locale);assert.strictEqual(other.cards,canonical);assert.strictEqual(other.manual,actions.manual);}
  assert.equal(displayed.cards.length,canonical.length);assert.equal(displayed.manual.length,actions.manual.length);
  assert.equal(JSON.stringify({entry,enemy,publicEnemy,canonical}),before);
  for(const[index,card]of canonical.entries()){
   const result=displayed.cards[index];assert.deepEqual(mechanics(result),mechanics(card));assert.strictEqual(result.intent,card.intent);
   assert.deepEqual(monsterCalls(result,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}),monsterCalls(card,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}));
   if(card.intent.card!=="monster"||card.intent.action!=="attack")continue;
   attackCards++;if(result.name===card.name)continue;
   translatedAttacks++;documents.add(entry.documentSlug);proofs.push({slug,document:entry.documentSlug,attack:card.intent.attackName,russian:result.name});
   assert.equal(result.description,card.description,"No published prose replaces an author field");
   const category=card.damageType==="untyped"?"effect":actions.attacks.find(row=>row.name===card.intent.attackName).spellAttack?"spell":card.condition?"rider":card.rules?"routine":"single";
   if(!/[A-Za-z]{3,}/.test(result.rules)&&!browserCases.some(row=>row.document===entry.documentSlug&&row.category===category))browserCases.push({slug,document:entry.documentSlug,category,enemy:publicEnemy,canonical:card,expected:result,expectedManual:displayed.manual});
   // Each mechanical mismatch is tested once per publication/category; the
   // all-source loop above still checks every actual card and command.
   const marker=`${entry.documentSlug}:${category}`;
   if(proofs.slice(0,-1).some(row=>row.negativeMarker===marker))continue;
   proofs.at(-1).negativeMarker=marker;
   for(const[field,value]of[["toHit",card.toHit+1],["damage",`${card.damage}+1`],["type","author-type"],["range","12345 ft"],["melee",!card.melee],["spellAttack",!actions.attacks.find(row=>row.name===card.intent.attackName).spellAttack],["onHit","My own condition"]]){
    const changed=structuredClone(publicEnemy),attack=changed.actions.attacks.find(row=>row.name===card.intent.attackName);attack[field]=value;
    const originals=deriveMonsterHand(t,changed,{legendaryCards:true}),shown=monsterHandDisplay(originals,changed,"ru");const at=originals.findIndex(row=>row.id===card.id);
    assert.equal(shown.cards[at].name,originals[at].name,`${slug}: changed ${field} cannot use a published title`);negativeCases++;
   }
   const renamed={...card,name:"My authored attack"},customRules={...card,rules:"I wrote my own fire and shield story."};
   assert.equal(monsterHandDisplay([renamed],publicEnemy,"ru").cards[0].name,renamed.name);
   assert.equal(monsterHandDisplay([customRules],publicEnemy,"ru").cards[0].rules,customRules.rules);
   for(const missing of ["custom",`homebrew:${slug}`,undefined])assert.strictEqual(monsterHandDisplay(canonical,{...publicEnemy,slug:missing},"ru").cards,canonical);
  }
  for(const[index,name]of actions.manual.entries()){manualLabels++;if(displayed.manual[index]!==name)translatedManual++;}
  const authored={...publicEnemy,actions:{...actions,manual:["My own trait called Magic Resistance"]}};
  assert.deepEqual(monsterHandDisplay([],authored,"ru").manual,authored.actions.manual);
 }
 assert.equal(creatures,3207);assert.equal(attackCards,5566);assert.ok(translatedAttacks>1000);assert.ok(translatedManual>100);
 assert.equal(hash(fs.readFileSync(fixture)),initialHash);
 if(process.env.OGM_ATTACK_HAND_PROOF)fs.writeFileSync(process.env.OGM_ATTACK_HAND_PROOF,JSON.stringify({publicPackSha256:initialHash,creatures,cardsChecked,attackCards,translatedAttacks,manualLabels,translatedManual,negativeCases,publications:[...documents],proofs,browserCases},null,2)+"\n");
}
console.log(JSON.stringify({creatures,cardsChecked,attackCards,translatedAttacks,manualLabels,translatedManual,negativeCases,publications:documents.size,sourceProseOverwritten:false,canonicalCallsUnchanged:true,fiveForeignLocalesUnchanged:true,networkServicesUsed:false}));
