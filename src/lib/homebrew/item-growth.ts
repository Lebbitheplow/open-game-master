import { clamp, num, text, type Raw } from "@/lib/homebrew/coerce";
import type { FeatureAction } from "@/lib/srd/feature-actions";
import { gearActions } from "@/lib/srd/workshop-actions-registry";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { mergeWeaponRiders, type ChargeRule, type WeaponRiders } from "@/lib/srd/magic-gear";
import { weaponRidersSchema } from "@/lib/homebrew/item-magic-schema";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

// A workshop magic item that grows (the living world build-out, Dec 2026):
// a counter its author names ("souls", "essence", "victories"), fed by
// events the engine already sees (a creature its wielder slays, a charge
// spent, a long rest while attuned, a level gained, the GM's award), and
// stages at thresholds of it. Each stage reached adds what the item editor
// already builds (effects, weapon riders, charges, actions) and may give the
// item a new form: a name, words, a rarity and a look.
//
// Nothing here is scripted: a stage is the same blocks a workshop item
// carries, folded onto the snapshot (HomebrewGear) the sheet's line holds
// (src/lib/db/homebrew.ts hydrateHomebrewGear), so every engine that reads
// a magic item reads a grown one. The count lives on the inventory row
// (EquipmentItem.growth), written only by the server
// (src/lib/dm/item-growth.ts). Pure: no DB and no I/O.

// What feeds the counter. A GM award needs no feed: whoever runs the story
// can always add to it.
export const GROWTH_EVENTS = ["slay", "charge", "rest", "level"] as const;
export type GrowthEvent = (typeof GROWTH_EVENTS)[number];

// The SRD 5.1 creature types and sizes a slaying may be held to.
export const CREATURE_TYPES = [
  "aberration", "beast", "celestial", "construct", "dragon", "elemental", "fey",
  "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead",
] as const;
export const CREATURE_SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"] as const;

export type GrowthFeed = {
  on: GrowthEvent;
  amount: number;
  // A slaying only: of this type, of this size or larger.
  creatureType?: (typeof CREATURE_TYPES)[number];
  minSize?: (typeof CREATURE_SIZES)[number];
};

export type GrowthStage = {
  at: number;
  // The new form, each optional: what the item becomes called, its words,
  // its rarity, and the picture it shows (an inventory painting's key).
  name?: string;
  desc?: string;
  rarity?: string;
  looks?: string;
  effects?: MagicItemEffect[];
  weaponRiders?: WeaponRiders;
  // The most charges it holds from this stage on.
  charges?: number;
  actions?: FeatureAction[];
};

export type ItemGrowth = { counter: string; feeds: GrowthFeed[]; stages: GrowthStage[] };

export const GROWTH_LIMITS = {
  counterMax: 30,
  feedsMax: 4,
  stagesMax: 6,
  atMax: 10_000,
  amountMax: 100,
  descMax: 2_000,
  chargesMax: 50,
  // A grown item's effects: its own six and a few more per stage.
  effectsMax: 16,
} as const;

const RARITY_WORDS = ["common", "uncommon", "rare", "very rare", "legendary", "artifact"] as const;

type EffectReader = (raw: unknown) => MagicItemEffect[];

function readFeed(raw: unknown): GrowthFeed | null {
  const source = (raw ?? {}) as Raw;
  if (!(GROWTH_EVENTS as readonly string[]).includes(String(source.on))) return null;
  const on = source.on as GrowthEvent;
  const feed: GrowthFeed = { on, amount: clamp(source.amount, 1, GROWTH_LIMITS.amountMax, 1) };
  if (on === "slay") {
    if ((CREATURE_TYPES as readonly string[]).includes(String(source.creatureType))) feed.creatureType = source.creatureType as GrowthFeed["creatureType"];
    if ((CREATURE_SIZES as readonly string[]).includes(String(source.minSize))) feed.minSize = source.minSize as GrowthFeed["minSize"];
  }
  return feed;
}

