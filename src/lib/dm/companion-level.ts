import { admitSheet } from "@/lib/characters/admit";
import { tableAuthors } from "@/lib/db/homebrew";
import { subclassExtrasFor } from "@/lib/db/subclass-extras";
import {
  classGrantsFor,
  featFactsFor,
  raceGrantsFor,
  spellFactsFor,
  subclassIsOffered,
} from "@/lib/characters/catalog";
import { heldFeatSpellNames } from "@/lib/srd/feat-spells";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { defaultRng } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import type {
  Ability,
  AbilityScores,
  CharacterSheet,
  CreateSheetInput,
  Spellcasting,
} from "@/lib/schemas/sheet";
import { levelForXp } from "@/lib/srd";
import { applyAsiChoices, earnedAsiCountFor } from "@/lib/srd/asi";
import { asiTaken } from "@/lib/srd/asi-ledger";
import {
  abilityPriority,
  companionExpertisePicks,
  companionImprovements,
  companionSpellPicks,
} from "@/lib/srd/companion-build";
import { fixedDieValue, levelHpGain } from "@/lib/srd/hit-points";
import { castingClassesOf } from "@/lib/srd/legality/spells";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";
import { buildLevelUp, type LevelUpContext, type LevelUpRequest } from "@/lib/srd/level-up";
import { levelUpSpells } from "@/lib/srd/level-up-spells";
import { classListFor } from "@/lib/srd/multiclass";
import { classSpellPool } from "@/lib/content";
import { casterViewsOf, spellStyleFor, type CasterView } from "@/lib/srd/spell-prep";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { expertiseSlotsFor, subclassLevelFor, subclassNamesFor, subclassSpellsFor } from "@/lib/srd/features";
import { companionOwedPicks } from "@/lib/srd/companion-owed-picks";
import { earnsExperience } from "@/lib/dm/story-xp-logic";

// A companion's sheet is made and levelled by the same rules as a player's:
// the legality check at the door (src/lib/characters/admit.ts, the "engine"
// door) and the level-up builder (src/lib/srd/level-up.ts). What differs is
// who chooses. The engine chooses for a companion (src/lib/srd/
// companion-build.ts), and this module is where those choices meet the
// database. Must not import turn.ts, loop.ts, encounter-tools.ts,
// enemy-damage.ts or mutations.ts, for the reason companion-tools.ts gives.

function emptyView(classId: string, ability: CasterView["ability"], level: number): CasterView {
  return {
    classId,
    ability,
    level,
    subclass: "",
    style: spellStyleFor(classId),
    known: [],
    prepared: [],
    cantrips: [],
    pending: [],
    spellbook: [],
  };
}

export type CompanionDraft = {
  campaign: Campaign;
  level: number;
  // The sheet as drafted: base scores with the race's increase in them, no
  // improvements yet, and no spell lists.
  sheet: CreateSheetInput;
  // Spells whoever recruited them asked for.
  wantedSpells: string[];
};

export type CompanionSheet =
  | { ok: true; sheet: CreateSheetInput; notes: string[] }
  | ({ ok: false } & ToolError);

