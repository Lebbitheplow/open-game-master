// The new fact cue/planning paths consume the table's own Russian records.
// They do not translate authored text, expose secrets or change model tokens.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
globalThis.fetch=async()=>{throw new Error("This pure language regression uses no provider")};
const {matchFactQuestion,factQuestionCue}=await import("../src/lib/dm/fact-question.ts");
const {tableTermsLines,TABLE_LIMITS_RULE}=await import("../src/lib/dm/table-terms-logic.ts");
const read=file=>JSON.parse(fs.readFileSync(new URL(`../${file}`,import.meta.url)));
const source=read("docs/localization/upgrades/v0.45.1/source-selection.json");
assert.equal(source.upstreamTag,"v0.45.1");assert.equal(source.upstreamCommit,"ebe8fb0c94cec6a02a4a0074e990259b12ea3150");assert.equal(source.prerelease,true);assert.equal(read("package.json").version,read("docs/localization/upgrades/v0.45.0/validation-progress.json").upstreamTag.slice(1));
const languages=[
 {language:"russian",name:"Смотритель Лада",alias:"Лада",subject:"Каменный мост",question:"Смотритель Лада, что известно о Каменном мосте?",fact:"Каменный мост цел. Корабль Silverleaf стоит рядом.",premise:"Мирное поручение: спросить цену чая, ничего не покупать. Без боёв и магии.",theme:"Мастерская у Каменного моста"},
 {language:"english",name:"Captain_Test",alias:"Test",subject:"Stone bridge",question:"Captain_Test, what do you know about the stone bridge?",fact:"The stone bridge is standing. The ship Silverleaf is nearby.",premise:"Ask the tea price without buying anything or fighting.",theme:"Workshop by the bridge"},
 {language:"french",name:"Garde Lina",alias:"Test",subject:"Pont de pierre",question:"Garde Lina, que sais-tu du pont de pierre ?",fact:"Le pont de pierre est intact. Le navire Silverleaf est proche.",premise:"Demander le prix du thé sans rien acheter ni combattre.",theme:"Atelier près du pont"},
];
let checks=0;
for(const row of languages){
 const speaker={id:"synthetic-npc",name:row.name,aliases:[row.alias]},cast=[speaker,{id:"synthetic-player",name:"Игрок · Player",human:true}];
 const fact={id:"current",subject:row.subject,fact:row.fact,knownBy:"party",witnessedBy:[],status:"active",category:"world"};
 const facts=[fact,{...fact,id:"retired",status:"retired",fact:"STALE_ACCOUNT"},{...fact,id:"secret",knownBy:"dm",fact:"SECRET_RECORD"},{...fact,id:"private",knownBy:"synthetic-player",fact:"PRIVATE_RECORD"},{...fact,id:"unwitnessed",category:"event",witnessedBy:["another-npc"],fact:"UNWITNESSED_RECORD"},{...fact,id:"seen",category:"event",witnessedBy:[speaker.id],fact:"Witnessed · Свидетельство"}];
 const line=content=>[{authorType:"dm",content:"Synthetic scene",intent:null},{authorType:"player",content,intent:null}];
 const history=line(`«${row.question}»`),frozen=JSON.stringify({cast,facts,history});
 const match=matchFactQuestion(history,cast,facts,row.language);assert.ok(match,`${row.language}: inflected subject and full Unicode address match`);assert.equal(match.speaker,row.name);assert.deepEqual(match.facts.map(value=>value.id),["current","seen"]);checks+=3;
 const cue=factQuestionCue(match);assert.ok(cue.startsWith("[On record]"));assert.ok(cue.includes(row.fact));assert.ok(cue.includes(JSON.stringify(row.name)));assert.doesNotMatch(cue,/SECRET_RECORD|PRIVATE_RECORD|STALE_ACCOUNT|UNWITNESSED_RECORD/);checks+=4;
 assert.equal(JSON.stringify({cast,facts,history}),frozen);checks++;
 const renamedQuestion=row.question.replace(row.name,row.alias);assert.equal(matchFactQuestion(line(`«${renamedQuestion}»`),cast,facts,row.language)?.speaker,row.name);checks++;
 assert.equal(matchFactQuestion(history,[...cast,{...speaker,id:"ambiguous"}],facts,row.language),null);assert.equal(matchFactQuestion(history,[{...speaker,human:true}],facts,row.language),null);checks+=2;
 assert.equal(matchFactQuestion(line(row.question),cast,facts,row.language),null);assert.equal(matchFactQuestion([{...history[1],intent:{card:"basic",action:"dash"}}],cast,facts,row.language),null);checks+=2;
 assert.equal(matchFactQuestion([...history,{authorType:"player",content:"Another move",intent:null}],cast,facts,row.language),null);checks++;
 const campaign={description:row.premise,theme:row.theme,gameSettings:{genre:"custom",customGenreText:"Авторский мир · Scepter of Lust",combatPace:"rare"}},before=JSON.stringify(campaign);const terms=tableTermsLines(campaign);assert.ok(terms.includes(row.premise));assert.ok(terms.includes(row.theme));assert.ok(terms.includes(campaign.gameSettings.customGenreText));assert.equal(JSON.stringify(campaign),before);checks+=4;
 assert.match(TABLE_LIMITS_RULE,/premise, world and pacing/);assert.match(terms,/fewer fights/);checks+=2;
}
assert.equal(factQuestionCue(null),"");checks++;
console.log(JSON.stringify({checks,locales:["ru","en","fr"],inflectedRussianSubjects:true,privateAndRetiredFactsExcluded:true,authoredContentUnchanged:true,englishModelInstructionsAndOnRecordProtocolPreserved:true,providerCalls:0}));
