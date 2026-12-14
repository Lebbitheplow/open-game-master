// Browser-only fixture for the real components; never imported by the app.
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import "../../src/lib/i18n/ru-catalog";
import "../../src/lib/i18n/fr-catalog";
import "../../src/app/globals.css";
import { LocaleProvider, useLocale, useT, writeLocaleChoice } from "@/lib/locale";
import { writeThemeChoice, applyTheme } from "@/lib/theme-mode";
import type { Locale } from "@/lib/i18n/translate";
import { GuidedTour } from "@/components/ui/GuidedTour";
import { PLAYER_TOUR, FIRST_TURN_TOUR, DM_TOUR } from "@/lib/tours/table";
import { HUB_TOUR, SHELF_TOUR, SYSTEM_TOURS } from "@/lib/tours/workshop";
import { PersonalityFields, PersonaLines } from "@/app/characters/builder/PersonalityFields";
import { GENERAL_PERSONA } from "@/lib/backgrounds/persona-data";
import { EMPTY_PERSONA } from "@/lib/backgrounds/persona-logic";
import { GameCalendarProvider } from "@/components/GameCalendarProvider";
import { defaultClock } from "@/lib/dm/calendar";
import { MarketPanel } from "@/app/campaigns/[campaignId]/MarketPanel";
import { TimelinePanel } from "@/app/campaigns/[campaignId]/TimelinePanel";
import { SystemMessage } from "@/app/campaigns/[campaignId]/MessageParts";
import { RollCard } from "@/app/campaigns/[campaignId]/RollCard";
import type { StoredRoll } from "@/lib/db/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { HandTutorial } from "@/app/campaigns/[campaignId]/HandTutorial";
import { Hand } from "@/app/campaigns/[campaignId]/Hand";
import { dmActions } from "@/app/campaigns/[campaignId]/TokenHud";
import type { StageToken } from "@/app/campaigns/[campaignId]/BoardStage";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { PREGENS } from "@/lib/starter/pregens";
import { CastRows, type Npc } from "@/app/workshop/cast/CastList";
import { FactionsPanel } from "@/app/campaigns/[campaignId]/FactionsPanel";
import { LevelUpDialog } from "@/app/campaigns/[campaignId]/LevelUpDialog";
import { PartyPanel } from "@/app/campaigns/[campaignId]/PartyPanel";
import { HandReadPanel } from "@/app/campaigns/[campaignId]/HandAimBar";
import type { HandCard } from "@/lib/battlemap/hand-core";
import { SpellBook } from "@/components/sheet/SpellBook";
import { QuestsPanel } from "@/app/campaigns/[campaignId]/QuestsPanel";
import { QuestGlance } from "@/app/campaigns/[campaignId]/CinematicParts";
import { CalendarSection } from "@/app/campaigns/[campaignId]/CalendarSection";
import { InfoButton } from "@/components/ui/InfoDialog";
import { spellSummary } from "@/lib/help";

