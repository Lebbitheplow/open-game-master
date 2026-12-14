// Real catalog and info controls, with browser-supplied synthetic rows only.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/lib/i18n/ru-catalog';
import '../../src/lib/i18n/fr-catalog';
import '../../src/app/globals.css';
import { LocaleProvider, useT, writeLocaleChoice } from '@/lib/locale';
import { writeThemeChoice, applyTheme } from '@/lib/theme-mode';
import type { Locale } from '@/lib/i18n/translate';
import { CatalogStart } from '@/app/workshop/homebrew/CatalogStart';
import type { PickerEntry } from '@/app/characters/builder/useContentSearch';
import { InfoButton } from '@/components/ui/InfoDialog';
import { contentName } from '@/lib/content/names';
function Catalog(){
 const t=useT();const [picked,setPicked]=useState<PickerEntry|null>(null);
 return <main style={{padding:12,maxWidth:700,margin:'auto'}} data-item-name-locale={t.locale}>
  <CatalogStart kind="item" onPick={entry=>setPicked(entry)}/>
  {picked?<section data-picked-item>
   <p data-picked-label>{contentName('items',picked,t.locale)}</p>
   <InfoButton label={picked.name} text="Description" reference={{kind:'items',slug:picked.slug,name:picked.name}} preserveText={picked.source==='homebrew'}/>
   <output hidden data-picked-value>{JSON.stringify(picked)}</output>
  </section>:null}
 </main>;
}
function App(){useEffect(()=>{const listener=(event:Event)=>{const next=(event as CustomEvent<{locale:Locale;light:boolean}>).detail;writeLocaleChoice(next.locale);writeThemeChoice(next.light?'light':'dark');applyTheme();};window.addEventListener('item-name-locale',listener);document.documentElement.dataset.fixtureReady='true';return()=>window.removeEventListener('item-name-locale',listener);},[]);return <LocaleProvider initialLocale="en"><Catalog/></LocaleProvider>;}
createRoot(document.getElementById('root')!).render(<App/>);
