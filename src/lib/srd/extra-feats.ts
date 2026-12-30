// A feat beyond what the character earned (issue 1542). A feat comes from an
// Ability Score Improvement or from a species; anything more is a gift: the
// GM's at their table, or one the owner gave their own hero in the library.
//
// The feat stands in `feats` like any other, so every engine, the prompt and
// the sheet read it with no rule of their own, and beside it an entry in
// `extraFeats` says it is extra, who gave it and what it added. That record
// is what the doors need: the legality check judges the character without its
// extras, so a gift is never counted against the level's improvements
// (src/lib/characters/admit.ts), and taking a feat back takes back exactly
// what it gave.
//
// The pieces are the level-up's (src/lib/srd/level-up.ts): the point, the
// save, the training, the spells and their free casts, the hit points.
//
// Pure: the catalog is handed in.
import { z } from "zod";
import { EXTRA_FEATS_MAX, extraFeatSchema, featChoice, withFeatChoice, type CreateSheetInput, type ExtraFeat, type FullPatchSheetInput, type Proficiencies } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { applyFeatIncrease, featSaveProficiency } from "@/lib/srd/feat-effects";
import { applyFeatGrants, featGrantSpec } from "@/lib/srd/feat-grants";
import { elementalAdeptFeatureName } from "@/lib/srd/feat-combat";
import { featRepeatRefusal } from "@/lib/srd/feat-repeat";
import { featSpellGrants, freeCastFeatures, withFeatSpells } from "@/lib/srd/feat-spells";
import { populateFeaturesForClasses } from "@/lib/srd/features";
import { hpBonusPerLevelFor, retroactiveHp } from "@/lib/srd/hit-points";
import { classListFor } from "@/lib/srd/multiclass";
import { ritualBooksOf } from "@/lib/srd/ritual-book";
import { hpBonusPerLevel } from "@/lib/srd/race-id";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";
import type { ClassGrants, FeatFacts, SpellFacts } from "@/lib/srd/legality/types";

// The parts of a sheet an extra feat reads or writes; a library sheet and a
// table's both have them.
export type FeatHolder = Pick<
  CreateSheetInput,
  "name" | "race" | "class" | "subclass" | "abilities" | "maxHp" | "feats" | "features" | "proficiencies" | "spellcasting" | "featChoices" | "extraFeats"
> & { classes?: CreateSheetInput["classes"] };

export type ExtraFeatContext = {
  classOf: (classId: string) => ClassGrants | null;
  featOf: (name: string) => FeatFacts | null;
  spellOf: (name: string) => SpellFacts | null;
  subclassExtras?: SubclassExtras;
};

// How the feat's picks are held. "strict": every one is made and is one the
// feat offers. "waits": one left open is owed, one named is still checked (a
// file from another server). "lenient": what fits is applied (a hero whose
// picks were judged where they were made, a story's gift).
export type GiftPicks = "strict" | "waits" | "lenient";

export type Given<T> = { ok: true; sheet: T; owed: string[] } | { ok: false; problems: string[] };

type Gave = NonNullable<ExtraFeat["gave"]>;
type TrainingKind = "languages" | "skills" | "expertise" | "weapons" | "tools" | "armor";
const TRAINING: TrainingKind[] = ["languages", "skills", "expertise", "weapons", "tools", "armor"];

const same = (a: string, b: string) => textKey(a) === textKey(b);
const added = (before: readonly string[] | undefined, after: readonly string[] | undefined) =>
  (after ?? []).filter((entry) => !(before ?? []).some((held) => same(held, entry)));
const less = (list: readonly string[] | undefined, gone: readonly string[] | undefined) =>
  gone?.length ? (list ?? []).filter((entry) => !gone.some((name) => same(name, entry))) : [...(list ?? [])];