const groups = [PLAYER_TOUR, FIRST_TURN_TOUR, DM_TOUR, SHELF_TOUR, HUB_TOUR, ...Object.values(SYSTEM_TOURS)];
const anchors = [...new Set(groups.flatMap(steps => steps.flatMap(step => step.anchors)))];
type Config = { locale: Locale; tour: number; surface: "tour" | "persona" | "market" | "timeline" | "rolls" | "hand" | "objects" | "calendar" | "gameplay" | "quests" | "levelup" | "hide-controls" | "spell-source"; reset: number; panelWidth?: number; light?: boolean };
const clock = defaultClock();
const sheet: CharacterSheet = {
  ...PREGENS[0].sheet,
  id: "fixture-hero", campaignId: "fixture", userId: "fixture-user", libraryCharacterId: null,
  name: "Персонаж с очень длинным именем", equipment: [{ name: "Дорожный плащ хранителя Северных Врат", qty: 1 }], gold: 10, copper: 0,
  level: 1, xp: 0, currentHp: 12, tempHp: 0, acOverride: false,
  conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
  deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, concentratingOn: null,
  isCompanion: false, companionKind: null, personality: "",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const baseRoll: StoredRoll = { parts: null, id: "fixture-roll", campaignId: "fixture", characterId: sheet.id, kind: "skill_check", detail: "perception", expression: "1d20+2", total: 14, dc: 12, success: true, requestedBy: "dm", advantage: "none", visibility: "public", messageId: null, targetEnemyId: null, applied: false, attacker: null, breakdown: { expression: "1d20+2", total: 14, terms: [{ kind: "dice", sign: 1, sides: 20, count: 1, dice: [{ value: 12, sides: 20, kept: true }], subtotal: 12 }] }, createdAt: "2026-01-01T00:00:00Z" };
const npc: Npc = { id: "fixture-npc", name: "Архивариус Долгого Пути и Хранитель Северных Врат", attitude: "friendly", trait: "Привычка или особенность поведения, которую замечают окружающие.", location: "Путь к Забытому гроту Элдор", role: "merchant", aliases: [], portraitUrl: "/assets/icons/glyph/system-cast.webp", archived: false, agency: { personality: null, goals: { ambition: "Защитить путников на долгой дороге к Северным Вратам" }, relations: [] } };

const encounter: PublicEncounter = { id: "fixture-fight", status: "active", round: 1, turnIndex: 0, orderReady: true, order: [{ kind: "pc", id: sheet.id, name: sheet.name, hidden: false }], enemies: [], acting: { id: sheet.id, name: sheet.name } };
function HideControls() {
  const t = useT();
  const [input, setInput] = useState("");
  const [hidden, setHidden] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const visibility = dmActions(t, { kind: "enemy", hidden } as StageToken, { hold() {}, teleport() {}, visibility: setHidden, damage() {}, heal() {}, condition() {}, remove() {} }).find(action => action.id === "visibility")!;
  return <div data-hide-fixture>
    <button type="button" data-token-visibility onClick={visibility.onPick}>{visibility.label}</button>
    <div className="cine-fight-hand"><div className="session-hand-host"><Hand campaignId="fixture" sheets={[sheet]} meUserId="fixture-user" encounter={encounter} floor={{ mode: "open" }} inputBlocked={false} blockedReason="" input={input} setInput={setInput} onKindChange={() => {}} composerRef={composer} /></div></div>
    <textarea ref={composer} value={input} onChange={event => setInput(event.target.value)} aria-label="fixture command" />
  </div>;
}

function Fixture() {
  const t = useT();
  const [config, setConfig] = useState<Config>({ locale: "en", tour: 0, surface: "tour", reset: 0 });
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState("");
  const [persona, setPersona] = useState(EMPTY_PERSONA);
  const locale = useLocale();
  const close = useCallback((how: string) => { setClosed(how); setOpen(false); }, []);
  const prepare = useCallback(() => {}, []);
  useEffect(() => {
    const configure = (event: Event) => {
      const next = (event as CustomEvent<Config>).detail;
      writeLocaleChoice(next.locale);
      setConfig(previous => {
        if (next.reset !== previous.reset) { setOpen(true); setClosed(""); }
        return next;
      });
      writeThemeChoice(next.light ? "light" : "dark");
      applyTheme();
    };
    window.addEventListener("localization-fixture", configure);
    document.documentElement.dataset.fixtureReady = "true";
    return () => window.removeEventListener("localization-fixture", configure);
  }, []);
  return (
    <GameCalendarProvider calendar={clock.calendar}>
      <main data-fixture-locale={locale} data-fixture-close={closed} style={{ padding: 12, maxWidth: config.panelWidth ?? 900, margin: "0 auto" }}>
        {config.surface === "tour" ? <>
          <div style={{ position: "fixed", top: 40, left: 16 }}>{anchors.map(anchor => <span key={anchor} data-tour={anchor} style={{ position: "absolute", width: 60, height: 24 }}>•</span>)}</div>
          <GuidedTour key={config.reset} open={open} steps={groups[config.tour]} onClose={close} onPrepare={prepare} />
        </> : null}
        {config.surface === "persona" ? <>
          <PersonalityFields value={persona} onChange={setPersona} suggestions={{ lists: GENERAL_PERSONA, fromBackground: false }} />
          <output data-persona-value="">{JSON.stringify(persona)}</output>
          <PersonaLines persona={persona} />
        </> : null}
        {config.surface === "market" ? <MarketPanel campaignId="fixture" steersStory isDm mySheet={sheet} /> : null}
        {config.surface === "timeline" ? <>
          <TimelinePanel campaignId="fixture" refreshKey={0} />
          <SystemMessage content="The party travels for 4 hours: Путь к Забытому гроту Элдор. It is now Midweek, Greening 1, year 1 (12:00), midday, spring." />
        </> : null}
        {config.surface === "rolls" ? <div className="space-y-2">{[baseRoll, { ...baseRoll, id: "failure", success: false, total: 3 }, { ...baseRoll, id: "blind", hidden: true }].map(roll => <div key={roll.id}><RollCard roll={roll} characterName={sheet.name} /></div>)}</div> : null}
        {config.surface === "hand" ? <HandTutorial onDismiss={close} /> : null}
        {config.surface === "hide-controls" ? <HideControls /> : null}
        {config.surface === "spell-source" ? <div className="space-y-4">
          <div data-source-spell><InfoButton label="Acid Splash" reference={{ kind: "spells", slug: "fixture-acid-splash", name: "Acid Splash" }} /></div>
          <div data-homebrew-spell><InfoButton label="Fireball" preserveText reference={{ kind: "spells", slug: "homebrew:fixture", name: "Fireball" }} /></div>
          <div data-linked-spell><InfoButton label="Call Shadow Mastiff" reference={{ kind: "spells", slug: "fixture-linked-spell", name: "Call Shadow Mastiff" }} /></div>
          <div data-damage-table><InfoButton label="Frenzied Bolt" reference={{ kind: "spells", slug: "fixture-damage-table", name: "Frenzied Bolt" }} /></div>
          <div data-alignment-table><InfoButton label="Fluctuating Alignment" reference={{ kind: "spells", slug: "fixture-alignment-table", name: "Fluctuating Alignment" }} /></div>
          <div data-frostbite-variant><InfoButton label="Frostbite" reference={{ kind: "spells", slug: "fixture-frostbite-variant", name: "Frostbite" }} /></div>
          <div data-reset-spell><InfoButton label="Reset" reference={{ kind: "spells", slug: "fixture-reset-spell", name: "Reset" }} /></div>
          <div data-snow-boulder><InfoButton label="Snow Boulder" reference={{ kind: "spells", slug: "fixture-snow-boulder", name: "Snow Boulder" }} /></div>
          <div data-time-vortex><InfoButton label="Time Vortex" reference={{ kind: "spells", slug: "fixture-time-vortex", name: "Time Vortex" }} /></div>
          <div data-transformation><InfoButton label="Uncontrollable Transformation" reference={{ kind: "spells", slug: "fixture-transformation", name: "Uncontrollable Transformation" }} /></div>
          <div data-animate-construct><InfoButton label="Animate Construct" reference={{ kind: "spells", slug: "fixture-animate-construct", name: "Animate Construct" }} /></div>
          <div data-hypnagogia><InfoButton label="Hypnagogia" reference={{ kind: "spells", slug: "fixture-hypnagogia", name: "Hypnagogia" }} /></div>
          <div data-pratfall><InfoButton label="Pratfall" reference={{ kind: "spells", slug: "fixture-pratfall", name: "Pratfall" }} /></div>
          <div data-selfish-wish><InfoButton label="Selfish Wish" reference={{ kind: "spells", slug: "fixture-selfish-wish", name: "Selfish Wish" }} /></div>
          <div data-butterfly-effect><InfoButton label="Butterfly Effect" reference={{ kind: "spells", slug: "fixture-butterfly-effect", name: "Butterfly Effect" }} /></div>
          <div data-stone-fetch><InfoButton label="Stone Fetch" reference={{ kind: "spells", slug: "fixture-stone-fetch", name: "Stone Fetch" }} /></div>
          <div data-pincer-spell><InfoButton label="Pincer" reference={{ kind: "spells", slug: "fixture-pincer-spell", name: "Pincer" }} /></div>
          <div data-alter-weather><InfoButton label="Alter Weather" reference={{ kind: "spells", slug: "fixture-alter-weather", name: "Alter Weather" }} /></div>
          <div data-blazing-blade><InfoButton label="Blazing Blade" reference={{ kind: "spells", slug: "fixture-blazing-blade", name: "Blazing Blade" }} /></div>
          <div data-minor-fiends><InfoButton label="Conjure Minor Fiends" reference={{ kind: "spells", slug: "fixture-minor-fiends", name: "Conjure Minor Fiends" }} /></div>
          <div data-corpse-puppets><InfoButton label="Corpse Puppets" reference={{ kind: "spells", slug: "fixture-corpse-puppets", name: "Corpse Puppets" }} /></div>
          <div data-reanimation><InfoButton label="Reanimation" reference={{ kind: "spells", slug: "fixture-reanimation", name: "Reanimation" }} /></div>
          <div data-benediction-angel><InfoButton label="Benediction" reference={{ kind: "spells", slug: "deepm_benediction", name: "Benediction" }} /></div>
          <div data-benediction-guidance><InfoButton label="Benediction" reference={{ kind: "spells", slug: "spells-that-dont-suck_benediction", name: "Benediction" }} /></div>
          <div data-animal-spirit><InfoButton label="Summon Animal Spirit" reference={{ kind: "spells", slug: "fixture-animal-spirit", name: "Summon Animal Spirit" }} /></div>
          <div data-golem-spirit><InfoButton label="Summon Golem" reference={{ kind: "spells", slug: "fixture-golem-spirit", name: "Summon Golem" }} /></div>
          <div data-a5e-aid><InfoButton label="Aid" reference={{ kind: "spells", slug: "fixture-a5e-aid", name: "Aid" }} /></div>
          <div data-a5e-hand><InfoButton label="Arcane Hand" reference={{ kind: "spells", slug: "fixture-a5e-hand", name: "Arcane Hand" }} /></div>
          <div data-a5e-banishment><InfoButton label="Banishment" reference={{ kind: "spells", slug: "fixture-a5e-banishment", name: "Banishment" }} /></div>
          <div data-a5e-calculate><InfoButton label="Calculate" reference={{ kind: "spells", slug: "fixture-a5e-calculate", name: "Calculate" }} /></div>
          <div data-a5e-darkness><InfoButton label="Darkness" reference={{ kind: "spells", slug: "fixture-a5e-darkness", name: "Darkness" }} /></div>
          <div data-a5e-enhance><InfoButton label="Enhance Ability" reference={{ kind: "spells", slug: "fixture-a5e-enhance", name: "Enhance Ability" }} /></div>
          <div data-a5e-earthquake><InfoButton label="Earthquake" reference={{ kind: "spells", slug: "fixture-a5e-earthquake", name: "Earthquake" }} /></div>
          <div data-a5e-friends><InfoButton label="Friends" reference={{ kind: "spells", slug: "fixture-a5e-friends", name: "Friends" }} /></div>
          <div data-a5e-familiar><InfoButton label="Find Familiar" reference={{ kind: "spells", slug: "fixture-a5e-familiar", name: "Find Familiar" }} /></div>
          <div data-a5e-wards><InfoButton label="Guards and Wards" reference={{ kind: "spells", slug: "fixture-a5e-wards", name: "Guards and Wards" }} /></div>
          <div data-engine-hand><InfoButton label="Arcane Hand" reference={{ kind: "spells", slug: "fixture-engine-hand", name: "Arcane Hand" }} /></div>
          <div data-engine-mending><InfoButton label="Mending" reference={{ kind: "spells", slug: "fixture-engine-mending", name: "Mending" }} /></div>
          <div data-engine-grip><InfoButton label="Mental Grip" reference={{ kind: "spells", slug: "fixture-engine-grip", name: "Mental Grip" }} /></div>
          <div data-incomplete-draining><InfoButton label="Draining Bolt" reference={{ kind: "spells", slug: "fixture-incomplete-draining", name: "Draining Bolt" }} /></div>
          <div data-incomplete-teleport><InfoButton label="Teleport" reference={{ kind: "spells", slug: "fixture-incomplete-teleport", name: "Teleport" }} /></div>
          <div data-incomplete-reanimation><InfoButton label="Reanimation, Greater" reference={{ kind: "spells", slug: "fixture-incomplete-reanimation", name: "Reanimation, Greater" }} /></div>
          <div data-grave-spirit><InfoButton label="Summon Grave Spirit" reference={{ kind: "spells", slug: "fixture-grave-spirit", name: "Summon Grave Spirit" }} /></div>
          <div data-mind-link><InfoButton label="Mind Link" reference={{ kind: "spells", slug: "fixture-mind-link", name: "Mind Link" }} /></div>
          <div data-phantasmal-nightmares><InfoButton label="Phantasmal Nightmares" reference={{ kind: "spells", slug: "fixture-phantasmal-nightmares", name: "Phantasmal Nightmares" }} /></div>
          <div data-prismatic-bolt><InfoButton label="Prismatic Bolt" reference={{ kind: "spells", slug: "fixture-prismatic-bolt", name: "Prismatic Bolt" }} /></div>
          <div data-scintillant-blast><InfoButton label="Scintillant Blast" reference={{ kind: "spells", slug: "fixture-scintillant-blast", name: "Scintillant Blast" }} /></div>
          <div data-sky-omen><InfoButton label="Sky Omen" reference={{ kind: "spells", slug: "fixture-sky-omen", name: "Sky Omen" }} /></div>
          <div data-rejuvenation><InfoButton label="Rejuvenation" reference={{ kind: "spells", slug: "fixture-rejuvenation", name: "Rejuvenation" }} /></div>
          <button type="button" data-reset-ui>{t("Reset")}</button>
          <div data-source-metadata><InfoButton label="Metadata fixture" text="Авторское описание" localizedMeta meta={spellSummary({ casting_time: "Save" }, locale)} /></div>
        </div> : null}
        {config.surface === "objects" ? <div className="space-y-4" data-fixture-objects=""><CastRows npcs={[npc]} onOpen={() => {}} /><FactionsPanel campaignId="fixture" steersStory /></div> : null}
        {config.surface === "calendar" ? <CalendarSection campaignId="fixture" /> : null}
        {config.surface === "gameplay" ? <div className="space-y-4" data-gameplay-fixture>
          <PartyPanel sheets={[{ ...sheet, class: "sorcerer", subclass: "Wild Magic", resources: { sub_tides_of_chaos: { used: 1, max: 1 } }, conditions: ["tides of chaos (attack)", "regenerating", "weird", "holy nimbus", "feline agility", "jumping", "spell resistance", "starry form: archer"], conditionMeta: { "tides of chaos (attack)": { rounds: 10 } } }]} meUserId="fixture-user" embedded />
          <HandReadPanel card={{ id: "feature:sub_tides_of_chaos:attack", name: "Tides of Chaos (Attack)", pool: "sub_tides_of_chaos", type: "feature", cost: "free", rules: "Tides of Chaos: the server resolves it.", description: "Tides of Chaos: advantage on the next attack roll, which spends it.", intent: { card: "feature", feature: "Tides of Chaos" } } as HandCard} onClose={() => {}} />
          <SpellBook maxLevel={9} tiles={[{ name: "Absorb Elements", label: "Absorb Elements", level: 1, state: "ready" }, { name: "Agonizing Mark", label: "Agonizing Mark", level: 1, state: "ready" }, { name: "Control Weather", label: "Control Weather", level: 8, state: "ready", data: {} }, { name: "Hallow", label: "Hallow", level: 5, state: "ready", data: {} }]} />
          <SystemMessage content="It is now O'Rin Silverleaf's turn (round 5)." />
          <SystemMessage content="Session 2 begins." />
        </div> : null}
        {config.surface === "levelup" ? <LevelUpDialog campaignId="fixture" sheet={{ ...sheet, class: "sorcerer", subclass: "Wild Magic", level: 13, xp: 140000, classes: [{ id: "sorcerer", subclass: "Wild Magic", level: 13 }] }} onDone={() => {}} /> : null}
        {config.surface === "quests" ? <>
          <QuestsPanel campaignId="fixture" steersStory={false} refreshKey={0} />
          <QuestGlance campaignId="fixture" refreshKey={0} initial={[]} onOpen={() => {}} />
        </> : null}
      </main>
    </GameCalendarProvider>
  );
}

createRoot(document.getElementById("root")!).render(<PathParamsContext.Provider value={{ campaignId: "fixture" }}><LocaleProvider initialLocale="en"><Fixture /></LocaleProvider></PathParamsContext.Provider>);
