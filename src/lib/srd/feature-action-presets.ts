import { workshopUseId, checkWorkshopUse } from "@/lib/srd/workshop-uses";
import type { FeatureAction } from "@/lib/srd/feature-actions";

// The ready-made shapes an author starts an action from in the workshop
// (src/app/workshop/homebrew/FeatureActionsFields.tsx): each one a whole,
// valid action the table runs as it stands, whose every field stays the
// author's to change. Pure, for the editor and its tests.

export const ACTION_PRESETS = {
  save: {
    label: "A save for half damage",
    action: {
      activation: "action",
      cost: { kind: "none" },
      range: { kind: "feet", feet: 30 },
      target: { kind: "creature", count: 1 },
      steps: [
        { kind: "save", ability: "dex", dc: { from: "con" }, onSuccess: "half" },
        { kind: "damage", dice: "2d6", type: "fire" },
      ],
    },
  },
  blast: {
    label: "A cone everyone in it saves against",
    action: {
      activation: "action",
      cost: { kind: "use" },
      range: { kind: "self" },
      target: { kind: "area", shape: "cone", feet: 15 },
      steps: [
        { kind: "save", ability: "dex", dc: { from: "con" }, onSuccess: "half" },
        { kind: "damage", dice: "3d6", type: "fire" },
      ],
    },
  },
  weapon: {
    label: "A weapon attack (a claw, a tail)",
    action: {
      activation: "action",
      cost: { kind: "none" },
      range: { kind: "touch" },
      target: { kind: "creature", count: 1 },
      steps: [
        { kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true },
        { kind: "damage", dice: "1d6", type: "slashing", addAbility: "str" },
      ],
    },
  },
  strike: {
    label: "A strike with the weapon in hand",
    action: {
      activation: "action",
      cost: { kind: "use" },
      range: { kind: "touch" },
      target: { kind: "creature", count: 1 },
      steps: [
        { kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true, wielded: true },
        { kind: "damage", dice: "1d6", type: "thunder" },
        { kind: "move", direction: "push", feet: 10 },
      ],
    },
  },
  bolt: {
    label: "A ranged spell attack",
    action: {
      activation: "action",
      cost: { kind: "none" },
      range: { kind: "feet", feet: 60 },
      target: { kind: "creature", count: 1 },
      steps: [
        { kind: "attack", reach: "ranged", style: "spell", ability: "spell", proficient: true },
        { kind: "damage", dice: "1d10", type: "force" },
      ],
    },
  },
  hold: {
    label: "A save or be frightened",
    action: {
      activation: "action",
      cost: { kind: "use" },
      range: { kind: "feet", feet: 30 },
      target: { kind: "creature", count: 1 },
      steps: [
        { kind: "save", ability: "wis", dc: { from: "cha" }, onSuccess: "none" },
        { kind: "condition", condition: "frightened", rounds: 10, saveEnds: true },
      ],
    },
  },
  mend: {
    label: "Healing by touch",
    action: {
      activation: "action",
      cost: { kind: "use" },
      range: { kind: "touch" },
      target: { kind: "creature", count: 1 },
      steps: [{ kind: "heal", dice: "1d8", addAbility: "wis" }],
    },
  },
  ward: {
    label: "Temporary hit points as a reaction",
    action: {
      activation: "reaction",
      trigger: "damaged",
      cost: { kind: "use" },
      range: { kind: "self" },
      target: { kind: "self" },
      steps: [{ kind: "temp_hp", dice: "1d10" }],
    },
  },
  fade: {
    label: "Turn unseen for a minute",
    action: {
      activation: "bonus",
      cost: { kind: "use" },
      range: { kind: "self" },
      target: { kind: "self" },
      steps: [{ kind: "condition", condition: "invisible", rounds: 10 }],
    },
  },
  call: {
    label: "Summon a creature",
    action: {
      activation: "action",
      cost: { kind: "use" },
      range: { kind: "feet", feet: 30 },
      target: { kind: "point" },
      steps: [{ kind: "summon", creature: "Wolf", count: 1, rounds: 600 }],
    },
  },
} as const satisfies Record<string, { label: string; action: Omit<FeatureAction, "name"> }>;

export type ActionPresetId = keyof typeof ACTION_PRESETS;
export const ACTION_PRESET_IDS = Object.keys(ACTION_PRESETS) as ActionPresetId[];

// A preset's action under the author's name, its cost made one the feature
// can pay: a use only where the feature has uses (or the item charges).
export function presetAction(id: ActionPresetId, name: string, canSpendUses: boolean): FeatureAction {
  const preset = ACTION_PRESETS[id].action as Omit<FeatureAction, "name">;
  const cost = preset.cost.kind === "use" && !canSpendUses ? ({ kind: "none" } as const) : preset.cost;
  return JSON.parse(JSON.stringify({ name, ...preset, cost })) as FeatureAction;
}

// The published pools an action may spend points of, with the words the
// sheet shows for each; a workshop entry's own features with uses come first
// (workshopCounterPicks).
export const PUBLISHED_POINT_POOLS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "ki", label: "Ki points" },
  { id: "sorcery_points", label: "Sorcery points" },
  { id: "sub_superiority_dice", label: "Superiority dice" },
  { id: "bardic_inspiration", label: "Bardic Inspiration" },
  { id: "channel_divinity", label: "Channel Divinity" },
  { id: "rage", label: "Rage" },
  { id: "wild_shape", label: "Wild Shape" },
];

// The counters of an entry's other features with uses, as an action of the
// entry may spend points of them ("Ember Pool", 5 a long rest).
export function workshopCounterPicks(features: ReadonlyArray<{ name: string; uses: unknown }>): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  for (const feature of features) {
    const uses = checkWorkshopUse(feature.uses);
    const id = uses && feature.name.trim() ? workshopUseId(feature.name, uses) : null;
    if (id && !out.some((entry) => entry.id === id)) out.push({ id, label: feature.name });
  }
  return out;
}