// The entries the character has, and the ones that wait or were left out.
export const appliedExtras = (sheet: Pick<FeatHolder, "extraFeats">): ExtraFeat[] => (sheet.extraFeats ?? []).filter((entry) => !entry.state);
export const waitingExtras = (sheet: Pick<FeatHolder, "extraFeats">): ExtraFeat[] => (sheet.extraFeats ?? []).filter((entry) => entry.state === "waiting");
export const leftOutExtras = (sheet: Pick<FeatHolder, "extraFeats">): ExtraFeat[] => (sheet.extraFeats ?? []).filter((entry) => entry.state === "out");

// The entry as it was asked for, with nothing about where it is applied:
// what a library keeps, a builder sends and a new seat starts from.
export function plainExtra(entry: ExtraFeat): ExtraFeat {
  const plain = { ...entry };
  delete plain.gave;
  delete plain.state;
  return plain;
}

// The sheet as another shelf gets it (a file, a workshop bundle, a companion
// kept from a table): which tables let a feat in means nothing there, and
// believed from a file it would let a feat past a table's GM. One that waited
// or was left out was never the character's.
export function travellingExtras<T extends Pick<FeatHolder, "extraFeats">>(sheet: T): T {
  if (!sheet.extraFeats) {
    return sheet;
  }
  const extras = appliedExtras(sheet).map((entry) => {
    const kept = { ...entry };
    delete kept.campaignId;
    delete kept.allowedAt;
    return kept;
  });
  return { ...sheet, extraFeats: extras.length ? extras : undefined };
}

const sameExtra = (a: ExtraFeat, b: ExtraFeat) =>
  same(a.feat, b.feat) && textKey(a.picks?.damageType ?? "") === textKey(b.picks?.damageType ?? "");

export const findExtra = (list: readonly ExtraFeat[] | null | undefined, wanted: ExtraFeat): ExtraFeat | undefined =>
  (list ?? []).find((entry) => sameExtra(entry, wanted));

// The feats on the sheet that were earned: `feats` less the extras.
export function earnedFeats(sheet: Pick<FeatHolder, "feats" | "extraFeats">): string[] {
  const left = [...sheet.feats];
  for (const entry of appliedExtras(sheet)) {
    const at = left.findLastIndex((name) => same(name, entry.feat));
    if (at >= 0) {
      left.splice(at, 1);
    }
  }
  return left;
}

function hitPointsMoved(before: FeatHolder, after: Pick<FeatHolder, "abilities" | "feats">, level: number, context: ExtraFeatContext): number {
  const classes = classListFor({ ...before, level }).map((entry) => ({ die: context.classOf(entry.id)?.hitDie ?? 8, level: entry.level }));
  const dwarf = hpBonusPerLevel(before.race) > 0;
  const perLevel = (feats: string[]) => hpBonusPerLevelFor(dwarf, feats.map((feat) => context.featOf(feat)?.runsAs ?? feat));
  return retroactiveHp(
    classes,
    { con: before.abilities.con, perLevelBonus: perLevel(before.feats) },
    { con: after.abilities.con, perLevelBonus: perLevel(after.feats) },
  );
}

const heldHp = (value: number) => Math.max(1, Math.min(500, value));

