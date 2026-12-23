import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, FIGHTER, table, closeTables, enemyOf } from "./lib/enforce-spell-kit.mjs";
import { layMap } from "./lib/enforce-spells.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { fightDummies, castOnOwnTurn } from "./lib/enforce-spells.mjs";
const { getTokenByRef, setTokenHidden, renameTokenByRef, moveToken } = await import("../src/lib/db/battle-maps.ts");
const { subscribe, listEventsSince } = await import("../src/lib/events.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { templateTiles } = await import("../src/lib/battlemap/template.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { boardSnapshot, boardFx } = await import("../src/lib/addons/board-bridge.ts");
const { projectAreaFx } = await import("../src/lib/battlemap/area-fx-view.ts");
const { captureAreaFx } = await import("../src/lib/dm/resolved-area-fx.ts");

import fs from "node:fs";
const {test,finish}=suite("test-enforce-area-fx");
const WIZARD=caster("wizard","int",["Fireball","Lightning Bolt","Shatter"],[],9);
const worlds=[];
const additional=[];
function watch(world,userId){
 const got=[];
 const off=subscribe(world.campaignId,chunk=>{
  if(chunk.startsWith("event: fx\n")) got.push(JSON.parse(chunk.split("\ndata: ")[1]));
 },userId);
 return {got,off};
}
async function setup(hero=WIZARD){
 const world=await openWorld({gameSettings:{dmMode:"human"}});
 worlds.push(world);
 const mage=world.addHero({...hero,user:world.addUser("mage")});
 const guest=world.addHero({...FIGHTER,user:world.addUser("guest")});
 const enemies=await fightDummies(world,5,{heroFaces:{[mage.id]:20}});
 castOnOwnTurn(world);
 const positions={[mage.id]:{x:1,y:5},[guest.id]:{x:31,y:0},
 [enemies[0].id]:{x:31,y:5},[enemies[1].id]:{x:33,y:6},[enemies[2].id]:{x:35,y:9},[enemies[3].id]:{x:31,y:0},[enemies[4].id]:{x:30,y:4}};
 const map=await layMap(world,Array.from({length:12},()=> ".".repeat(40)),positions);
 renameTokenByRef(map.id,mage.id,"Mage");
 renameTokenByRef(map.id,guest.id,"Guard");
 for(const enemy of enemies) renameTokenByRef(map.id,enemy.id,"Goblin");
 const hidden=getTokenByRef(map.id,enemies[4].id);
 setTokenHidden(hidden.id,true);
 const dm=watch(world,world.owner.id), player=watch(world,guest.userId);
 return {world,mage,guest,enemies,map,hidden,dm,player};
}
await test("resolved Fireball emits exactly one viewer-scoped template; correct 150 ft aim, no outside target, aligned outcomes and numbers",async()=>{
 const {world,mage,guest,enemies,map,hidden,dm,player}=await setup();
 try{
  assert.equal(capsFor(world.campaign(),world.owner.id).enemyNumbers,true);
  assert.equal(capsFor(world.campaign(),guest.userId).enemyNumbers,false);
  const beforeSlot=world.sheet(mage.id).spellcasting.slots["3"].used;
  const beforeHp=enemies.map(e=>enemyOf(world,e.id).currentHp);
  world.dice(...new Array(8).fill(4),1,20,1,20);
  const cast=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Fireball",level:3,atX:31,atY:5});
  world.clearDice();
  assert.equal(cast.ok,true,cast.error);
  assert.equal(dm.got.length,1,"one area fx for the resolved cast");
  assert.equal(player.got.length,1,"one projected area fx for the guest");
  const fx=dm.got[0],guestFx=player.got[0];
  const casterToken=getTokenByRef(map.id,mage.id);
  assert.equal(fx.kind,"template");
  assert.equal(fx.spell,"Fireball");
  assert.equal(fx.mapId,map.id);
  assert.equal(fx.fromTokenId,casterToken.id);
  assert.deepEqual(fx.from,{x:31,y:5});
  const expected=templateTiles(map,{shape:"sphere",origin:{x:31,y:5},target:{x:31,y:5},sizeFeet:20});
  assert.deepEqual(fx.shape.tiles.map(p=>p.y*map.width+p.x),expected);
  assert.ok(expected.length>49,"stock grid uses square-distance not Euclidean radius");
  const victimIds=enemies.slice(0,3).map(e=>getTokenByRef(map.id,e.id).id);
  const outsideId=getTokenByRef(map.id,enemies[3].id).id;
  assert.ok(victimIds.every(id=>fx.toTokenId.includes(id)));
  assert.ok(!fx.toTokenId.includes(outsideId));
  assert.ok(fx.toTokenId.includes(hidden.id));
  assert.equal(fx.to.length,fx.outcomes.length);
  assert.equal(fx.to.length,fx.amounts.length);
  for(const [i,id] of fx.toTokenId.entries()){
   const e=enemies.find(e=>getTokenByRef(map.id,e.id).id===id);
   if(e) assert.equal(fx.amounts[i],beforeHp[enemies.indexOf(e)]-enemyOf(world,e.id).currentHp);
  }
  assert.ok(!JSON.stringify(guestFx).includes(hidden.id),"hidden token ID not sent to guest");
  assert.equal(guestFx.amounts,undefined,"no DM damage array escapes");
  assert.equal(guestFx.amount,undefined);
  assert.ok(!guestFx.toTokenId.includes(outsideId));
  assert.equal(guestFx.to.length,guestFx.toTokenId.length);
  assert.equal(guestFx.to.length,guestFx.outcomes.length);
  assert.equal(world.sheet(mage.id).spellcasting.slots["3"].used,beforeSlot+1);
  assert.equal(enemyOf(world,enemies[3].id).currentHp,beforeHp[3]);
  const dmView=buildPlayerMapView(world.campaignId,world.owner.id,{fullVision:true,enemyNumbers:true,readOnly:true});
  const guestView=buildPlayerMapView(world.campaignId,guest.userId,{readOnly:true});
  assert.ok(!listEventsSince(world.campaignId,0).some(e=>e.type==="fx" && e.payload?.id===fx.id),"ephemeral area never replays");
  const looks=new Map([[mage.id,{character:{race:"human",class:"wizard"}}],[guest.id,{character:{race:"human",class:"fighter"}}],...enemies.map(e=>[e.id,{creature:{type:"humanoid",slug:"goblin",cr:0.25}}])]);
  const hostSnapshot=boardSnapshot(dmView,"comdat-tabletop",{canDirect:true,genre:"high-fantasy",appearance:{theme:"night",reducedMotion:false},looks});
  const guestSnapshot=boardSnapshot(guestView,"comdat-tabletop",{canDirect:false,genre:"high-fantasy",appearance:{theme:"night",reducedMotion:false},looks});
  const hostEvents=boardFx([fx]),guestEvents=boardFx([guestFx]);
  assert.equal(hostEvents[0].amounts.length,fx.toTokenId.length);
  assert.equal(guestEvents[0].amounts,undefined);
  assert.equal(hostEvents[0].spell,"Fireball");
  // Redact origin, hidden caster, and coordinates against the entire seat view.
  const casterSource=fx.fromTokenId;
  const partial={...guestView,visible:guestView.visible.filter(i=>i!==5*map.width+31 && i!==5*map.width+1)};
  const projected=projectAreaFx(fx,partial,false);
  assert.ok(projected && projected.shape.tiles.length<fx.shape.tiles.length);
  assert.equal(projected.from,undefined);
  assert.equal(projected.fromTokenId,undefined);
  assert.equal(projected.spell,undefined);
  assert.ok(!JSON.stringify(projected).includes(casterSource));
  assert.equal(projectAreaFx(fx,{...guestView,mapId:"another"},false),null);
  assert.equal(projectAreaFx(fx,null,false),null);
  if(process.env.ODM_AREA_FX_RECEIPT){
    fs.writeFileSync(process.env.ODM_AREA_FX_RECEIPT,JSON.stringify({cast,fx,guestFx,dmView,guestView,hostSnapshot,guestSnapshot,hostEvents,guestEvents,mapId:map.id},null,2));
  }
 }finally{dm.off();player.off();}
});
await test("refused out-of-range cast emits no FX and spends no slot",async()=>{
 const {world,mage,dm,player}=await setup();
 try{
  const before=world.sheet(mage.id).spellcasting.slots["3"].used;
  const out=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Fireball",level:3,atX:39,atY:5});
  assert.equal(out.ok,false);
  assert.equal(dm.got.length,0);
  assert.equal(player.got.length,0);
  assert.equal(world.sheet(mage.id).spellcasting.slots["3"].used,before);
 }finally{dm.off();player.off();}
});
await test("real Lightning Bolt uses the same hook and actual line shape",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup();
 try{
  const squares=[[3,5],[10,5],[21,5],[22,5],[8,5]];
  for(const [i,e] of enemies.entries())moveToken(getTokenByRef(map.id,e.id).id,...squares[i],0);
  world.dice(...new Array(8).fill(3),1,20,1,20);
  const cast=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Lightning Bolt",level:3,towardX:21,towardY:5});
  world.clearDice();
  assert.equal(cast.ok,true,cast.error);
  assert.equal(dm.got.length,1);
  const fx=dm.got[0];
  assert.equal(fx.spell,"Lightning Bolt");
  assert.equal(fx.damageType,"lightning");
  assert.equal(fx.shape.kind,"line");
  assert.equal(fx.shape.sizeFeet,100);
  assert.deepEqual(fx.from,{x:1,y:5});
  assert.equal(fx.toTokenId.includes(getTokenByRef(map.id,enemies[3].id).id),false);
  assert.ok(!JSON.stringify(player.got).includes(getTokenByRef(map.id,enemies[4].id).id));
  receipt(world,mage,guest,enemies,dm,player,"Lightning Bolt");
 }finally{dm.off();player.off();}
});
function receipt(world, mage, guest, enemies, dm, player, name){
 const looks=new Map([[mage.id,{character:{race:"human",class:"wizard"}}],[guest.id,{character:{race:"human",class:"fighter"}}],...enemies.map(e=>[e.id,{creature:{type:"humanoid",slug:"goblin",cr:0.25}}])]);
 const hostSnapshot=boardSnapshot(buildPlayerMapView(world.campaignId,world.owner.id,{fullVision:true,enemyNumbers:true,readOnly:true}),"comdat-tabletop",{canDirect:true,genre:"high-fantasy",appearance:{theme:"night",reducedMotion:false},looks});
 const guestSnapshot=boardSnapshot(buildPlayerMapView(world.campaignId,guest.userId,{readOnly:true}),"comdat-tabletop",{canDirect:false,genre:"high-fantasy",appearance:{theme:"night",reducedMotion:false},looks});
 additional.push({name,hostSnapshot,guestSnapshot,hostEvents:boardFx(dm.got),guestEvents:boardFx(player.got)});
 return additional.at(-1);
}
await test("real Ray of Frost emits the existing ranged attack packet",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup(caster("wizard","int",[],["Ray of Frost"],9));
 try{
  moveToken(getTokenByRef(map.id,enemies[0].id).id,7,5,0);
  world.dice(19,5,5);
  const out=await world.invoke("pc_attack",{characterId:mage.id,targetEnemyId:enemies[0].id,spell:"Ray of Frost"});
  world.clearDice();
  assert.equal(out.ok,true,out.error);
  const fx=dm.got.find(e=>e.damageType==="cold");
  assert.ok(fx,JSON.stringify(dm.got));
  assert.equal(fx.kind,"attack");assert.equal(fx.ranged,true);assert.equal(fx.outcome,"hit");
  receipt(world,mage,guest,enemies,dm,player,"Ray of Frost");
 }finally{dm.off();player.off();}
});
await test("real Magic Missile emits existing force spell packet",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup(caster("wizard","int",["Magic Missile"],[],9));
 try{
  moveToken(getTokenByRef(map.id,enemies[0].id).id,8,5,0);
  world.dice(3,3,3);
  const out=await world.invoke("cast_at_enemy",{characterId:mage.id,targetEnemyId:enemies[0].id,spell:"Magic Missile",level:1});
  world.clearDice();
  assert.equal(out.ok,true,out.error);
  const fx=dm.got.find(e=>e.damageType==="force");
  assert.ok(fx,JSON.stringify(dm.got));assert.equal(fx.kind,"spell");
  receipt(world,mage,guest,enemies,dm,player,"Magic Missile");
 }finally{dm.off();player.off();}
});
await test("real Healing Word emits amount actually restored",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup(caster("cleric","wis",["Healing Word"],[],9));
 try{
  moveToken(getTokenByRef(map.id,guest.id).id,6,5,0);
  world.patch(guest.id,{currentHp:1});
  world.dice(4,4);
  const out=await world.invoke("heal",{casterId:mage.id,characterId:guest.id,spell:"Healing Word",level:1});
  world.clearDice();
  assert.equal(out.ok,true,out.error);
  const fx=dm.got.find(e=>e.kind==="heal");
  assert.ok(fx,JSON.stringify(dm.got));assert.equal(fx.amount,world.sheet(guest.id).currentHp-1);
  receipt(world,mage,guest,enemies,dm,player,"Healing Word");
 }finally{dm.off();player.off();}
});
await test("real Entangle reaches the board through persistent zone and conditions, not a fabricated effect",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup(caster("druid","wis",["Entangle"],[],9));
 try{
  for(const [i,e] of enemies.entries()) moveToken(getTokenByRef(map.id,e.id).id,...[[9,5],[10,5],[19,5],[19,6],[20,6]][i],0);
  world.dice(1,20);
  const out=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Entangle",level:1,atX:9,atY:5});
  world.clearDice();
  assert.equal(out.ok,true,out.error);
  const r=receipt(world,mage,guest,enemies,dm,player,"Entangle");
  assert.ok(r.hostSnapshot.zones.some(z=>z.spell==="Entangle"&&z.cells.length===16),JSON.stringify(r.hostSnapshot.zones));
  assert.ok(r.hostSnapshot.tokens.some(t=>t.conditions.some(c=>/restrained/i.test(c))));
  assert.ok(!enemyOf(world,enemies[2].id).conditions.includes("restrained"));
 }finally{dm.off();player.off();}
});
const downTo=async(enemies,hp)=>{
 const {getDatabase}=await import("../src/lib/db/core.ts");
 for(const enemy of enemies)getDatabase().prepare("UPDATE encounter_enemies SET current_hp = ? WHERE id = ?").run(hp,enemy.id);
};
// The blast alone: a creature that falls publishes a death of its own.
const blasts=(seat)=>seat.got.filter(fx=>fx.kind==="template");
await test("a creature the blast kills is still in the effect every seat that saw it is sent",async()=>{
 const {world,mage,enemies,map,hidden,dm,player}=await setup();
 try{
  await downTo([enemies[0],enemies[4]],1);
  const killed=getTokenByRef(map.id,enemies[0].id).id;
  world.dice(...new Array(8).fill(4),1,20,1,20);
  const cast=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Fireball",level:3,atX:31,atY:5});
  world.clearDice();
  assert.equal(cast.ok,true,cast.error);
  assert.equal(enemyOf(world,enemies[0].id).status,"dead");
  const at=blasts(player)[0].toTokenId.indexOf(killed);
  assert.ok(at>=0,"the player saw it burn");
  assert.deepEqual(blasts(player)[0].to[at],{x:31,y:5});
  assert.equal(blasts(player)[0].to.length,blasts(player)[0].outcomes.length);
  assert.ok(blasts(dm)[0].toTokenId.includes(killed));
  assert.ok(!JSON.stringify(player.got).includes(hidden.id),"one that died hidden stays unseen");
  assert.deepEqual(blasts(dm)[0].tableHides,[hidden.id],"the GM's seat is told which the table cannot see");
 }finally{dm.off();player.off();}
});
await test("the blast that ends the fight is still shown",async()=>{
 const {world,mage,enemies,map,dm,player}=await setup();
 try{
  for(const [i,e] of enemies.entries())moveToken(getTokenByRef(map.id,e.id).id,30+i,5,0);
  await downTo(enemies,1);
  world.dice(...new Array(8).fill(6));
  const cast=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Fireball",level:3,atX:31,atY:5});
  world.clearDice();
  assert.equal(cast.ok,true,cast.error);
  assert.equal(world.encounter(),null,"the fight is over");
  assert.equal(blasts(dm).length,1);
  assert.equal(blasts(player).length,1);
  assert.equal(blasts(player)[0].toTokenId.length,4,"the four the player could see");
 }finally{dm.off();player.off();}
});
await test("a hidden caster's square, name and spell reach no player, and nothing internal reaches anyone",async()=>{
 const {world,mage,guest,enemies,map,dm,player}=await setup();
 try{
  const token=getTokenByRef(map.id,mage.id);
  setTokenHidden(token.id,true);
  moveToken(getTokenByRef(map.id,enemies[0].id).id,10,5,0);
  world.dice(...new Array(8).fill(3),1);
  const cast=await world.invoke("aoe_damage",{casterCharacterId:mage.id,spell:"Lightning Bolt",level:3,towardX:21,towardY:5});
  world.clearDice();
  assert.equal(cast.ok,true,cast.error);
  assert.deepEqual(dm.got[0].from,{x:1,y:5});
  assert.equal(dm.got[0].fromTokenId,token.id);
  assert.equal(player.got.length,1,"the bolt itself is seen");
  assert.equal(player.got[0].from,undefined,"the caster's square");
  assert.equal(player.got[0].fromTokenId,undefined);
  assert.equal(player.got[0].spell,undefined);
  assert.ok(!JSON.stringify(player.got).includes(token.id));
  assert.equal(player.got[0].tableHides,undefined,"not even that somebody is hidden");
  for(const fx of [...dm.got,...player.got]){
   assert.equal(fx.seen,undefined,"what other seats saw is not on the wire");
   assert.equal(fx.fromCaster,undefined);
  }
  assert.equal(boardFx(dm.got)[0].tableHides,undefined,"nor in a board view's effects");
  assert.ok(!listEventsSince(world.campaignId,0).some(e=>e.type==="fx"));
 }finally{dm.off();player.off();}
});
if(process.env.ODM_MORE_SPELL_RECEIPT)fs.writeFileSync(process.env.ODM_MORE_SPELL_RECEIPT,JSON.stringify(additional,null,2));
await test("do not publish a guessed template that excludes a resolved named target",async()=>{
 const {world,mage,enemies,map,dm,player}=await setup();
 try{
  const captured=captureAreaFx({campaign:world.campaign(),encounterId:map.encounterId,casterId:mage.id,spell:"Fireball",authors:[],placement:{at:{x:31,y:5}},refs:[enemies[0].id,enemies[3].id]});
  assert.equal(captured,null,"target outside the picked template makes geometry ambiguous");
 }finally{dm.off();player.off();}
});
for(const world of worlds)world.close();
closeTables();
finish();
