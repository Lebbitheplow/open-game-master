// The choices a level earned and left open, made later on the hero's own
// sheet (arc run acts I to III, finding 23). A level-up lets a pick wait on
// purpose: a companion levels without them, and a player may want to read up
// first. What it waited for was the NEXT level-up, so a hero who passed 3rd
// level with no subclass played a whole act without one, and a wizard's two
// spells of that level were lost for good (the next level writes its own two
// and no more). The subclass, an Ability Score Improvement or a feat, class
// skills, expertise and the spells the class teaches can be taken here at any
// time; a class feature's own picks already could (owed-picks-logic.ts).
//
// The rules are the level-up's, held to the same pieces: seat-picks.ts judges
// the picks the confirm sheet offers, level-up-spells.ts the spells. What it
// writes is narrow: what the picks change and nothing else, so damage taken,
// spent slots and spent counters stay as they are.
//
// Pure: the table's catalog is handed in.
import { z } from "zod";
import type { AbilityScores, CharacterSheet, FullPatchSheetInput, Spellcasting } from "@/lib/schemas/sheet";
import { applySeatPicks, hasSeatPicks, owedPicksOf, seatPicksSchema, type OwedPicks, type SeatPicksContext } from "@/lib/characters/seat-picks";
import { findClass } from "@/lib/srd";
import { asiTaken, withAsiLedger } from "@/lib/srd/asi-ledger";
import { classSpellGrants } from "@/lib/srd/class-spell-grants";
import { featsAsRun } from "@/lib/srd/feat-effects";
import { featSpellGrants, heldFeatSpellNames, withFeatSpells } from "@/lib/srd/feat-spells";
import { populateFeaturesForClasses } from "@/lib/srd/features";
import { castingClassesOf, type CastingClass } from "@/lib/srd/legality/spells";
import { emptyStyle, emptyView, featFeatures, ownedViews, writtenViews } from "@/lib/srd/level-up";
import { settleSlots } from "@/lib/srd/level-change";
import { levelUpSpells } from "@/lib/srd/level-up-spells";
import { classListFor } from "@/lib/srd/multiclass";
import { arcanumSplit } from "@/lib/srd/mystic-arcanum";
import { cantripCapOf, countingScores, dedupeNames, grantedSpellsOf, maxSpellLevelOf, spellbookAllowance, spellbookOf, spellCapOf, type CasterView } from "@/lib/srd/spell-prep";
import { taughtByGrants, withSubclassChoiceRecords } from "@/lib/srd/subclass-training";
import { isThirdCaster } from "@/lib/srd/third-caster";
import { textKey } from "@/lib/language/text-logic";

export const sheetPicksSchema = seatPicksSchema.extend({
  // The spells a class still teaches, by class id.
  spells: z.record(z.string().trim().min(1).max(60), z.array(z.string().trim().min(1).max(80)).max(44)).optional(),
});
export type SheetPicks = z.infer<typeof sheetPicksSchema>;

// What one class still teaches: cantrips, spells up to `maxLevel` from its
// list, and a warlock's arcana by their level.
export type OwedSpells = {
  classId: string;
  className: string;
  list: string;
  // A feature that reads every class's list (Magical Secrets) opens it here.
  anyList: boolean;
  style: CasterView["style"];
  cantrips: number;
  spells: number;
  maxLevel: number;
  arcana: number[];
};

export type SheetOwed = { picks: OwedPicks | null; spells: OwedSpells[] };

export type SheetPicksContext = SeatPicksContext & {
  // Cantrips the sheet holds from its race, on top of the class's.
  freeCantrips: number;
};

const sameClass = (a: string, b: string) => textKey(a) === textKey(b);

// The sheet's casting classes and the lists each holds; a class with no list
// yet (a fighter who just became an Eldritch Knight) starts an empty one.
function castersOf(sheet: CharacterSheet, context: SheetPicksContext): { casting: CastingClass[]; views: CasterView[] } {
  const extras = context.subclassExtras;
  const casting = castingClassesOf(classListFor(sheet), context.classOf, extras, sheet.spellcasting);
  const held = ownedViews(sheet, casting[0]?.entry, casting, extras);
  const views = casting.map((entry): CasterView => {
    const { id, subclass = "", level } = entry.entry;
    const view =
      held.find((row) => sameClass(row.classId, id)) ??
      emptyView(id, entry.ability, isThirdCaster(id, subclass, entry.progression) ? "known" : emptyStyle(id), entry.progression);
    return {
      ...view,
      ability: entry.ability,
      level,
      subclass,
      features: sheet.features,
      ...(entry.progression ? { progression: entry.progression } : {}),
      ...(extras ? { extras } : {}),
    };
  });
  return { casting, views };
}