// One feat's pieces on the sheet, and what of them is new to it. `again`: the
// feat is already applied and is only made whole, after another gift that had
// given the same thing first was taken back.
function applied<T extends FeatHolder>(
  sheet: T,
  entry: ExtraFeat,
  facts: FeatFacts,
  context: ExtraFeatContext,
  mode: GiftPicks,
  again: boolean,
): { sheet: T; gave: Gave; raised: ExtraFeat["ability"] | null; problems: string[]; owed: string[] } {
  const problems: string[] = [];
  const owed: string[] = [];
  const strict = mode !== "lenient";
  const picksMayWait = mode === "waits";
  const picks = entry.picks ?? {};
  const choices = { [textKey(facts.name)]: picks };
  const described = [{ name: facts.name, desc: facts.desc }];

  // ---- the ability point, and Resilient's save ----
  let abilities = sheet.abilities;
  let raised: ExtraFeat["ability"] | null = entry.ability ?? null;
  let points = 0;
  if (!again || !entry.gave?.points) {
    const increase = applyFeatIncrease(abilities, facts.name, entry.ability ?? null, facts.desc);
    if ("error" in increase) {
      raised = null;
      if (mode === "strict") {
        problems.push(increase.error);
      } else if (picksMayWait) {
        owed.push(increase.error);
      }
    } else {
      abilities = increase.abilities;
      raised = increase.raised;
      points = raised ? abilities[raised] - sheet.abilities[raised] : 0;
    }
  }
  const save = featSaveProficiency(facts.runsAs ?? facts.name, raised, facts.desc);
  const saves = save && !sheet.proficiencies.saves.includes(save) ? [save] : [];

  // ---- training ----
  const granted = applyFeatGrants({ proficiencies: sheet.proficiencies, feats: described, choices, strict, picksMayWait });
  problems.push(...granted.problems);
  owed.push(...(granted.owed ?? []));
  const proficiencies: Proficiencies = saves.length
    ? { ...granted.proficiencies, saves: [...granted.proficiencies.saves, ...saves] }
    : granted.proficiencies;

  // ---- spells, free casts, Elemental Adept's type ----
  const taught = featSpellGrants({ feats: described, choices, raisedAbility: () => raised, spellOf: context.spellOf, strict, picksMayWait });
  problems.push(...taught.problems);
  owed.push(...(taught.owed ?? []));
  const spellcasting = withFeatSpells(sheet.spellcasting, taught.grants);
  const spec = featGrantSpec(facts.desc);
  const element = textKey(picks.damageType ?? "");
  const features = [...freeCastFeatures(taught.grants), ...(spec.damageTypes.includes(element) ? [elementalAdeptFeatureName(element)] : [])]
    .map((name) => name.slice(0, 80))
    .filter((name) => !sheet.features.some((feature) => same(feature.name, name)));

  const recordsChoice = Object.keys(picks).length > 0 && !featChoice(sheet.featChoices, facts.name);
  const before = sheet.spellcasting;
  const gave: Gave = Object.fromEntries(
    Object.entries({
      points,
      saves,
      ...Object.fromEntries(TRAINING.map((kind) => [kind, added(sheet.proficiencies[kind], proficiencies[kind])])),
      cantrips: added(before?.cantrips, spellcasting?.cantrips),
      spells: added(before?.known, spellcasting?.known),
      rituals: added(before?.spellbook, spellcasting?.spellbook),
      features,
      block: !before && spellcasting ? true : undefined,
      choice: recordsChoice ? true : undefined,
    }).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value))),
  );
  return {
    sheet: {
      ...sheet,
      abilities,
      proficiencies,
      spellcasting,
      features: features.length ? [...sheet.features, ...features.map((name) => ({ name, source: "story" as const }))] : sheet.features,
      ...(recordsChoice ? { featChoices: withFeatChoice(sheet.featChoices ?? {}, facts.name, picks) } : {}),
    },
    gave,
    raised,
    problems,
    owed,
  };
}

const merged = (first: Gave | undefined, second: Gave): Gave => {
  const lists = [...TRAINING, "saves", "cantrips", "spells", "rituals", "features"] as const;
  const out: Record<string, unknown> = { ...(first ?? {}), ...second };
  for (const key of lists) {
    const both = [...((first?.[key] as string[] | undefined) ?? []), ...((second[key] as string[] | undefined) ?? [])];
    if (both.length) {
      out[key] = both;
    }
  }
  return out as Gave;
};

const withEntry = (list: readonly ExtraFeat[] | undefined, entry: ExtraFeat): ExtraFeat[] => {
  const at = (list ?? []).findIndex((held) => sameExtra(held, entry));
  return at < 0 ? [...(list ?? []), entry] : (list ?? []).map((held, index) => (index === at ? entry : held));
};