function readStage(raw: unknown, readEffects: EffectReader): GrowthStage | { error: string } | null {
  const source = (raw ?? {}) as Raw;
  const at = num(source.at);
  if (at === null || at < 1) return null;
  const stage: GrowthStage = { at: Math.min(GROWTH_LIMITS.atMax, Math.round(at)) };
  const name = text(source.name, 80);
  if (name) stage.name = name;
  const desc = text(source.desc, GROWTH_LIMITS.descMax);
  if (desc) stage.desc = desc;
  if ((RARITY_WORDS as readonly string[]).includes(String(source.rarity))) stage.rarity = String(source.rarity);
  const looks = text(source.looks, 60);
  if (/^[a-z0-9-]+$/.test(looks)) stage.looks = looks;
  const effects = readEffects(source.effects);
  if (effects.length) stage.effects = effects;
  if (source.weaponRiders && typeof source.weaponRiders === "object") {
    const parsed = weaponRidersSchema.safeParse(source.weaponRiders);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `The stage at ${stage.at}: its weapon magic ${issue?.path.join(".") ?? ""} ${issue?.message ?? "is not valid"}.`.replace(/\s+/g, " ") };
    }
    if (Object.keys(parsed.data).length) stage.weaponRiders = parsed.data as WeaponRiders;
  }
  const charges = num(source.charges);
  if (charges !== null && charges > 0) stage.charges = Math.min(GROWTH_LIMITS.chargesMax, Math.round(charges));
  // Checked whole at save by feature-action-data.ts (stageActionsChecked);
  // read back here as the table reads any stored action.
  const actions = gearActions(source.actions);
  if (actions.length) stage.actions = actions;
  return stage;
}

// The growth block as stored, null when the item does not grow, or why it
// cannot be kept. `readEffects` is the item's own effect reader
// (item-data.ts normalizeEffects), handed in so the two modules do not
// import each other.
export function checkItemGrowth(raw: unknown, readEffects: EffectReader): { growth: ItemGrowth | null } | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { growth: null };
  const source = raw as Raw;
  const counter = text(source.counter, GROWTH_LIMITS.counterMax);
  const feeds = (Array.isArray(source.feeds) ? source.feeds : []).map(readFeed).filter((feed): feed is GrowthFeed => Boolean(feed)).slice(0, GROWTH_LIMITS.feedsMax);
  const stages: GrowthStage[] = [];
  for (const entry of Array.isArray(source.stages) ? source.stages : []) {
    const stage = readStage(entry, readEffects);
    if (stage && "error" in stage) return stage;
    if (stage && !stages.some((held) => held.at === stage.at)) stages.push(stage);
  }
  stages.sort((a, b) => a.at - b.at);
  if (!stages.length) return { growth: null };
  if (stages.length > GROWTH_LIMITS.stagesMax) {
    return { error: `An item grows through ${GROWTH_LIMITS.stagesMax} stages at most; this one has ${stages.length}.` };
  }
  if (!counter) return { error: "A growing item names what it counts (souls, essence, victories)." };
  return { growth: { counter, feeds, stages } };
}

// How many stages a count has reached.
export function stageOf(growth: Pick<ItemGrowth, "stages">, count: number): number {
  return growth.stages.filter((stage) => count >= stage.at).length;
}

// What one engine event adds to the counter, or 0.
export type GrowthHappening =
  | { on: "slay"; creatureType?: string | null; size?: string | null }
  | { on: "charge"; spent: number }
  | { on: "rest" }
  | { on: "level"; levels: number };

const sizeRank = (size: string | null | undefined) => CREATURE_SIZES.indexOf(textKey(size ?? "") as (typeof CREATURE_SIZES)[number]);

export function growthFrom(growth: Pick<ItemGrowth, "feeds">, happening: GrowthHappening): number {
  let total = 0;
  for (const feed of growth.feeds) {
    if (feed.on !== happening.on) continue;
    if (happening.on === "slay") {
      // "Humanoid (any race)" and "swarm of Tiny beasts" are still their type.
      if (feed.creatureType && !containsPhrase(happening.creatureType ?? "", feed.creatureType)) continue;
      if (feed.minSize && sizeRank(happening.size) < CREATURE_SIZES.indexOf(feed.minSize)) continue;
      total += feed.amount;
    } else if (happening.on === "charge") {
      total += feed.amount * Math.max(0, happening.spent);
    } else if (happening.on === "level") {
      total += feed.amount * Math.max(0, happening.levels);
    } else {
      total += feed.amount;
    }
  }
  return total;
}

// The count after `added`, and the stages reached before and after it.
export function grow(growth: Pick<ItemGrowth, "stages">, count: number, added: number): { count: number; from: number; to: number } {
  const next = Math.max(0, Math.min(GROWTH_LIMITS.atMax * 10, count + added));
  return { count: next, from: stageOf(growth, count), to: stageOf(growth, next) };
}

