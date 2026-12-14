// Isolated browser QA for the six reported screenshots. Uses real React
// components and pure builder calculations; never opens a game database.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";
register("../lib/register-alias.mjs",import.meta.url);
await import("../../src/lib/i18n/ru-catalog.ts");
await import("../../src/lib/i18n/fr-catalog.ts");
const {build}=await import("vite");
const {openBuilder}=await import("../lib/enforce-builder.mjs");
const {translate}=await import("../../src/lib/i18n/translate.ts");
const {contentName}=await import("../../src/lib/content/names.ts");
const {toolLabel}=await import("../../src/lib/srd/tool-choices.ts");
const {SKINS}=await import("../../src/lib/battlemap/skins.ts");
const {WORKSHOP_SYSTEMS,systemLabel}=await import("../../src/app/workshop/[workshopId]/systems.ts");
const {freePort,serveFolder,launchBrowser}=await import("./lib.mjs");
const root=fileURLToPath(new URL("../../",import.meta.url));
const folder=path.join(root,".theme-preview/builder-feedback");
const out=path.join(folder,"built");
fs.mkdirSync(folder,{recursive:true});
const builder=await openBuilder();
const data={...Object.fromEntries(["classes","races","backgrounds"].map(k=>[k,builder[k]])),builds:{}};
for(const background of builder.backgrounds) data.builds[background.id]=builder.build({class:"bard",race:"human",background,toolPicks:[]});
await build({configFile:false,root,publicDir:false,logLevel:"error",resolve:{alias:{"@":path.join(root,"src")}},define:{"process.env.NODE_ENV":'"production"',"process.env":'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry:path.join(root,"scripts/fixtures/localization-builder-feedback.tsx"),formats:["es"],fileName:()=>"fixture.js",cssFileName:"fixture"}}});
fs.writeFileSync(path.join(out,"fixture-data.json"),JSON.stringify(data));
fs.writeFileSync(path.join(out,"index.html"),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const entry of fs.readdirSync(path.join(root,"public"))) if(!fs.existsSync(path.join(out,entry))) fs.symlinkSync(path.join(root,"public",entry),path.join(out,entry));
const server=await serveFolder(out,await freePort());
const browser=await launchBrowser({app:false});
const errors=[];
let renders=0,screenshots=0,backgroundChecks=0,skinChecks=0,navChecks=0;
let lastPage;
try {
  for(const width of [320,375,768,1440]) {
    const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:"reduce"});
    const page=await context.newPage();
    lastPage=page;
    page.setDefaultTimeout(15000);
    page.on("pageerror",e=>errors.push(String(e)));
    page.on("console",m=>{if(m.type()==="error") errors.push(m.text());});
    await page.route("**/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({results:[],entries:[]})}));
    await page.goto(server.base);
    await page.waitForSelector("main[data-surface]");
    const show=async(surface,locale,light,background="criminal")=>{
      await page.evaluate(config=>window.dispatchEvent(new CustomEvent("builder-feedback",{detail:config})),{surface,locale,light,background});
      await page.waitForSelector(`main[data-surface="${surface}"][data-locale="${locale}"][data-background="${background}"]`);
      await page.evaluate(()=>document.fonts.ready);
      renders++;
    };
    let canonical;
    for(const light of [true,false]) for(const locale of ["ru","en","fr"]) {
      const t=(key,vars)=>translate(locale,key,vars);
      await show("builder",locale,light);
      const tools=await page.locator("[data-tools]").innerText();
      if(locale==="ru") assert.doesNotMatch(tools,/musical instrument|artisan.s tools|gaming set|replacement tool|Bard|Criminal/);
      const readback=await page.locator("[data-quick-readback]").innerText();
      for(const name of ["Vicious Mockery","Minor Illusion","Healing Word","Faerie Fire","Dissonant Whispers","Sleep"]) {
        const patch=JSON.parse(await page.locator("[data-canonical]").textContent()).patch;
        if([...(patch.cantrips??[]),...(patch.spells??[])].includes(name)) assert.ok(readback.includes(contentName("spells",name,locale)),readback);
      }
      const patch=JSON.parse(await page.locator("[data-canonical]").textContent()).patch;
      canonical??=patch;
      assert.deepEqual(patch,canonical,"language changed the selected spell commands");
      await page.locator("[data-tools]").getByRole("button",{name:toolLabel("bagpipes",t),exact:true}).first().click();
      assert.deepEqual(JSON.parse(await page.locator("[data-canonical]").textContent()).picked,["bagpipes"]);
      const toggle=page.locator("[data-build-math] button[aria-expanded]");
      if(await toggle.isVisible() && await toggle.getAttribute("aria-expanded")==="false") await toggle.click();
      if(locale==="ru") assert.doesNotMatch((await page.locator("[data-build-math]").innerText()).replace(/\b\d*d\d+\b/g,""),/[A-Za-z]/);
      if(locale==="ru") {await page.screenshot({path:path.join(folder,`builder-${width}-${light?"light":"dark"}.png`),fullPage:true});screenshots++;}

      await show("finish",locale,light);
      const finish=await page.locator("main").innerText();
      assert.ok(finish.includes(contentName("backgrounds","Criminal",locale)),finish);
      if(locale==="ru") assert.doesNotMatch(finish,/\bCriminal\b|\bgp\b|\bDEX\b|\bLeather\b/);
      if(width===375 && light) for(const background of builder.backgrounds) {
        await show("finish",locale,light,background.id);
        const name=contentName("backgrounds",{name:background.name,slug:background.id,source:background.source},locale);
        assert.ok((await page.locator("main").innerText()).includes(name),name);
        backgroundChecks++;
      }

      await show("navigation",locale,light);
      const nav=page.locator('[data-tour="system-rail"] nav');
      for(const entry of WORKSHOP_SYSTEMS) {
        const button=nav.getByRole("button",{name:systemLabel(t,entry.id),exact:true});
        await button.click();
        assert.equal(await button.getAttribute("aria-current"),"page");
        assert.ok(await button.evaluate(el=>{
          const b=el.getBoundingClientRect(),n=el.closest("nav").getBoundingClientRect();
          return b.left>=n.left-1 && b.right<=n.right+1 && el.scrollWidth<=el.clientWidth+1;
        }),`clipped ${locale} ${entry.id} at ${width}`);
        const selected=await button.boundingBox();
        const mark=await nav.locator(".rail-mark").boundingBox();
        assert.ok(Math.abs((mark.y+mark.height)-(selected.y+selected.height+2))<5,"indicator under wrong row");
        navChecks++;
      }
      if(locale==="ru") {await page.screenshot({path:path.join(folder,`navigation-${width}-${light?"light":"dark"}.png`),fullPage:true});screenshots++;}

      await show("maps",locale,light);
      assert.ok(await page.locator("[data-map-forge]").getByRole("button",{name:t("Roll one"),exact:true}).evaluate(el=>{
        const label=el.querySelector("span");
        return el.scrollWidth<=el.clientWidth+1 && label.scrollWidth<=label.clientWidth+1;
      }),`clipped map generator button at ${width} ${locale}`);
      for(const selector of ["[data-map-forge]","[data-map-existing]"]) {
        const picker=page.locator(selector).getByRole("button",{name:t("Skin"),exact:true});
        await picker.click();
        for(const skin of SKINS) {
          const item=page.getByRole("menuitemradio",{name:t(skin.name,{context:"map.skin.name"}),exact:true});
          await item.waitFor();
          assert.ok(await item.evaluate(el=>[...el.querySelectorAll("span")].every(s=>s.scrollWidth<=s.clientWidth+1)),`clipped skin ${skin.id} ${locale}`);
          skinChecks++;
        }
        if(locale==="ru" && selector==="[data-map-forge]") {await page.screenshot({path:path.join(folder,`maps-${width}-${light?"light":"dark"}.png`),fullPage:true});screenshots++;}
        await page.keyboard.press("Escape");
      }
      const existing=page.locator("[data-map-existing]").getByRole("button",{name:t("Skin"),exact:true});
      await existing.click();await page.getByRole("menuitemradio",{name:t("Ship deck",{context:"map.skin.name"}),exact:true}).click();
      assert.equal(JSON.parse(await page.locator("[data-canonical]").textContent()).id,"ship-deck");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`page overflow ${width} ${locale}`);
    }
    await page.reload();
    await page.waitForSelector("main");
    await show("maps","ru",true);
    assert.equal(JSON.parse(await page.locator("[data-canonical]").textContent()).id,"ship-deck","reopening lost map's canonical skin");
    await context.close();
  }
  assert.deepEqual(errors,[]);
  const result={renders,backgroundChecks,skinChecks,navChecks,screenshots,consoleErrors:errors,widths:[320,375,768,1440],locales:["ru","en","fr"],themes:["light","dark"],database:"none",artifacts:folder};
  fs.writeFileSync(path.join(folder,"results.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
} catch(error) {
  console.error("Browser errors:",errors);
  if(lastPage && !lastPage.isClosed()) {
    await lastPage.screenshot({path:path.join(folder,"failure.png"),fullPage:true});
    const overflow=await lastPage.locator("body *").evaluateAll(nodes=>nodes.filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,20).map(el=>({tag:el.tagName,class:el.className,text:el.textContent?.slice(0,100),width:el.getBoundingClientRect().width,right:el.getBoundingClientRect().right})));
    console.error("Overflow:",JSON.stringify(overflow));
  }
  throw error;
} finally {await browser.close();await server.stop();}