// The sheet with the feat given whole: its name, its point, its training, its
// spells, its hit points, and the entry that says it is extra. Its
// prerequisite is the giver's to weigh and is not asked here; a feat is still
// taken once, but for the one whose text allows another (feat-repeat.ts).
export function giveExtraFeat<T extends FeatHolder>(
  sheet: T,
  level: number,
  asked: ExtraFeat,
  context: ExtraFeatContext,
  mode: GiftPicks,
): Given<T> {
  const entry = plainExtra(asked);
  if (sheet.feats.some((feat) => same(feat, entry.feat))) {
    const refusal = featRepeatRefusal(sheet, entry.feat, entry.picks);
    if (refusal) {
      return { ok: false, problems: [refusal] };
    }
  }
  const facts = context.featOf(entry.feat);
  if (!facts) {
    if (mode !== "lenient") {
      return { ok: false, problems: [`"${entry.feat}" is not a feat this table offers; pick one from the feat list.`] };
    }
    // A feat no catalog here knows (a workshop's, since deleted): the name
    // is all there is to give.
    return { ok: true, owed: [], sheet: { ...sheet, feats: [...sheet.feats, entry.feat], extraFeats: withEntry(sheet.extraFeats, { ...entry, gave: {} }) } };
  }
  const result = applied(sheet, entry, facts, context, mode, false);
  if (result.problems.length) {
    return { ok: false, problems: [...new Set(result.problems)] };
  }
  const feats = [...sheet.feats, facts.name];
  const maxHp = heldHp(sheet.maxHp + hitPointsMoved(sheet, { abilities: result.sheet.abilities, feats }, level, context));
  return {
    ok: true,
    owed: result.owed,
    sheet: {
      ...result.sheet,
      feats,
      maxHp,
      // The score it raised is kept even where the feat offers only one: a
      // spell it teaches is cast with it (feat-spells.ts featSpellAbility).
      extraFeats: withEntry(sheet.extraFeats, { ...entry, feat: facts.name, ...(result.raised ? { ability: result.raised } : {}), gave: result.gave }),
    },
  };
}

