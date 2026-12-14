import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-full-action-rules-"));
process.env.ODM_ENV_FILE=path.join(dir,"absent.env");process.env.SQLITE_DB_PATH=path.join(dir,"test.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("This display profile must not call network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(dir,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {enemyActionRules}=await import("../src/lib/bestiary/action-rules.ts"),{monsterSectionLine}=await import("../src/lib/bestiary/section-line.ts");
const {monsterHandCardDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts"),{deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts"),{parseMonster}=await import("../src/lib/bestiary/statblock.ts"),{enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {publicEncounter}=await import("../src/lib/db/encounter-view.ts"),{translate}=await import("../src/lib/i18n/translate.ts");close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash=value=>createHash("sha256").update(value).digest("hex"),t=(key,vars)=>translate("ru",key,vars);
const mechanics=card=>Object.fromEntries(Object.entries(card).filter(([key])=>!["name","description","rules"].includes(key)));
const encounter={id:"synthetic-encounter",campaignId:"synthetic-campaign",orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"Authored vampire",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:false,lairUsedRound:0}};
assert.equal(enemyActionRules({traits:[]}),undefined);
assert.equal(monsterSectionLine("A","  a\n b  ","Legendary action"),"Legendary action: A. a b");
let creatures=0,withFullRules=0,legendaryCards=0,translated=0,newlyTranslated=0,negativeCases=0,permissionCases=0;
const browserCases=[],proofs=[],legacyOnlyLegendary=[],vampireNames=new Set(),fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const coverageDelta=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.2/source-rule-coverage-delta.json',import.meta.url)));
const correctedSourceReview=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/engine-corrected-source-actions-review.json',import.meta.url)));
const correctedLegendaryIdentities=correctedSourceReview.entries.filter(row=>row.field.startsWith('printed.legendary[')).map(row=>[row.slug,row.ability.replace(/ \(Costs? \d+ Actions?\)$/,'')]);
const source36Review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-sixth-review.json',import.meta.url)));
const source39Compact=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-ninth-review.json',import.meta.url))).entries.find(row=>row.sourceIndex===1641);
assert.ok(source39Compact);assert.equal(source39Compact.field,'printed.legendary[1]');
const source40Compact=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/extended-source-actions-fortieth-review.json',import.meta.url))).entries.find(row=>row.sourceIndex===1698);
assert.ok(source40Compact);assert.equal(source40Compact.field,'printed.legendary[2]');
const source36LegendaryIdentities=source36Review.entries.filter(row=>row.field.startsWith('printed.legendary[')).map(row=>[row.slug,row.ability.replace(/ \(\d+\)$/,'')]);
const source46Review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/extended-source-actions-forty-sixth-review.json',import.meta.url)));
const source46Legendary=source46Review.entries.filter(row=>row.field.startsWith('printed.legendary['));
assert.deepEqual(source46Legendary.map(row=>row.sourceIndex),[1876,1877,1878]);
const source46LegendaryIdentities=source46Legendary.map(row=>[row.slug,row.ability.replace(/ \(\d+\)$/,'')]);
const source46Compacts=source46Legendary.filter(row=>[1877,1878].includes(row.sourceIndex));
const remainingLegendary=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/remaining-legendary-definitions-review.json',import.meta.url))).entries;
const routeDisplayReview=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.2/legendary-route-display-review.json',import.meta.url)));
const nativeRouteReview=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/native-legendary-routes-review.json',import.meta.url)));
const remainingLegendaryKeys=remainingLegendary.flatMap(row=>[[row.slug,row.ability],[row.slug,row.ability.split(' (')[0]]]);
const preservedBrowserKeys=new Set([...coverageDelta.previousBrowserIdentities,...coverageDelta.addedCompleteRuleProofs.map(row=>[row.slug,row.option]),...correctedLegendaryIdentities,...source36LegendaryIdentities,...source46LegendaryIdentities,...remainingLegendaryKeys].map(value=>JSON.stringify(value)));
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initialHash=hash(fs.readFileSync(fixture));
 const baseline=JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.45.0/monster-attack-projection-baseline.json",import.meta.url)));assert.equal(initialHash,baseline.publicPackSha256);
 const require=createRequire(import.meta.url),Database=require("better-sqlite3-multiple-ciphers"),db=new Database(fixture,{readonly:true,fileMustExist:true});const slugs=db.prepare("select slug from monsters order by slug").all().map(row=>row.slug);const rawLegendary=new Set(db.prepare("select slug from monsters where json_array_length(json_extract(data_json,'$.legendary_actions'))>0").all().map(row=>row.slug));db.close();
 for(const slug of slugs){
  const entry=getEntryDetail("monsters",slug),cr=typeof entry.data.cr==="number"?entry.data.cr:1,stats=parseMonster(entry.data,cr);
  const enemy={id:"synthetic-enemy",encounterId:encounter.id,campaignId:encounter.campaignId,slug,displayName:"Captain_Willow · Искра Лесная",maxHp:200,currentHp:200,ac:20,initiative:12,status:"alive",cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:"",updatedAt:""};
  const actions=enemyActionsView(encounter,enemy);assert.equal(hash(JSON.stringify(actions)),baseline.projections.find(row=>row.slug===slug).sha256);
  const rules=enemyActionRules(stats),plain={id:enemy.id,name:enemy.displayName,slug,status:enemy.status,conditions:[],actions},shown={...plain,...(rules?{actionRules:rules}:{})};creatures++;if(rules?.legendary.length)withFullRules++;
  const cards=deriveMonsterHand(t,plain,{legendaryCards:true}),frozen=JSON.stringify({enemy,plain,shown,cards});
  for(const card of cards){
   if(card.intent.card!=="monster"||card.intent.action!=="legendary")continue;legendaryCards++;if(!rawLegendary.has(slug))legacyOnlyLegendary.push({slug,option:card.intent.legendary,sourceText:card.description});
   const before=monsterHandCardDisplay(card,plain,"ru"),after=monsterHandCardDisplay(card,shown,"ru");
   const nativeRoute=nativeRouteReview.entries.find(row=>row.slug===slug&&row.canonicalName===card.name);
   assert.deepEqual(mechanics(after),mechanics(card));assert.strictEqual(after.intent,card.intent);assert.deepEqual(monsterCalls(after,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}),monsterCalls(card,["synthetic-target"],"none",new Set(),{square:{x:2,y:3},spell:"Fireball"}));
   for(const locale of ["en","fr","es","de","zh"])assert.strictEqual(monsterHandCardDisplay(card,shown,locale),card);
   if(after===card)continue;translated++;
   const compact=[source39Compact,source40Compact,...source46Compacts].find(row=>slug===row.slug&&card.intent.legendary===row.ability.replace(/ \(\d+\)$/,''));
   if(compact){
    assert.equal(after.name,compact.russianName.replace(/ \(\d+\)$/, ''));assert.equal(after.description,compact.russian);assert.equal(after.rules,compact.russian);
    assert.notStrictEqual(before,card,'The exact compact rule is translated without requiring the optional full-rules projection');
    browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});
   }
   if(slug==="great-wyrm-white-dragon-a5e"&&card.intent.legendary.startsWith("Raging Storm")){
    assert.equal(after.name,"Неистовство бури");assert.match(after.rules,/1 минуты.*40 футов.*перемещается в свой ход.*Сл 18.*11 \(2d10\)/);
    browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});
   }
   const remaining=remainingLegendary.find(row=>row.slug===slug&&(row.ability===card.intent.legendary||row.ability.split(' (')[0]===card.intent.legendary));
   if(remaining&&before!==card){assert.equal(after.description,remaining.russian);browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});}
   if(before!==card&&routeDisplayReview.entries.some(row=>row.slug===slug&&row.canonicalName===card.name)&&!browserCases.some(row=>row.slug===slug&&row.canonical.id===card.id))browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});
   if(before!==card&&nativeRoute&&!browserCases.some(row=>row.slug===slug&&row.canonical.id===card.id))browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});
   if(before!==card)continue;newlyTranslated++;
   if(nativeRoute){assert.equal(after.name,nativeRoute.russianName);assert.equal(after.rules,nativeRoute.russianRules);assert.equal(hash(after.description),nativeRoute.russianFullTextSha256);}else assert.equal(after.description,after.rules);assert.ok(after.description.length>0);
   proofs.push({slug,document:entry.documentSlug,option:card.intent.legendary,canonicalText:card.description,russianName:after.name,russianFullTextSha256:hash(after.description)});
   if(slug.includes("vampire")&&entry.documentSlug==="menagerie")vampireNames.add(card.intent.legendary);
   const vampireRegression=["elder-vampire-a5e","vampire-assassin-a5e","vampire-mage-a5e","vampire-warrior-a5e"].includes(slug)&&["Mist Form","Shapechange"].includes(card.intent.legendary);
   if(nativeRoute||vampireRegression||preservedBrowserKeys.has(JSON.stringify([slug,card.intent.legendary]))||(!browserCases.some(row=>row.document===entry.documentSlug&&row.option===card.intent.legendary)&&browserCases.filter(row=>row.document===entry.documentSlug).length<4))browserCases.push({slug,document:entry.documentSlug,option:card.intent.legendary,enemy:shown,canonical:card,expected:after});
   if(browserCases.at(-1)?.slug!==slug||browserCases.at(-1)?.canonical.id!==card.id)continue;
   const noProof={...shown,actionRules:undefined};assert.strictEqual(monsterHandCardDisplay(card,noProof,"ru"),card);negativeCases++;
   const changedTail=structuredClone(shown);for(const rule of changedTail.actionRules.legendary)rule.desc+=" My authored rule.";assert.strictEqual(monsterHandCardDisplay(card,changedTail,"ru"),card);negativeCases++;
   const editedFullStats=structuredClone(stats);for(const rule of editedFullStats.printed.legendary)rule.desc+=" My authored tail.";const fromEditedSnapshot={...plain,actionRules:enemyActionRules(editedFullStats)};assert.strictEqual(monsterHandCardDisplay(card,fromEditedSnapshot,"ru"),card);negativeCases++;
   const wrongName=structuredClone(shown);wrongName.actionRules.source={name:"My own NPC",document:"Author's book"};assert.strictEqual(monsterHandCardDisplay(card,wrongName,"ru"),card);negativeCases++;
   const changedCost=structuredClone(shown);changedCost.actions.legendary.options.find(row=>row.name===card.intent.legendary).cost+=1;assert.strictEqual(monsterHandCardDisplay(card,changedCost,"ru"),card);negativeCases++;
   const editedStats=structuredClone(stats);editedStats.traits=editedStats.traits.map(line=>line+" My authored compact line.");assert.equal(enemyActionRules(editedStats)?.legendary.length??0,0);negativeCases++;
   assert.strictEqual(monsterHandCardDisplay(card,{...shown,slug:"homebrew:"+slug},"ru"),card);negativeCases++;
  }
  assert.equal(JSON.stringify({enemy,plain,shown,cards}),frozen);
  if(slug==="elder-vampire-a5e"){
   const defaults=publicEncounter(encounter,[enemy],{enemyNumbers:true}),dm=publicEncounter(encounter,[enemy],{enemyNumbers:true,actionRules:true}),player=publicEncounter(encounter,[enemy],{actionRules:true});
   assert.equal(Object.hasOwn(defaults.enemies[0],"actionRules"),false,"Default engine/model projection has no new display data");
   assert.ok(dm.enemies[0].actionRules?.legendary.length,"Only the opt-in DM browser gets complete stored rules");
   assert.equal(Object.hasOwn(player.enemies[0],"actionRules"),false,"Player projection cannot request private action rules");
   assert.deepEqual({...dm.enemies[0],actionRules:undefined},{...defaults.enemies[0],actionRules:undefined},"Every original public field is unchanged");permissionCases+=4;
  }
 }
 assert.equal(creatures,3207);assert.equal(legendaryCards,800);assert.equal(translated,800);assert.equal(newlyTranslated,339);assert.equal(browserCases.length,322);assert.equal(legacyOnlyLegendary.length,3);assert.equal(legendaryCards-legacyOnlyLegendary.length,797);console.log(JSON.stringify({additionalAssembledLegendaryPaths:legacyOnlyLegendary}));assert.ok(newlyTranslated>0);assert.ok(vampireNames.has("Mist Form"));assert.ok(vampireNames.has("Shapechange"));assert.equal(hash(fs.readFileSync(fixture)),initialHash);
 const delta=coverageDelta;
 assert.deepEqual({translated,newlyTranslated,negativeCases,permissionCases},delta.currentCounts);
 assert.equal(delta.publicPackSha256,initialHash);
 const source30=JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.44.1/extended-source-actions-thirtieth-review.json",import.meta.url)));
 const snatch=source30.entries.find(row=>row.sourceIndex===1240);
 const snatchProof=delta.addedCompleteRuleProofs.find(row=>row.slug===snatch.slug&&row.option==="Snatch and Drop");
 assert.ok(snatchProof);assert.equal(snatchProof.russianFullTextSha256,snatch.russianSha256);
 const source31=JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-first-review.json",import.meta.url)));
 for(const sourceIndex of [1298,1299,1300,1301,1303,1304,1305,1306]){const row=source31.entries.find(x=>x.sourceIndex===sourceIndex),option=row.ability.split(" (Costs ")[0];const proof=delta.addedCompleteRuleProofs.find(x=>x.slug===row.slug&&x.option===option);assert.ok(proof);assert.equal(proof.russianFullTextSha256,row.russianSha256);}

 const source32=JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-second-review.json",import.meta.url)));
 const eggs=source32.entries.find(row=>row.sourceIndex===1322),eggsProof=delta.addedCompleteRuleProofs.find(row=>row.slug===eggs.slug&&row.option==="Lay Eggs");
 assert.ok(eggsProof);assert.equal(eggsProof.russianFullTextSha256,eggs.russianSha256);
 const normalizedReview=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.2/normalized-published-ability-display-review.json',import.meta.url)));
 assert.equal(normalizedReview.entries.length,52);
 for(const row of normalizedReview.entries){const proof=delta.addedCompleteRuleProofs.find(x=>x.slug===row.slug&&x.option===row.option);assert.ok(proof);assert.equal(proof.russianFullTextSha256,row.russianFullTextSha256);}
 const source42=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/extended-source-actions-forty-second-review.json',import.meta.url))).entries.find(row=>row.sourceIndex===1748),healProof=delta.addedCompleteRuleProofs.find(row=>row.slug===source42.slug&&row.option==='Heal');
 assert.ok(healProof);assert.equal(healProof.russianFullTextSha256,source42.russianSha256);
 const solarCommand=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json',import.meta.url))).entries[0],commandProof=delta.addedCompleteRuleProofs.find(row=>row.slug===solarCommand.slug&&row.option==='Deafening Command');
 assert.ok(commandProof);assert.equal(commandProof.russianFullTextSha256,solarCommand.russianSha256);
 const army=source46Legendary.find(row=>row.sourceIndex===1876),armyProof=delta.addedCompleteRuleProofs.find(row=>row.slug===army.slug&&row.option==='Army of the Damned');
 assert.ok(armyProof);assert.equal(armyProof.russianFullTextSha256,army.russianSha256);
 const key=row=>JSON.stringify([row.slug,row.option]),addedKeys=new Set(delta.addedCompleteRuleProofs.map(key));
 assert.deepEqual(proofs.filter(row=>addedKeys.has(key(row))),delta.addedCompleteRuleProofs,'Only the reviewed source rules are added to complete-source coverage');
 assert.equal(hash(JSON.stringify(proofs.filter(row=>!addedKeys.has(key(row))))),delta.previousProofsSha256,'All 145 previously approved complete-rule proofs stay byte-exact');
 const remainingFullKeys=new Set([...delta.remainingLegendaryReview.newCompleteRuleBindings,...delta.legendaryRouteDisplayReview.newCompleteRuleProofs,...delta.nativeLegendaryReview.newCompleteRuleProofs,...delta.nativeSpawnAliasReview.newCompleteRuleProofs].map(row=>JSON.stringify([row.slug,row.option])));
 assert.equal(remainingFullKeys.size,118); // The prior80 plus the newly recovered Mental Fuzz full-source path.
 for(const row of delta.remainingLegendaryReview.newCompleteRuleBindings){const actual=proofs.find(proof=>proof.slug===row.slug&&proof.option===row.option);const source=remainingLegendary.find(source=>source.sourceIndex===row.sourceIndex);assert.ok(actual&&source);assert.equal(actual.russianFullTextSha256,source.russianSha256);assert.equal(actual.russianFullTextSha256,row.russianFullTextSha256);}
 assert.equal(hash(JSON.stringify(proofs.filter(row=>!remainingFullKeys.has(JSON.stringify([row.slug,row.option]))))),delta.remainingLegendaryReview.previous217ProofsSha256,'All217previouscompleteproofsremainbyte-exact');
 const routeNewKeys=new Set([...delta.legendaryRouteDisplayReview.newCompleteRuleProofs,...delta.nativeLegendaryReview.newCompleteRuleProofs,...delta.nativeSpawnAliasReview.newCompleteRuleProofs].map(row=>JSON.stringify([row.slug,row.option])));assert.deepEqual(proofs.filter(row=>!routeNewKeys.has(JSON.stringify([row.slug,row.option]))),routeDisplayReview.previousFullProofs,'All297previousfullsourceproofsremainbyte-exact');assert.equal(hash(JSON.stringify(routeDisplayReview.previousFullProofs)),delta.legendaryRouteDisplayReview.previous297ProofsSha256);
 const nativeNewKeys=new Set([...delta.nativeLegendaryReview.newCompleteRuleProofs,...delta.nativeSpawnAliasReview.newCompleteRuleProofs].map(row=>JSON.stringify([row.slug,row.option])));const justNativeKeys=new Set(delta.nativeLegendaryReview.newCompleteRuleProofs.map(row=>JSON.stringify([row.slug,row.option])));assert.deepEqual(proofs.filter(row=>justNativeKeys.has(JSON.stringify([row.slug,row.option]))),delta.nativeLegendaryReview.newCompleteRuleProofs);assert.equal(hash(JSON.stringify(proofs.filter(row=>!nativeNewKeys.has(JSON.stringify([row.slug,row.option]))))),delta.nativeLegendaryReview.previous298ProofsSha256,'All298previouscompleteproofsremainbyte-exact');
 const aliasNewKeys=new Set(delta.nativeSpawnAliasReview.newCompleteRuleProofs.map(row=>JSON.stringify([row.slug,row.option])));assert.deepEqual(proofs.filter(row=>aliasNewKeys.has(JSON.stringify([row.slug,row.option]))),delta.nativeSpawnAliasReview.newCompleteRuleProofs);assert.equal(hash(JSON.stringify(proofs.filter(row=>!aliasNewKeys.has(JSON.stringify([row.slug,row.option]))))),delta.nativeSpawnAliasReview.previous307ProofsSha256,'All307previouscompleteproofsremainbyte-exact');
 const browserCards=new Set(browserCases.map(row=>JSON.stringify([row.slug,row.canonical.id])));for(const identity of delta.nativeLegendaryReview.previous277BrowserCards)assert.ok(browserCards.has(JSON.stringify(identity)),'Every277previousbrowsercardispreserved');
 assert.equal(delta.nativeSpawnAliasReview.previous290BrowserCards.length,290);assert.equal(delta.nativeSpawnAliasReview.newBrowserCards.length,32);
 for(const row of delta.nativeSpawnAliasReview.previous290BrowserCards){const actual=browserCases.find(value=>value.slug===row.slug&&value.canonical.id===row.cardId);assert.ok(actual);assert.equal(hash(JSON.stringify(actual.canonical)),row.canonicalSha256);assert.equal(hash(JSON.stringify(actual.expected)),row.expectedSha256);}
 for(const identity of delta.nativeSpawnAliasReview.newBrowserCards)assert.ok(browserCards.has(JSON.stringify(identity)));
 const currentBrowserKeys=new Set(browserCases.map(key));
 for(const identity of delta.previousBrowserIdentities)assert.ok(currentBrowserKeys.has(JSON.stringify(identity)),'Every earlier browser regression remains selected');
 if(process.env.OGM_FULL_ACTION_RULES_PROOF)fs.writeFileSync(process.env.OGM_FULL_ACTION_RULES_PROOF,JSON.stringify({publicPackSha256:initialHash,creatures,withFullRules,legendaryCards,translated,newlyTranslated,negativeCases,permissionCases,legacyOnlyLegendary,proofs,browserCases},null,2)+"\n");
}
console.log(JSON.stringify({creatures,withFullRules,legendaryCards,translated,newlyTranslated,negativeCases,permissionCases,canonicalViewsAndCommandsUnchanged:true,authoredTextUnchanged:true,fiveForeignLocalesUnchanged:true,networkServicesUsed:false}));
