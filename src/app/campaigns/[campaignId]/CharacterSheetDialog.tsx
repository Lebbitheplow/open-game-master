"use client";

import { SheetFaith } from "./SheetFaith";
import { owedChoices } from "@/lib/srd/owed-choices";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { returnFocus } from "@/components/ui/return-focus";
import { derivedAsRolled } from "@/lib/srd/derived-as-rolled";
import { GameIcon } from "@/components/ui/GameIcon";
import { FileDown, Minus, Plus, PawPrint, Share2, Wrench, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { localizeAcParts } from "@/app/characters/builder/derivedReasons";
import { useT, useTp } from "@/lib/locale";
import { CharacterPortrait, ui } from "@/lib/ui";
import { characterSheetPdf, characterSheetPdfBlob } from "@/lib/pdf/download";
import { usePdfPreview } from "@/components/pdf/usePdfPreview";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { characterCard, deathCard } from "@/lib/share/specs-logic";
import { characterPlaceholder } from "@/lib/placeholders";
import { ImageLightbox } from "@/components/ui/ImageLightbox";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import {
  acBreakdownFor,
  formatModifier,
  sheetSize,
  type DerivedPart,
  mathPartLabel,
} from "@/lib/srd";
import { attunementSlotsFor } from "@/lib/srd/armor";
import { formatPrice, purseCoins, purseCopper } from "@/lib/srd/currency";
import { encumbranceFor } from "@/lib/srd/encumbrance";
import { authoredCarryFactor } from "@/lib/srd/carry-jump-effects";
import { magicItemRiders } from "@/lib/srd/magic-items";
import type { WearConflict } from "@/lib/srd/wear-slots";
import { sheetResourceDef, sheetResourceName } from "@/lib/srd/class-resources";
import { foretoldLeft } from "@/lib/dm/foretold-logic";
import { GameTerm } from "@/components/ui/GameTerm";
import {
  AbilityTiles,
  ConditionChips,
  EquipmentChips,
  FeatChips,
  FeatureChips,
  HpBar,
  PortraitMedallion,
  SheetBlock,
  ProficiencyLegend,
  SkillRows,
  VitalTiles, TrainingLines } from "@/components/sheet/SheetParts";
import { SheetSpells } from "@/components/sheet/SheetSpells";
import { speciesSpellsShown } from "@/lib/srd/species-spell-view";
import { SummonDoor } from "@/app/campaigns/[campaignId]/SummonDoor";
import { DefensesLine, HitDiceSpend, StateTags } from "@/components/sheet/SheetState";
import { SheetBetween } from "@/components/sheet/SheetBetween";
import { SheetItemMagic } from "@/components/sheet/SheetItemMagic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { acView, conditionDetail, handsFullOf, handsFullWords, hitDiceLine, itemStatus, maxHpView, otherSpeedsLine, speedView, wearableGear } from "@/components/sheet/sheet-state";
import { FeatureChoicePicker, OtherSpeeds } from "@/components/sheet/SheetChoices";
import { OwedPicks } from "@/components/sheet/OwedPicks";
import { wearQuestion, type PendingAsk } from "@/components/sheet/SheetGearRow";
import { SheetPaperdoll } from "@/components/sheet/SheetPaperdoll";
import { DollDragGhost, useDollDrag } from "@/components/sheet/SheetDollDrag";
import { dollDropPlace, dollLiftPlace } from "@/components/sheet/paperdoll-logic";
import { findNamed } from "@/lib/language/text-logic";
import { inventoryItemIcon } from "@/lib/inventory-art-logic";
import { carriedItemLabel } from "@/lib/content/item-labels";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { LoadBreakdown } from "@/components/sheet/LoadBreakdown";
import { ResourceRow, SlotRow, STEP_BUTTON } from "@/components/sheet/SheetCounters";
import { namesLookup } from "@/lib/battlemap/condition-notes";
import { workshopClassName } from "@/lib/classes/workshop-registry";
import { StoryHopes } from "@/app/campaigns/[campaignId]/StoryHopes";
import { SheetPersonality } from "@/app/campaigns/[campaignId]/SheetPersonality";
import { SheetTallies } from "@/app/campaigns/[campaignId]/Tallies";
import { classAndSubclassWords, isSplit } from "@/lib/characters/class-words";
import { alignmentLabel } from "@/lib/characters/alignment-labels";
import { contentName, subclassName } from "@/lib/content/names";
import { resourceDisplayName, resourceGuidance } from "@/lib/srd/class-resources-fr";
import { useLocale } from "@/lib/locale";

function titleCase(value: string) {
  return value.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// Every resource already carries a line explaining what spending it does; it
// was written for the DM model and reads just as well for the player.
// A counter made from its id (a race's spell, a feat's free cast) is no
// row of the table: its help is read from its id too. The reader's words
// come from the render-time map (class-resources-fr.ts) — the stored
// English line stays what the engine and the DM's tools read — so the rows
// try the locale first and fall back to this English map. A workshop
// feature's counter is named by the feature the sheet holds, whose id keeps
// only an ASCII slug of it (class-resources.ts sheetResourceDef).
const resourceHelp = (id: string, sheet: CharacterSheet) => sheetResourceDef(id, sheet)?.guidance;

// Full character sheet, opened by selecting any party member. Read-only,
// except the owner may mark counters their class actually has as spent
// (spell slots, hit dice, resource pools) and change which gear they wear or
// are attuned to, via /sheet/usage. Handing a use back is a correction, so
// those controls are drawn only for the DM and the party lead, on any sheet.
// Notes stay private to the sheet's owner.
// Every derived number's working, the way AC has always shown its own.
// derivedAsRolled returns the parts it summed, so a hover can say where a
// +7 came from without this file knowing a single rule.
function explainParts(t: (key: string, vars?: Record<string, string | number>) => string, parts: DerivedPart[]): string {
  // The parts' own labels are the math's English words; the reader's words
  // come from the dictionaries (math.parts.*), ability names included.
  return parts.map((part) => `${formatModifier(part.value)} ${mathPartLabel(t, part.label)}`).join(", ");
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

export function CharacterSheetDialog({
  sheet,
  mine,
  steersStory,
  corrects = false,
  encumbranceRule = false,
  inCombat = false,
  myTurn = false,
  names = [],
  portraitFallback,
  onAdjust,
  onClose,
}: {
  sheet: CharacterSheet;
  mine: boolean;
  steersStory: boolean;
  // The viewer is the DM or the party lead: they may hand uses back, on
  // this sheet whoever owns it. A player only ever spends.
  corrects?: boolean;
  // The world pack's picture for this character's class or race, drawn
  // before the generic plate when nobody has painted a portrait.
  portraitFallback?: string | null;
  // The table's optional encumbrance rule.
  encumbranceRule?: boolean;
  // 5e timing, which the server enforces too: in a fight armor does not go
  // on or off and nothing is attuned. A shield costs the action of the turn.
  // (Hit dice belong to a short rest in or out of a fight; see below.)
  inCombat?: boolean;
  // Whether the fight's pointer rests on this character (a shield is handled
  // with the action, on their own turn).
  myTurn?: boolean;
  // Who a condition's "until X's turn" or "from X" may name: the party and
  // the enemies the viewer can see.
  names?: Array<{ id: string; name: string }>;
  onAdjust?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  // The sheet line reads its official names in the reader's language: a
  // species, one of the twelve classes, its subclass, a background it
  // carries. A workshop class or a homebrew label stays as it was written.
  const speciesShown = contentName("species", sheet.raceLabel ?? titleCase(sheet.race), locale);
  const classShown = (id: string) => workshopClassName(id) ?? contentName("classes", titleCase(id), locale);
  // A subclass the maps carry reads whole ("Domaine de la Vie"); one they do
  // not keeps the stored string, cased the way the line has always shown it.
  const subclassShown = sheet.subclass
    ? subclassName(sheet.class, sheet.subclass, locale)
    : "";
  const backgroundShown = sheet.background
    ? contentName("backgrounds", sheet.backgroundLabel ?? titleCase(sheet.background), locale)
    : "";
  const derived = derivedAsRolled(sheet);
  const armor = acBreakdownFor(sheet);
  const attunedCount = sheet.equipment.filter((item) => item.attuned).length;
  // Items that grow and enhancements (src/components/sheet/SheetItemMagic.tsx),
  // where the host has them.
  const evolvingItems = hostOffers(useCapabilities(), "evolvingItems");
  // Only gear worth a toggle: armor, shields, magic, weapons (In hand or
  // Packed) and anything with a place on the body
  // (src/components/sheet/sheet-state.ts wearableGear). The paperdoll places
  // each one (src/components/sheet/paperdoll-logic.ts).
  const wearable = wearableGear(sheet.equipment);
  const magic = magicItemRiders(sheet.equipment, sheet);
  // Carried weight is always worth showing once the pack has weights on it;
  // the thresholds and their penalties only mean something when the table
  // turned the variant rule on.
  // The speed the server will actually let them move: armor gates the class
  // bonuses, heavy armor below its Strength minimum costs 10 feet, and a
  // heavy pack costs more when the table plays with encumbrance.
  // speedFor, then the conditions, then exhaustion: the speed the move route
  // lets them walk (src/components/sheet/sheet-state.ts).
  const speedState = speedView(t, sheet, { encumbrance: encumbranceRule });
  const speed = speedState.speed;
  const hp = maxHpView(t, sheet);
  const nameOf = namesLookup(names);
  const dead = Boolean(sheet.deathSaves?.dead);
  // The same load speedFor weighs (size and a Belt of Giant Strength count),
  // so the tile and the speed beside it agree.
  const load = encumbranceFor({
    strength: sheet.abilities.str,
    equipment: sheet.equipment,
    coins: purseCoins(sheet),
    size: sheetSize(sheet),
    wearer: sheet,
    // A feature's doubled capacity (Peerless Athlete), as speedFor reads it.
    carryFactor: authoredCarryFactor(sheet),
  });
  const speedNote = speedState.notes.length ? speedState.notes.join(" ") : t("Their walking speed.", { context: "table.sheet.walkingSpeed" });
  const [busy, setBusy] = useState(false);
  const { preview, dialog: pdfDialog } = usePdfPreview();
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();
  // The Carried tile's breakdown (issue #206), drawn from the same sheet and
  // load as the tile, so a change to either redraws both.
  const [loadOpen, setLoadOpen] = useState(false);
  // The server's reason when it refuses an adjustment, shown under the
  // counters so the player knows what would be accepted.
  // It is kept beside the control that was used (the counters or the gear).
  const [refusal, setRefusal] = useState<{ text: string; at: "usage" | "gear" } | null>(null);
  // The route's line after armor went on or off outside a fight: the minutes
  // it took, already on the clock.
  const [timeNote, setTimeNote] = useState<string | null>(null);
  // Putting on what fills a full place (a second cloak) asks first: the swap,
  // or for the DM and the lead the SRD's exception (issue 412). Full hands
  // ask which weapon goes back in the pack (issue 1105).
  const [pendingAsk, setPendingAsk] = useState<PendingAsk | null>(null);
  const spends = mine || corrects;
  // The usage route's own refusal for a dead character's spend.
  const deadNote = dead && !corrects ? t("{name} is dead and spends nothing.", { name: sheet.name }) : null;

  // What the sheet looks like to everyone at the table: the private notes and
  // hopes never reach a card.
  function shareCharacter() {
    const className = isSplit(sheet)
      ? classAndSubclassWords(sheet, classShown, (classId, subclass) => subclassName(classId, subclass, locale))
      : `${classShown(sheet.class)}${subclassShown ? ` (${subclassShown === sheet.subclass ? titleCase(sheet.subclass) : subclassShown})` : ""}`;
    const hook = sheet.persona?.trait || sheet.backstory || "";
    // A character with no portrait shows the plate the sheet shows for them.
    const portraitUrl = sheet.portrait?.url || portraitFallback || characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender });
    const spec = sheet.deathSaves?.dead
      ? deathCard({ t, name: sheet.name, level: sheet.level, epitaph: hook, portraitUrl, campaignName: where?.campaignName })
      : characterCard({
          t,
          character: {
            name: sheet.name,
            level: sheet.level,
            species: speciesShown,
            className,
            background: backgroundShown || undefined,
            portraitUrl,
            hook,
            ac: sheet.ac,
            maxHp: sheet.maxHp,
            abilities: sheet.abilities,
          },
          campaignName: where?.campaignName,
        });
    share({ kind: "card", label: sheet.name, spec, sources: portraitUrl ? { portrait: portraitUrl } : {}, campaignId: where?.campaignId });
  }

  // Fire-and-forget: the sheet_updated SSE event refreshes the sheet prop,
  // so the new counts render without local reconciliation.
  async function adjustUsage(body: Record<string, unknown>, at: "usage" | "gear" = "usage") {
    setBusy(true);
    setRefusal(null);
    setTimeNote(null);
    try {
      const response = await fetch(`/api/campaigns/${sheet.campaignId}/sheet/usage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A correction names the sheet; a player is answered on their own.
        body: JSON.stringify({ ...body, characterId: sheet.id }),
      });
      const data = await response.json().catch(() => null);
      const conflict = data?.wearConflict as WearConflict | undefined;
      const hands = handsFullOf(data?.handsFull);
      if (!response.ok && conflict?.item) {
        // The server saw a fuller place than this sheet did: ask the same way.
        setPendingAsk({ name: conflict.item, conflict, change: { equipped: true } });
      } else if (!response.ok && hands?.swaps.length) {
        // Both hands are full and making room costs nothing: the route sent
        // the choices, and the row asks which weapon goes back in the pack.
        setPendingAsk({ name: hands.item, hands });
      } else if (!response.ok) {
        const said = typeof data?.error === "string" ? data.error : t("That change was refused.");
        setRefusal({ text: hands ? handsFullWords(t, said, sheet.name, hands) : said, at });
      } else if (typeof data?.timePassed === "string" || typeof data?.note === "string") {
        // Out of a fight armor takes minutes to put on or take off, and the
        // route moved the table's clock by them (src/lib/dm/don-doff.ts); a
        // first weapon change from the game's pick says what it put away.
        setTimeNote([data.note, data.timePassed].filter((line) => typeof line === "string").join(" "));
      }
    } catch {
      setRefusal({ text: t("The change did not reach the server."), at });
    } finally {
      setBusy(false);
    }
  }

  // A carried item's chip can be dragged onto its place on the paperdoll
  // (src/components/sheet/SheetDollDrag.tsx): the drop is the press on the
  // place's own row, with the same question before a second cloak.
  const dropPlace = (item: EquipmentItem | null | undefined) =>
    item && spends && !busy && !dead ? dollDropPlace(item, sheet.equipment, { inCombat, myTurn }) : null;
  // The way back: what is worn is carried from its place to the list, which
  // is the same row's press again.
  const liftPlace = (item: EquipmentItem | null | undefined) =>
    item && spends && !busy && !dead ? dollLiftPlace(item, sheet.equipment, { inCombat, myTurn }) : null;
  const carriedRow = (name: string) => findNamed(sheet.equipment, name, (item) => [item.name]);
  const dollDrag = useDollDrag({
    liftOf: (name) => liftPlace(carriedRow(name)),
    onLift: (name) => {
      const item = carriedRow(name);
      if (!item || !liftPlace(item)) return;
      setPendingAsk(null);
      void adjustUsage({ gear: { [item.name]: { equipped: false } } }, "gear");
    },
    placeOf: (name) => dropPlace(carriedRow(name)),
    onDrop: (name) => {
      const item = carriedRow(name);
      if (!item || !dropPlace(item)) return;
      const question = wearQuestion(item, sheet.equipment, { equipped: true });
      setPendingAsk(question);
      if (!question) void adjustUsage({ gear: { [item.name]: { equipped: true } } }, "gear");
    },
  });
  const carried = dollDrag.drag ? carriedRow(dollDrag.drag.name) : null;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay fixed inset-0 z-50 bg-[#05030d]/70 backdrop-blur-sm" />
        <Dialog.Content {...returnFocus}
          className={cn(
            ui.dialog,
            "fixed left-1/2 top-1/2 z-50 max-h-[88dvh] w-[min(52rem,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto",
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-center gap-4">
              <PortraitMedallion classId={sheet.class} level={sheet.level}>
                {sheet.portrait ? (
                  <ImageLightbox
                    src={sheet.portrait.url}
                    alt={sheet.name}
                    caption={sheet.name}
                    className="size-full object-cover"
                  />
                ) : (
                  <CharacterPortrait
                    fallback={portraitFallback}
                    look={{ race: sheet.race, class: sheet.class, gender: sheet.gender }}
                    alt={sheet.name}
                    size="size-full"
                  />
                )}
              </PortraitMedallion>
              <div>
                <Dialog.Title className="gold-title font-display text-2xl tracking-wide">
                  {sheet.name}
                </Dialog.Title>
                <p className="text-xs text-stone-400">
                  {t("Level {level}", { level: sheet.level })} {speciesShown}{" "}
                  {isSplit(sheet)
                    ? classAndSubclassWords(sheet, classShown, (classId, subclass) => subclassName(classId, subclass, locale))
                    : `${classShown(sheet.class)}${
                        subclassShown
                          ? ` (${subclassShown === sheet.subclass ? titleCase(sheet.subclass) : subclassShown})`
                          : ""
                      }`}
                  {backgroundShown ? ` · ${backgroundShown}` : ""}
                  {/* English keeps the code a player picked ("NG"); the
                      other catalogs spell it out in their language. */}
                  {sheet.alignment ? ` · ${locale === "en" ? sheet.alignment : alignmentLabel(t, sheet.alignment)}` : ""}
                </p>
              </div>
            </div>
            {/* The kit's own close button: a 40px target on phones. */}
            <Dialog.Close
              aria-label={t("Close", { context: "action.close" })}
              className="pk-tap -m-1 flex shrink-0 items-center justify-center rounded-md p-2 text-stone-500 transition-colors hover:bg-stone-800 hover:text-stone-300"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>

          <div className="space-y-1.5">
            <HpBar current={sheet.currentHp} max={hp.max} temp={sheet.tempHp ?? 0} note={hp.note} />
            <VitalTiles
              vitals={[
                {
                  glyph: "rest-ac",
                  label: <GameTerm id="armor_class">{t("Armor class", { context: "table.sheet.armorClass" })}</GameTerm>,
                  value: acView(sheet).ac,
                  title: acView(sheet, t).note ?? (sheet.acOverride ? t("Set by hand; armor does not change it.") : armor.parts.join(" + ")),
                },
                {
                  glyph: "rest-speed",
                  label: t("Speed"),
                  value: t("{speed} ft", { speed }),
                  title: [speedNote, ...otherSpeedsLine(t, derived.speeds)].join(" "),
                  tone: speed < speedState.base ? "warn" : "plain",
                },
                {
                  glyph: "rest-initiative",
                  label: <GameTerm id="initiative">{t("Initiative")}</GameTerm>,
                  value: formatModifier(derived.initiative),
                  title: explainParts(t, derived.parts.initiative),
                },
                {
                  glyph: "sense-passive-perception",
                  label: <GameTerm id="passive_perception">{t("Passive perception")}</GameTerm>,
                  value: derived.passivePerception,
                  title: explainParts(t, derived.parts.passivePerception),
                },
                { glyph: "rest-proficiency", label: t("Proficiency"), value: formatModifier(derived.proficiencyBonus) },
                { glyph: "coin-gp", label: t("Coin"), value: formatPrice(purseCopper(sheet), " ", locale) },
                { glyph: "rest-xp", label: t("Experience", { context: "table.sheet.experience" }), value: `${sheet.xp} XP` },
                {
                  glyph: `die-${sheet.hitDice.die}`,
                  label: <GameTerm id="hit_dice">{t("Hit dice")}</GameTerm>,
                  // Every pool of a multiclass character, not only the first.
                  value: hitDiceLine(sheet),
                },
                {
                  glyph: "coin-purse",
                  label: t("Carried", { context: "table.sheet.carried" }),
                  value: `${load.carriedLb}${load.unweighed ? "+" : ""}/${load.capacityLb} lb`,
                  tone: load.overCapacity || (encumbranceRule && load.tier !== "unencumbered") ? "warn" : "plain",
                  // Past the capacity (Strength x 15) the load can only be
                  // dragged at 5 feet, whatever the table's encumbrance rule
                  // (src/lib/dm/load-rules.ts, speedFor).
                  title: `${
                    load.overCapacity
                      ? t("Past their carrying capacity of {capacity} lb: they can only drag this load, at a speed of 5 feet, and nothing more can be given to them.", { capacity: load.capacityLb })
                      : encumbranceRule
                        ? t("{note}. Capacity {capacity} lb.", { note: load.note ?? t("Not encumbered"), capacity: load.capacityLb })
                        : t("Carrying capacity {capacity} lb. Encumbrance is off for this table, so weight up to the capacity costs nothing.", { capacity: load.capacityLb })
                  }${load.unweighed ? ` ${tp("{count} item of unknown weight is not counted.", "{count} items of unknown weight are not counted.", { count: load.unweighed })}` : ""}`,
                  onOpen: () => setLoadOpen(true),
                  opens: t("Show what makes up this load"),
                },
              ]}
            />
            <LoadBreakdown
              open={loadOpen}
              onOpenChange={setLoadOpen}
              name={sheet.name}
              equipment={sheet.equipment}
              purse={sheet}
              load={load}
            />
            <OtherSpeeds speeds={derived.speeds} />
          </div>

          {sheet.wildShape ? (
            <div className="reveal mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-lime-800/60 bg-lime-950/40 px-3 py-2 text-sm text-lime-200">
              <span className="flex items-center gap-1.5 font-medium capitalize">
                <PawPrint className="size-4" /> {t("Wild Shaped: {form}", { form: contentName("monsters", sheet.wildShape.form, locale) })}
              </span>
              <span className="font-mono text-xs">
                {t("{hp}/{max} beast HP", { hp: sheet.wildShape.beastHp, max: sheet.wildShape.beastMaxHp })}
              </span>
              <span className="font-mono text-xs">AC {sheet.wildShape.beastAc}</span>
              <span className="w-full text-xs text-lime-400/80">
                {t("Damage hits the beast's hit points first. The {current}/{max} HP above is what {name} returns to when the form breaks.", { current: sheet.currentHp, max: hp.max, name: sheet.name })}
              </span>
            </div>
          ) : null}

          <StateTags sheet={sheet} className="mt-2" />
          <SheetBetween sheet={sheet} className="mt-2" />
          {sheet.conditions.length ? (
            <div className="reveal mt-2">
              <ConditionChips
                conditions={sheet.conditions}
                rounds={sheet.conditionMeta}
                detail={(condition) => conditionDetail(sheet, condition, nameOf, t)}
              />
            </div>
          ) : null}
          <DefensesLine sheet={sheet} />

          <SheetBlock
            className="mt-4"
            title={t("Abilities")}
            aside={
              <>
                <GameTerm id="saving_throw">{t("Saving throws")}</GameTerm> {t("ride each tile")}
              </>
            }
          >
            <AbilityTiles
              abilities={sheet.abilities}
              mods={derived.abilityMods}
              saves={derived.saves}
              saveProficiencies={derived.saveProficiencies}
              explainSave={(ability) => explainParts(t, derived.parts.saves[ability])}
            />
          </SheetBlock>

          <SheetBlock className="mt-4" title={<GameTerm id="skill">{t("Skills")}</GameTerm>} aside={<ProficiencyLegend />}>
            <SkillRows
              skills={derived.skills}
              proficient={derived.skillProficiencies}
              explain={(skillId) => explainParts(t, derived.parts.skills[skillId])}
            />
          </SheetBlock>

          <SheetBlock className="mt-4" title={t("Languages and training", { context: "table.sheet.languagesTraining" })}>
            <TrainingLines proficiencies={sheet.proficiencies} conditional={derived.conditionalTraining} />
          </SheetBlock>

          {sheet.spellcasting ? (
            <SheetBlock
              className="mt-4"
              title={t("Spellcasting")}
              hint={
                derived.parts.spellSaveDc.length
                  ? t("Save DC: {dc}. To hit: {attack}", {
                      dc: explainParts(t, derived.parts.spellSaveDc),
                      attack: explainParts(t, derived.parts.spellAttack),
                    })
                  : undefined
              }
              aside={
                <>
                  {sheet.spellcasting.ability.toUpperCase()}
                  {derived.spellSaveDc ? ` · DC ${derived.spellSaveDc}` : ""}
                  {derived.spellAttack !== null ? ` · ${formatModifier(derived.spellAttack)} to hit` : ""}
                </>
              }
            >
              {Object.keys(sheet.spellcasting.slots).length || sheet.spellcasting.pact ? (
                <div className="reveal space-y-1.5 text-xs text-stone-300">
                  <p className="flex items-center gap-1 text-stone-400">
                    <GameIcon icon={{ kind: "glyph", key: "rest-spell-slot" }} size="size-5" />
                    <GameTerm id="spell_slot">{t("Spell slots")}</GameTerm>
                    <span className="text-stone-500">{t(": the magic left today")}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(sheet.spellcasting.slots).map(([slotLevel, slot]) => (
                      <SlotRow
                        key={slotLevel}
                        label={t("Level {level}", { level: ROMAN[Number(slotLevel)] ?? slotLevel })}
                        left={slot.max - slot.used}
                        max={slot.max}
                        spends={spends}
                        corrects={corrects}
                        busy={busy || Boolean(deadNote)}
                        onSpend={() => adjustUsage({ slots: { [slotLevel]: slot.used + 1 } })}
                        onRecover={() => adjustUsage({ slots: { [slotLevel]: slot.used - 1 } })}
                      />
                    ))}
                    {sheet.spellcasting.pact ? (
                      <SlotRow
                        label={t("Pact, level {level}", { level: ROMAN[sheet.spellcasting.pact.level] ?? sheet.spellcasting.pact.level })}
                        left={sheet.spellcasting.pact.max - sheet.spellcasting.pact.used}
                        max={sheet.spellcasting.pact.max}
                        spends={spends}
                        corrects={corrects}
                        busy={busy || Boolean(deadNote)}
                        onSpend={() => adjustUsage({ pactUsed: (sheet.spellcasting?.pact?.used ?? 0) + 1 })}
                        onRecover={() => adjustUsage({ pactUsed: (sheet.spellcasting?.pact?.used ?? 0) - 1 })}
                      />
                    ) : null}
                  </div>
                  <p className="text-[11px] leading-snug text-stone-500">
                    {t("Casting a spell of level I or higher uses up one slot of that level (or a higher one, to cast it stronger); cantrips never use one. Filled marks are slots still available, empty ones are spent. They all come back after a long rest")}
                    {sheet.class === "warlock" || sheet.spellcasting.pact ? t(" (a warlock's pact slots after a short rest too)") : ""}
                    .
                    {corrects
                      ? t(" The GM marks them as spells are cast; the buttons correct the count.")
                      : mine
                        ? t(" The GM marks them as you cast; the button marks one the count missed.")
                        : ""}
                  </p>
                </div>
              ) : null}
              <div className="reveal mt-3">
                <SheetSpells sheet={sheet} editable={mine} />
                {/* Summoning spells cast from here, the creature picked (issue 685). */}
                <SummonDoor sheet={sheet} mine={mine} inCombat={inCombat} />
              </div>
            </SheetBlock>
          ) : null}

          {/* A character with no Spellcasting may still cast its species'
              spells (issue #833): a tiefling fighter's hellish rebuke. */}
          {!sheet.spellcasting && speciesSpellsShown(sheet).length ? (
            <SheetBlock className="mt-4" title={t("Spells")}>
              <div className="reveal">
                <SheetSpells sheet={sheet} editable={mine} />
              </div>
            </SheetBlock>
          ) : null}

          {spends || Object.keys(sheet.resources).length ? (
            <SheetBlock className="mt-4" title={t("Hit dice and resources")}>
              <div className="space-y-1.5 text-xs text-stone-300">
                <div className="flex items-start gap-2">
                  <span className="w-36 shrink-0 pt-1 text-stone-400">
                    <GameTerm id="hit_dice">{t("Hit dice")}</GameTerm>
                  </span>
                  {/* SRD 5.1: hit dice are spent at the end of a short rest.
                      A player at the table chooses their own while the rest's
                      window is open (POST /sheet/hit-dice, which rolls and
                      heals); the DM seats and the lead correct the count. */}
                  <HitDiceSpend sheet={sheet} mine={mine} inCombat={inCombat} />
                  {corrects && !(sheet.hitDicePools?.length ?? 0) ? (
                    <button
                      type="button"
                      className={STEP_BUTTON}
                      disabled={busy || sheet.hitDice.spent >= sheet.hitDice.total}
                      title={t("Correction: mark a hit die as spent")}
                      onClick={() => adjustUsage({ hitDiceSpent: sheet.hitDice.spent + 1 })}
                    >
                      <Minus className="size-3" />
                    </button>
                  ) : null}
                  {corrects && !(sheet.hitDicePools?.length ?? 0) ? (
                    <button
                      type="button"
                      className={STEP_BUTTON}
                      disabled={busy || sheet.hitDice.spent <= 0}
                      title={t("Correction: give a hit die back")}
                      onClick={() => adjustUsage({ hitDiceSpent: sheet.hitDice.spent - 1 })}
                    >
                      <Plus className="size-3" />
                    </button>
                  ) : null}
                </div>
                {Object.entries(sheet.resources).map(([id, pool]) => (
                  <ResourceRow
                    key={id}
                    id={id}
                    pool={pool}
                    name={resourceDisplayName(id, locale) ?? sheetResourceName(id, sheet) ?? titleCase(id)}
                    help={resourceGuidance(id, locale) ?? resourceHelp(id, sheet)}
                    spends={spends}
                    corrects={corrects}
                    busy={busy}
                    deadNote={deadNote}
                    onSpend={() => adjustUsage({ resources: { [id]: pool.used + 1 } })}
                    onRecover={() => adjustUsage({ resources: { [id]: pool.used - 1 } })}
                  />
                ))}
                {foretoldLeft(sheet).length ? (
                  <p className="text-xs">Foretold rolls: {foretoldLeft(sheet).join(", ")}</p>
                ) : null}
              </div>
              {spends ? (
                <p className="reveal mt-1.5 text-[11px] text-stone-500">
                  {corrects
                    ? t("Minus spends, plus hands a use back as a correction.")
                    : t("Minus marks a use spent. Uses come back at rests; the GM or the party lead corrects a wrong count.")}{" "}
                  {t("Changes are logged to the session event log.")}
                </p>
              ) : null}
              {refusal?.at === "usage" ? (
                <p role="alert" className="reveal mt-1.5 text-[11px] text-amber-300">
                  {refusal.text}
                </p>
              ) : null}
            </SheetBlock>
          ) : null}

          {sheet.equipment.length ? (
            <SheetBlock className="mt-4" title={t("Equipment")} aside={t("Attuned {count}/{max}", { count: attunedCount, max: attunementSlotsFor(sheet) })}>
              {/* A chip is picked up here and carried to its place on the paperdoll
                  below; what is worn there is carried back here to take it off. */}
              <div
                {...dollDrag.source}
                data-doll-pack
                data-drop={dollDrag.drag?.off ? (dollDrag.drag.over ? "over" : "fits") : undefined}
                className={cn(
                  "rounded",
                  dollDrag.drag?.off && "outline-2 outline-offset-4 outline-amber-500/60",
                  dollDrag.drag?.off && dollDrag.drag.over && "bg-amber-900/20 outline-amber-300",
                )}
              >
                <EquipmentChips
                  equipment={sheet.equipment}
                  extra={(index) => {
                    const item = sheet.equipment[index];
                    return item ? itemStatus(t, sheet, item).charges : null;
                  }}
                  grab={(index) => dropPlace(sheet.equipment[index]) !== null}
                />
              </div>
              {dollDrag.drag && carried ? (
                <DollDragGhost
                  x={dollDrag.drag.x}
                  y={dollDrag.drag.y}
                  over={dollDrag.drag.over}
                  icon={inventoryItemIcon(carried)}
                  label={carriedItemLabel(carried, locale)}
                />
              ) : null}
              {(mine || corrects) && wearable.length ? (
                <div className="reveal mt-2 space-y-1">
                  <p className="text-[11px] text-stone-500">
                    {t("Worn gear sets {whose} AC ({ac}).", {
                      whose: mine ? t("your", { context: "table.sheet.acYours" }) : t("their"),
                      ac: sheet.acOverride ? t("pinned by hand") : localizeAcParts(armor.parts, t, locale).join(" + "),
                    })}{" "}
                    {t("Attuned {count}/{max}", { count: attunedCount, max: attunementSlotsFor(sheet) })}.
                  </p>
                  {magic.sources.length ? (
                    <p className="reveal text-[11px] text-sky-400/80">
                      {t("Active magic:")}{" "}
                      {[
                        magic.acBonus ? `+${magic.acBonus} AC` : null,
                        magic.saveBonus ? `+${magic.saveBonus} saves` : null,
                        ...Object.entries(magic.abilitySet).map(
                          ([ability, score]) => `${ability.toUpperCase()} ${score}`,
                        ),
                        magic.resistances.length ? `resist ${magic.resistances.join(", ")}` : null,
                      ]
                        .filter(Boolean)
                        .join(" \u00b7 ") || "worn"}
                    </p>
                  ) : null}
                  <SheetPaperdoll
                    sheet={sheet}
                    armor={armor}
                    mine={mine}
                    corrects={corrects}
                    inCombat={inCombat}
                    myTurn={myTurn}
                    dead={dead}
                    busy={busy}
                    pending={pendingAsk}
                    onPending={setPendingAsk}
                    onGear={(gear) => void adjustUsage({ gear }, "gear")}
                    drag={dollDrag.drag}
                    canDrag={sheet.equipment.some((item) => dropPlace(item) !== null || liftPlace(item) !== null)}
                    lifts={(item) => liftPlace(item) !== null}
                    dragSource={dollDrag.dollSource}
                  />
                  {refusal?.at === "gear" ? (
                    <p role="alert" className="reveal text-[11px] text-amber-300">
                      {refusal.text}
                    </p>
                  ) : null}
                  {timeNote ? (
                    <p key={timeNote} role="status" className="animate-fade-up text-[11px] text-sky-200/90">
                      {timeNote}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </SheetBlock>
          ) : null}

          {evolvingItems ? <SheetItemMagic sheet={sheet} steersStory={steersStory} className="mt-4" /> : null}

          {owedChoices(sheet).length ? (
            <SheetBlock className="mt-4" title={t("Choices owed")}>
              <OwedPicks sheet={sheet} mine={mine} />
            </SheetBlock>
          ) : null}
          {sheet.features.length ? (
            <SheetBlock className="mt-4" title={t("Features and traits")}>
              <FeatureChips
                holder={sheet}
                features={sheet.features}
                classId={sheet.class}
                subclass={sheet.subclass}
                background={sheet.background}
                raceId={sheet.race}
              />
              <FeatureChoicePicker sheet={sheet} mine={mine} inCombat={inCombat} />
            </SheetBlock>
          ) : null}

          {sheet.feats.length ? (
            <SheetBlock className="mt-4" title={t("Feats")}>
              <FeatChips holder={sheet} feats={sheet.feats} extraFeats={sheet.extraFeats} classId={sheet.class} subclass={sheet.subclass} />
            </SheetBlock>
          ) : null}

          {/* How they look, as the GM reads it (issue 1238): a human GM at
              the console and the party see what the AI GM is told. */}
          {sheet.appearance ? (
            <SheetBlock className="mt-4" title={t("Appearance")}>
              <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-stone-300">{sheet.appearance}</p>
            </SheetBlock>
          ) : null}

          {sheet.backstory ? (
            <SheetBlock className="mt-4" title={t("Backstory", { context: "table.sheet.backstory" })}>
              <p className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-stone-300">{sheet.backstory}</p>
            </SheetBlock>
          ) : null}

          <SheetFaith sheet={sheet} mine={mine} steersStory={steersStory} />

          <SheetPersonality sheet={sheet} mine={mine} />

          {sheet.isCompanion ? null : <StoryHopes sheet={sheet} mine={mine} />}

          <SheetTallies sheet={sheet} />

          {mine && sheet.notes ? (
            <SheetBlock className="mt-4" title={t("Notes")} aside={t("only you see these")}>
              <p className="whitespace-pre-wrap text-xs text-stone-300">{sheet.notes}</p>
            </SheetBlock>
          ) : null}

          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={shareCharacter} className={ui.btnSmall} title={t("Make a picture of this character to post or send")}>
              <Share2 className="size-3.5" /> {t("Share")}
            </button>
            <button
              type="button"
              onClick={() =>
                share({
                  kind: "file",
                  label: sheet.name,
                  extension: "pdf",
                  make: () => characterSheetPdfBlob(sheet),
                  campaignId: where?.campaignId,
                })
              }
              className={ui.btnSmall}
              title={t("Send this character sheet's PDF to another app or your Discord")}
            >
              <Share2 className="size-3.5" /> {t("Share PDF")}
            </button>
            <button
              type="button"
              onClick={() => preview(sheet.name, () => characterSheetPdf(sheet))}
              className={ui.btnSmall}
              title={t("Download this character sheet as a fillable PDF")}
            >
              <FileDown className="size-3.5" /> {t("Download PDF", { context: "table.sheet.pdf" })}
            </button>
            {steersStory && onAdjust ? (
              <button
                type="button"
                onClick={onAdjust}
                className={ui.btnSmall}
                title={t("Party lead: correct this character's stats, items, and spells")}
              >
                <Wrench className="size-3.5" /> {t("Adjust")}
              </button>
            ) : null}
          </div>
          {shareDialog}
          {pdfDialog}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