// One applied extra off the sheet, with exactly what it had added.
function without<T extends FeatHolder>(sheet: T, level: number, entry: ExtraFeat, context: ExtraFeatContext): T {
  const gave = entry.gave ?? {};
  const raised = entry.ability ?? null;
  const abilities = gave.points && raised ? { ...sheet.abilities, [raised]: Math.max(1, sheet.abilities[raised] - gave.points) } : sheet.abilities;
  const at = sheet.feats.findLastIndex((feat) => same(feat, entry.feat));
  const feats = at < 0 ? sheet.feats : sheet.feats.filter((_, index) => index !== at);
  const trained: Proficiencies = { ...sheet.proficiencies, saves: sheet.proficiencies.saves.filter((save) => !(gave.saves ?? []).includes(save)) };
  for (const kind of TRAINING) {
    trained[kind] = less(sheet.proficiencies[kind], gave[kind]);
  }
  // Expertise doubles a proficiency the character has: one taken since on a
  // skill or tool this feat gave goes with it.
  const gone = [...(gave.skills ?? []), ...(gave.tools ?? [])];
  trained.expertise = less(trained.expertise, gone);

  let spellcasting = sheet.spellcasting;
  if (spellcasting && (gave.cantrips || gave.spells || gave.rituals)) {
    const lists = {
      ...spellcasting,
      cantrips: less(spellcasting.cantrips, gave.cantrips),
      known: less(spellcasting.known, gave.spells),
      prepared: less(spellcasting.prepared, gave.spells),
      ...(spellcasting.spellbook ? { spellbook: less(spellcasting.spellbook, gave.rituals) } : {}),
    };
    // Each caster class's own list too, which the ones above are the union
    // of: left there, the spell came back at the next level.
    if (lists.casters?.length) {
      lists.casters = lists.casters.map((caster) => ({
        ...caster,
        cantrips: less(caster.cantrips, gave.cantrips),
        known: less(caster.known, gave.spells),
        prepared: less(caster.prepared, gave.spells),
        ...(caster.spellbook ? { spellbook: less(caster.spellbook, gave.rituals) } : {}),
      }));
    }
    // A ritual found since goes with the last ritual book of a character with
    // no other spells.
    const shelved = lists.spellbook?.length && ritualBooksOf({ ...sheet, level, feats }).length;
    const empty = !lists.cantrips.length && !lists.known.length && !lists.prepared.length && !shelved;
    // The lists the feat opened go with it, unless something else fills them.
    spellcasting = gave.block && empty && !Object.keys(lists.slots).length ? null : lists;
  }

  const kept = gave.features?.length
    ? sheet.features.filter((feature) => !(feature.source === "story" && gave.features!.some((name) => same(name, feature.name))))
    : sheet.features;
  // A pick from a slot the feat opened (Martial Adept's maneuvers) closes
  // with it. A class no table describes grants nothing to weigh it against.
  const classes = classListFor({ ...sheet, level });
  const features = context.classOf(sheet.class) && kept.some((feature) => feature.source === "choice")
    ? populateFeaturesForClasses(kept, classes, sheet.race, feats.map((feat) => context.featOf(feat)?.runsAs ?? feat), context.subclassExtras)
    : kept;

  let featChoices = sheet.featChoices;
  if (gave.choice && featChoices) {
    featChoices = Object.fromEntries(Object.entries(featChoices).filter(([key]) => key !== textKey(entry.feat)));
  }
  return {
    ...sheet,
    abilities,
    feats,
    proficiencies: trained,
    spellcasting,
    features,
    ...(featChoices ? { featChoices } : {}),
    maxHp: heldHp(sheet.maxHp + hitPointsMoved(sheet, { abilities, feats }, level, context)),
    extraFeats: (sheet.extraFeats ?? []).filter((held) => held !== entry),
  };
}

// The character without any of its extras: what its level and its species
// gave it. The ones that wait or were left out were never on it. The entries
// come back beside it, as they were asked for.
export function withoutExtraFeats<T extends FeatHolder>(sheet: T, level: number, context: ExtraFeatContext): { sheet: T; extras: ExtraFeat[] } {
  const extras = sheet.extraFeats ?? [];
  if (!extras.length) {
    return { sheet, extras: [] };
  }
  let bare = sheet;
  for (const entry of [...extras].reverse()) {
    // An entry with no record of what it gave is not written into this
    // sheet: one that waits, or a character sent without its extras.
    if (entry.gave) {
      bare = without(bare, level, entry, context);
    }
  }
  return { sheet: { ...bare, extraFeats: undefined }, extras };
}

// One extra feat taken back. What another extra gives too, and this one had
// given first, stays: the others are made whole again.
export function takeExtraFeat<T extends FeatHolder>(sheet: T, level: number, entry: ExtraFeat, context: ExtraFeatContext): T {
  const held = (sheet.extraFeats ?? []).find((candidate) => sameExtra(candidate, entry));
  if (!held) {
    return sheet;
  }
  if (held.state) {
    return { ...sheet, extraFeats: (sheet.extraFeats ?? []).filter((candidate) => candidate !== held) };
  }
  let next = without(sheet, level, held, context);
  for (const other of appliedExtras(next)) {
    const facts = context.featOf(other.feat);
    if (!facts) {
      continue;
    }
    const topped = applied(next, other, facts, context, "lenient", true);
    if (!Object.keys(topped.gave).length) {
      continue;
    }
    next = {
      ...topped.sheet,
      maxHp: heldHp(next.maxHp + hitPointsMoved(next, { abilities: topped.sheet.abilities, feats: next.feats }, level, context)),
      extraFeats: withEntry(next.extraFeats, { ...other, gave: merged(other.gave, topped.gave) }),
    };
  }
  return next;
}

