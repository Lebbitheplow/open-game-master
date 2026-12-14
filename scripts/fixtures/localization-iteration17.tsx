// Synthetic screen fixtures: real components and canonical data, no game DB.
import { useEffect, useState } from 'react';
import { PathParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { createRoot } from 'react-dom/client';
import '../../src/lib/i18n/ru-catalog';
import '../../src/lib/i18n/fr-catalog';
import '../../src/app/globals.css';
import { LocaleProvider, useT, writeLocaleChoice } from '@/lib/locale';
import { writeThemeChoice, applyTheme } from '@/lib/theme-mode';
import type { Locale } from '@/lib/i18n/translate';
import { InfoBody } from '@/components/ui/InfoDialog';
import { CharacterSheetDialog } from '@/app/campaigns/[campaignId]/CharacterSheetDialog';
import { PREGENS } from '@/lib/starter/pregens';
import { ItemFields } from '@/app/workshop/homebrew/ItemFields';
import { CatalogStart } from '@/app/workshop/homebrew/CatalogStart';
import { BeatEditor } from '@/app/workshop/storyboard/BeatEditor';
import { emptyInventory, type Beat } from '@/lib/workshop/board';
import { AbilitySummary } from '@/app/characters/builder/AbilitySummary';
import { BuildMathPanel } from '@/app/characters/builder/BuildMathPanel';
import type { BuilderDerived } from '@/app/characters/builder/useBuilderDerived';
import type { ClassOption, RaceOption } from '@/app/characters/builder/useBuilderOptions';
import { CardText } from '@/app/characters/builder/CardText';
import { SRD_CLASSES } from '@/lib/srd';
import { ABILITY_NAMES } from '@/lib/srd/legality/types';
import { ABILITIES } from '@/lib/schemas/abilities';
import type { Data } from '@/app/workshop/homebrew/draft';
import book from '@/lib/rulebook/srd-5.1.json';
import { swapQuestion } from '@/app/characters/builder/spellDesk';
import { contentName } from '@/lib/content/names';
import { spellFilterWords, NO_SPELL_FILTER } from '@/components/sheet/spellFilters';
import { describeAuditEntry } from '@/app/campaigns/[campaignId]/event-log-logic';

type Config = { locale: Locale; surface: string; light: boolean; reset: number };
const initialBeat: Beat={id:'fixture',kind:'setting',title:'Авторское название My Place',body:'Авторский текст. Оставить Scepter of My World.',links:{},edges:[],x:0,y:0};
function Screens({config}:{config:Config}) {
 const t=useT();const [data,setData]=useState<Data>({itemKind:'magic_item',rarity:'common',wornOn:'cloak',tags:['durable','carried']});
 const [edit,setEdit]=useState(initialBeat);const [saved,setSaved]=useState(initialBeat);
 const [reopened,setReopened]=useState(false);
 const cleric=book.pages.find(p=>p.id==='cleric')!;
 const klass=SRD_CLASSES.find(c=>c.id==='cleric')! as ClassOption;
 const race={id:'dragonborn',name:'Dragonborn',speed:30,asi:{str:2,cha:1}} as RaceOption;
 const derived={effectiveLevel:1,preview:null,hp:null,racialBonus:{str:2,cha:1},proficientSkills:['insight','persuasion']} as unknown as BuilderDerived;
 const sheet={...PREGENS[0].sheet,id:'fixture-hero',campaignId:'fixture',userId:'fixture-user',libraryCharacterId:null,name:'Хранитель Северных Врат',level:1,xp:2112,gold:2927,copper:68,currentHp:12,tempHp:0,acOverride:false,conditions:[],conditionMeta:{},resources:{},wildShape:null,pets:[],exhaustion:0,deathSaves:{successes:0,failures:0,stable:false,dead:false},concentratingOn:null,isCompanion:false,companionKind:null,personality:'',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',equipment:[{name:'Известный вес',qty:1,weight:14732},{name:'Авторский неизвестный предмет',qty:1}]};
 return <main style={{maxWidth:900,margin:'auto',padding:12}} data-surface={config.surface}>
 {config.surface==='sheet'?<CharacterSheetDialog sheet={sheet} mine={false} steersStory={false} onClose={()=>{}}/>:null}
 {config.surface==='rules'?<div data-rules><InfoBody large text={cleric.md}/></div>:null}
 {config.surface==='cards'?<div className="space-y-3" data-cards>{SRD_CLASSES.map(c=><div key={c.id}><span>{contentName('classes',c.name,t.locale)}: </span><CardText text={`${c.hitDie===12?'Very high':c.hitDie===10?'High':c.hitDie===8?'Medium':'Low'} HP, d${c.hitDie}`}/></div>)}</div>:null}
 {config.surface==='math'?<div className="@container" data-builder-root><BuildMathPanel derived={derived} scores={{str:null,dex:null,con:null,int:null,wis:null,cha:null}} klass={klass} atTable={false} race={race} races={[race]} raceGroups={[]} gender=""/></div>:null}
 {config.surface==='abilities'?<AbilitySummary method="standard" who="" rows={ABILITIES.map((ability,i)=>({ability,label:ABILITY_NAMES[ability],base:15-i,bonus:ability==='str'?2:0,added:0}))}/>:null}
 {config.surface==='spells'?<div data-spells><p>{swapQuestion({kind:'prepared',name:'Agonizing Mark'},t('Prepared list full'),t.locale)}</p>{['Machine Speech',"Machine's Load",'Lightless Torch'].map(name=><button key={name} className="m-2 p-2" type="button">{contentName('spells',name,t.locale)}</button>)}<p>{t('Matching: {words}',{words:spellFilterWords({...NO_SPELL_FILTER,school:'enchantment',ritual:true,castingTime:'action'},t.locale)})}</p></div>:null}
 {config.surface==='items'?<><ItemFields data={data} onChange={setData}/><output style={{display:"block",overflowWrap:"anywhere"}} data-item-value>{JSON.stringify(data)}</output><CatalogStart kind="item" onPick={()=>{}}/></>:null}
 {config.surface==='map'?<><BeatEditor key={reopened?'reopen':'edit'} edit={edit} onChange={setEdit} inventory={emptyInventory()} others={[]} busy={false} onSave={()=>setSaved({...edit})}/><button type="button" data-reopen onClick={()=>{setEdit({...saved});setReopened(!reopened);}}>Reopen fixture</button><output style={{display:"block",overflowWrap:"anywhere"}} data-map-value>{JSON.stringify(saved)}</output></>:null}
 {config.surface==='event'?<><p data-event>{describeAuditEntry(t,{kind:'modify_gold',delta:{delta:40,copper:4000,gold:2927,purseCopper:292768}},'Авторское имя')}</p><p data-event-reason>Loot from the crowd after the grand performance in the port</p></>:null}
 </main>;
}
function App(){const [config,setConfig]=useState<Config>({locale:'en',surface:'cards',light:false,reset:0});useEffect(()=>{const listener=(event:Event)=>{const config=(event as CustomEvent<Config>).detail;writeLocaleChoice(config.locale);writeThemeChoice(config.light?'light':'dark');applyTheme();setConfig(config);};window.addEventListener('iteration17',listener);document.documentElement.dataset.fixtureReady='true';return()=>window.removeEventListener('iteration17',listener);},[]);return <LocaleProvider initialLocale={config.locale}><Screens key={config.reset} config={config}/></LocaleProvider>;}
createRoot(document.getElementById('root')!).render(<PathParamsContext.Provider value={{campaignId:"fixture"}}><App/></PathParamsContext.Provider>);