// A drafted companion as a legal character of its level: the improvements
// its class has earned by then, a spell list the class's tables allow, and
// every derived number written by the legality check.
export function legalCompanionSheet(draft: CompanionDraft): CompanionSheet {
  const { campaign, level } = draft;
  const notes: string[] = [];
  // The table's workshop classes are described too (issue #833): a
  // companion of one came out with no spells at all.
  const klass = classGrantsFor(draft.sheet.class, tableAuthors(campaign.id));
  if (!klass) {
    // A class no table describes has nothing to be derived from.
    return { ok: true, sheet: draft.sheet, notes };
  }
  const subclass = companionSubclass(klass.id, level, draft.sheet.subclass);
  const classes = [{ id: klass.id, subclass, level }];
  const asiChoices = companionImprovements(
    draft.sheet.abilities,
    abilityPriority(klass),
    earnedAsiCountFor(classes),
  );
  const abilities = applyAsiChoices(draft.sheet.abilities, asiChoices);

  let spellcasting: Spellcasting = null;
  const [casting] = castingClassesOf(classes, (classId) => classGrantsFor(classId, tableAuthors(campaign.id)), subclassExtrasFor(tableAuthors(campaign.id)));
  if (casting) {
    const spellOf = (name: string) => spellFactsFor(name, tableAuthors(campaign.id));
    // With its subclass: a college or a domain may hold spells beside the
    // class's counts (src/lib/srd/class-spell-grants.ts).
    const before = { ...emptyView(klass.id, casting.ability, level), subclass };
    const picks = companionSpellPicks({
      before,
      level,
      abilities,
      firstLevel: true,
      freeCantrips: 0,
      // The subclass's always-prepared spells come free: a choice spent on
      // one would be a choice lost.
      // The list the save's check reads, homebrew included (issue #833).
      candidates: withoutGranted(classSpellPool(casting.list, tableAuthors(campaign.id)), subclassSpellsFor(klass.id, subclass, level, subclassExtrasFor(tableAuthors(campaign.id)))),
      wanted: draft.wantedSpells.map((name) => spellOf(name)?.name ?? name),
    });
    const passed = draft.wantedSpells.filter(
      (name) => !picks.some((pick) => textKey(pick) === textKey(spellOf(name)?.name ?? name)),
    );
    if (passed.length) {
      notes.push(
        `${passed.join(", ")} ${passed.length === 1 ? "is" : "are"} not within a level ${level} ${klass.name}'s reach (off the class's list, above its slots, or past the number it holds), so ${passed.length === 1 ? "it was" : "they were"} left off.`,
      );
    }
    const filed = levelUpSpells({
      before,
      level,
      subclass,
      list: casting.list,
      firstLevel: true,
      abilities,
      freeCantrips: 0,
      spellOf,
      picks: { kind: "picks", spells: picks },
    });
    const view = "error" in filed ? before : filed.view;
    spellcasting = {
      ability: casting.ability,
      slots: {},
      known: view.known,
      prepared: view.prepared,
      cantrips: view.cantrips,
      ...(view.style === "spellbook" ? { spellbook: view.spellbook } : {}),
    };
  }

  const admit = (sheet: CreateSheetInput) =>
    admitSheet({ door: "engine", level, sheet, userId: campaign.ownerUserId, campaign });
  const sent: CreateSheetInput = { ...draft.sheet, subclass, abilities, asiChoices, spellcasting };
  let admitted = admit(sent);
  if (!admitted.ok) {
    return { ok: false, error: admitted.problems[0] ?? "That companion is not within the rules.", retry: true };
  }
  // A rogue's or a bard's expertise, in the best of the skills the rules
  // gave them (the background's among them), once the sheet holds them all.
  const held = admitted.sheet.proficiencies.expertise ?? [];
  const expertise = companionExpertisePicks(
    admitted.sheet.proficiencies.skills,
    abilities,
    held,
    expertiseSlotsFor(klass.id, level) - held.length,
  );
  if (expertise.length) {
    // The same sheet again with the picks: the admitted one already holds
    // its improvements, and would be judged as taking them twice.
    const doubled = admit({ ...sent, proficiencies: { ...sent.proficiencies, expertise: [...held, ...expertise] } });
    if (doubled.ok) {
      admitted = doubled;
    } else {
      notes.push(`Their expertise could not be placed: ${doubled.problems[0] ?? "the rules refused it"}`);
    }
  }
  return { ok: true, sheet: admitted.sheet, notes };
}

// A spell list without the spells a subclass already grants.
function withoutGranted<T extends string | { name: string }>(candidates: T[], granted: string[]): T[] {
  const free = new Set(granted.map(textKey));
  return candidates.filter((candidate) => !free.has(textKey(typeof candidate === "string" ? candidate : candidate.name)));
}

// The subclass a companion holds at a class level: the one whoever made it
// named, else, from the level the class takes one (SRD 5.1: a paladin swears
// an oath at 3rd level), the class's SRD subclass, so a companion is never a
// level 5 paladin with no oath. Below that level, none.
export function companionSubclass(classId: string, classLevel: number, named: string | null | undefined): string {
  const held = String(named ?? "").trim();
  if (held) {
    return held;
  }
  const at = subclassLevelFor(classId);
  return at !== null && classLevel >= at ? (subclassNamesFor(classId)[0] ?? "") : "";
}