// What an extra feat moved on a table's sheet, as the patch it is written
// with. `features` always rides along: the counters (Lucky's points, a free
// cast) are sized again only when it does (src/lib/db/sheets.ts patchSheet).
// Hit points the feat added are there to spend; ones it took come off the
// top. A hero who is down stays down.
export function giftPatch<T extends FeatHolder & { currentHp: number }>(before: T, after: T) {
  const moved = <K extends keyof FeatHolder>(key: K) => (JSON.stringify(before[key]) === JSON.stringify(after[key]) ? {} : { [key]: after[key] });
  const gained = after.maxHp - before.maxHp;
  const currentHp = before.currentHp > 0 ? Math.max(1, Math.min(after.maxHp, before.currentHp + Math.max(0, gained))) : before.currentHp;
  return {
    ...moved("abilities"),
    ...moved("maxHp"),
    ...(currentHp !== before.currentHp ? { currentHp } : {}),
    ...moved("feats"),
    ...moved("proficiencies"),
    ...moved("spellcasting"),
    features: after.features,
    ...(JSON.stringify(before.featChoices ?? {}) === JSON.stringify(after.featChoices ?? {}) ? {} : { featChoices: after.featChoices ?? {} }),
    extraFeats: after.extraFeats ?? [],
  } satisfies Partial<Record<keyof FeatHolder | "currentHp", unknown>> as Pick<FullPatchSheetInput, "abilities" | "maxHp" | "currentHp" | "feats" | "features" | "proficiencies" | "spellcasting" | "featChoices" | "extraFeats">;
}

// ---- a hero bringing extras to a table ----

// The sheet with these extras given to it, in order, and the ones that wait
// or were left out kept beside it. The sheet is one without extras.
export function withExtraFeats<T extends FeatHolder>(
  bare: T,
  level: number,
  entries: readonly ExtraFeat[],
  context: ExtraFeatContext,
  mode: GiftPicks,
): Given<T> {
  let sheet: T = { ...bare, extraFeats: undefined };
  const problems: string[] = [];
  const owed: string[] = [];
  for (const entry of entries) {
    if (entry.state) {
      sheet = { ...sheet, extraFeats: withEntry(sheet.extraFeats, { ...plainExtra(entry), state: entry.state }) };
      continue;
    }
    const given = giveExtraFeat(sheet, level, entry, context, mode);
    if (given.ok) {
      sheet = given.sheet;
      owed.push(...given.owed);
    } else {
      problems.push(...given.problems);
    }
  }
  return problems.length ? { ok: false, problems } : { ok: true, sheet, owed };
}

export type SeatRule = {
  campaignId: string;
  // The hero's player runs this table's story: what they gave their own hero
  // comes along (a table's GM weighs it, and here they are that GM).
  ownStory: boolean;
  // The seat this one replaces, when it does: what was decided there stands.
  held?: readonly ExtraFeat[] | null;
};

// The extras a hero sits down with: the ones that come along, the ones that
// wait for whoever runs the story, the ones they left out before, and the
// gifts this table already gave. Entries come back plain; the door applies
// the ones with no state.
export function seatedExtras(brought: readonly ExtraFeat[] | undefined, rule: SeatRule): ExtraFeat[] {
  const seated = (brought ?? []).map((entry): ExtraFeat => {
    const plain = plainExtra(entry);
    const decided = findExtra(rule.held, entry);
    if (decided) {
      return { ...plain, ...(decided.allowedAt ? { allowedAt: decided.allowedAt } : {}), ...(decided.state ? { state: decided.state } : {}) };
    }
    const comes = rule.ownStory || entry.campaignId === rule.campaignId || (entry.allowedAt ?? []).includes(rule.campaignId);
    return comes ? plain : { ...plain, state: "waiting" };
  });
  const gifts = (rule.held ?? []).filter((entry) => !entry.state && entry.campaignId === rule.campaignId && !findExtra(seated, entry));
  return [...seated, ...gifts.map(plainExtra)];
}

