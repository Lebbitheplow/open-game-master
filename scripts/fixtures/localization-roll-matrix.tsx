import { memo, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/lib/i18n/ru-catalog";
import "../../src/lib/i18n/fr-catalog";
import "../../src/app/globals.css";
import { LocaleProvider, useT, writeLocaleChoice } from "@/lib/locale";
import { applyTheme, writeThemeChoice } from "@/lib/theme-mode";
import { RollCard } from "@/app/campaigns/[campaignId]/RollCard";
import { RollToast, ChronicleRoll } from "@/app/campaigns/[campaignId]/CinematicParts";
import { ResultRow } from "@/app/campaigns/[campaignId]/DiceTrayDialog";
import type { Locale } from "@/lib/i18n/translate";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { HERO_NAME, ROLL_CASES } from "./roll-localization-cases";

type Config = { locale: Locale; light: boolean; preview?: string };
// Those two components only read id/name. All game data stays in fixture memory.
const sheets = [{ id: "hero", name: HERO_NAME }] as CharacterSheet[];
declare global { interface Window { rollFixtureSource: string } }
window.rollFixtureSource = JSON.stringify(ROLL_CASES);
const MatrixCards = memo(function MatrixCards() {
  return <section className="roll-matrix" data-roll-matrix>{ROLL_CASES.map(row => <div data-roll-case={row.id} key={row.id}><RollCard roll={row.roll} characterName={HERO_NAME}/></div>)}</section>;
});
function Screen({ config }: { config: Config }) {
  const t = useT();
  const selected = ROLL_CASES.find(row => row.id === config.preview) ?? ROLL_CASES.find(row => row.id === "intimidation-failure")!;
  return <main data-locale={t.locale} data-preview={selected.id} style={{ maxWidth: 1000, margin: "auto", padding: 12 }}>
    <style>{`.roll-preview .cine-roll { position: static; transform: none; width: auto; margin: 8px 0; max-width: 100%; } .roll-preview { min-width: 0; overflow-wrap: anywhere; } .roll-matrix { display: grid; gap: 12px; }`}</style>
    <section className="roll-preview" data-preview-surfaces>
      <div data-preview-card><RollCard key={selected.id} roll={selected.roll} characterName={HERO_NAME}/></div>
      {!selected.roll.hidden ? <>
        <div data-preview-toast><RollToast key={`${selected.id}-${t.locale}`} staged={{ roll: selected.roll, seq: 1 }} sheets={sheets}/></div>
        <div data-preview-chronicle><ChronicleRoll roll={selected.roll} sheets={sheets}/></div>
        <ul data-preview-tray><ResultRow result={{ roll: selected.roll, secret: false }} fresh={false}/></ul>
      </> : null}
    </section>
    <MatrixCards/>
  </main>;
}
function App() {
  const [config, setConfig] = useState<Config>({ locale: "en", light: true });
  useEffect(() => {
    const onConfig = (event: Event) => { const next = (event as CustomEvent<Config>).detail; writeLocaleChoice(next.locale); writeThemeChoice(next.light ? "light" : "dark"); applyTheme(); setConfig(next); };
    window.addEventListener("roll-matrix", onConfig); document.documentElement.dataset.fixtureReady = "true";
    return () => window.removeEventListener("roll-matrix", onConfig);
  }, []);
  return <LocaleProvider initialLocale="en"><Screen config={config}/></LocaleProvider>;
}
createRoot(document.getElementById("root")!).render(<App/>);