function contextFor(campaign: Campaign, sheet: CharacterSheet): LevelUpContext {
  const owner = tableAuthors(campaign.id);
  return {
    hpMethod: campaign.gameSettings.hpMethod ?? "average",
    // A companion keeps to the class it was recruited in.
    multiclassAllowed: false,
    // The table's workshop classes, read for whoever runs the table, as at
    // a player's level-up (issue #833).
    classOf: (classId) => classGrantsFor(classId, owner),
    racialCantrips: raceGrantsFor(sheet.race, owner)?.cantripChoice?.count ?? 0,
    spellOf: (name) => spellFactsFor(name, owner),
    featOf: (name) => featFactsFor(name, owner),
    subclassOffered: (classId, name) => subclassIsOffered(classId, name, owner),
    rollDie: defaultRng,
    subclassExtras: subclassExtrasFor(owner),
    autoPicks: true,
  };
}

// One level, with the companion's own choices, through the builder every
// level-up goes through. Null when the rules refuse the level (a companion
// at 0 hit points levels once it is back on its feet).
function levelOnce(campaign: Campaign, sheet: CharacterSheet): CharacterSheet | null {
  const [leading] = classListFor(sheet);
  const klass = classGrantsFor(leading.id, tableAuthors(campaign.id));
  if (!klass) {
    // No table for the class: the level, and what any level brings (hit
    // dice, the fixed hit points of the die the sheet holds).
    if (sheet.currentHp <= 0 || sheet.deathSaves?.dead) {
      return null;
    }
    const gain = levelHpGain(fixedDieValue(Number(sheet.hitDice.die.slice(1))), sheet.abilities.con);
    return patchSheet(sheet.id, {
      level: sheet.level + 1,
      maxHp: sheet.maxHp + gain,
      currentHp: sheet.currentHp + gain,
    });
  }
  const after = classListFor(sheet).map((entry, index) =>
    index === 0 ? { ...entry, level: entry.level + 1 } : entry,
  );
  const owed = Math.max(0, earnedAsiCountFor(after) - asiTaken(sheet));
  const asiChoices = companionImprovements(sheet.abilities, abilityPriority(klass), owed);
  const abilities = applyAsiChoices(sheet.abilities, asiChoices);

  let picks: string[] = [];
  // The table's workshop subclasses: one that casts as an Eldritch Knight,
  // or hands out always-prepared spells, does so for a companion too.
  const extras = subclassExtrasFor(tableAuthors(campaign.id));
  const casting = castingClassesOf(after, (classId) => classGrantsFor(classId, tableAuthors(campaign.id)), extras, sheet.spellcasting).find(
    (entry) => textKey(entry.entry.id) === textKey(leading.id),
  );
  if (casting) {
    const held = casterViewsOf(sheet, extras).find(
      (view) => !sheet.spellcasting?.casters?.length || textKey(view.classId) === textKey(leading.id),
    );
    picks = companionSpellPicks({
      before: {
        ...(held ? { ...held, classId: leading.id, level: leading.level } : emptyView(leading.id, casting.ability, leading.level)),
        subclass: companionSubclass(leading.id, leading.level + 1, leading.subclass),
      },
      level: leading.level + 1,
      abilities,
      firstLevel: !held,
      freeCantrips: 0,
      // A feat's spells (Fey Touched's misty step) sit on top of the class's.
      freeSpells: heldFeatSpellNames(
        sheet,
        (feat) => featFactsFor(feat, tableAuthors(campaign.id))?.desc ?? "",
        (name) => spellFactsFor(name, tableAuthors(campaign.id)),
      ),
      candidates: withoutGranted(
        classSpellPool(casting.list, tableAuthors(campaign.id)),
        subclassSpellsFor(leading.id, companionSubclass(leading.id, leading.level + 1, leading.subclass), leading.level + 1, extras),
      ),
    });
  }

  // The class's subclass, once it reaches the level that grants one.
  const subclass = companionSubclass(leading.id, leading.level + 1, leading.subclass);
  // Expertise the class has given by the new level and the companion has not
  // placed: this level's, and any an older build left empty.
  const heldExpertise = sheet.proficiencies.expertise ?? [];
  const expertise = companionExpertisePicks(
    sheet.proficiencies.skills,
    abilities,
    heldExpertise,
    after.reduce((sum, entry) => sum + expertiseSlotsFor(entry.id, entry.level), 0) - heldExpertise.length,
  );
  const request: LevelUpRequest = {
    level: sheet.level + 1,
    levelUpClass: leading.id,
    ...(subclass && subclass !== leading.subclass ? { subclass } : {}),
    ...(asiChoices.length ? { asiChoices } : {}),
    ...(expertise.length ? { expertise } : {}),
  };
  const context = contextFor(campaign, sheet);
  let built = buildLevelUp(
    sheet,
    picks.length ? { ...request, levelUpSpells: picks } : request,
    context,
  );
  if ("error" in built && picks.length) {
    // The level is not held up by a spell the tables would not take.
    built = buildLevelUp(sheet, request, context);
  }
  if ("error" in built && expertise.length) {
    // Nor by an expertise pick.
    built = buildLevelUp(sheet, { ...request, expertise: undefined }, context);
  }
  if ("error" in built) {
    return null;
  }
  return patchSheet(sheet.id, built.patch);
}

