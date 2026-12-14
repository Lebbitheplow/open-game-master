// Real builder/map/navigation components, synthetic characters, no database.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/lib/i18n/ru-catalog";
import "../../src/lib/i18n/fr-catalog";
import "../../src/app/globals.css";
import { LocaleProvider, useLocale, useT, writeLocaleChoice } from "@/lib/locale";
import { applyTheme, writeThemeChoice } from "@/lib/theme-mode";
import type { Locale } from "@/lib/i18n/translate";
import { ToolGrantPanels } from "@/app/characters/builder/steps/ClassChoices";
import { BuildMathPanel } from "@/app/characters/builder/BuildMathPanel";
import { FinishStep } from "@/app/characters/builder/steps/FinishStep";
import { QuickBuildReadback } from "@/app/characters/builder/QuickBuildReadback";
import { fillRound } from "@/app/characters/builder/quickBuild";
import { backgroundBlocks } from "@/app/characters/builder/submit";
import type { BuilderState } from "@/app/characters/builder/useBuilderState";
import type { BuilderDerived } from "@/app/characters/builder/useBuilderDerived";
import type { BackgroundOption, ClassOption, RaceOption } from "@/lib/characters/options";
import type { TableRulesState } from "@/app/characters/builder/useTableRules";
import { IconRail } from "@/components/ui/IconRail";
import { WORKSHOP_SYSTEMS, systemLabel, type SystemId } from "@/app/workshop/[workshopId]/systems";
import { MapForge } from "@/app/workshop/maps/MapForge";
import { MapTilesetPanel } from "@/app/campaigns/[campaignId]/MapTilesetPanel";
import { resolveSkin, type MapSkin } from "@/lib/battlemap/skins";

type Data = {
  builds: Record<string, {state:BuilderState;derived:BuilderDerived}>;
  classes: ClassOption[]; races: RaceOption[]; backgrounds: BackgroundOption[];
};
type Config = {surface:"builder"|"finish"|"maps"|"navigation";locale:Locale;light:boolean;background?:string};
function Screen({data,config}:{data:Data;config:Config}) {
  const t=useT(), locale=useLocale();
  const [picked,setPicked]=useState<string[]>([]);
  const [system,setSystem]=useState<SystemId>("maps");
  const [skin,setSkin]=useState<MapSkin>(()=>JSON.parse(localStorage.getItem("qa-map-skin")??'{"id":"","bind":{}}'));
  const built=data.builds[config.background??"criminal"];
  const state={...built.state,setToolPicks:(update:(old:string[])=>string[])=>setPicked(update(picked))};
  const klass=data.classes.find(c=>c.id==="bard")!;
  const race=data.races.find(r=>r.id==="human")!;
  const background=data.backgrounds.find(b=>b.id===(config.background??"criminal"))!;
  const round=fillRound({t,locale,fields:state,derived:built.derived,klass,race,background,offered:data,only:["spells"]});
  const table={rules:null,wealth:null,wealthBusy:false,wealthError:"",rollWealth:async()=>{}} as unknown as TableRulesState;
  const blocks=backgroundBlocks(t,state,background,built.derived).filter(b=>b.target==="tools");
  return <main data-surface={config.surface} data-locale={locale} data-background={background.id} style={{padding:12,maxWidth:1200,margin:"auto"}}>
    {config.surface==="builder"?<>
      <div data-tools><p>{blocks.map(b=>b.message).join(" ")}</p><ToolGrantPanels state={state as BuilderState} derived={built.derived} classTools={klass.tools} className={klass.name} backgroundName={background.name}/></div>
      <QuickBuildReadback readback={{filled:round.filled,snapshot:state,after:{...state,...round.patch},from:"fill"}} stillOwed={0} onChange={()=>{}} onUndo={()=>setPicked([])} onDismiss={()=>{}}/>
      <BuildMathPanel derived={built.derived} scores={state.scores} klass={klass} atTable={false} race={race} races={data.races} raceGroups={[]} gender=""/>
      <output data-canonical hidden>{JSON.stringify({picked,patch:round.patch})}</output>
    </>:null}
    {config.surface==="finish"?<FinishStep state={state as BuilderState} derived={built.derived} race={race} klass={klass} background={background} table={table} error="" summary={[]} onFix={()=>{}}/>:null}
    {config.surface==="maps"?<>
      <section data-map-forge><MapForge surface="library" genre="high_fantasy" busy={false} generate={()=>null}/></section>
      <section data-map-existing><MapTilesetPanel skin={skin} resolved={resolveSkin("high_fantasy","field",skin)} genre="high_fantasy" theme="field" catalogue={null} counts={{}} painted onPainted={()=>{}} onSkin={next=>{setSkin(next);localStorage.setItem("qa-map-skin",JSON.stringify(next));}}/></section>
      <output data-canonical hidden>{JSON.stringify(skin)}</output>
    </>:null}
    {config.surface==="navigation"?<div data-tour="system-rail"><IconRail items={WORKSHOP_SYSTEMS.map(e=>({value:e.id,label:systemLabel(t,e.id),icon:e.icon,tour:`system-tab-${e.id}`}))} value={system} onChange={setSystem} orientation="horizontal" wrap className="mb-4 border-b border-stone-800/80 pb-1"/></div>:null}
  </main>;
}
function App(){
  const [data,setData]=useState<Data|null>(null);
  const [config,setConfig]=useState<Config>({surface:"builder",locale:"en",light:false});
  useEffect(()=>{
    void fetch("/fixture-data.json").then(r=>r.json()).then(setData);
    const on=(e:Event)=>{const next=(e as CustomEvent<Config>).detail;writeLocaleChoice(next.locale);writeThemeChoice(next.light?"light":"dark");applyTheme();setConfig(next);};
    window.addEventListener("builder-feedback",on);
    return()=>window.removeEventListener("builder-feedback",on);
  },[]);
  return <LocaleProvider initialLocale="en">{data?<Screen data={data} config={config}/>:null}</LocaleProvider>;
}
createRoot(document.getElementById("root")!).render(<App/>);