// The race's cantrips sit with the first caster's, as the creation check
// counts them (spell-prep.ts spellListProblems).
const freeCantripsFor = (index: number, context: SheetPicksContext) => (index === 0 ? context.freeCantrips : 0);

function spellsOwed(sheet: CharacterSheet, context: SheetPicksContext): OwedSpells[] {
  const { casting, views } = castersOf(sheet, context);
  const fromFeats = heldFeatSpellNames(sheet, (feat) => context.featOf(feat)?.desc ?? "", context.spellOf);
  return views.flatMap((view, index) => {
    const grants = classSpellGrants(view);
    const free = new Set([...grantedSpellsOf(view), ...fromFeats].map(textKey));
    const counted = (names: string[]) => dedupeNames(names).filter((name) => !free.has(textKey(name)));
    const cantripCap = cantripCapOf(view);
    const cantrips =
      cantripCap === null
        ? 0
        : Math.max(0, cantripCap + grants.extraCantrips - Math.max(0, counted(view.cantrips).length - freeCantripsFor(index, context)));
    const maxLevel = maxSpellLevelOf(view);
    const levelOf = (name: string) => context.spellOf(name)?.level ?? null;
    const known = view.known.length ? view.known : view.prepared;
    const arcana = arcanumSplit(view, known, levelOf);
    const cap = spellCapOf(view, countingScores(sheet, sheet.abilities));
    // A class that prepares from its whole list owes none; a wizard's book
    // holds six spells and two a level, whatever was copied in beside them.
    const spells =
      view.style === "spellbook"
        ? spellbookAllowance(view.level) - counted(spellbookOf(view)).length
        : view.style === "known" && cap
          ? cap.count + grants.extraSpells - counted(known).filter((name) => !arcana.arcanum.some((held) => textKey(held) === textKey(name))).length
          : 0;
    const owed: OwedSpells = {
      classId: view.classId,
      className: findClass(view.classId)?.name ?? context.classOf(view.classId)?.name ?? view.classId,
      list: casting[index].list,
      anyList: grants.anyList > 0,
      style: view.style,
      cantrips,
      spells: maxLevel > 0 ? Math.max(0, spells) : 0,
      maxLevel,
      arcana: arcana.open,
    };
    return owed.cantrips || owed.spells || owed.arcana.length ? [owed] : [];
  });
}

export function sheetOwed(sheet: CharacterSheet, context: SheetPicksContext): SheetOwed {
  return { picks: owedPicksOf(sheet, sheet.level, context), spells: spellsOwed(sheet, context) };
}

export type SheetPicksResult = { ok: true; patch: FullPatchSheetInput; made: string[] } | { ok: false; error: string; field?: string };

const refuse = (error: string, field?: string): SheetPicksResult => ({ ok: false, error, ...(field ? { field } : {}) });