function improvedScores(before: AbilityScores, after: AbilityScores): string {
  const raised = (Object.keys(after) as Ability[])
    .filter((ability) => after[ability] > before[ability])
    .map((ability) => `${ABILITY_NAMES[ability]} ${after[ability]}`);
  return raised.length ? ` Improved: ${raised.join(", ")}.` : "";
}

// The class features' picks a companion owes (a fighting style, invocations,
// a pact boon), made by the engine (src/lib/srd/companion-owed-picks.ts):
// at recruitment, and after each level that may open more. A summoned
// creature's sheet is its stat block and makes none. Returns the picks made.
export function settleCompanionPicks(campaign: Campaign, sheetId: string): string[] {
  const sheet = getSheetById(sheetId);
  if (!sheet?.isCompanion || sheet.summon) {
    return [];
  }
  const owner = tableAuthors(campaign.id);
  const picked = companionOwedPicks(sheet, { extras: subclassExtrasFor(owner), campaignId: campaign.id, spellOf: (name) => spellFactsFor(name, owner) });
  if (!picked) {
    return [];
  }
  patchSheet(sheet.id, {
    features: picked.features,
    proficiencies: picked.proficiencies,
    ...(picked.featChoices ? { featChoices: picked.featChoices } : {}),
    ...(picked.spellcasting ? { spellcasting: picked.spellcasting } : {}),
  });
  return picked.made;
}

// Companions have no level-up dialog, so an XP award that crosses a level
// threshold levels them on the spot, one level after another, each built
// from the companion's own choices: hit points by the table's method, the
// improvements its class has earned, new spells for a caster, and the
// class's subclass when it reaches one (companionSubclass).
export function autoLevelCompanion(campaign: Campaign, sheetId: string): string | null {
  const start = getSheetById(sheetId);
  if (!start?.isCompanion || !earnsExperience(start)) {
    return null;
  }
  const target = levelForXp(start.xp);
  let sheet = start;
  while (sheet.level < target) {
    const next = levelOnce(campaign, sheet);
    if (!next || next.level <= sheet.level) {
      break;
    }
    sheet = next;
  }
  if (sheet.level === start.level) {
    return null;
  }
  const chose = settleCompanionPicks(campaign, sheet.id);
  sheet = getSheetById(sheet.id) ?? sheet;
  publishPersisted(campaign.id, "sheet_updated", { sheet });
  insertCharacterEvent({
    libraryCharacterId: null,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind: "level_up",
    summary: `${sheet.name} reached level ${sheet.level}.`,
  });
  return `${sheet.name} leveled up to ${sheet.level} automatically (companions level with the party).${improvedScores(start.abilities, sheet.abilities)}${chose.length ? ` Chose: ${chose.join(", ")}.` : ""}`;
}
