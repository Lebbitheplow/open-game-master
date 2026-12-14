// Realms, GM tracker, timer and public TV on a disposable encrypted world.
// IDs and authored names survive language changes and repeated opens.
import fs from 'node:fs';
import { check, eventually, openPanelTab, untilStill } from '../lib.mjs';
import { consoleErrors, setTheme } from '../creator-audit.mjs';
const read=f=>JSON.parse(fs.readFileSync(new URL('../../../'+f,import.meta.url)));
const catalogs=Object.fromEntries(['ru','fr'].map(l=>[l,read(`src/lib/i18n/${l}.json`)]));
const tr=(locale,key,vars={},context)=>(catalogs[locale]?.contexts[key]?.[context]??catalogs[locale]?.messages[key]??key).replace(/\{(\w+)\}/g,(all,k)=>String(vars[k]??all));
const visible=locator=>locator.locator('visible=true').first();
const scenario = {
 name:'russian-v0461',viewports:['desktop','phone'],
 async run(t){
  const{page,root,ids,base,api,viewport}=t;const errors=consoleErrors(page);const table=ids.realmTables[viewport];const gm=ids.gmTools[viewport];const route=`${base}/api/campaigns/${table.id}`;
  const realms=async()=>{const r=await api.get(`${route}/realms`);check(r.ok(),'The realms API remains readable');return r.json();};
  const before=await realms();const original=JSON.stringify(before.realms.map(r=>({id:r.id,name:r.name,kind:r.kind,parentId:r.parentId})));let created;
  const size=page.viewportSize();
  async function language(locale,label){await t.open('/settings');await t.tap(page.getByRole('button',{name:label,exact:true}));await eventually(()=>page.evaluate(expected=>document.documentElement.lang.startsWith(expected),locale),{label:`${locale}: locale applied`});}
  async function map(){await t.open(`/campaigns/${table.id}`);await openPanelTab(t,'map');await eventually(()=>visible(page.locator(`${root}[data-testid="realm-bar"]`)).count(),{timeoutMs:30000,label:'Realm navigation visible'});}
  try{
   for(const [locale,label]of[['ru','Русский'],['en','English'],['fr','Français'],['ru','Русский']]){
    await language(locale,label);await map();
    const bar=visible(page.locator(`${root}[data-testid="realm-bar"]`));
    check((await bar.textContent()).includes(tr(locale,'Home',{},'realm.home')),`${locale}: unnamed home realm is localized`);
    check(JSON.stringify((await realms()).realms.map(r=>({id:r.id,name:r.name,kind:r.kind,parentId:r.parentId})))===original,`${locale}: names, IDs and kinds unchanged`);
    const exits=visible(page.locator(`${root}[data-testid="realm-exits"]`));
    const text=await exits.innerText();check(text.includes(tr(locale,'Ship to {realm}',{realm:'The Ashlands'})),`${locale}: authored destination survives`);
    if(locale==='ru'){
     check(text.includes('Морской путь')&&text.includes('Портал'),'Both kinds of crossing are Russian');
     await t.tap(exits.getByRole('button',{name:/Морской путь.*The Ashlands/}));
     const detail=visible(page.locator(`${root}[data-testid="realm-exit-detail"]`));
     await eventually(async()=>(await detail.textContent()).includes('420 миль'),{label:'Localized miles'});
     await t.tap(detail.getByRole('button',{name:'Открыть карту реалма «The Ashlands»'}));
     const settings=visible(page.locator(`${root}[data-testid="realm-settings"]`));
     await t.tap(settings.getByRole('button',{name:'Настройки реалма «The Ashlands»'}));
     check((await settings.getByRole('radio',{name:'Опасная',exact:true}).getAttribute('aria-checked'))==='true','Danger context says Опасная');
     await t.tap(settings.getByRole('radio',{name:'Смертельная',exact:true}));
     await eventually(async()=>(await realms()).realms.find(r=>r.id===table.ashlands).danger===250,{label:'Danger saved without changing the preset'});
     for(const width of viewport==='phone'?[320,375,768]:[1440])for(const mode of['light','dark']){
      await page.setViewportSize({width,height:900});await setTheme(page,mode);await untilStill(page);
      check(await settings.evaluate(n=>n.scrollWidth<=n.clientWidth+1),`Realm settings fit ${width}/${mode}`);
      const radios=await settings.getByRole('radio').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {text:n.textContent,left:r.left,right:r.right,top:r.top,bottom:r.bottom,fits:n.scrollWidth<=n.clientWidth+1};}));
      check(radios.every(r=>r.fits), `Every danger label fits its own button at ${width}/${mode}`);
      for(let i=0;i<radios.length;i++)for(let j=i+1;j<radios.length;j++)check(Math.min(radios[i].right,radios[j].right)-Math.max(radios[i].left,radios[j].left)<=1 || Math.min(radios[i].bottom,radios[j].bottom)-Math.max(radios[i].top,radios[j].top)<=1, `Danger options do not overlap at ${width}/${mode}`);
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Page fits ${width}/${mode}`);
      await t.shot(`realm-${locale}-${width}-${mode}`);
     }
     if(size)await page.setViewportSize(size);
     await api.patch(`${route}/realms/${table.ashlands}`,{data:{danger:150}});
     await t.tap(visible(page.locator(`${root}[data-testid="realm-party-elsewhere"]`)).getByRole('button',{name:'Вернуться к отряду'}));
    }
   }
   // Create through the actual editor, not by inserting or translating rows.
   if (!(await visible(page.locator(`${root}[data-testid="new-realm"]`)).count())) await t.tap(visible(page.locator(`${root}[data-tour="region-shape"]`)).getByRole('button',{name:tr('ru','Shape the region'),exact:true}));
   await t.tap(visible(page.locator(`${root}[data-testid="new-realm"]`)));
   const form=visible(page.locator(`${root}[data-testid="new-realm-form"]`));
   const own=`Реалм долгих северных путешествий · Captain_Willow ${viewport}`;
   await form.getByRole('textbox').fill(own);await t.tap(form.getByRole('button',{name:'Создать реалм',exact:true}));
   await eventually(async()=>{created=(await realms()).realms.find(r=>r.name===own)?.id;return Boolean(created);},{label:'Realm saved through the form'});
   await map();check((await realms()).realms.some(r=>r.id===created&&r.name===own),'Realm survives reload with its exact authored name');
   // A real duplicate API error must be shown in Russian by the editor.
   if (!(await visible(page.locator(`${root}[data-testid="new-realm"]`)).count())) await t.tap(visible(page.locator(`${root}[data-tour="region-shape"]`)).getByRole('button',{name:tr('ru','Shape the region'),exact:true}));
   await t.tap(visible(page.locator(`${root}[data-testid="new-realm"]`)));const duplicate=visible(page.locator(`${root}[data-testid="new-realm-form"]`));
   await duplicate.getByRole('textbox').fill(own);await t.tap(duplicate.getByRole('button',{name:'Создать реалм',exact:true}));
   await eventually(async()=>(await duplicate.innerText()).includes(`Реалм с названием «${own}» уже существует.`),{label:'Duplicate error localized without renaming it'});
   const expectedFailure = `400 /api/campaigns/${table.id}/realms`;
   check(errors.seen.includes(expectedFailure), 'The duplicate was rejected with the expected HTTP status');
   errors.seen.splice(errors.seen.indexOf(expectedFailure), 1);
   // The fare is recorded through the real adjudication and shown from saved audit data.
   const gmRoute=`${base}/api/campaigns/${gm.id}`;
   const port='Дальний порт · Captain_Willow';
   for(const [delta,reason] of [[42,'Синтетическое пополнение для проверки проезда'],[-42,`42 gp for passage to ${port}`]]){
    const paid=await api.post(`${gmRoute}/dm/invoke`,{data:{name:'modify_gold',args:{characterId:gm.hero,delta,reason}}});check(paid.ok(),`Synthetic money event answered ${paid.status()}`);
   }
   await t.open(`/campaigns/${gm.id}`);await openPanelTab(t,'story');
   await t.tap(visible(page.getByRole('button',{name:tr('ru','Log'),exact:true})));
   await eventually(async()=>(await page.locator(root||'body').first().innerText()).includes(`42 зм за проезд к месту «${port}»`),{label:'Saved fare is displayed in Russian with its exact authored destination'});
   await page.getByText(`42 зм за проезд к месту «${port}»`,{exact:true}).last().scrollIntoViewIfNeeded();await untilStill(page);await t.shot('saved-passage-payment-ru');
   // The new combat desk is the same engine as its English controls.
   await t.open(`/campaigns/${gm.id}`);await t.tap(visible(page.locator(`${root}[data-tour="battle-initiative"]`)));
   const tracker=page.getByRole('dialog').locator('[data-gm-tracker]').first();await tracker.waitFor();
   const toggle=tracker.getByRole('button',{name:'Быстрые действия: Ilse Marr'});if((await toggle.getAttribute('aria-expanded'))!=='true')await t.tap(toggle);
   const quick=tracker.getByRole('group',{name:'Быстрые действия: Ilse Marr'});await quick.waitFor();const meter=tracker.locator(`[data-tracker-stats="${gm.hero}"] [role="meter"]`);const hp=Number(await meter.getAttribute('aria-valuenow'));
   await quick.getByLabel(tr('ru','Hit points for {name}',{name:'Ilse Marr'})).fill('2');await t.tap(quick.getByRole('button',{name:tr('ru','Damage'),exact:true}));
   await eventually(async()=>Number(await meter.getAttribute('aria-valuenow'))===hp-2,{label:'Russian damage spends exactly 2 HP'});
   await quick.getByLabel(tr('ru','Hit points for {name}',{name:'Ilse Marr'})).fill('2');await t.tap(quick.getByRole('button',{name:tr('ru','Heal'),exact:true}));
   await eventually(async()=>Number(await meter.getAttribute('aria-valuenow'))===hp,{label:'Russian heal restores exactly 2 HP'});
   check(!(await quick.innerText()).includes('Healed'), 'Healing outcome has a Russian field label');
   await t.tap(quick.getByRole('button',{name:tr('ru','Condition to add'),exact:true}));
   await t.tap(page.getByRole('menuitemradio',{name:'Отравленный',exact:true}));
   await quick.getByLabel(tr('ru','Rounds (0 until cleared)'),{exact:true}).fill('2');
   await t.tap(quick.getByRole('button',{name:tr('ru','Add'),exact:true}));
   await eventually(async()=>(await quick.innerText()).includes('снимается автоматически'),{label:'Condition result and duration are localized'});
   check(!(await quick.innerText()).includes('poisoned')&&!(await quick.innerText()).includes('expires automatically'),'No English condition identifier or duration in the outcome');
   const clear=tracker.getByRole('button',{name:'Снять состояние «Отравленный»: Ilse Marr',exact:true});await clear.waitFor();await t.tap(clear);
   await eventually(async()=>(await clear.count())===0,{label:'Condition cleared without changing its canonical ID'});

   await t.tap(tracker.getByRole('button',{name:'Таймер',exact:true}));const picker=tracker.getByRole('group',{name:'Запустить таймер'});await picker.waitFor();
   await t.tap(picker.getByRole('radio',{name:'30 с',exact:true}));await t.tap(picker.getByRole('button',{name:'Запустить: 30 с',exact:true}));
   await eventually(()=>tracker.locator('[role="timer"]').count(),{label:'Russian timer active'});
   const state=await(await api.get(`${base}/api/campaigns/${gm.id}`)).json();check(state.tableTimer?.seconds===30&&state.tableTimer.kind==='turn','Timer API values stay canonical');
   for(const mode of['light','dark']){await setTheme(page,mode);await untilStill(page);await t.shot(`tracker-${mode}`);}
   await page.keyboard.press('Escape');
   await api.post(`${base}/api/campaigns/${gm.id}/dm/board`,{data:{do:'visibility',refId:gm.goblins[1],hidden:true}});
   await api.post(`${base}/api/campaigns/${gm.id}/dm/curtain`,{data:{down:true}});
   // Re-present this saved system card with a fresh display timestamp only.
   // The database and its original card, title and identifiers stay unchanged.
   const cardRoute=new RegExp(`/api/campaigns/${gm.id}$`);
   await page.route(cardRoute,async route=>{const response=await route.fetch();const data=await response.json();check(data.titleCard?.title==='Battle'&&data.titleCard?.subtitle==='Roll initiative','The saved card is the engine battle frame');await route.fulfill({response,json:{...data,titleCard:{...data.titleCard,at:Date.now()}}});});
   const announcement=page.getByRole('status').filter({hasText:'Бросьте инициативу'});
   // The native route may briefly enter the session before the TV page.
   // Observe the transient announcement during navigation, not after it ends.
   const navigation=t.app?t.open(`/campaigns/${gm.id}/table`):page.goto(`${base}/campaigns/${gm.id}/table`,{waitUntil:'domcontentloaded'});
   await Promise.all([navigation,(async()=>{await announcement.waitFor();check((await announcement.textContent()).includes('Бой'),'The battle opening card is Russian');await t.shot('battle-card-ru');})()]);
   await page.unroute(cardRoute);
   await eventually(()=>page.locator('[data-table-standby]').count(),{label:'TV standby shown'});
   check((await page.locator('[data-table-standby]').innerText()).includes('Ведущий готовит сцену'),'TV standby is Russian');await t.shot('tv-standby-ru');
   await api.post(`${base}/api/campaigns/${gm.id}/dm/curtain`,{data:{down:false}});
   const ribbon=page.locator('.tv-initiative').first();await ribbon.waitFor();
   check((await ribbon.locator('.tv-plate').count())===state.encounter.order.length-1,'The hidden enemy stays off the TV');
   const health=await ribbon.locator('.tv-plate-health').allTextContents();check(health.every(text=>/[А-Яа-яЁё]/.test(text)), 'All visible vague enemy health states use the shared Russian labels');
   await announcement.waitFor({state:'detached'});await untilStill(page);await t.shot('tv-ru');
   // This seeded fight uses fixed dice so the actual engine holds the turn
   // for enemies. No phase is invented or injected into the API response.
   const enemy=ids.enemyTurns[viewport];const enemyState=await(await api.get(`${base}/api/campaigns/${enemy.id}`)).json();
   check(enemyState.encounter.enemiesUp?.length>0,'The fixed-dice fixture really holds the enemy group phase');
   await t.open(`/campaigns/${enemy.id}/table`);const turn=page.locator('.board-turn-hud').first();
   await eventually(async()=>(await turn.textContent()).includes('Ходы противников'),{label:'Typed enemy group has a Russian caption'});check(!(await turn.textContent()).includes('the enemy'),'The engine sentinel is never shown as an authored name');await untilStill(page);await t.shot('tv-enemy-phase-ru');
   check(errors.seen.length===0,`No page or console failures: ${errors.seen.join('; ')}`);
  }finally{
   errors.stop();if(size)await page.setViewportSize(size);
   if(created)await api.delete(`${route}/realms/${created}`);
   await api.patch(`${route}/realms/${table.ashlands}`,{data:{danger:150}});
   await api.post(`${base}/api/campaigns/${gm.id}/dm/timer`,{data:{op:'stop'}});
   await api.post(`${base}/api/campaigns/${gm.id}/dm/curtain`,{data:{down:false}});
   await api.post(`${base}/api/campaigns/${gm.id}/dm/board`,{data:{do:'visibility',refId:gm.goblins[1],hidden:false}});
  }
 }
};

export default scenario;