// The extras a library keeps when a table's sheet comes home: the ones the
// hero has there, and its own that waited or were left out, which only that
// table turned down. A gift that table gave and took back does not stay.
export function homeExtras(library: readonly ExtraFeat[] | undefined, sheet: Pick<FeatHolder, "extraFeats">, campaignId: string): ExtraFeat[] {
  const own = (library ?? []).filter((entry) => !findExtra(appliedExtras(sheet), entry) && entry.campaignId !== campaignId);
  return own.map((entry) => {
    const allowedAt = (entry.allowedAt ?? []).filter((id) => id !== campaignId);
    return { ...plainExtra(entry), allowedAt: allowedAt.length ? allowedAt : undefined };
  });
}

// The GM's word on an extra a hero brought: allowed, it is remembered for
// the next time the hero sits down here; left out, that is forgotten.
export function decidedExtra(entry: ExtraFeat, campaignId: string, allow: boolean): ExtraFeat {
  const others = (entry.allowedAt ?? []).filter((id) => id !== campaignId);
  const plain = plainExtra(entry);
  delete plain.allowedAt;
  const allowedAt = allow ? [...others, campaignId].slice(-20) : others;
  return { ...plain, ...(allowedAt.length ? { allowedAt } : {}), ...(allow ? {} : { state: "out" as const }) };
}

// ---- giving and taking back, by hand ----

const giftRefSchema = z.object({
  feat: z.string().trim().min(1).max(80),
  // Which Elemental Adept, where a hero has more than one.
  damageType: z.string().trim().max(20).optional(),
});

// What a hand on the sheet asks for: a table's lead in the editor or on a
// card in the lobby, an owner on their hero's library page. Who gave a feat
// and what it added are the server's to write.
export const giftChangeSchema = z
  .object({
    give: z.array(extraFeatSchema.pick({ feat: true, ability: true, picks: true })).max(EXTRA_FEATS_MAX).optional(),
    take: z.array(giftRefSchema).max(EXTRA_FEATS_MAX).optional(),
    // The two answers to "brings an extra feat".
    allow: z.array(giftRefSchema).max(EXTRA_FEATS_MAX).optional(),
    leaveOut: z.array(giftRefSchema).max(EXTRA_FEATS_MAX).optional(),
  })
  .strict();
export type GiftChange = z.infer<typeof giftChangeSchema>;
type GiftRef = z.infer<typeof giftRefSchema>;

export type Giver = {
  by: string;
  // The table it happens at; null in a library.
  campaignId: string | null;
};

// The entries a reference names. A feat held for two damage types is two
// entries, and only the type says which.
const heldBy = (sheet: Pick<FeatHolder, "extraFeats">, ref: GiftRef): ExtraFeat[] =>
  (sheet.extraFeats ?? []).filter(
    (entry) => same(entry.feat, ref.feat) && (!ref.damageType || textKey(entry.picks?.damageType ?? "") === textKey(ref.damageType)),
  );
const byRef = (sheet: Pick<FeatHolder, "extraFeats">, ref: GiftRef): ExtraFeat | undefined => {
  const [only, another] = heldBy(sheet, ref);
  return another ? undefined : only;
};

