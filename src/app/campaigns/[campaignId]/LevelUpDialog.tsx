"use client";

import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { capitalized, levelUpCard } from "@/lib/share/specs-logic";
import { classLabelOf } from "@/lib/classes/class-spell-list";
import { characterPlaceholder } from "@/lib/placeholders";
import { splitToolGrants } from "@/lib/srd/tool-choices";
import {
  classFeaturesFor,
  subclassCastingProfileFor,
  subclassExpandedSpellsFor,
  subclassSpellListsFor,
} from "@/lib/srd/features";
import * as Dialog from "@radix-ui/react-dialog";
import { returnFocus } from "@/components/ui/return-focus";
import { ChevronDown, Dices, Loader2, Search, Share2, Sparkles, X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { InfoButton, InfoChipList } from "@/components/ui/InfoDialog";
import { contentSlug, describeFeature, describeSkill } from "@/lib/help";
import { useClassFeatureText } from "@/lib/classes/use-feature-text";
import { settingClassIds, splitBySetting } from "@/lib/classes";
import type { Genre } from "@/lib/schemas/game-settings";
import { ui } from "@/lib/ui";
import {
  findOptionByFeatureName,
  openOptionSlots,
  optionFeatureName,
  optionKindRule,
  optionPicksSpells,
  optionReqProblem,
  optionReqWords,
  optionSlotsFor,
  slotTakes,
  type OptionSlot,
} from "@/lib/srd/options";
import {
  ALL_CLASSES,
  SRD_SKILLS,
  XP_THRESHOLDS,
  abilityMod,
  findClass,
  findSkill,
  levelForXp,
} from "@/lib/srd";
import { asiLevelsFor } from "@/lib/srd/asi";
import { asiOwed } from "@/lib/srd/asi-ledger";
import { subclassOwed } from "@/lib/srd/owed-choices";
import { fixedDieValue, type HpMethod } from "@/lib/srd/hit-points";
import {
  MULTICLASS_CAP,
  canMulticlassInto,
  classListFor,
  describeGrant,
  describePrereq,
  multiclassGrantsFor,
} from "@/lib/srd/multiclass";
import {
  populateFeaturesForClasses,
  subclassBlurb,
  subclassLevelFor,
  subclassNamesFor,
  subclassSpellsFor,
} from "@/lib/srd/features";
import {
  chosenFightingStyles,
  featStyleSlotFeatures,
  fightingStyleChoices,
  fightingStyleFeatureName,
  fightingStyleSlots,
  type FightingStyleId,
} from "@/lib/srd/feature-effects";
import { countingScores, spellStyleFor, spellbookAllowance } from "@/lib/srd/spell-prep";
import { arcanumName, arcanumSplit, mysticArcanumLevels } from "@/lib/srd/mystic-arcanum";
import { isThirdCaster, thirdCasterRequiredCantrip } from "@/lib/srd/third-caster";
import {
  abilitiesAfterLevel,
  casterPreview,
  expertiseOpen,
  freeCantripsIn,
  levelUpHpPreview,
  thirdCasterPickRefusal,
} from "./level-up-preview";
import { MaterialNote } from "@/components/sheet/MaterialNote";
import { SpellBook, type SpellTile } from "@/components/sheet/SpellBook";
import { AnyListSpellGroup } from "@/components/sheet/AnyListSpellGroup";
import { classSpellGrants } from "@/lib/srd/class-spell-grants";
import { ANY_SPELL_LIST, useSpellPool, useWiderSpellPool } from "@/components/sheet/useSpellPool";
import { anyListPickRefusal, anyListTiles, offListHeld, spellPickRooms } from "@/lib/srd/any-list-picks-logic";
import { spellLevelOf } from "@/lib/srd/spell-lists";
import AsiFeatEditor from "@/app/characters/builder/AsiFeatEditor";
import { useFeatDescs } from "@/app/characters/builder/useFeatDescs";
import { authoredFeatDesc, featAbilityIncrease } from "@/lib/srd/feat-effects";
import { heldFeatSpellNames } from "@/lib/srd/feat-spells";
import { featGrantSpec, featOwed, type FeatChoices, type FeatPicks } from "@/lib/srd/feat-grants";
import { grantsForHeldTraining, subclassGrants } from "@/lib/srd/subclass-training";
import { expertiseOptionsAfter, sheetSpellbook } from "@/lib/srd/owed-picks-logic";
import { subclassChoiceSlots } from "@/lib/srd/subclass-choice-picks";
import { parseSubclassChoicePick, subclassChoicePickName } from "@/lib/content/subclass-choices";
import { SubclassChoicePick } from "@/app/campaigns/[campaignId]/SubclassChoicePick";
import FeatChoicesFields from "@/app/characters/builder/FeatChoicesFields";
import { useArchetypeOptions, useWorldPack } from "@/app/characters/builder/useBuilderOptions";
import { TableScopeNote } from "@/app/characters/builder/TableScopeNote";
import type { AsiChoice, CharacterSheet } from "@/lib/schemas/sheet";
import { nameSearch, textKey } from "@/lib/language/text-logic";
import { levelUpChangeOffers, type LevelUpChange } from "@/lib/srd/level-up-changes";
import { sheetCantrips } from "@/lib/srd/owed-picks-logic";
import { LevelUpChangePick } from "./LevelUpChangePick";
import { bundledSwapSpells, originSwapOffer, originSwapRequest } from "@/lib/dm/ar-ws-origin-swap";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { featChoice, withFeatChoice } from "@/lib/schemas/sheet";
import { workshopClassList } from "@/lib/classes/workshop-registry";
import { useLocale, useT, useTp } from "@/lib/locale";
import { contentName } from "@/lib/content/names";


// Guided level-up, one level at a time. The dialog gathers the CHOICES the
// rules leave to the player (the class taking the level, an Ability Score
// Improvement or feat the class owes, a subclass at the class's subclass
// level, expertise, a fighting style or other class pick, new spells) and the
// server builds the level from them (src/lib/srd/level-up.ts): hit points by
// the table's method, features, slots and counters. What the server answers
// (the hit points gained, the die it rolled) is shown before the dialog
// closes, and a refusal is shown in its words.
export function LevelUpDialog({
  campaignId,
  sheet,
  multiclassAllowed = true,
  hpMethod = "average",
  genre,
  worldPack,
  onDone,
}: {
  campaignId: string;
  sheet: CharacterSheet;
  // The level on offer. A level-up takes the next level only; the dialog
  // opens again for the one after.
  targetLevel?: number;
  // Campaign setting: offers the class step's new-class options only when
  // the table allows multiclassing (already-split sheets keep theirs).
  multiclassAllowed?: boolean;
  // The table's hit point method (a campaign setting).
  hpMethod?: HpMethod;
  // The campaign's genre and world pack: the new classes its setting offers
  // lead the multiclass list, the rest fold under "Other settings" (issue
  // #433). Absent: one list.
  genre?: Genre;
  worldPack?: string;
  onDone: () => void;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();
  // Held from the moment the dialog opens: the sheet the server sends back
  // after the level is already at it.
  const [startLevel] = useState(sheet.level);
  const targetLevel = Math.min(20, startLevel + 1);
  // Under "rolled" the player may still take the fixed value; the server
  // rolls the die otherwise.
  const [hpChoice, setHpChoice] = useState<"roll" | "average">("roll");
  // The server's answer to a level taken: shown before the dialog closes.
  const [result, setResult] = useState<{
    hpGained: number;
    rolled: number | null;
    die: number;
    classLine: string;
  } | null>(null);
  // A caster who knows their spells may give one up for another.
  const [forgetPick, setForgetPick] = useState("");
  // Or a sorcerer origin's own spell replaced under its feature's rule: the
  // request carries one levelUpForget, so it is one or the other.
  const [originPick, setOriginPick] = useState<LevelUpChange | null>(null);
  // How many cantrips the character's species gave, as the server counts
  // them: a homebrew species' are on no list here, and a table's sheet keeps
  // the race's features but not its picks, so the class's new cantrips were
  // short by that many. Until the route answers, the bundled races' count.
  const [speciesCantrips, setSpeciesCantrips] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/sheet/level-up`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { racialCantripChoice?: unknown } | null) => {
        if (!cancelled && typeof data?.racialCantripChoice === "number") setSpeciesCantrips(data.racialCantripChoice);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [campaignId]);
  const [asiChoices, setAsiChoices] = useState<Array<AsiChoice | null>>([]);
  // The picks a feat taken this level leaves open (Linguist's languages),
  // by feat name; the server applies them (src/lib/srd/feat-grants.ts).
  const [featChoices, setFeatChoices] = useState<FeatChoices>({});
  const featsPicked = asiChoices.flatMap((choice) => (choice?.mode === "feat" ? [choice.feat] : []));
  // The feats already held too, for the spells they teach (grantedFree).
  const featDescs = useFeatDescs([...(sheet.feats ?? []), ...featsPicked]);
  const featDescOf = (name: string) => featDescs[textKey(name)] ?? authoredFeatDesc(name) ?? "";
  const featSpecOf = (name: string) => featGrantSpec(featDescOf(name));
  // A half-feat with a choice of score raises the first it offers when the
  // player left the choice (a content pack feat's text arrives after the
  // pick; the editor shows that same first score).
  const settled = (choice: AsiChoice): AsiChoice => {
    if (choice.mode !== "feat" || choice.ability) {
      return choice;
    }
    const from = featAbilityIncrease(choice.feat, featDescOf(choice.feat))?.from ?? [];
    return from.length > 1 ? { ...choice, ability: from[0] } : choice;
  };
  const setFeatPicks = (feat: string, picks: FeatPicks) =>
    setFeatChoices((current) => withFeatChoice(current, feat, picks));
  // The feats' picks, and those of a subclass grant arriving now (both are
  // keyed by name in featChoices).
  const picksSentFor = (names: string[]) => Object.fromEntries(
    names
      .map((feat) => [feat, featChoice(featChoices, feat)] as const)
      .filter((entry): entry is readonly [string, FeatPicks] => Boolean(entry[1])),
  );
  const featPicksOpen = featsPicked.some((feat) => featOwed(feat, featSpecOf(feat), featChoice(featChoices, feat)));
  const [subclassChoice, setSubclassChoice] = useState("");
  const [expertisePicks, setExpertisePicks] = useState<string[]>([]);
  const [spellPicks, setSpellPicks] = useState<string[]>([]);
  // Cantrips picked this level, kept apart: they have their own allowance.
  const [cantripPicks, setCantripPicks] = useState<string[]>([]);
  // Picks from any class's list (Magical Secrets, the Book of Shadows), in
  // the order made: their own group, with their own number.
  const [anyPicks, setAnyPicks] = useState<string[]>([]);
  const [anyNote, setAnyNote] = useState("");
  const [stylePicks, setStylePicks] = useState<FightingStyleId[]>([]);
  const [spellNote, setSpellNote] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Which class takes the level: an existing one advances, or an eligible
  // new class starts at 1 (multiclassing). Defaults to the primary class so
  // single-class characters keep their one-click flow.
  const classList = useMemo(() => classListFor(sheet), [sheet]);
  const [classChoice, setClassChoice] = useState(classList[0].id);
  // A genre class's feature text arrives on demand (issue 411).
  useClassFeatureText([classChoice]);
  const [skillPick, setSkillPick] = useState("");
  const [toolPicks, setToolPicks] = useState<string[]>([]);

  const levelsGained = 1;
  const chosenEntry = classList.find(
    (entry) => entry.id.toLowerCase() === classChoice.toLowerCase(),
  );
  const chosenKlass = findClass(classChoice);
  const isNewClass = !chosenEntry;
  const classLevelAfter = (chosenEntry?.level ?? 0) + levelsGained;
  // Anything beyond leveling a lone class in place goes through the
  // server's multiclass path (levelUpClass + server-built class array).
  const isMulticlassPath = (sheet.classes?.length ?? 0) > 0 || isNewClass;
  const nextClasses = useMemo(() => {
    const next = classList.map((entry) => ({ ...entry }));
    const mine = next.find((entry) => entry.id.toLowerCase() === classChoice.toLowerCase());
    if (mine) {
      mine.level += levelsGained;
    } else {
      next.push({ id: classChoice, subclass: "", level: levelsGained });
    }
    return next;
  }, [classList, classChoice, levelsGained]);

  // Eligible-first list of classes the character could multiclass into.
  const newClassOptions = useMemo(() => {
    if (!multiclassAllowed || classList.length >= MULTICLASS_CAP) {
      return [];
    }
    // The table's workshop classes beside the rest (the campaign snapshot's).
    return [...ALL_CLASSES, ...workshopClassList().map((def) => def.klass)].filter(
      (candidate) => !classList.some((entry) => entry.id.toLowerCase() === candidate.id),
    )
      .map((candidate) => ({ option: candidate, check: canMulticlassInto(sheet, candidate.id) }))
      .sort((a, b) => Number(b.check.ok) - Number(a.check.ok));
  }, [classList, sheet, multiclassAllowed]);
  const needsClassStep = classList.length > 1 || newClassOptions.some((entry) => entry.check.ok);
  // The setting's classes first, the rest folded; a search looks through
  // both (issue #433). The same rule keeps AI companions in setting
  // (src/lib/classes/index.ts settingClassIds).
  const pack = useWorldPack(worldPack || undefined);
  const [classQuery, setClassQuery] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const classGroups = useMemo(() => {
    const ids = genre ? settingClassIds(genre, (pack?.classes ?? []).map((entry) => entry.id)) : [];
    const query = textKey(classQuery.trim());
    const found = nameSearch(classQuery);
    const matching = newClassOptions.filter(({ option }) => found(option.name) !== null);
    const split = splitBySetting(
      matching.map((entry) => ({ ...entry, id: entry.option.id })),
      ids,
    );
    return { ...split, label: pack?.classes.length ? t("Callings of {pack}", { pack: pack.name, context: "table.levelup.packClasses" }) : t("Recommended for this setting"), query };
  }, [genre, pack, classQuery, newClassOptions]);
  const classListId = useId();

  // What this host's code has (src/lib/capabilities.ts SERVER_FEATURES).
  const capabilities = useCapabilities();
  // Some multiclass grants include one class-skill pick (rogue, ranger,
  // bard); offered right in the class step and validated server-side.
  const chosenGrant = isNewClass ? multiclassGrantsFor(classChoice) : null;
  const skillOptions = chosenGrant?.skillChoice
    ? (chosenGrant.skillChoice.from.length
        ? chosenGrant.skillChoice.from
        : SRD_SKILLS.map((skill) => skill.id)
      ).filter((id) => !sheet.proficiencies.skills.includes(id))
    : [];
  const needsSkillPick = skillOptions.length > 0;
  // A tool the grant leaves to the player (a bard's one musical instrument),
  // named here as the server asks (src/lib/srd/level-up.ts levelUpTools).
  const toolChoicesOpen = chosenGrant ? splitToolGrants(chosenGrant.tools).choices : [];
  const toolCount = toolChoicesOpen.reduce((sum, choice) => sum + choice.count, 0);
  const toolOptions = [...new Set(toolChoicesOpen.flatMap((choice) => choice.from))].filter(
    (tool) => !(sheet.proficiencies.tools ?? []).some((held) => textKey(held) === textKey(tool)),
  );
  // An older host drops the pick unread (src/lib/capabilities.ts).
  const needsToolPick = toolCount > 0 && toolOptions.length > 0 && hostOffers(capabilities, "multiclassTools");

  // Picking a subclass keeps only the option picks it has slots for: three
  // Battle Master maneuvers do not survive a switch to Champion, and the
  // fighting styles are asked again since the subclass decides how many.
  function chooseSubclass(name: string) {
    setSubclassChoice(name);
    setStylePicks([]);
    setOptionPicks((current) =>
      current.filter((pick) => {
        const option = findOptionByFeatureName(pick);
        return (
          option !== null &&
          optionSlotsFor(classChoice, name, classLevelAfter, option.k, classFeaturesFor(classChoice, name, classLevelAfter)) > 0
        );
      }),
    );
  }

  function resetClassPicks() {
    setSubclassChoice("");
    setExpertisePicks([]);
    setSpellPicks([]);
    setCantripPicks([]);
    setAnyPicks([]);
    setStylePicks([]);
    setOptionPicks([]);
    setSkillPick("");
    setToolPicks([]);
    setAsiChoices([]);
    setForgetPick("");
    setOriginPick(null);
  }

  const klass = chosenKlass ?? findClass(sheet.class);
  const hitDie = chosenKlass?.hitDie ?? Number(sheet.hitDice.die.replace("d", "")) ?? 8;
  // The scores after this level's improvements (and Primal Champion at
  // barbarian 20), as the server applies them before it counts hit points
  // and the spell allowance (U:UB5, UB6).
  const pickedChoices = asiChoices.filter((choice): choice is AsiChoice => choice !== null).map(settled);
  const after = abilitiesAfterLevel(sheet, pickedChoices, { id: classChoice, level: classLevelAfter }, featDescOf);
  const conMod = abilityMod(after.abilities.con);

  // The improvements the class list earns at the new level, less those the
  // sheet has taken: a fighter's 6th, a rogue's 10th, and an improvement an
  // older character is owed by the per-class table. Counted by CLASS level.
  const asiOwedNow = asiOwed(sheet, nextClasses);
  const asiLevels = asiLevelsFor(classChoice)
    .filter((level) => level <= classLevelAfter)
    .slice(-Math.max(1, asiOwedNow));
  while (asiOwedNow && asiLevels.length < asiOwedNow) {
    asiLevels.unshift(asiLevels[0] ?? classLevelAfter);
  }
  if (!asiOwedNow) {
    asiLevels.length = 0;
  }

  // Expertise: rogue 1/6 and bard 3/10 double proficiency in two skills
  // each; the step appears when the new level grants unspent picks. Scales
  // by the chosen class's own level, so a rogue dip never grants bard picks.
  const currentExpertise = sheet.proficiencies.expertise ?? [];
  // Summed over every class the character holds, as the server sums it
  // (U:UB4): a rogue 6 taking bard 3 has bard's two on top of the rogue's.
  const expertiseToPick = expertiseOpen(sheet, nextClasses);
  // What the picks may double is read once this level's training is known
  // (expertiseOptionsAfter, below the subclass's training).

  // Fighting styles: the class grants the slot, the player picks which one,
  // and the pick is stored as a "choice"-sourced feature the regrant keeps.
  // Independent of the subclass, so it can be resolved before one is chosen.
  // A Swords bard's slot allows only some styles (fightingStyleChoices).
  const featuresAfter = populateFeaturesForClasses(sheet.features, nextClasses, sheet.race);
  // A feat held or taken now opens one more slot (Fighting Initiate), asked
  // here as a class's is.
  const styleSources = [...featuresAfter, ...featStyleSlotFeatures([...(sheet.feats ?? []), ...featsPicked])];
  const styleSlots = fightingStyleSlots(styleSources);
  const currentStyles = chosenFightingStyles(sheet.features);
  const stylesToPick = Math.max(0, styleSlots - currentStyles.length);
  const needsStyle = stylesToPick > 0;
  const styleOptions = fightingStyleChoices(styleSources).filter(
    (style) => !currentStyles.some((name) => textKey(name) === textKey(style.name)),
  );

  // Pick-lists that gained slots at this level: invocations, maneuvers,
  // metamagic, pact boons, infusions, runes, disciplines. Uses the subclass
  // being chosen this level-up if there is one, so a fighter who picks Battle
  // Master here is offered maneuvers in the same flow.
  const [optionPicks, setOptionPicks] = useState<string[]>([]);
  // The held choices this level changes, one per offer (level-up-changes.ts).
  const [changes, setChanges] = useState<Record<string, LevelUpChange>>({});
  const subclassLevel = subclassLevelFor(classChoice);
  const entrySubclass = chosenEntry?.subclass ?? "";
  const needsSubclass = subclassOwed({ id: classChoice, subclass: entrySubclass }, classLevelAfter);
  const builtInSubclasses = subclassNamesFor(classChoice);
  // Fetched for the class levelled either way: a workshop or pack subclass
  // the sheet already holds has its features in these rows, and the preview
  // below grants them from here (src/lib/srd/features.ts browser extras).
  const subclassList = useArchetypeOptions(entrySubclass.trim() || needsSubclass ? classChoice : "");
  const archetypes = needsSubclass ? subclassList.archetypes : [];
  // The subclasses with real feature tables come first; content-pack
  // archetypes are prose only and fill in behind them.
  const subclassOptions = [...builtInSubclasses];
  for (const archetype of archetypes) {
    if (!subclassOptions.some((name) => textKey(name) === textKey(archetype.name))) {
      subclassOptions.push(archetype.name);
    }
  }

  // What the class grants at its new level, the subclass picked here
  // included: a workshop subclass's Combat Superiority opens its maneuvers
  // before the sheet holds it.
  const grantedAfter = classFeaturesFor(classChoice, subclassChoice || entrySubclass, classLevelAfter).map((feature) => ({
    ...feature,
    classId: classChoice,
  }));
  const openSlots = openOptionSlots({
    classId: classChoice,
    subclass: subclassChoice || entrySubclass,
    level: classLevelAfter,
    features: [...sheet.features, ...grantedAfter, ...optionPicks.map((name) => ({ name }))],
    feats: [...sheet.feats, ...featsPicked],
    // Spell Mastery and Signature Spells pick from the spellbook, the spells
    // written with this level included (the route checks the same book).
    spellbook: [...sheetSpellbook(sheet), ...spellPicks],
  });
  // Why an option is not open yet (a level not reached, an option of its
  // pool not taken, a spell not known), as the level-up's PATCH will judge
  // it: the option shows locked with its reason rather than being refused
  // when the level is taken.
  const reqFacts = {
    classLevel: (id: string) => nextClasses.find((entry) => textKey(entry.id) === textKey(id))?.level ?? 0,
    features: [...sheet.features, ...grantedAfter, ...optionPicks.map((name) => ({ name }))],
    cantrips: sheetCantrips(sheet),
    classes: nextClasses.map((entry) => ({ id: entry.id, subclass: textKey(entry.id) === textKey(classChoice) ? subclassChoice || entrySubclass : entry.subclass })),
  };
  // A workshop subclass's own choice due at this class level and not on the
  // sheet (issue #833): a bloodline, an element, one option each.
  const choicesDue = subclassChoiceSlots(
    [{ id: classChoice, subclass: subclassChoice || entrySubclass, level: classLevelAfter }],
    sheet.features,
  ).filter((slot) => !slot.chosen);
  const choicePicked = (label: string) => optionPicks.find((pick) => textKey(parseSubclassChoicePick(pick)?.label ?? "") === textKey(label));
  // An older host drops levelUpChanges unread: the picks show only where it reads them.
  const changesHeard = hostOffers(capabilities, "levelUpChanges");
  const changeOffers = useMemo(
    () =>
      !changesHeard ? [] : levelUpChangeOffers(sheet, classChoice, {
        classLevel: (id) => nextClasses.find((entry) => textKey(entry.id) === textKey(id))?.level ?? 0,
        cantrips: sheetCantrips(sheet),
      }),
    [sheet, classChoice, nextClasses, changesHeard],
  );
  const changesSent = Object.values(changes).filter((change) => change.to);
  const needsOptions = openSlots.some((slot) => slot.remaining > 0) || choicesDue.length > 0 || changeOffers.length > 0;

  function pickChoice(label: string, name: string) {
    const featureName = subclassChoicePickName(label, { name });
    setOptionPicks((current) => {
      const others = current.filter((entry) => textKey(parseSubclassChoicePick(entry)?.label ?? "") !== textKey(label));
      return current.includes(featureName) ? others : [...others, featureName];
    });
  }

  function toggleOption(slot: OptionSlot, name: string) {
    const featureName = optionFeatureName(slot.kind, name);
    setOptionPicks((current) => {
      if (current.includes(featureName)) {
        return current.filter((entry) => entry !== featureName);
      }
      // A favored enemy's humanoid race is half a pick (options.ts slotTakes).
      const option = slot.options.find((entry) => entry.n === name);
      return option && slotTakes(slot, option) ? [...current, featureName] : current;
    });
  }

  // Spellcasting for the CHOSEN class: on the multiclass path each caster
  // class keeps its own list, so the picker reads (and the server writes)
  // that class's entry rather than the legacy shared fields.
  const casterEntry = sheet.spellcasting?.casters?.find(
    (caster) => caster.classId.toLowerCase() === classChoice.toLowerCase(),
  );
  const effectiveSubclass = subclassChoice || entrySubclass;
  const progression =
    subclassCastingProfileFor(classChoice, effectiveSubclass) ??
    casterEntry?.progression ??
    (sheet.spellcasting?.casters?.length ? undefined : sheet.spellcasting?.progression);
  // The chosen class's casting at its new level, from the engine's tables:
  // an Eldritch Knight or Arcane Trickster casts from the wizard's list
  // (U:UB1), which the class row alone (no spell ability) never showed.
  const caster = casterPreview({
    classId: classChoice,
    subclass: effectiveSubclass,
    progression,
    level: classLevelAfter,
    // A worn Headband of Intellect's 19 counts (spell-prep.ts countingScores).
    abilitiesAfter: countingScores(sheet, after.abilities),
  });
  const showSpells = caster.casts || (!isMulticlassPath && Boolean(sheet.spellcasting));
  // Magical Secrets, the Book of Shadows and Pact of the Chain's find
  // familiar, read from the sheet's features, the class's at its new level
  // and the picks made here (a pact boon chosen at warlock 3), as the
  // level-up route reads them (src/lib/srd/class-spell-grants.ts).
  // One memo over props, state and plain values, as spellWider below is: the
  // same calls fed by the render's own arrays kept the React Compiler from
  // keeping the dialog's other memos.
  const { spellGrants, grantsBefore } = useMemo(() => {
    const features = [
      ...sheet.features,
      ...classFeaturesFor(classChoice, effectiveSubclass, classLevelAfter),
      ...optionPicks.map((name) => ({ name })),
    ];
    // The subclass the class held before this level, as the route reads it.
    const heldSubclass = classList.find((entry) => textKey(entry.id) === textKey(classChoice))?.subclass ?? "";
    return {
      spellGrants: classSpellGrants({ classId: classChoice, level: classLevelAfter, subclass: effectiveSubclass, features }),
      grantsBefore: classSpellGrants({ classId: classChoice, level: classLevelAfter - 1, subclass: heldSubclass, features }),
    };
  }, [sheet.features, classList, classChoice, effectiveSubclass, classLevelAfter, optionPicks]);
  // The hit points, the per-level bonuses and Draconic Resilience included.
  const classesAfter = nextClasses.map((entry) =>
    entry.id.toLowerCase() === classChoice.toLowerCase()
      ? { ...entry, subclass: effectiveSubclass || entry.subclass }
      : entry,
  );
  const hpPreview = levelUpHpPreview({
    t,
    sheet,
    hitDie,
    method: hpMethod,
    abilitiesAfter: after.abilities,
    featsAfter: after.feats,
    classesAfter,
    targetLevel,
  });
  const fixedGain = hpPreview.fixed;

  // What a subclass trains the character in that arrives with this level
  // (issue 251): the subclass chosen now (a Life Domain's heavy armor, a
  // Lore bard's three skills) or a feature at the class's new level. The
  // fixed grants are said; the picks are asked for, and the server refuses
  // the level without them.
  const trainingBefore = useMemo(
    () => new Set(subclassGrants(classList, undefined, sheet.features).map((grant) => `${grant.classId}|${textKey(grant.name)}`)),
    [classList, sheet.features],
  );
  // A skill or language already held becomes a pick (Royal Envoy). A
  // workshop choice made here trains in its option's (issue #833).
  // An option swapped at this level (levelUpChanges) brings its own and takes
  // the old one's away, as the server applies the swap first (issue #1769).
  const swappedFrom = new Set(changesSent.map((change) => textKey(change.from)));
  // An older host drops a ritual book's picks unread.
  const ritualsHeard = hostOffers(capabilities, "ritualBookPicks");
  const freshGrants = (features: Array<{ name: string }>) =>
    subclassGrants(classesAfter, undefined, features).filter(
      (grant) => !trainingBefore.has(`${grant.classId}|${textKey(grant.name)}`) && (ritualsHeard || !grant.spec.taught.ritualBook),
    );
  const freshTraining = grantsForHeldTraining(
    freshGrants([
      ...sheet.features.filter((feature) => !swappedFrom.has(textKey(feature.name))),
      ...[...changesSent.map((change) => change.to), ...optionPicks].map((name) => ({ name, source: "choice" as const })),
    ]),
    sheet.proficiencies,
  );
  // What an option picked or swapped here brings has its own step after the
  // options: put in the step before them, it took the place of the step the
  // player was on.
  const levelsOwn = new Set(freshGrants(sheet.features).map((grant) => textKey(grant.name)));
  const levelTraining = freshTraining.filter((grant) => levelsOwn.has(textKey(grant.name)));
  const optionTraining = freshTraining.filter((grant) => !levelsOwn.has(textKey(grant.name)));
  const grantOpen = (grant: (typeof freshTraining)[number]) => featOwed(grant.name, grant.spec, featChoice(featChoices, grant.name));
  // Every skill held once the level is taken, the ones this level brings
  // among them (a Lore bard's college skills at 3rd, a new rogue's skill and
  // thieves' tools), as the server judges the picks; a rogue may take
  // thieves' tools in place of a skill (features.ts). The step comes after
  // the training, so those are picked first, and a pick whose skill was
  // taken back there is not sent.
  const expertiseOptions = expertiseOptionsAfter({
    sheet,
    classesAfter: nextClasses,
    ...(chosenGrant ? { newClass: { skill: skillPick, tools: chosenGrant.tools } } : {}),
    feats: featsPicked.map((name) => ({ name, desc: featDescOf(name) })),
    training: freshTraining,
    choices: featChoices,
  });
  const expertiseLive = expertisePicks.filter((skill) => expertiseOptions.includes(skill));
  const needsExpertise = expertiseToPick > 0 && expertiseOptions.length > 0;
  const steps = [
    ...(needsClassStep ? ["class"] : []),
    "hp",
    ...(asiLevels.length ? ["asi"] : []),
    ...(needsStyle ? ["style"] : []),
    ...(needsSubclass ? ["subclass"] : []),
    ...(levelTraining.length ? ["training"] : []),
    ...(needsExpertise ? ["expertise"] : []),
    ...(needsOptions ? ["options"] : []),
    ...(optionTraining.length ? ["optionTraining"] : []),
    ...(showSpells ? ["spells"] : []),
  ];
  const step = steps[stepIndex];
  const stepTraining = step === "training" ? levelTraining : step === "optionTraining" ? optionTraining : [];
  const lastStep = stepIndex === steps.length - 1;

  const newFeatureNames = useMemo(() => {
    const current = new Set(sheet.features.map((feature) => textKey(feature.name)));
    const withSubclass = nextClasses.map((entry) =>
      entry.id.toLowerCase() === classChoice.toLowerCase()
        ? { ...entry, subclass: subclassChoice || entry.subclass }
        : entry,
    );
    return populateFeaturesForClasses(sheet.features, withSubclass, sheet.race)
      .filter((feature) => !current.has(textKey(feature.name)))
      .map((feature) => feature.name);
  }, [sheet.features, nextClasses, classChoice, subclassChoice, sheet.race]);

  // The class's real spell list at the levels this character can now cast,
  // so nobody has to know 5e spell lists by heart. Multiclass, per RAW: the
  // learnable levels come from the class's OWN table at its class level.
  const maxCastable = caster.maxLevel || null;

  // The class's whole list up to what it can now cast (the old search
  // stopped at sixty rows, cantrips first, which could leave a wizard with
  // nothing but cantrips to look at).
  // What the subclass adds to the list: a warlock patron's expanded spells
  // (a genie's kind's by the sheet's choice), a Divine Soul's cleric list.
  const spellWider = useMemo(
    () => ({
      spells: subclassExpandedSpellsFor(classChoice, effectiveSubclass, classLevelAfter, undefined, sheet.features),
      lists: subclassSpellListsFor(classChoice, effectiveSubclass),
    }),
    [classChoice, effectiveSubclass, classLevelAfter, sheet.features],
  );
  const { pool: spellPool, loading: poolLoading } = useWiderSpellPool(
    caster.list,
    maxCastable ?? 0,
    step === "spells",
    spellWider,
  );

  // A wizard learns into the spellbook: two spells a level (a whole starting
  // book for a first wizard level), whatever they have prepared.
  const bookStyle = spellStyleFor(classChoice) === "spellbook";
  const knownList = useMemo(() => {
    const listOf = (entry: { known: string[]; prepared: string[]; spellbook?: string[] }) =>
      entry.known.length
        ? entry.known
        : bookStyle
          ? [...new Set([...(entry.spellbook ?? []), ...entry.prepared])]
          : entry.prepared;
    if (isMulticlassPath) {
      // The chosen class's own list; a caster class being started fresh
      // knows nothing yet. Lead-built multiclass sheets without a casters
      // array fall back to the legacy fields when leveling their first
      // caster class.
      const entry =
        casterEntry ??
        (sheet.spellcasting && !sheet.spellcasting.casters?.length && !isNewClass
          ? sheet.spellcasting
          : null);
      return entry ? listOf(entry) : [];
    }
    return sheet.spellcasting ? listOf(sheet.spellcasting) : [];
  }, [sheet.spellcasting, isMulticlassPath, casterEntry, isNewClass, bookStyle]);
  // Spells chosen for preparation that wait for the long rest. They already
  // hold a place in the allowance (the sheet's counter counts them), so the
  // picks offered here must leave room for them too.
  const pendingList = useMemo(() => {
    if (isMulticlassPath) {
      if (casterEntry) {
        return casterEntry.pending ?? [];
      }
      return sheet.spellcasting && !sheet.spellcasting.casters?.length && !isNewClass
        ? (sheet.spellcasting.pending ?? [])
        : [];
    }
    return sheet.spellcasting?.pending ?? [];
  }, [sheet.spellcasting, isMulticlassPath, casterEntry, isNewClass]);
  const cantripList = useMemo(() => {
    if (isMulticlassPath) {
      if (casterEntry) {
        return casterEntry.cantrips ?? [];
      }
      return sheet.spellcasting && !sheet.spellcasting.casters?.length && !isNewClass
        ? (sheet.spellcasting.cantrips ?? [])
        : [];
    }
    return sheet.spellcasting?.cantrips ?? [];
  }, [sheet.spellcasting, isMulticlassPath, casterEntry, isNewClass]);
  const alreadyKnown = useMemo(
    () => new Set([...knownList, ...pendingList, ...cantripList].map((name) => textKey(name))),
    [knownList, pendingList, cantripList],
  );
  // Read with the scores after this level's improvement (U:UB6).
  const allowance = showSpells ? caster.spellCap : null;
  // The subclass's always-prepared spells never count against the allowance,
  // nor does a chain warlock's find familiar, nor what the feats already
  // held teach (Fey Touched's misty step and its pick, Magic Initiate's
  // cantrips), as the route counts them (level-up-spells.ts freeSpells).
  const learnedKey = spellGrants.learned.join("|");
  // Joined, so the set below is rebuilt only when the names change.
  const featSpellKey = heldFeatSpellNames(sheet, featDescOf).join("|");
  const grantedFree = useMemo(
    () =>
      new Set(
        [
          // With a workshop choice made here: its option's spells (issue #833).
          ...subclassSpellsFor(classChoice, effectiveSubclass, classLevelAfter, undefined, [...sheet.features, ...optionPicks.map((name) => ({ name, source: "choice" as const }))]),
          ...(learnedKey ? learnedKey.split("|") : []),
          ...(featSpellKey ? featSpellKey.split("|") : []),
        ].map((name) => textKey(name)),
      ),
    [classChoice, effectiveSubclass, classLevelAfter, sheet.features, learnedKey, featSpellKey, optionPicks],
  );
  // A warlock's Mystic Arcanum: one spell of each level from 6th, learned
  // beside the spells known and never counted in them (mystic-arcanum.ts
  // arcanumSplit, as the route counts it). Its picks have their own room.
  // An older host counts an arcanum inside the spells known
  // (src/lib/capabilities.ts mysticArcanum), so there it takes a pick of the
  // column as it always did.
  const poolLevelOf = (name: string) =>
    spellPool.find((spell) => textKey(spell.name) === textKey(name))?.level ?? spellLevelOf(name);
  const arcanumHeard = hostOffers(capabilities, "mysticArcanum");
  const arcanumView = { classId: arcanumHeard ? classChoice : "", level: classLevelAfter };
  const heldArcana = arcanumSplit(arcanumView, knownList, poolLevelOf);
  const arcanumLevels = mysticArcanumLevels(arcanumView);
  const isArcanumLevel = (level: number | null) => level !== null && arcanumLevels.includes(level);
  const arcanumPickOf = (level: number) => spellPicks.find((name) => poolLevelOf(name) === level);
  const regularPicks = spellPicks.filter((name) => !isArcanumLevel(poolLevelOf(name)));
  const heldArcanumKeys = new Set(heldArcana.arcanum.map((name) => textKey(name)));
  const heldSpells = [...new Set([...knownList, ...pendingList].map((name) => textKey(name)))].filter(
    (name) => !grantedFree.has(name) && !heldArcanumKeys.has(name),
  ).length;
  const bookGain = bookStyle
    ? isNewClass
      ? spellbookAllowance(classLevelAfter)
      : 2 * levelsGained
    : null;
  // A spell given up makes room for one more. Additional Magical Secrets'
  // two spells and the Book of Shadows' three cantrips sit on top of the
  // counts, as the route counts them.
  const spellRoom =
    bookGain ??
    (allowance ? Math.max(0, allowance.count + spellGrants.extraSpells - heldSpells) + (forgetPick ? 1 : 0) : null);
  const cantripAllowance =
    showSpells && caster.cantripCap !== null ? caster.cantripCap + spellGrants.extraCantrips : null;
  // The race's cantrips (a high elf's pick, a tiefling's Thaumaturgy) are
  // known on top of the class's and leave its count alone (U:UB2), as the
  // level-up route counts them.
  const freeCantrips = freeCantripsIn(sheet, cantripList, speciesCantrips);
  const cantripRoom =
    cantripAllowance !== null
      ? Math.max(0, cantripAllowance - Math.max(0, cantripList.filter((name) => !grantedFree.has(textKey(name))).length - freeCantrips))
      : null;
  // The picks from any class's list (src/lib/srd/any-list-picks-logic.ts):
  // the spells already held off the class's list use up the features'
  // number first, the rest are a group of their own, and the class's list
  // keeps what is left of the room.
  const anyPoolWanted = step === "spells" && spellGrants.anyList > 0;
  const { pool: anyPool, loading: anyLoading } = useSpellPool(ANY_SPELL_LIST, maxCastable ?? 0, anyPoolWanted);
  const onClassList = useMemo(() => new Set(spellPool.map((spell) => textKey(spell.name))), [spellPool]);
  const keptOff = offListHeld({
    grants: spellGrants,
    cantrips: cantripList,
    spells: [...knownList, ...pendingList].filter((name) => textKey(name) !== textKey(forgetPick)),
    onList: (name) => onClassList.has(textKey(name)),
    granted: (name) => grantedFree.has(textKey(name)),
    freeCantrips,
  });
  const anyLevelOf = (name: string) =>
    anyPool.find((spell) => textKey(spell.name) === textKey(name))?.level ?? spellLevelOf(name);
  // The class's name in the group's sentences ("the bard list above").
  const ownListName = (klass?.name ?? classChoice).toLowerCase();
  const rooms = spellPickRooms({
    grants: spellGrants,
    before: grantsBefore,
    keptOff,
    spells: spellRoom ?? 0,
    cantrips: cantripRoom ?? 0,
    picks: anyPicks.map((name) => anyLevelOf(name) === 0),
    own: ownListName,
    maxLevel: maxCastable ?? 0,
    held: allowance?.label,
  });
  // The group waits for the class's list, which says what is held off it.
  const anyGroup = showSpells && !poolLoading ? rooms.group : null;
  const anyChosen = anyGroup ? anyPicks.slice(0, rooms.kept) : [];
  const anyChosenKeys = new Set(anyChosen.map((name) => textKey(name)));
  const remainingPicks = spellRoom === null || !anyGroup ? spellRoom : rooms.spells;
  const remainingCantrips = cantripRoom === null || !anyGroup ? cantripRoom : rooms.cantrips;
  const classPickKeys = new Set([...spellPicks, ...cantripPicks].map((name) => textKey(name)));
  const levelStyle = caster.style;
  // A class that prepares from its whole list leaves no spell unlearned.
  const spellsLeftOpen =
    (levelStyle !== "prepared" && (maxCastable ?? 0) > 0 && remainingPicks !== null && regularPicks.length < remainingPicks) ||
    (remainingCantrips !== null && cantripPicks.length < remainingCantrips);
  // A sorcerer origin's own spell this level may replace, offered with the
  // spells its feature's rule lets take its place, as the route judges them
  // (src/lib/dm/ar-ws-origin-swap.ts originSwapOffer). A spell already picked
  // as a new spell is no replacement: the route would read it as both.
  const originHeard = hostOffers(capabilities, "originSpellSwap");
  const originCandidates = bundledSwapSpells();
  const originOffer =
    !originHeard || !showSpells || isNewClass
      ? null
      : originSwapOffer(
          { classId: classChoice, subclass: effectiveSubclass, level: classLevelAfter, features: sheet.features },
          {
            top: maxCastable ?? 0,
            held: [...knownList, ...pendingList, ...cantripList, ...spellPicks, ...cantripPicks],
            candidates: originCandidates,
            spellOf: (name) => originCandidates.find((spell) => textKey(spell.name) === textKey(name)) ?? null,
          },
        );
  const originShown = originOffer?.kind === "replace" && originPick && originOffer.froms.includes(originPick.from) ? originPick : null;
  const originSent = originShown && (originOffer?.kind === "replace" ? originOffer.optionsFor?.[originShown.from] ?? [] : []).includes(originShown.to) ? originShown : null;
  // The spell known given up made room for one more pick; giving it back takes the room back.
  function dropForget() {
    if (forgetPick && remainingPicks !== null && regularPicks.length >= remainingPicks) {
      setSpellPicks((current) => current.slice(0, -1));
    }
    setForgetPick("");
  }
  function pickOrigin(next: LevelUpChange | null) {
    setSpellNote("");
    if (next) {
      dropForget();
    }
    setOriginPick(next);
  }
  // Why a spell not yet picked cannot be picked now: every new spell or
  // cantrip for the level is chosen, or an Eldritch Knight's or Arcane
  // Trickster's school rule (as the server judges it). `short` is the tile's
  // state line, so a full list reads as full before anyone taps; `long` is
  // the note a tap shows (issue 66).
  const schoolOf = (name: string) =>
    spellPool.find((spell) => spell.name === name)?.data?.school;
  function pickRefusal(name: string, level: number | null): { short: string; long: string } | null {
    if (anyGroup && anyChosenKeys.has(textKey(name))) {
      return {
        short: t("Chosen below"),
        long: t("{name} is already chosen under {feature}, below. Untick it there to choose it here.", { name, feature: anyGroup.feature }),
      };
    }
    if (level === 0) {
      if (remainingCantrips !== null && cantripPicks.length >= remainingCantrips) {
        return { short: t("Cantrips full", { context: "sheet.spells.cantripsFull" }), long: t("That is every new cantrip for this level. Untick one to choose {name}.", { name }) };
      }
      // An Arcane Trickster's Mage Hand: the last open cantrip is kept for
      // it (src/lib/srd/third-caster.ts thirdCasterCantripProblem).
      const named = thirdCasterRequiredCantrip(classChoice, effectiveSubclass, progression, classLevelAfter);
      const owesNamed =
        named &&
        textKey(name) !== textKey(named) &&
        ![...cantripList, ...cantripPicks].some((entry) => textKey(entry) === textKey(named));
      return owesNamed && remainingCantrips !== null && cantripPicks.length >= remainingCantrips - 1
        ? { short: t("{spell} first", { spell: contentName("spells", named, locale) }), long: t("Your subclass's Spellcasting teaches {spell}: choose it as one of the new cantrips, then {name} if there is room.", { spell: contentName("spells", named, locale), name: contentName("spells", name, locale) }) }
        : null;
    }
    if (isArcanumLevel(level) && level !== null) {
      const held = heldArcana.arcanum.find((entry) => poolLevelOf(entry) === level) ?? arcanumPickOf(level);
      return held
        ? {
            short: t("Arcanum chosen"),
            long: heldArcana.open.includes(level)
              ? t("{feature} teaches one spell of level {level}, and {spell} is yours. Untick it to choose {name}.", { feature: arcanumName(classChoice, level), level, spell: contentName("spells", held, locale), name: contentName("spells", name, locale) })
              : t("{feature} teaches one spell of level {level}, and {spell} is yours.", { feature: arcanumName(classChoice, level), level, spell: contentName("spells", held, locale) }),
          }
        : null;
    }
    if (remainingPicks !== null && regularPicks.length >= remainingPicks) {
      return { short: t("All new spells chosen"), long: t("That is every new spell for this level. Untick one to choose {name}.", { name }) };
    }
    if (!isThirdCaster(classChoice, effectiveSubclass, progression)) {
      return null;
    }
    const offSchool = thirdCasterPickRefusal({
      classId: classChoice,
      subclass: effectiveSubclass,
      progression,
      level: classLevelAfter,
      known: knownList,
      picks: spellPicks,
      adding: name,
      schoolOf,
    });
    return offSchool ? { short: t("Outside your two schools"), long: offSchool } : null;
  }
  function freeNote(name: string): string {
    return spellGrants.learned.some((entry) => textKey(entry) === textKey(name))
      ? t("Free with {from}", { from: spellGrants.learnedFrom })
      : t("Free with your subclass");
  }
  function anyRefusal(name: string, cantrip: boolean) {
    return anyGroup
      ? anyListPickRefusal(
          {
            group: anyGroup,
            picked: anyChosen.length,
            cantrip,
            cantripsOpen: (remainingCantrips ?? 0) - cantripPicks.length,
            name,
          },
          t,
        )
      : null;
  }
  // What can still be learned: the class list minus what is already held,
  // cantrips only while there is a cantrip to choose.
  const classTiles: SpellTile[] = spellPool
    .filter((spell) => !alreadyKnown.has(textKey(spell.name)))
    .filter((spell) => spell.level > 0 || Boolean(remainingCantrips))
    .map((spell) => {
      const picked =
        spell.level === 0 ? cantripPicks.includes(spell.name) : spellPicks.includes(spell.name);
      // Domain, oath and circle spells arrive on their own and cost nothing:
      // shown, locked, never a pick that eats the allowance.
      const granted = grantedFree.has(textKey(spell.name));
      return {
        name: spell.name,
        level: spell.level,
        state: granted ? ("granted" as const) : picked ? ("ready" as const) : ("available" as const),
        note: granted ? freeNote(spell.name) : picked ? t("New", { context: "table.levelup.newNote" }) : undefined,
        blocked: granted || picked ? undefined : pickRefusal(spell.name, spell.level)?.short,
        data: spell.data,
        slug: spell.slug,
        homebrew: spell.source === "homebrew",
      };
    });
  // A chain warlock's find familiar is on no warlock list: its tile is
  // added, locked, as the spell arrives with the pact (SRD 5.1, Pact of the
  // Chain: "You learn the find familiar spell").
  const learnedNew = spellGrants.learned.filter((name) => !alreadyKnown.has(textKey(name)));
  const levelUpTiles: SpellTile[] = [
    ...classTiles,
    ...learnedNew
      .filter((name) => !onClassList.has(textKey(name)))
      .map((name) => ({ name, level: spellLevelOf(name) ?? 1, state: "granted" as const, note: freeNote(name) })),
  ];
  // The group's tiles: every class's spells it takes, less those held.
  const anyTiles = anyGroup
    ? anyListTiles({
        group: anyGroup,
        pool: anyPool,
        held: (name) => alreadyKnown.has(textKey(name)) || grantedFree.has(textKey(name)),
        picks: anyChosen,
        elsewhere: (name) => (classPickKeys.has(textKey(name)) ? t("Chosen above") : null),
        refusal: anyRefusal,
      })
    : [];
  function toggleAnyPick(tile: SpellTile) {
    setAnyNote("");
    const key = textKey(tile.name);
    if (anyChosenKeys.has(key)) {
      setAnyPicks(anyChosen.filter((name) => textKey(name) !== key));
      return;
    }
    if (classPickKeys.has(key)) {
      setAnyNote(t("{name} is already chosen from the {list} list above. Untick it there to choose it here.", { name: contentName("spells", tile.name, locale), list: ownListName }));
      return;
    }
    const refusal = anyRefusal(tile.name, tile.level === 0);
    if (refusal) {
      setAnyNote(refusal.long);
      return;
    }
    setAnyPicks([...anyChosen, tile.name]);
  }

  function toggleSpell(name: string, level?: number) {
    if (level === 0) {
      setCantripPicks((current) =>
        current.includes(name) ? current.filter((pick) => pick !== name) : [...current, name],
      );
      return;
    }
    setSpellPicks((current) =>
      current.includes(name) ? current.filter((pick) => pick !== name) : [...current, name],
    );
  }

  // Only the choices go to the server; it builds the level from them and
  // from nothing else in the request.
  async function apply() {
    setBusy(true);
    setError("");
    try {
      const choices = asiChoices.filter((choice): choice is AsiChoice => choice !== null).map(settled);
      const response = await fetch(`/api/campaigns/${campaignId}/sheet`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level: targetLevel,
          levelUpClass: classChoice,
          ...(hpMethod === "rolled" ? { hpChoice } : {}),
          ...(skillPick ? { levelUpSkill: skillPick } : {}),
          ...(needsToolPick && toolPicks.length === toolCount ? { levelUpTools: toolPicks } : {}),
          ...(choices.length ? { asiChoices: choices } : {}),
          ...(Object.keys(picksSentFor([...featsPicked, ...freshTraining.map((grant) => grant.name)])).length
            ? { featChoices: picksSentFor([...featsPicked, ...freshTraining.map((grant) => grant.name)]) }
            : {}),
          ...(needsSubclass && subclassChoice ? { subclass: subclassChoice } : {}),
          ...(expertiseLive.length ? { expertise: [...currentExpertise, ...expertiseLive] } : {}),
          // The group's picks go by name with the rest: the route judges each
          // against the feature's number (src/lib/srd/level-up-spells.ts).
          ...(originSent
            ? originSwapRequest(originSent, [...spellPicks, ...cantripPicks, ...anyChosen])
            : {
                ...(spellPicks.length || cantripPicks.length || anyChosen.length
                  ? { levelUpSpells: [...spellPicks, ...cantripPicks, ...anyChosen] }
                  : {}),
                ...(forgetPick ? { levelUpForget: forgetPick } : {}),
              }),
          ...(changesSent.length ? { levelUpChanges: changesSent } : {}),
          ...(stylePicks.length || optionPicks.length
            ? {
                features: [
                  ...stylePicks.map((id) => ({
                    name: fightingStyleFeatureName(id),
                    source: "choice" as const,
                  })),
                  ...optionPicks.map((name) => ({ name, source: "choice" as const })),
                ],
              }
            : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : t("The level-up was refused."));
        return;
      }
      setResult({
        hpGained: typeof data?.hpGained === "number" ? data.hpGained : 0,
        rolled: typeof data?.rolled?.hp === "number" ? data.rolled.hp : null,
        die: hitDie,
        classLine: isMulticlassPath ? ` (${chosenKlass?.name ?? classChoice} ${classLevelAfter})` : "",
      });
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  // The server takes a level with any of these picks left open (they stay
  // open for a later level), so the dialog does not hold the level back for
  // them; it only says so.
  const stepOpen =
    step === "class"
      ? (needsSkillPick && !skillPick) || (needsToolPick && toolPicks.length < toolCount)
      : step === "asi"
        ? asiLevels.some((_, index) => !asiChoices[index]) || featPicksOpen
        : step === "expertise"
          ? expertiseLive.length < Math.min(expertiseToPick, expertiseOptions.length)
          : step === "style"
            ? stylePicks.length < Math.min(stylesToPick, styleOptions.length)
            : step === "subclass"
              ? !subclassChoice && subclassOptions.length > 0
              : stepTraining.length
                ? stepTraining.some(grantOpen)
              : step === "options"
                ? openSlots.some((slot) => slot.remaining > 0) || choicesDue.some((slot) => !choicePicked(slot.label))
                // Spells left unpicked went without a word, a wizard's two
                // for good; the sheet takes them now.
                : step === "spells" && hostOffers(capabilities, "owedOnSheet")
                  ? spellsLeftOpen
                  : false;
  // A subclass grant's picks are the one open choice the server will not
  // take a level without, so that step holds the button until they are made.
  // One that may wait (a ranger's language, a ritual book's two) does not.
  const stepReady = Boolean(classChoice) && !stepTraining.some((grant) => !grant.optional && grantOpen(grant));

  function nextOrApply() {
    if (lastStep) {
      void apply();
    } else {
      setStepIndex(stepIndex + 1);
    }
  }

  // Why this character cannot take a level now, in the rules' words.
  const reachedLevel = levelForXp(sheet.xp);
  const blocked = sheet.deathSaves?.dead
    ? t("{name} is dead, and the dead gain no levels.", { name: sheet.name })
    : sheet.currentHp <= 0
      ? t("{name} is at 0 hit points. A character levels up once they are back on their feet.", { name: sheet.name })
      : startLevel >= 20
        ? t("No character passes level 20.")
        : reachedLevel < targetLevel
          ? t("Level {level} takes {xp} experience points and {name} has {have}. A level is earned in play, or granted by whoever runs the table.", { level: targetLevel, xp: XP_THRESHOLDS[targetLevel - 1], name: sheet.name, have: sheet.xp })
          : "";

  const wideStep = step !== "hp" && !blocked && !result;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onDone()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay fixed inset-0 z-50 bg-[#05030d]/70 backdrop-blur-sm" />
        <Dialog.Content {...returnFocus}
          className={cn(
            "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 panel ornate rounded-xl border-amber-500/40 p-6",
            wideStep
              ? "max-h-[85vh] w-[min(92vw,32rem)] overflow-y-auto"
              : "w-[min(92vw,26rem)]",
          )}
        >
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 font-display text-lg tracking-wide text-amber-100">
              <Sparkles className="size-5 text-amber-200" />
              {t("Level {level}!", { level: targetLevel })}
            </Dialog.Title>
            {/* Named, and a finger's size on a phone, as the other dialogs'
                closes are (CharacterNotesDialog, LeadEditDialog). */}
            <Dialog.Close aria-label={t("Close")} className="pk-tap rounded p-1 text-stone-400 hover:bg-stone-900">
              <X className="size-4" />
            </Dialog.Close>
          </div>

          {result ? (
            <div className="reveal space-y-4 text-sm" role="status">
              <p className="text-stone-300">
                {t("{name} is level {level}", { name: sheet.name, level: targetLevel })}
                {result.classLine}.
              </p>
              <div className="flex items-center justify-between rounded-md border border-amber-900/50 bg-stone-950/60 px-4 py-3">
                <span className="flex items-center gap-2 text-stone-300">
                  {result.rolled !== null ? <Dices className="size-4 text-amber-300" /> : null}
                  {result.rolled !== null
                    ? t("The server rolled {roll} on the d{die}", { roll: result.rolled, die: result.die })
                    : hpMethod === "max"
                      ? t("The d{die}'s highest face", { die: result.die })
                      : t("The d{die}'s average, {value}", { die: result.die, value: fixedDieValue(result.die) })}
                </span>
                <span className="motion-pop font-mono text-lg text-amber-300">+{result.hpGained} {t("HP")}</span>
              </div>
              {reachedLevel > targetLevel && targetLevel < 20 ? (
                <p className="text-xs text-stone-400">{t("The experience already earns level {level} too; take it next, one level at a time.", { level: targetLevel + 1 })}</p>
              ) : null}
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                <button
                  type="button"
                  onClick={() =>
                    share({
                      kind: "card",
                      label: t("{name} is level {level}", { name: sheet.name, level: targetLevel }),
                      spec: levelUpCard({
                        t,
                        name: sheet.name,
                        level: targetLevel,
                        className: capitalized(classLabelOf(sheet.class)),
                        portraitUrl: sheet.portrait?.url || characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender }),
                        campaignName: where?.campaignName,
                      }),
                      sources: { portrait: sheet.portrait?.url || characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender }) },
                      campaignId: where?.campaignId ?? campaignId,
                    })
                  }
                  className="motion-press flex items-center justify-center gap-2 rounded-lg border border-amber-500/30 px-4 py-2.5 text-sm text-amber-100 hover:bg-stone-900"
                >
                  <Share2 className="size-4" />
                  {t("Share")}
                </button>
                <button
                  type="button"
                  onClick={onDone}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-200 px-4 py-2.5 text-sm font-medium text-stone-950 hover:bg-amber-100"
                >
                  {t("Done", { context: "action.done" })}
                </button>
              </div>
              {shareDialog}
            </div>
          ) : blocked ? (
            <div className="reveal space-y-4 text-sm">
              <p role="alert" className="text-stone-300">
                {blocked}
              </p>
              <button
                type="button"
                onClick={onDone}
                className="w-full rounded-md border border-stone-700 px-4 py-2.5 text-sm text-stone-300 hover:bg-stone-900"
              >
                {t("Close", { context: "table.levelup.close" })}
              </button>
            </div>
          ) : (
            // Keyed by the step, so each step arrives with the kit's fade-up
            // instead of its content swapping in place.
            <div key={step} className="reveal space-y-4 text-sm">
              {step === "hp" ? (
                <>
                  <p className="text-stone-300">
                    {isMulticlassPath
                      ? t("{name} advances to level {level} as a {class} ({class} level {classLevel})", {
                          name: sheet.name,
                          level: targetLevel,
                          class: chosenKlass?.name ?? classChoice,
                          classLevel: classLevelAfter,
                        })
                      : t("{name} advances to level {level}", { name: sheet.name, level: targetLevel })}
                    .
                  </p>
                  {newFeatureNames.length ? (
                    <div className="reveal rounded-md border border-amber-900/50 bg-stone-950/60 px-3 py-2">
                      <p className="mb-1 text-xs text-amber-200">{t("New at level {level}:", { level: targetLevel })}</p>
                      <InfoChipList
                        items={newFeatureNames.map((name) => ({
                          name,
                          text: describeFeature(classChoice, effectiveSubclass, name, locale),
                        }))}
                      />
                    </div>
                  ) : null}
                  {hpMethod === "rolled" ? (
                    <>
                      <p className="text-stone-300">
                        {t("Hit points: this table rolls them. The server rolls the d{die} when you confirm{con}; every level adds at least 1.", {
                          die: hitDie,
                          con: conMod ? t(", and adds {con} for Constitution", { con: `${conMod > 0 ? "+" : ""}${conMod}` }) : "",
                        })}
                      </p>
                      <div className="stagger space-y-1.5" role="radiogroup" aria-label={t("Hit points")}>
                        {(
                          [
                            ["roll", t("Roll the d{die}", { die: hitDie }), t("{min} to {max} HP", { min: hpPreview.min, max: hpPreview.max })],
                            ["average", t("Take the average instead"), `+${fixedGain} ${t("HP")}`],
                          ] as const
                        ).map(([value, label, note]) => (
                          <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={hpChoice === value}
                            onClick={() => setHpChoice(value)}
                            className={cn(
                              "flex w-full items-center justify-between rounded-md border px-4 py-2.5 text-sm",
                              hpChoice === value
                                ? "border-amber-600 bg-stone-900 text-amber-100"
                                : "border-stone-700 hover:border-amber-700 hover:bg-stone-900",
                            )}
                          >
                            <span className="flex items-center gap-2">
                              {value === "roll" ? <Dices className="size-4" /> : null}
                              {label}
                            </span>
                            <span className="font-mono text-amber-400">{note}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between rounded-md border border-stone-700 px-4 py-2.5">
                      <span className="text-stone-300">
                        {hpMethod === "max"
                          ? t("Hit points: the d{die}'s highest face, as this table plays", { die: hitDie })
                          : t("Hit points: the d{die}'s average, {value}, as this table plays", { die: hitDie, value: fixedDieValue(hitDie) })}
                        {conMod ? t(", {con} Constitution", { con: `${conMod > 0 ? "+" : ""}${conMod}` }) : ""}
                      </span>
                      <span className="font-mono text-amber-400">+{fixedGain} {t("HP")}</span>
                    </div>
                  )}
                  {hpPreview.extras.length || after.primalChampion ? (
                    // What rides on top of the die, each counted in the
                    // numbers above as the server counts it.
                    <ul className="stagger space-y-0.5 text-xs text-stone-400" aria-label={t("Also added")}>
                      {hpPreview.extras.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                      {after.primalChampion ? (
                        <li className="text-amber-200">{t("Primal Champion: +4 Strength and Constitution (to 24)")}</li>
                      ) : null}
                    </ul>
                  ) : null}
                </>
              ) : null}
              {step === "class" ? (
                <>
                  <p className="text-stone-300">
                    {t("Which class takes level {level}? Advance one {name} already has, or multiclass into a new one.", { level: targetLevel, name: sheet.name })}
                  </p>
                  <div className="stagger space-y-1.5">
                    {classList.map((entry) => {
                      const held = findClass(entry.id);
                      const picked = classChoice.toLowerCase() === entry.id.toLowerCase();
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            if (!picked) {
                              setClassChoice(entry.id);
                              resetClassPicks();
                            }
                          }}
                          className={cn(
                            "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm",
                            picked
                              ? "border-amber-600 bg-stone-900 text-amber-100"
                              : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                          )}
                        >
                          <span>
                            {held?.name ?? entry.id}
                            {entry.subclass ? (
                              <span className="text-xs text-stone-500"> · {entry.subclass}</span>
                            ) : null}
                          </span>
                          <span className="font-mono text-xs text-amber-400">
                            {entry.level} → {entry.level + levelsGained}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {newClassOptions.length ? (
                    <>
                      <p className="text-xs uppercase tracking-wide text-amber-200/80">
                        {t("Multiclass into a new class")}
                      </p>
                      <p className="text-xs text-stone-500">{t("A new class starts at level 1 with SOME of its training: no saving throws, and only the proficiencies the multiclass rules grant.")}</p>
                      <label className="relative block">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" aria-hidden="true" />
                        <input
                          type="search"
                          value={classQuery}
                          onChange={(event) => setClassQuery(event.target.value)}
                          placeholder={t("Search {count} classes", { count: newClassOptions.length })}
                          aria-label={t("Search classes")}
                          aria-describedby={`${classListId}-hint`}
                          className={cn(ui.input, "pl-8")}
                        />
                        <span id={`${classListId}-hint`} className="sr-only" aria-live="polite">
                          {classGroups.query
                            ? tp("{count} class matches.", "{count} classes match.", {
                                count: classGroups.setting.length + classGroups.other.length,
                              })
                            : t("Searches the class names.")}
                        </span>
                      </label>
                      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {classGroups.other.length && classGroups.setting.length ? (
                          <p className="text-[11px] uppercase tracking-wide text-stone-500">{classGroups.label}</p>
                        ) : null}
                        {classGroups.setting.map(({ option, check }) => (
                          <NewClassButton
                            key={option.id}
                            option={option}
                            check={check}
                            chosen={classChoice}
                            onPick={() => {
                              setClassChoice(option.id);
                              resetClassPicks();
                            }}
                          />
                        ))}
                        {classGroups.other.length ? (
                          classGroups.query || !classGroups.setting.length ? (
                            <>
                              {classGroups.setting.length ? (
                                <p className="pt-1 text-[11px] uppercase tracking-wide text-stone-500">{t("Other settings", { context: "table.levelup.otherSettingsHead" })}</p>
                              ) : null}
                              {classGroups.other.map(({ option, check }) => (
                                <NewClassButton
                                  key={option.id}
                                  option={option}
                                  check={check}
                                  chosen={classChoice}
                                  onPick={() => {
                                    setClassChoice(option.id);
                                    resetClassPicks();
                                  }}
                                />
                              ))}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-expanded={otherOpen}
                                aria-controls={`${classListId}-other`}
                                onClick={() => setOtherOpen((open) => !open)}
                                className="flex min-h-10 w-full items-center justify-between rounded-lg border border-dashed border-stone-700 px-3 text-left text-xs text-stone-400 hover:border-amber-800 hover:text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                              >
                                <span>{t("Other settings ({count})", { count: classGroups.other.length })}</span>
                                <ChevronDown className={cn("size-3.5 transition-transform duration-200", otherOpen && "rotate-180")} aria-hidden="true" />
                              </button>
                              {otherOpen ? (
                                <div id={`${classListId}-other`} className="reveal space-y-1.5">
                                  {classGroups.other.map(({ option, check }) => (
                                    <NewClassButton
                                      key={option.id}
                                      option={option}
                                      check={check}
                                      chosen={classChoice}
                                      onPick={() => {
                                        setClassChoice(option.id);
                                        resetClassPicks();
                                      }}
                                    />
                                  ))}
                                </div>
                              ) : null}
                            </>
                          )
                        ) : null}
                        {classGroups.query && !classGroups.setting.length && !classGroups.other.length ? (
                          <p className="reveal text-xs text-stone-500">{t("No class by that name.")}</p>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                  {needsSkillPick ? (
                    <>
                      <p className="text-stone-300">
                        {t("{class} grants one new skill. Pick it:", { class: chosenKlass?.name ?? classChoice })}
                      </p>
                      <div className="stagger-pop flex flex-wrap gap-1.5">
                        {skillOptions.map((skillId) => {
                          const picked = skillPick === skillId;
                          const name = findSkill(skillId)?.name ?? skillId;
                          return (
                            <span
                              key={skillId}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm",
                                picked
                                  ? "border-amber-600 bg-stone-900 text-amber-100"
                                  : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                              )}
                            >
                              <button
                                type="button"
                                aria-pressed={picked}
                                onClick={() => setSkillPick(picked ? "" : skillId)}
                              >
                                {name}
                              </button>
                              <InfoButton label={name} text={describeSkill(t, skillId, locale)} />
                            </span>
                          );
                        })}
                      </div>
                    </>
                  ) : null}
                  {needsToolPick ? (
                    <>
                      <p className="text-stone-300">
                        {/* Named for its kind ("a musical instrument"), as the
                            builder's tool panels name theirs. */}
                        {toolChoicesOpen.length === 1
                          ? tp("{class} grants a {tool} of your choice. Pick it:", "{class} grants {count} {tool}s of your choice. Pick them:", { class: chosenKlass?.name ?? classChoice, tool: t(toolChoicesOpen[0].label), count: toolCount })
                          : tp("{class} grants a tool of your choice. Pick it:", "{class} grants {count} tools of your choice. Pick them:", { class: chosenKlass?.name ?? classChoice, count: toolCount })}
                      </p>
                      <div className="stagger-pop flex flex-wrap gap-1.5" role="group" aria-label={t("{class} tool proficiency", { class: chosenKlass?.name ?? classChoice })}>
                        {toolOptions.map((tool) => {
                          const picked = toolPicks.some((entry) => textKey(entry) === textKey(tool));
                          const full = !picked && toolPicks.length >= toolCount;
                          return (
                            <button
                              key={tool}
                              type="button"
                              aria-pressed={picked}
                              disabled={full}
                              onClick={() =>
                                setToolPicks((current) =>
                                  picked ? current.filter((entry) => textKey(entry) !== textKey(tool)) : [...current, tool],
                                )
                              }
                              className={cn(
                                "min-h-10 rounded-full border px-3 py-1 text-sm capitalize focus-visible:outline-2 focus-visible:outline-amber-400",
                                picked
                                  ? "border-amber-600 bg-stone-900 text-amber-100"
                                  : "border-stone-700 hover:border-amber-800 hover:bg-stone-900 disabled:opacity-50",
                              )}
                            >
                              {tool}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}

              {step === "asi" ? (
                <>
                  <p className="text-stone-300">
                    {asiLevels.length === 1
                      ? t("{name} is owed an ability score improvement by {class} level {level}: two points, or a feat, each.", { name: sheet.name, class: klass?.name ?? classChoice, level: classLevelAfter })
                      : t("{name} is owed {count} ability score improvements by {class} level {level}: two points, or a feat, each.", { name: sheet.name, count: asiLevels.length, class: klass?.name ?? classChoice, level: classLevelAfter })}
                  </p>
                  <AsiFeatEditor
                    slotLevels={asiLevels}
                    baseScores={sheet.abilities}
                    choices={asiLevels.map((_, index) => asiChoices[index] ?? null)}
                    onChange={setAsiChoices}
                    featSpecOf={featSpecOf}
                    featDescOf={featDescOf}
                    featChoices={featChoices}
                    onFeatPicks={setFeatPicks}
                    known={{
                      armor: sheet.proficiencies.armor,
                      languages: sheet.proficiencies.languages,
                      skills: sheet.proficiencies.skills,
                      expertise: sheet.proficiencies.expertise ?? [],
                      weapons: sheet.proficiencies.weapons,
                      tools: sheet.proficiencies.tools,
                    }}
                  />
                </>
              ) : null}

              {step === "expertise" ? (
                <>
                  <p className="text-stone-300">
                    {t("Expertise: pick {count} of {name}'s proficient skills to DOUBLE their proficiency bonus in:", {
                      count: Math.min(expertiseToPick, expertiseOptions.length),
                      name: sheet.name,
                    })}
                  </p>
                  <div className="stagger-pop flex flex-wrap gap-1.5">
                    {expertiseOptions.map((skillId) => {
                      const picked = expertisePicks.includes(skillId);
                      const name = findSkill(skillId)?.name ?? skillId;
                      return (
                        <span
                          key={skillId}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm",
                            picked
                              ? "border-amber-600 bg-stone-900 text-amber-100"
                              : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                          )}
                        >
                          <button
                            type="button"
                            aria-pressed={picked}
                            onClick={() =>
                              setExpertisePicks((current) =>
                                picked
                                  ? current.filter((entry) => entry !== skillId)
                                  : current.filter((entry) => expertiseOptions.includes(entry)).length < expertiseToPick
                                    ? [...current.filter((entry) => expertiseOptions.includes(entry)), skillId]
                                    : current,
                              )
                            }
                          >
                            {name}
                          </button>
                          <InfoButton label={name} text={describeSkill(t, skillId, locale)} />
                        </span>
                      );
                    })}
                  </div>
                </>
              ) : null}

              {step === "options" ? (
                <>
                  <p className="text-stone-300">
                    {t("New abilities for {name} to choose. These are real powers, not flavour, so read them before picking.", { name: sheet.name })}
                  </p>
                  {choicesDue.map((slot) => (
                    <SubclassChoicePick key={slot.label} slot={slot} picked={choicePicked(slot.label)} onPick={(name) => pickChoice(slot.label, name)} />
                  ))}
                  {changeOffers.map((offer) => (
                    <LevelUpChangePick
                      key={offer.label}
                      offer={offer}
                      change={changes[offer.label] ?? null}
                      onChange={(next) =>
                        setChanges((current) => {
                          const rest = { ...current };
                          delete rest[offer.label];
                          return next ? { ...rest, [offer.label]: next } : rest;
                        })
                      }
                    />
                  ))}
                  {openSlots
                    .filter((slot) => slot.remaining > 0 || slot.chosen.length > 0)
                    .map((slot) => (
                      <div key={slot.kind}>
                        <p className="mb-1 mt-2 text-xs uppercase tracking-wide text-amber-200/80">
                          {t("{label}: {chosen}/{total} chosen", { label: slot.label, chosen: slot.total - slot.remaining, total: slot.total })}
                        </p>
                        {/* A pick of spells says its rule once; each spell's
                            info opens the spell (as on the builder's class step). */}
                        {optionKindRule(slot.kind) ? <p className="mb-1 text-[11px] text-stone-400">{optionKindRule(slot.kind)}</p> : null}
                        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                          {slot.options.map((option) => {
                            const picked = slot.chosen.some(
                              (name) => textKey(name) === textKey(option.n),
                            );
                            const already =
                              picked &&
                              !optionPicks.includes(optionFeatureName(slot.kind, option.n));
                            const locked = picked ? null : optionReqProblem(option, reqFacts);
                            const needs = optionReqWords(option);
                            return (
                              <div
                                key={option.n}
                                className={cn(
                                  "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
                                  picked
                                    ? "border-amber-600 bg-stone-900 text-amber-100"
                                    : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                                  (already || locked) && "opacity-60",
                                )}
                                data-option-locked={locked ? "" : undefined}
                              >
                                <button
                                  type="button"
                                  disabled={already || Boolean(locked)}
                                  onClick={() => toggleOption(slot, option.n)}
                                  className="grow text-left"
                                >
                                  <span className="block">{option.n}</span>
                                  {already || needs || !optionPicksSpells(slot.kind) ? (
                                    <span className="block text-[11px] text-stone-500">
                                      {already ? t("Already known. ") : ""}
                                      {locked ? <span className="live-in block text-amber-300/80">{t("Not yet: {reason}", { reason: locked })}</span> : needs ? t("Requires {req}. ", { req: needs }) : ""}
                                      {optionPicksSpells(slot.kind) ? "" : option.d}
                                    </span>
                                  ) : null}
                                </button>
                                {optionPicksSpells(slot.kind) ? (
                                  <InfoButton label={option.n} note={option.d} reference={{ kind: "spells", slug: contentSlug(option.n), name: option.n }} />
                                ) : (
                                  <InfoButton
                                    label={option.n}
                                    meta={needs ? t("Requires {req}", { req: needs }) : undefined}
                                    text={option.d}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </>
              ) : null}

              {step === "style" ? (
                <>
                  <p className="text-stone-300">
                    {t("Fighting Style: pick {count} for {name}. The server applies it to every attack from here on.", { count: stylesToPick, name: sheet.name })}
                  </p>
                  <div className="stagger space-y-1.5">
                    {styleOptions.map((style) => {
                      const picked = stylePicks.includes(style.id);
                      return (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() =>
                            setStylePicks((current) =>
                              picked
                                ? current.filter((entry) => entry !== style.id)
                                : current.length < stylesToPick
                                  ? [...current, style.id]
                                  : current,
                            )
                          }
                          className={cn(
                            "block w-full rounded-lg border px-3 py-2 text-left",
                            picked
                              ? "border-amber-600 bg-stone-900 text-amber-100"
                              : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                          )}
                        >
                          <span className="block text-sm">{style.name}</span>
                          <span className="block text-xs text-stone-400">{style.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}

              {step === "subclass" ? (
                <>
                  <p className="text-stone-300">
                    {t("At level {level}, every {class} chooses a specialization. Pick one for {name}:", {
                      level: subclassLevel ?? 0,
                      class: klass?.name ?? sheet.class,
                      name: sheet.name,
                    })}
                  </p>
                  <p className="text-xs text-stone-500">{t("This choice shapes how {name} plays for the rest of the campaign. Read each one before deciding.", { name: sheet.name })}</p>
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {subclassOptions.map((name) => {
                      const archetype = archetypes.find(
                        (entry) => textKey(entry.name) === textKey(name),
                      );
                      return (
                        <div
                          key={name}
                          className={cn(
                            "flex items-center gap-2 rounded-md border px-2 text-sm",
                            subclassChoice === name
                              ? "border-amber-600 bg-stone-900 text-amber-100"
                              : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => chooseSubclass(name)}
                            className="flex grow items-center justify-between gap-2 py-2 text-left"
                          >
                            <span>{name}</span>
                            {builtInSubclasses.some(
                              (entry) => textKey(entry) === textKey(name),
                            ) ? (
                              <span className="text-xs text-stone-500">{t("full features")}</span>
                            ) : archetype?.workshop ? (
                              // A workshop subclass is granted feature by
                              // feature as its author wrote it.
                              <span className="text-xs text-stone-500">{t("Homebrew, its features as written")}</span>
                            ) : (
                              <span className="text-xs text-stone-600">{t("description only")}</span>
                            )}
                          </button>
                          <InfoButton
                            label={name}
                            text={archetype?.desc || subclassBlurb(classChoice, name) || undefined}
                            reference={
                              archetype ? { kind: "archetypes", slug: archetype.id, name } : undefined
                            }
                          />
                        </div>
                      );
                    })}
                    {!subclassOptions.length ? (
                      <p className="reveal text-xs text-stone-500">{t("No known specializations for this class; the party lead can set one on the sheet later.")}</p>
                    ) : null}
                  </div>
                  <TableScopeNote noun="subclasses" unadmitted={subclassList.unadmitted} failed={subclassList.failed} onRetry={subclassList.retry} />
                </>
              ) : null}

              {stepTraining.length ? (
                <>
                  <p className="text-stone-300">
                    {step === "optionTraining"
                      ? t("What {name} chose brings picks of its own:", { name: sheet.name })
                      : t("{subclass} trains {name} in more at this level.", { subclass: effectiveSubclass || t("The subclass"), name: sheet.name })}
                  </p>
                  {stepTraining.map((grant) => (
                    <FeatChoicesFields
                      key={grant.name}
                      feat={grant.name}
                      spec={grant.spec}
                      picks={featChoice(featChoices, grant.name)}
                      known={{
                        languages: sheet.proficiencies.languages,
                        skills: sheet.proficiencies.skills,
                        expertise: sheet.proficiencies.expertise ?? [],
                        weapons: sheet.proficiencies.weapons,
                        tools: sheet.proficiencies.tools,
                        armor: sheet.proficiencies.armor,
                      }}
                      onChange={(picks) => setFeatPicks(grant.name, picks)}
                      source="subclass"
                    />
                  ))}
                </>
              ) : null}

              {step === "spells" ? (
                <>
                  <p className="text-stone-300">{t("New spells for {name} at level {level}:", { name: sheet.name, level: classLevelAfter })}</p>
                  <ul className="space-y-1 text-xs text-stone-400">
                    {remainingCantrips ? (
                      <li>
                        <span className="text-amber-200">{t("Cantrips: choose {count}.", { count: remainingCantrips })}</span>{" "}
                        {t("Small spells you know for good and cast as often as you like.")}
                      </li>
                    ) : null}
                    {remainingPicks ? (
                      <li>
                        {bookGain !== null ? (
                          <>
                            <span className="text-amber-200">{t("Spellbook: write {count} new spells.", { count: remainingPicks })}</span>{" "}
                            {t("They are prepared right away while your limit has room; the rest you prepare from your sheet, ready after a long rest.")}
                          </>
                        ) : levelStyle === "known" ? (
                          <>
                            <span className="text-amber-200">{t("Spells known: choose up to {count}.", { count: remainingPicks })}</span>{" "}
                            {t("You keep them for good and always have them ready.")}
                          </>
                        ) : (
                          <>
                            <span className="text-amber-200">{t("Prepared spells: prepare up to {count} more.", { count: remainingPicks })}</span>{" "}
                            {t("They are ready now; after any long rest you can swap them from your sheet.")}
                          </>
                        )}
                      </li>
                    ) : null}
                    {heldArcana.open.map((level) => (
                      <li key={`arcanum-${level}`}>
                        <span className="text-amber-200">{t("{feature}: choose one level {level} warlock spell.", { feature: arcanumName(classChoice, level), level })}</span>{" "}
                        {t("You cast it once without a spell slot, then again after a long rest. It does not count against your spells known.")}
                      </li>
                    ))}
                    {anyGroup ? (
                      <li>
                        <span className="text-amber-200">{anyGroup.title}.</span>{" "}
                        {t("They have their own list, below your {list} spells.", { list: ownListName })}
                      </li>
                    ) : null}
                    {learnedNew.length ? (
                      <li>
                        <span className="text-amber-200">{spellGrants.learnedFrom}:</span>{" "}
                        {t("you learn {spells}, free of your spells known, and can cast it as a ritual.", { spells: learnedNew.join(", ") })}
                      </li>
                    ) : null}
                    {!remainingCantrips && !remainingPicks && !anyGroup && !heldArcana.open.length ? (
                      <li>{t("Nothing new to choose at this level: your spells stay as they are.")}</li>
                    ) : null}
                  </ul>
                  {levelStyle === "known" && !isNewClass && knownList.length ? (
                    <div className="reveal">
                      <p className="mb-1 text-xs text-stone-400">{t("Optional: give up one spell you know to learn another in its place.")}</p>
                      <div className="stagger-pop flex flex-wrap gap-1.5">
                        {knownList
                          // A Mystic Arcanum is not a spell known, so it is
                          // not one to trade away here.
                          .filter((name) => !grantedFree.has(textKey(name)) && !heldArcanumKeys.has(textKey(name)))
                          .map((name) => {
                            const picked = forgetPick === name;
                            return (
                              <button
                                key={name}
                                type="button"
                                aria-pressed={picked}
                                onClick={() => {
                                  setSpellNote("");
                                  // Giving the swap back takes back the room it made.
                                  if (picked && remainingPicks !== null && regularPicks.length >= remainingPicks) {
                                    setSpellPicks((current) => current.slice(0, -1));
                                  }
                                  setForgetPick(picked ? "" : name);
                                  if (!picked) {
                                    setOriginPick(null);
                                  }
                                }}
                                className={cn(
                                  "rounded-full border px-3 py-1 text-xs pointer-coarse:min-h-10",
                                  picked
                                    ? "border-red-700 bg-red-950/40 text-red-200 line-through"
                                    : "border-stone-700 text-stone-300 hover:border-amber-800 hover:bg-stone-900",
                                )}
                              >
                                {name}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  ) : null}
                  {originOffer ? <LevelUpChangePick offer={originOffer} change={originShown} onChange={pickOrigin} /> : null}
                  <SpellBook
                    tiles={levelUpTiles}
                    maxLevel={maxCastable ?? 0}
                    counters={[
                      ...(remainingCantrips
                        ? [{ label: t("Cantrips", { context: "sheet.spells.cantrips" }), value: cantripPicks.length, max: remainingCantrips }]
                        : []),
                      ...(remainingPicks !== 0
                        ? [
                            {
                              label: bookGain !== null ? t("Spellbook") : levelStyle === "known" ? t("Known", { context: "sheet.spells.known" }) : t("Prepared"),
                              value: regularPicks.length,
                              max: remainingPicks,
                            },
                          ]
                        : []),
                      // The arcanum's own count beside the spells known, as
                      // the builder's spell step shows it.
                      ...(heldArcana.open.length
                        ? [
                            {
                              label: arcanumName(classChoice),
                              value: heldArcana.open.filter((level) => arcanumPickOf(level)).length,
                              max: heldArcana.open.length,
                            },
                          ]
                        : []),
                    ]}
                    onTile={(tile) => {
                      setSpellNote("");
                      const picked =
                        tile.level === 0 ? cantripPicks.includes(tile.name) : spellPicks.includes(tile.name);
                      const refusal = picked ? null : pickRefusal(tile.name, tile.level);
                      if (refusal) {
                        setSpellNote(refusal.long);
                        return;
                      }
                      toggleSpell(tile.name, tile.level ?? undefined);
                    }}
                    notice={spellNote || undefined}
                    emptyText={poolLoading ? t("Loading the spell list...") : t("No new spells at this level.")}
                    searchLabel={anyGroup ? t("Find a {list} spell", { list: ownListName }) : undefined}
                  />
                  {anyGroup ? (
                    <AnyListSpellGroup
                      group={anyGroup}
                      tiles={anyTiles}
                      maxLevel={maxCastable ?? 0}
                      picked={anyChosen.length}
                      onTile={toggleAnyPick}
                      notice={anyNote}
                      loading={anyLoading}
                    />
                  ) : null}
                  {spellPicks.length || cantripPicks.length || anyChosen.length ? (
                    <p className="reveal text-xs text-stone-400">
                      {t("Learning:")}{" "}
                      <span className="text-amber-200">
                        {[
                          ...cantripPicks.map((name) => `${name} ${t("(cantrip)")}`),
                          ...spellPicks,
                          ...anyChosen.map((name) => t("{name} ({feature})", { name, feature: anyGroup?.feature ?? "" })),
                        ].join(", ")}
                      </span>
                    </p>
                  ) : null}
                </>
              ) : null}

              {step === "spells" ? (
                // Judged as the class that teaches them casts them: a focus
                // serves its own class's spells.
                <MaterialNote
                  hero={{ ...sheet, class: classChoice, classes: [], spellcasting: null }}
                  spells={[...cantripPicks, ...spellPicks, ...anyChosen].map(
                    (name) => [...spellPool, ...anyPool].find((spell) => textKey(spell.name) === textKey(name)) ?? { name },
                  )}
                />
              ) : null}
              {stepOpen ? (
                <p className="reveal text-xs text-stone-500">{hostOffers(capabilities, "owedOnSheet")
                    ? t("You can leave this open and take the level now; the character sheet offers it at any time.")
                    : t("You can leave this open and take the level now; it stays open for a later level.")}</p>
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || stepIndex === 0} aria-busy={busy}
                  onClick={() => setStepIndex(Math.max(0, stepIndex - 1))}
                  className="rounded-md border border-stone-700 px-4 py-2.5 text-sm text-stone-300 hover:bg-stone-900 disabled:opacity-50"
                >
                  {t("Back")}
                </button>
                <button
                  type="button"
                  disabled={busy || !stepReady}
                  onClick={nextOrApply}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-200 px-4 py-2.5 text-sm font-medium text-stone-950 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : lastStep ? (
                    t("Confirm level up")
                  ) : (
                    t("Next")
                  )}
                </button>
              </div>
            </div>
          )}
          {error ? (
            <p role="alert" className="motion-shake mt-3 text-sm text-red-400">
              {error}
            </p>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// One class a level could start: its hit die, what the multiclass rules
// grant, and its prerequisite; greyed with the reason when the character
// does not meet it.
function NewClassButton({
  option,
  check,
  chosen,
  onPick,
}: {
  option: { id: string; name: string; hitDie: number };
  check: ReturnType<typeof canMulticlassInto>;
  // The class id picked so far; class ids fold to lower case.
  chosen: string;
  onPick: () => void;
}) {
  const t = useT();
  const picked = chosen.toLowerCase() === option.id.toLowerCase();
  return (
    <button
      type="button"
      disabled={!check.ok}
      aria-pressed={picked}
      onClick={() => {
        if (!picked) {
          onPick();
        }
      }}
      className={cn(
        "block w-full rounded-lg border px-3 py-2 text-left",
        picked
          ? "border-amber-600 bg-stone-900 text-amber-100"
          : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
        !check.ok && "cursor-not-allowed opacity-50 hover:border-stone-700 hover:bg-transparent",
      )}
    >
      <span className="flex items-center justify-between text-sm">
        <span>{option.name}</span>
        <span className="text-xs text-stone-500">d{option.hitDie}</span>
      </span>
      <span className="block text-xs text-stone-400">
        {check.ok ? t("Grants: {grant}", { grant: describeGrant(multiclassGrantsFor(option.id)) }) : check.error}
      </span>
      <span className="block text-[11px] text-stone-600">{t("Requires {prereq}", { prereq: describePrereq(option.id) })}</span>
    </button>
  );
}