// The form the item has at a stage: the latest name, words, rarity and look
// any reached stage gave it.
export function formAt(growth: Pick<ItemGrowth, "stages">, stage: number): { name?: string; desc?: string; rarity?: string; looks?: string } {
  const form: { name?: string; desc?: string; rarity?: string; looks?: string } = {};
  for (const reached of growth.stages.slice(0, stage)) {
    if (reached.name) form.name = reached.name;
    if (reached.desc) form.desc = reached.desc;
    if (reached.rarity) form.rarity = reached.rarity;
    if (reached.looks) form.looks = reached.looks;
  }
  return form;
}

// What the sheet shows of an item's growth: the counter, where it stands,
// the stage it is at and the next one.
export type GrowthView = {
  counter: string;
  count: number;
  stage: number;
  stages: number;
  stageName?: string;
  next?: number;
  nextName?: string;
};

export function growthView(growth: ItemGrowth, count: number): GrowthView {
  const stage = stageOf(growth, count);
  const upcoming = growth.stages[stage];
  const form = formAt(growth, stage);
  return {
    counter: growth.counter,
    count,
    stage,
    stages: growth.stages.length,
    ...(form.name ? { stageName: form.name } : {}),
    ...(upcoming ? { next: upcoming.at, ...(upcoming.name ? { nextName: upcoming.name } : {}) } : {}),
  };
}

// The pieces of a gear snapshot a stage changes: kept structural so this
// module needs no import of the snapshot's type (item-data.ts).
type GrowableGear = {
  weapon?: { name: string; base?: string };
  armor?: { name: string };
  magic?: { requiresAttunement: boolean; effects: MagicItemEffect[]; attunedBy?: unknown; carried?: boolean };
  def?: { requiresAttunement: boolean; base?: { kind: "weapon" | "armor"; name: string }; weapon?: WeaponRiders; charges?: ChargeRule };
  actions?: FeatureAction[];
  looks?: string;
  growth?: GrowthView;
};

// The snapshot with every reached stage folded in, in order, and the view
// the sheet shows. A stage at 0 is the item as written.
export function grownGear<G extends GrowableGear>(gear: G, growth: ItemGrowth, count: number, requiresAttunement: boolean): G {
  const stage = stageOf(growth, count);
  const out: G = { ...gear, growth: growthView(growth, count) };
  if (!stage) return out;
  const effects = [...(gear.magic?.effects ?? [])];
  let riders: WeaponRiders | undefined = gear.def?.weapon;
  let charges: ChargeRule | undefined = gear.def?.charges;
  const actions = [...(gear.actions ?? [])];
  for (const reached of growth.stages.slice(0, stage)) {
    effects.push(...(reached.effects ?? []));
    if (reached.weaponRiders) riders = mergeWeaponRiders(riders, reached.weaponRiders);
    // Charges grow; an item that had none starts with them full at dawn.
    if (reached.charges) charges = { ...(charges ?? { regain: "all" }), max: reached.charges };
    for (const action of reached.actions ?? []) {
      if (!actions.some((held) => textKey(held.name) === textKey(action.name))) actions.push(action);
    }
  }
  out.magic = { ...(gear.magic ?? { requiresAttunement }), effects: effects.slice(0, GROWTH_LIMITS.effectsMax) };
  if (riders || charges) {
    const base = gear.def?.base ?? (gear.weapon ? { kind: "weapon" as const, name: gear.weapon.base ?? gear.weapon.name } : gear.armor ? { kind: "armor" as const, name: gear.armor.name } : undefined);
    out.def = {
      ...(gear.def ?? { requiresAttunement }),
      ...(base ? { base } : {}),
      ...(riders && gear.weapon ? { weapon: riders } : {}),
      ...(charges ? { charges } : {}),
    };
  }
  if (actions.length) out.actions = actions;
  const looks = formAt(growth, stage).looks;
  if (looks) out.looks = looks;
  return out;
}

// One line for the workshop list and the item's card: "grows with souls:
// 3 stages, from 5".
export function describeGrowth(growth: ItemGrowth): string {
  return `grows with ${growth.counter}: ${growth.stages.length} stage${growth.stages.length === 1 ? "" : "s"}, from ${growth.stages[0]?.at ?? 0}`;
}