// The sheet's change for the picks made, or the first thing wrong with them.
export function applySheetPicks(sheet: CharacterSheet, picks: SheetPicks, context: SheetPicksContext): SheetPicksResult {
  const wanted = Object.entries(picks.spells ?? {}).filter(([, names]) => names.length);
  if (!hasSeatPicks(picks) && !wanted.length) {
    return refuse("Say which owed choice to make.");
  }
  const extras = context.subclassExtras;
  const applied = applySeatPicks(sheet, sheet.level, picks, context);
  if (!applied.ok) {
    return refuse(applied.problems[0], applied.field);
  }
  const after = applied.sheet;
  const classes = classListFor(after);
  const multiclass = classes.length > 1;
  const choices = picks.featChoices ?? {};

  // The spells the feats and the subclass taken here teach, every pick named.
  const taught = featSpellGrants({
    feats: [
      ...applied.featsTaken.map((name) => ({ name, desc: context.featOf(name)?.desc ?? "" })),
      ...taughtByGrants(applied.training),
    ],
    choices,
    raisedAbility: (feat): keyof AbilityScores | null => applied.raisedBy.get(textKey(feat)) ?? null,
    spellOf: context.spellOf,
    strict: true,
  });
  if (taught.problems.length) {
    return refuse(taught.problems[0], taught.field);
  }

  // The features the choice brings, granted as a level grants them.
  const feats = featsAsRun(after.feats, sheet.campaignId);
  let features = populateFeaturesForClasses(
    [...after.features, ...featFeatures(applied.featsTaken, choices, taught.grants, context.featOf)],
    classes,
    sheet.race,
    feats,
    extras,
  );
  if (picks.asiChoices?.length) {
    features = withAsiLedger(features, asiTaken({ level: sheet.level, features: after.features }));
  }

  // The lists: a subclass's always-prepared spells arrive on their own, and
  // the spells named are learned as the level that owed them teaches them.
  let spellcasting: Spellcasting = sheet.spellcasting;
  const learned: string[] = [];
  const before = new Map(classListFor(sheet).map((entry) => [textKey(entry.id), entry.subclass ?? ""]));
  const { casting, views } = castersOf({ ...after, features }, context);
  const stray = wanted.find(([classId]) => !views.some((view) => sameClass(view.classId, classId)));
  if (stray) {
    return refuse(`${sheet.name} learns no ${findClass(stray[0])?.name ?? stray[0]} spells.`);
  }
  const moved = views.some((view) => (before.get(textKey(view.classId)) ?? "") !== view.subclass);
  if (wanted.length || moved) {
    const owed = spellsOwed({ ...after, features }, context);
    const fromFeats = heldFeatSpellNames(sheet, (feat) => context.featOf(feat)?.desc ?? "", context.spellOf);
    const next: CasterView[] = [];
    for (const [index, view] of views.entries()) {
      const names = dedupeNames(wanted.find(([classId]) => sameClass(classId, view.classId))?.[1] ?? []);
      if (view.style === "spellbook" && names.length) {
        // A level writes two and the sheet only what those levels left.
        const room = owed.find((row) => sameClass(row.classId, view.classId))?.spells ?? 0;
        const spells = names.filter((name) => (context.spellOf(name)?.level ?? 1) > 0);
        if (spells.length > room) {
          return refuse(
            room
              ? `${sheet.name}'s levels leave ${room} more spell${room === 1 ? "" : "s"} to write in the spellbook; ${spells.length} were picked.`
              : `${sheet.name}'s levels have written every spell they give in the spellbook; copy others from a scroll or another book.`,
          );
        }
      }
      const result = levelUpSpells({
        before: view,
        level: view.level,
        subclass: view.subclass,
        list: casting[index].list,
        // The book's count is held to what is owed, just above.
        firstLevel: true,
        abilities: countingScores(sheet, after.abilities),
        freeCantrips: freeCantripsFor(index, context),
        freeSpells: fromFeats,
        features,
        spellOf: context.spellOf,
        picks: names.length ? { kind: "picks", spells: names } : null,
      });
      if ("error" in result) {
        return refuse(result.error);
      }
      learned.push(...names);
      next.push(result.view);
    }
    spellcasting = settleSlots(
      {
        class: classes[0].id,
        subclass: classes[0].subclass ?? "",
        race: sheet.race,
        level: sheet.level,
        xp: sheet.xp,
        classes: multiclass ? classes : [],
        features,
        feats,
        hitDice: sheet.hitDice,
        hitDicePools: sheet.hitDicePools,
        spellcasting: { ...writtenViews(sheet.spellcasting, next, casting, multiclass), ability: casting[0].ability },
        loneClassBefore: sheet.classes.length ? null : sheet.class,
      },
      classes,
      extras,
    );
  }
  spellcasting = withFeatSpells(spellcasting, taught.grants);

  const choiceRecords = withSubclassChoiceRecords({}, applied.training.filter((grant) => grant.choiceId));
  const gained = Math.max(0, after.maxHp - sheet.maxHp);
  const subclasses = classes.filter((entry) => (entry.subclass ?? "") !== (before.get(textKey(entry.id)) ?? ""));
  const patch: FullPatchSheetInput = {
    features,
    proficiencies: after.proficiencies,
    ...(subclasses.length ? (multiclass ? { classes } : { subclass: classes[0].subclass ?? "" }) : {}),
    ...(picks.asiChoices?.length ? { abilities: after.abilities, feats: after.feats } : {}),
    ...(after.maxHp !== sheet.maxHp ? { maxHp: after.maxHp } : {}),
    // Someone who is down stays down: more hit points are no healing.
    ...(gained && sheet.currentHp > 0 ? { currentHp: Math.min(after.maxHp, sheet.currentHp + gained) } : {}),
    ...(after.featChoices !== sheet.featChoices || Object.keys(choiceRecords).length
      ? { featChoices: { ...(after.featChoices ?? {}), ...choiceRecords } }
      : {}),
    ...(spellcasting !== sheet.spellcasting ? { spellcasting } : {}),
  };
  return {
    ok: true,
    patch,
    made: [
      ...subclasses.map((entry) => entry.subclass ?? ""),
      ...applied.featsTaken,
      ...(picks.asiChoices?.some((choice) => choice.mode !== "feat") ? ["Ability Score Improvement"] : []),
      ...(picks.skills ?? []),
      ...(picks.expertise ?? []),
      ...learned,
    ],
  };
}
