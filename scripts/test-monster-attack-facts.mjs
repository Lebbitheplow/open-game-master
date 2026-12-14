import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
const directory=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-attack-facts-"));
process.env.ODM_ENV_FILE=path.join(directory,"absent.env");
process.env.SQLITE_DB_PATH=path.join(directory,"test.sqlite");
process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("Attack projection test must not contact network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(directory,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
const recording=process.argv.includes("--record-baseline");
const baselinePath=new URL("../docs/localization/upgrades/v0.45.0/monster-attack-projection-baseline.json",import.meta.url);
if(recording)assert.ok(!fs.existsSync(baselinePath),"A verified projection baseline must never be silently overwritten");
const hash=value=>createHash("sha256").update(value).digest("hex");
const {enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {parseMonster}=await import("../src/lib/bestiary/statblock.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const enemyAttackFacts=recording?null:(await import("../src/lib/dm/enemy-attack-facts.ts")).enemyAttackFacts;
let syntheticCases=0;
if(enemyAttackFacts){
 const cases=[
  [{name:"Captain_Willow · Искра",toHit:-1,damage:"1d4-1",type:"piercing"},{name:"Captain_Willow · Искра",toHit:-1,damage:"1d4-1",type:"piercing",range:"5 ft",melee:true}],
  [{name:"Arrow",toHit:4,damage:"1d8+2",type:"piercing",mode:"ranged",range:{normal:80,long:320}},{name:"Arrow",toHit:4,damage:"1d8+2",type:"piercing",range:"80/320 ft",melee:false}],
  [{name:"Spear",toHit:5,damage:"1d6+3",type:"piercing",mode:"both",reach:10,range:{normal:20,long:60}},{name:"Spear",toHit:5,damage:"1d6+3",type:"piercing",range:"10 ft / 20/60 ft",melee:true}],
  [{name:"Ray",toHit:7,damage:"3d6",type:"fire",spellAttack:true,mode:"ranged",range:{normal:60,long:60}},{name:"Ray",toHit:7,damage:"3d6",type:"fire",range:"60/60 ft",melee:false,spellAttack:true}],
  [{name:"Touch",toHit:0,damage:"0",type:"untyped",reach:15,onHit:{condition:"poisoned",save:"con",dc:13,alsoCondition:"blinded",unconsciousFailBy:5,unconsciousAtMost:0,damage:"2d6",damageType:"poison"}},{name:"Touch",toHit:0,damage:"0",type:"untyped",range:"15 ft",melee:true,onHit:"poisoned on a failed CON 13, blinded, unconscious too on a fail by 5, 2d6 poison"}],
  [{name:"Touch",toHit:2,damage:"0",type:"untyped",onHit:{condition:"grappled",unconsciousAtMost:5}},{name:"Touch",toHit:2,damage:"0",type:"untyped",range:"5 ft",melee:true,onHit:"grappled, unconscious too on 5 or lower"}],
  [{name:"Custom",toHit:3,damage:"1d6",type:"Captain_Willow's type",mode:"ranged",reach:30},{name:"Custom",toHit:3,damage:"1d6",type:"Captain_Willow's type",range:"30 ft",melee:false}],
 ];
 for(const[attack,expected]of cases){const before=JSON.stringify(attack);assert.deepEqual(enemyAttackFacts(attack),expected);assert.equal(JSON.stringify(attack),before);syntheticCases++;}
}
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let attacks=0;
const projections=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));
 const require=createRequire(import.meta.url),Database=require("better-sqlite3-multiple-ciphers"),db=new Database(fixture,{readonly:true,fileMustExist:true});
 const slugs=db.prepare("select slug from monsters order by slug").all().map(row=>row.slug);db.close();
 const {getEntryDetail}=await import("../src/lib/content/index.ts");
 const encounter={orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"My own NPC",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",legendary:{pools:{},lair:false,lairUsedRound:0}};
 for(const slug of slugs){
  const entry=getEntryDetail("monsters",slug),cr=typeof entry.data.cr==="number"?entry.data.cr:1;
  const stats=parseMonster(entry.data,cr);
  const enemy={id:"synthetic-enemy",encounterId:"synthetic-encounter",campaignId:"synthetic-campaign",slug,displayName:"Captain_Willow · Искра Лесная",maxHp:200,currentHp:200,ac:20,initiative:12,status:"alive",cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:"",updatedAt:""};
  const before=JSON.stringify({entry,enemy});
  const view=enemyActionsView(encounter,enemy);
  projections.push({slug,sha256:hash(JSON.stringify(view))});attacks+=view.attacks.length;
  assert.equal(JSON.stringify({entry,enemy}),before);
 }
 const current={publicPackSha256:hash(fs.readFileSync(fixture)),creatures:projections.length,attacks,projectionSha256:hash(JSON.stringify(projections)),projections};
 if(recording){
  const source=fs.readFileSync(new URL("../src/lib/dm/enemy-actions-view.ts",import.meta.url));
  fs.writeFileSync(baselinePath,JSON.stringify({upstreamTag:"v0.45.0",scope:"Complete canonical public enemy action views captured BEFORE extracting the shared attack fact formatter. Public fixture and an empty disposable encrypted database only. No campaign,provider,credential or user data. Translation additions must not change this baseline.",sourceFileBeforeExtractionSha256:hash(source),...current},null,2)+"\n");
 }else{
  const baseline=JSON.parse(fs.readFileSync(baselinePath));
  assert.equal(current.publicPackSha256,baseline.publicPackSha256);assert.equal(current.creatures,baseline.creatures);assert.equal(current.attacks,baseline.attacks);
  assert.deepEqual(current.projections,baseline.projections,"Every complete canonical public action view is byte-identical to the independently captured pre-extraction baseline");
  assert.equal(current.projectionSha256,baseline.projectionSha256);
 }
}
assert.ok(!recording||fixture,"Recording requires the explicitly isolated public fixture");
console.log(JSON.stringify({recording,syntheticCases,creatures:projections.length,attacks,canonicalViewsUnchanged:!recording,authoredNamesUnchanged:true,networkServicesUsed:false}));