// The changes made in order: what goes first, then what comes, so a feat
// swapped for another in one save is never refused for the one leaving.
export function changeExtraFeats<T extends FeatHolder>(
  sheet: T,
  level: number,
  change: GiftChange,
  giver: Giver,
  context: ExtraFeatContext,
): Given<T> {
  for (const ref of [...(change.take ?? []), ...(change.leaveOut ?? []), ...(change.allow ?? [])]) {
    const held = heldBy(sheet, ref);
    if (held.length > 1) {
      const types = held.map((entry) => entry.picks?.damageType ?? "no type").join(", ");
      return { ok: false, problems: [`${sheet.name} has ${ref.feat} ${held.length} times (${types}). Say which damage type is meant.`] };
    }
  }
  let next = sheet;
  const lose = (entry: ExtraFeat, leaveOut: boolean) => {
    next = takeExtraFeat(next, level, entry, context);
    // One the hero brought is the hero's own: here it is left out and may
    // be let in again, and it stays in the library it came from.
    if (giver.campaignId && (leaveOut || entry.campaignId !== giver.campaignId)) {
      next = { ...next, extraFeats: [...(next.extraFeats ?? []), decidedExtra(entry, giver.campaignId, false)] };
    }
  };
  for (const ref of change.take ?? []) {
    const entry = byRef(next, ref);
    if (entry) {
      lose(entry, false);
    }
  }
  for (const ref of change.leaveOut ?? []) {
    const entry = byRef(next, ref);
    if (entry && entry.state !== "out") {
      lose(entry, true);
    }
  }
  const owed: string[] = [];
  for (const ref of change.allow ?? []) {
    const entry = byRef(next, ref);
    if (!entry?.state || !giver.campaignId) {
      continue;
    }
    // Its picks were judged where they were made; one the hero has gained
    // another way since is simply held.
    const given = giveExtraFeat(next, level, decidedExtra(entry, giver.campaignId, true), context, "lenient");
    if (!given.ok) {
      return given;
    }
    next = given.sheet;
  }
  for (const asked of change.give ?? []) {
    if ((next.extraFeats ?? []).filter((entry) => !entry.state).length >= EXTRA_FEATS_MAX) {
      return { ok: false, problems: [`${sheet.name} already has ${EXTRA_FEATS_MAX} extra feats, which is as many as a sheet holds.`] };
    }
    const entry: ExtraFeat = { ...asked, by: giver.by, ...(giver.campaignId ? { campaignId: giver.campaignId } : {}) };
    const given = giveExtraFeat(next, level, entry, context, "strict");
    if (!given.ok) {
      return given;
    }
    next = given.sheet;
    owed.push(...given.owed);
  }
  return { ok: true, sheet: next, owed };
}

// A whole feat list written over the sheet's, as an app from before extra
// feats and the storyteller's tool send one: a name that is new is a gift,
// one gone is taken back with what it gave, and an earned feat gone is the
// name alone, as it always was. Its picks were never asked for, so what the
// feat fixes is given and the rest is left.
export function writeFeatList<T extends FeatHolder>(sheet: T, level: number, list: readonly string[], giver: Giver, context: ExtraFeatContext): T {
  const wanted = [...list];
  let next = sheet;
  const gone: string[] = [];
  for (const feat of sheet.feats) {
    const at = wanted.findIndex((name) => same(name, feat));
    if (at >= 0) {
      wanted.splice(at, 1);
    } else {
      gone.push(feat);
    }
  }
  for (const feat of gone) {
    const entry = appliedExtras(next).find((extra) => same(extra.feat, feat));
    if (entry) {
      const taken = changeExtraFeats(next, level, { take: [{ feat, damageType: entry.picks?.damageType }] }, giver, context);
      next = taken.ok ? taken.sheet : next;
    } else {
      const at = next.feats.findLastIndex((name) => same(name, feat));
      const feats = next.feats.filter((_, index) => index !== at);
      next = { ...next, feats, maxHp: heldHp(next.maxHp + hitPointsMoved(next, { abilities: next.abilities, feats }, level, context)) };
    }
  }
  for (const feat of wanted) {
    const given = giveExtraFeat(next, level, { feat, by: giver.by, ...(giver.campaignId ? { campaignId: giver.campaignId } : {}) }, context, "lenient");
    next = given.ok ? given.sheet : next;
  }
  return next;
}
