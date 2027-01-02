import { ANCIENT_SECRETS, ritualUnchosen } from "@/lib/srd/ritual-book";
import { studiedRecords } from "@/lib/srd/studied-books";
import { actionDoorRefusal } from "@/lib/dm/feature-action-doors";
import { componentWorthFor } from "@/lib/dm/component-worth";
import { ABILITIES } from "@/lib/schemas/abilities";
import { markPaidOption } from "@/lib/dm/mt-srd-metamagic";
import { healerKitStabilize, healerKitUse } from "@/lib/dm/stabilize";
import { afterCounterSpend } from "@/lib/dm/mt-fb-counter-riders";
import { conductGate } from "@/lib/dm/party-conduct";
import { shadowExperience } from "@/lib/db/companion-departures";
import { ALIGNMENT_CODES } from "@/lib/dm/companion-values-logic";
import { subclassExtrasForTable } from "@/lib/db/subclass-extras";
import { foldFieldValue } from "@/lib/dm/update-sheet-args";
import { aiSheetFieldRefusal } from "@/lib/dm/update-sheet-ai";
import { storyEditHp } from "@/lib/dm/update-sheet-hp-logic";
import { defaultRng } from "@/lib/dice";
import { getDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { z } from "zod";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { levelForXp } from "@/lib/srd";
import { publishPersisted } from "@/lib/events";
import {
  fullPatchSheetSchema,
  type CharacterSheet,
  type FullPatchSheetInput,
  fitItemName,
  namedThing,
} from "@/lib/schemas/sheet";
import {
  COPPER_PURSE_MAX,
  goldProblem,
  grantItemMath,
  grantProblem,
  healMath,
  quantityProblem,
  removeItemMath,
  isPlainStoryItem,
  revealItemMath,
  sheetBuffViolation,
  spendSlotMath,
} from "@/lib/dm/mutation-math";
import { capacityProblem } from "@/lib/dm/load-rules";
import {
  addCopper,
  coinMove,
  otherCoinCounted,
  COPPER_PER_GOLD,
  formatPrice,
  formatPurse,
  fromCopper,
  purseCopper,
} from "@/lib/srd/currency";
import { healDeathHook } from "@/lib/dm/death";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { featureVariantSpend } from "@/lib/dm/feature-spends";
import { authoredFeatureSpend } from "@/lib/dm/authored-spends";
import { afterHealingSpell } from "@/lib/dm/heal-after-dra";
import { combatFeatureSpend } from "@/lib/dm/combat-features";
import { srdFeatureSpend } from "@/lib/dm/srd-feature-spends";
import { speciesTraitSpend } from "@/lib/dm/mt-species-spends";
import { handleStabilize } from "@/lib/dm/stabilize";
import { clearPetCondition, setPetCondition } from "@/lib/dm/pet-condition-lay";
import { canonicalCondition, handleSetCondition } from "@/lib/dm/set-condition";
import { exhaustionPatch, namesExhaustion, NEGATIVE_ENERGY, PRONE, regainBlockedBy, STABILIZE_METHODS, SUFFOCATING } from "@/lib/dm/vitals-logic";
import { castMarkCharge, prepareResourceCharge } from "@/lib/dm/resource-turn";
import { turnPayer } from "@/lib/dm/ar-wbf-feat-treats";
import { wbfAfterSpend, wbfDoorSpend } from "@/lib/dm/ar-wbf-doors";
import { plungeAfterSpend } from "@/lib/dm/fathomless-plunge";
import { projectionAfterSpend } from "@/lib/dm/spirit-projection";
import { planCounterReaction } from "@/lib/dm/reaction-counters";
import { channelOptions, optionCost, optionsInWords } from "@/lib/dm/option-costs";
import { BONUS_ATTACK_COUNTERS } from "@/lib/dm/feature-bonus-attacks";
import { sheetCounter } from "@/lib/srd/class-resources";
import { bareSpendRefusal, channelOnCardNote } from "@/lib/dm/after-roll";
import { isAfterRollChannelOption } from "@/lib/dm/after-roll-logic";
import { prepareUseItem } from "@/lib/dm/object-actions";
import { chargedItemUse, paidItemCast } from "@/lib/dm/item-use";
import { rollStoryCast, storyCastOf, unresistedOnMinds } from "@/lib/dm/story-saves";
import { releaseStoredSpell, storeSpell } from "@/lib/dm/spell-storing";
import { applyConsumable, consumableRefusal, scrollSpellFor } from "@/lib/dm/consumables";
import { castSpell } from "@/lib/dm/cast-guard";
import { characterCallUnasked } from "@/lib/dm/player-word";
import { ZONE_ARGS, zoneArgsSchema, zonePlacement } from "@/lib/dm/zone-args";
import { castHealingSpell } from "@/lib/dm/heal-spell";
import { NPC_CAST } from "@/lib/dm/cast-redirect";
import { noSheetToMove } from "@/lib/dm/willing-move";
import { NPC_FEATURE, featureHelpsAnother, spendFeatureOnNpc, strangerNamed } from "@/lib/dm/feature-on-npc";
import { healPet } from "@/lib/dm/pet-heal";
import { spendWardDice } from "@/lib/dm/ar-ws-bastion";
import { listedCalls, listRefusal, oneCasting, PART_LISTS, partsResult, type OneCasting } from "@/lib/dm/action-parts-logic";
import { advanceClock, getClock, recordShapeEnd } from "@/lib/db/clock";
import { getActiveEncounter } from "@/lib/db/encounters";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { spendAction } from "@/lib/dm/action-budget";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { payToStand } from "@/lib/dm/stand-up";
import { copyCost, learnProblem, scrollCopyDc, scrollHolding, withoutOneScroll } from "@/lib/dm/learn-rules";
import { copyFromOwnBook } from "@/lib/dm/spare-book";
import { rollScrollCopy } from "@/lib/dm/scroll-copy";
import { getAuditPreImage, listAuditForTurn, listAuditSince } from "@/lib/db/sheet-audit";
import { autoLevelCompanion } from "@/lib/dm/companion-tools";
import { afterLevelUp } from "@/lib/dm/level-up-followers";
import {
  describeExhaustion,
  effectiveMaxHp,
  pruneMeta,
  type ConditionMetaMap,
} from "@/lib/dm/condition-logic";
import { withoutGrapples } from "@/lib/dm/grapple-logic";
import { normalizeAbility, unsetWhenNothing } from "@/lib/dm/arg-coerce";
import { breakConcentration } from "@/lib/dm/concentration";
import { CASTING, castingHeldBy } from "@/lib/dm/long-casting-logic";
import {
  characterHealNamed,
  computePurchase,
  computeUseItem,
  computeUseResource,
  fontOfMagicDirection,
  holdConcentration,
  payForUse,
  rollHealing,
} from "@/lib/dm/resource-tools";
import { dicedParts, featureUsed } from "@/lib/roll-parts";
import { resourceTools } from "@/lib/dm/resource-tool-defs";
import { applyDamageTool, clearConditionTool, setConditionTool } from "@/lib/dm/merged-tool-defs";
import { searchSpells, spellFactsFor, spellMechanicsFor, spellNameMatches, spellSchoolFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { featFactsFor } from "@/lib/characters/catalog";
import { withGifts } from "@/lib/characters/extra-feats";
import { heldFeatSpellNames } from "@/lib/srd/feat-spells";
import { suggestedSpellCount } from "@/lib/content/mechanics";
import { abilityMod } from "@/lib/srd";
import { spellRulesClassFor } from "@/lib/classes";
import { planHealFx } from "@/lib/battlemap/fx-plan";
import { publishFx, soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { playMoment } from "@/lib/dm/table-sounds";
import { castSound, usedSound } from "@/lib/ambience/moment-sounds-logic";
import { checklistClassSpell, isCantripName, spellsAgainstLimit } from "@/lib/srd/spell-lists";
import { goesInRitualBook, writeRitual } from "@/lib/dm/ritual-copy";
import { arcanumSplit, casterViewsOf, countingScores, mysticArcanumLevels, spellCapOf, spellbookOf, withCasterViews } from "@/lib/srd/spell-prep";
import { subclassSpellsFor } from "@/lib/srd/features";
import { waypointProperty } from "@/lib/dm/waypoint-logic";
import { badArguments, invalidArguments, toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { worthProblem } from "@/lib/dm/trade-value";
import { PLAIN_ITEM_NOTE, coinGrantProblem, findCarriedItem, fittingTags, leftOffNote, notCarried, sentItemTags, srdNameFor, usedAndKept } from "@/lib/dm/item-logic";
import { lightCarriedLight } from "@/lib/dm/light-timers";
import { stillToBuy } from "@/lib/dm/purchase-count";
import { isTableGearName } from "@/lib/db/homebrew";
import { freeSlotsLine, spentSlotRefusal } from "@/lib/dm/cast-rules";
import { textKey } from "@/lib/language/text-logic";
import { ITEM_TAGS } from "@/lib/schemas/item-tags";
import { holdsFeature, isConditionNamed, isNamed, nameChoice } from "@/lib/srd/feature-names";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { swallowCoverError } from "@/lib/dm/swallow";
import { classWords } from "@/lib/sheet-words";
import { healCeiling } from "@/lib/dm/afflictions";
import { spreadGear } from "@/lib/dm/gear-zones";
import { litByPost } from "@/lib/dm/posted-light";
import { actorOfCall, calledOnItsOwn, withActor } from "@/lib/dm/acting-party";
import { openEffect } from "@/lib/dm/last-hit";
import { harmSource, UNNAMED_HARM } from "@/lib/roll-sources";
import { easeTrack, tracksPlayed } from "@/lib/dm/level-up-tracks";
import { namedTrack } from "@/lib/srd/level-up-logic";
import { makeRoom } from "@/lib/dm/mount-space";
import { renameCreature, renameInFight } from "@/lib/dm/pet-name";
import { earnsExperience } from "@/lib/dm/story-xp-logic";


// DM stat authority: the model changes sheets ONLY through these tools.
// Every mutation is server-clamped, audit-logged, and published live.

export const MUTATION_TOOL_NAMES = [
  "apply_damage",
  "heal",
  "stabilize",
  "award_xp",
  "party_award",
  "modify_gold",
  "grant_item",
  "remove_item",
  "reveal_item",
  "use_item",
  "purchase",
  "use_resource",
  "set_condition",
  "clear_condition",
  "use_spell_slot",
  "learn_spell",
  "update_sheet",
] as const;

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

const characterProperty = {
  characterId: { type: "string", description: "Exact characterId from GAME STATE." },
  reason: { type: "string", description: "Short in-fiction cause." },
};

// What an item is, for an item whose name is not an SRD or pack item's
// English name (src/lib/srd/item-tags.ts).
const ITEM_SRD_NAME_PROPERTY = {
  type: "string",
  description:
    "English SRD or pack name ('Potion of Healing') when item is the table's own; omit for invented loot. Send it with the first call: the server knows an item only by that name. A magic weapon or armor names its base as the SRD writes it ('Flame Tongue Scimitar', 'Mithral Half Plate'). Also omit when item already is that English name, and while it is unidentified.",
};

const ITEM_TAGS_PROPERTY = {
  type: "array",
  items: { type: "string", enum: [...ITEM_TAGS] },
  description:
    "What the item is beyond its SRD or pack row; all of it for invented loot, [] when none fits. For an SRD or pack item, only what it adds to its row: a silvered longsword is srdName 'Longsword' with tags ['silvered']; omit them otherwise. Omit while it is unidentified.",
};

// The spell a spell scroll holds (src/lib/dm/consumables.ts).
const ITEM_SPELL_PROPERTY = {
  type: "string",
  description:
    "A spell scroll only (tags with scroll): the spell it holds, as the spell lists name it ('Fireball'). Use the spell's name whatever the scroll is called. Omit while it is unidentified.",
};

// What one is worth, for a thing the content pack does not price
// (src/lib/dm/trade-value.ts).
const ITEM_WORTH_PROPERTY = {
  type: "number",
  minimum: 0.01,
  maximum: 100000,
  description:
    "Gold pieces one is worth, for a thing no SRD or pack row prices: a gem, a trade good, invented loot. A gem is 10 to 5,000 gp, an art object 25 to 7,500 gp; the server prices a sale and a spell's costly material by it. Write item without its worth. Omit for an SRD item, and while it is unidentified.",
};

function tool(name: string, description: string, extra: Record<string, unknown>, required: string[], characterRequired = true): ToolDef {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { ...characterProperty, ...extra },
        required: characterRequired ? ["characterId", ...required] : required,
      },
    },
  };
}

export const mutationTools: ToolDef[] = [
  applyDamageTool,
  tool("heal", "Restore a character's HP, capped at their max, from plain healing or a HEALING SPELL. For a spell the server casts it (the slot and the action are spent) and rolls its real dice.", {
    amount: { type: "integer", minimum: 1, maximum: 200, description: "Hit points the server rolled this turn, for healing that is not a spell." },
    dice: { type: "string", description: "Dice the server rolls for healing that is not a spell ('2d4+2'). Instead of amount." },
    spell: {
      type: "string",
      description: "Healing spell being cast.",
    },
    level: {
      type: "integer",
      minimum: 1,
      maximum: 9,
      description: "The slot level it is cast from, for a higher one.",
    },
    casterId: {
      type: "string",
      description: "The caster, when a spell heals someone else: exact characterId from GAME STATE.",
    },
    temp: {
      type: "boolean",
      description: "True for TEMPORARY HP instead of healing (they do not stack; the higher value wins).",
    },
    petName: { type: "string", description: "Their pet is healed instead." },
    // Instead of characterId, so neither is required. Kept small: the
    // compact first call of a 16K window holds it beside an opened group
    // (scripts/test-tool-profiles.mjs); each entry is a heal call's own
    // arguments, checked as that call. The items are not optional: the
    // gpt-oss chat template llama.cpp ships reads an array's items and, with
    // none, fails every call that offers the tools, so the DM ran with none.
    // And each entry's fields are declared, as every other list of objects
    // in the catalogue declares them: a reader that wants an object's
    // properties (Gemini: "should be non-empty for OBJECT type") refused the
    // whole tool list over a bare object (gap sweep 2026-11-09).
    targets: {
      type: "array",
      items: {
        type: "object",
        properties: { characterId: { type: "string" }, amount: { type: "integer", minimum: 1, maximum: 200 } },
        required: ["characterId"],
      },
      description: "Instead of characterId: {characterId, amount} for each creature one spell heals.",
    },
  }, [], false),
  tool(
    "stabilize",
    "Stabilize a DYING character at 0 HP without healing. It takes the healer's action, within 5 feet on a battle map: 'check' rolls their DC 10 Medicine check; 'kit' (a use of a healer's kit they carry) and 'spell' (Spare the Dying) need none. A stable character stops making death saves and stays unconscious at 0 HP.",
    {
      healerId: { type: "string", description: "Whoever tends them: exact characterId from GAME STATE." },
      method: {
        type: "string",
        enum: [...STABILIZE_METHODS],
        description: "Default: 'kit' when they carry a healer's kit, else 'check'.",
      },
    },
    ["healerId"],
  ),
  {
    type: "function",
    function: {
      name: "party_award",
      description:
        "Award XP for overcoming a challenge, to one character or the party. Spoils of the same moment ride the same call (a purse split evenly, one item to the finder); the server does the arithmetic and reports who can level up.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterIds: { type: "array", items: { type: "string" }, minItems: 1, description: "Exact characterIds from GAME STATE." },
          xp: { type: "integer", minimum: 1, maximum: 20000, description: "XP for EACH character." },
          gold: {
            type: "integer",
            minimum: -100000,
            maximum: 100000,
            description: "Gold in all, split evenly; the remainder to the first.",
          },
          item: { type: "string", description: "One item, to the first listed (who found it)." },
          qty: { type: "integer", minimum: 1, maximum: 99 },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["characterIds"],
      },
    },
  },
  tool("modify_gold", "Add or remove a character's money; the purse floors at 0.", {
    delta: {
      type: "integer",
      minimum: -100000,
      maximum: 100000,
      description: "Whole gold pieces: positive to gain, negative to spend or lose. Omit it when coins says the amount.",
    },
    coins: { type: "string", description: "Money in the coins' codes pp, gp, ep, sp and cp ('3 gp 4 sp'), whatever the table's language. Start it with - to spend or + to gain: '-5 sp', '+340 sp'. For anything under a gold piece or priced in another coin; whole coins only. It overrides delta." },
    additional: { type: "boolean", description: "Only when a player just accepted this same amount and this is another sum from a different source." },
  }, []),
  tool("grant_item", "Give a character items (loot, purchase, gift) the fiction actually put in their hands. Every item they take goes in items, one entry each, in one call.", {
    ...waypointProperty,
    // No additionalProperties on the entries (strict is off for every
    // backend), and worth's bounds left to the handler's schema: the compact
    // first call of a 16K window has no room for them beside an opened group
    // (scripts/test-tool-profiles.mjs).
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          unidentified: { type: "boolean", description: "True when the party cannot tell what it is yet; item then describes it, not its true name. E.g. 'an ornate silver ring'; reveal_item names it later." },
          item: { type: "string", description: "The item's name in the table's words." },
          qty: { type: "integer", minimum: 1, maximum: 99 },
          additional: { type: "boolean", description: "Only when a player just accepted this same item and this is another one from a different source." },
          srdName: ITEM_SRD_NAME_PROPERTY,
          tags: ITEM_TAGS_PROPERTY,
          worth: { type: "number", description: ITEM_WORTH_PROPERTY.description },
          spell: ITEM_SPELL_PROPERTY,
        },
        required: ["item"],
      },
    },
  }, ["items"]),
  tool("remove_item", "Take an item from a character for good (given away, stolen, destroyed). Something dropped, set down or knocked away is NOT removed: use handle_item drop, which leaves it where it fell. For consumables being USED, use use_item; sales use purchase.", {
    item: { type: "string", description: "The item as named on the character's sheet." },
    qty: { type: "integer", minimum: 1, maximum: 99 },
  }, ["item"]),
  tool("reveal_item", "Name an item the party has been carrying without knowing what it is. Only for items granted unidentified; an ordinary item needs no revealing.", {
    item: { type: "string", description: "The description they have been calling it by, as on the sheet now ('an ornate silver ring')." },
    revealedName: { type: "string", description: "What it truly is ('Ring of Protection')." },
    srdName: ITEM_SRD_NAME_PROPERTY,
    tags: ITEM_TAGS_PROPERTY,
    worth: ITEM_WORTH_PROPERTY,
    spell: ITEM_SPELL_PROPERTY,
  }, ["item"]),
  ...resourceTools,
  setConditionTool,
  clearConditionTool,
  tool("use_spell_slot", "Cast a spell that no other tool resolves (a utility spell, a summoning, a ritual, any spell on someone with no sheet: onNpc): the server spends the slot and tracks concentration. It checks the caster can cast it now and spends the slot, the casting time and any costly material; a new concentration spell ends the previous one. A spell that leaves an area on the battle map with nobody caught in it yet (Fog Cloud, Darkness, Silence, Spike Growth, Web, a Wall of Stone or Fire) is laid there (atX), and the server applies the area from then on until it ends.", {
    level: { type: "integer", minimum: 1, maximum: 9, description: "The slot level it is cast from, for a higher one; omit for the spell's own (a warlock's pact slot)." },
    spell: { type: "string", description: "Exact name of the spell being cast, from the character's spell list." },
    ritual: {
      type: "boolean",
      description: "True when cast as a ritual (10 extra minutes, no slot spent; only ritual-tagged spells).",
    },
    concentration: {
      type: "boolean",
      description: "Only for homebrew spells the server does not know: true if this spell requires concentration.",
    },
    units: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      description: "How many, for a material priced per creature, corpse or Hit Die of the target. Astral Projection, Create Undead and Imprisonment price it this way.",
    },
    storeIn: {
      type: "string",
      description: "A Ring of Spell Storing, to cast the spell into it, with no effect until the wearer casts it.",
    },
    storeInCharacterId: { type: "string", description: "Who carries that ring, if not the caster." },
    onNpc: {
      type: "string",
      description: "Who it is cast on when they have no sheet and no fight is on, by name: the server rolls their save.",
    },
    storedBy: {
      type: "string",
      description: "An NPC caster's name, for a ring found full too. characterId then only carries the ring.",
    },
    ...ZONE_ARGS,
  }, ["spell"]),
  tool(
    "learn_spell",
    "Permanently add or remove ONE spell on a character's spell list, only when the story genuinely teaches or strips it: a scroll copied into a spellbook, a mentor's training, a granted boon, a curse. For a wizard it is written in the spellbook, to prepare after a long rest. Never use it to swap prepared spells (players choose those) or to let a character cast something in the moment.",
    {
      action: { type: "string", enum: ["add", "remove"] },
      spell: { type: "string", description: "Exact spell name." },
      from: { type: "string", enum: ["scroll", "book", "own"], description: "A copy into a wizard's book or a ritual book: scroll, book (or a teacher), own (into a spare)." },
    },
    ["action", "spell"],
  ),
  tool(
    "update_sheet",
    "Set who a character is in the story (a feat, a curse's ability score); never a level, HP, XP, AC, gold or conditions: heal, apply_damage, party_award, modify_gold and set_condition move those. A modifier to one of them for a while goes through set_effect. Include ONLY the fields that change.",
    {
      name: { type: "string", description: "Their new name, when the story gives them one." },
      petName: { type: "string", description: "With name: which of their pets." },
      race: { type: "string", description: "Their race by its SRD or pack name in English ('Hill Dwarf'), as after a reincarnation." },
      background: { type: "string", description: "Their background by its SRD or pack name in English ('Acolyte')." },
      alignment: { type: "string", description: `One of ${ALIGNMENT_CODES.join(", ")}.` },
      speed: { type: "integer", minimum: 0, maximum: 120, description: "Walking speed in feet, for a lasting change (a curse); a passing one is set_effect." },
      abilities: {
        type: "object",
        description: "Full ability block: str, dex, con, int, wis, cha (1-20 each).",
        properties: {
          str: { type: "integer" },
          dex: { type: "integer" },
          con: { type: "integer" },
          int: { type: "integer" },
          wis: { type: "integer" },
          cha: { type: "integer" },
        },
      },
      feats: {
        type: "array",
        items: { type: "string" },
        description: "FULL replacement feat list, by SRD or pack name in English ('Grappler'). Resend the existing feats plus the new one.",
      },
      features: {
        type: "array",
        description:
          "FULL replacement features-and-traits list. To grant a lasting story ability, resend the existing list plus the new entry with source \"story\".",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            source: { type: "string", enum: ["class", "race", "feat", "story"] },
            level: { type: "integer" },
          },
          required: ["name"],
        },
      },
    },
    ["reason"],
  ),
];

// Fields update_sheet may write. Equipment, spell slots, portrait, and the
// player's private notes stay with the granular tools and the lead UI.
const updateSheetPatchSchema = fullPatchSheetSchema.pick({
  name: true,
  race: true,
  class: true,
  subclass: true,
  background: true,
  alignment: true,
  level: true,
  xp: true,
  maxHp: true,
  currentHp: true,
  tempHp: true,
  ac: true,
  speed: true,
  gold: true,
  abilities: true,
  conditions: true,
  feats: true,
  features: true,
});

const argsSchema = z.object({
  characterId: z.string().optional(),
  characterIds: z.array(z.string()).optional(),
  amount: z.coerce.number().int().optional(),
  type: z.string().optional(),
  // Internal: set by enemy_attack on a natural 20 so damage on a dying
  // target counts two death-save failures. Not exposed in the tool schema.
  crit: z.boolean().optional(),
  // apply_damage: from a spell or a magic weapon.
  magical: z.coerce.boolean().optional(),
  // stabilize: who tends to the dying character, and how.
  healerId: z.string().optional(),
  method: z.enum(STABILIZE_METHODS).optional(),
  // set_condition: who or what the condition is tied to.
  sourceEnemyId: z.string().max(80).optional(),
  sourceCharacterId: z.string().max(80).optional(),
  // use_spell_slot: homebrew concentration flag + ritual casting.
  concentration: z.boolean().optional(),
  ritual: z.coerce.boolean().optional(),
  // use_spell_slot: cast into a Ring of Spell Storing (src/lib/dm/spell-storing.ts).
  storeIn: z.string().max(80).optional(),
  storeInCharacterId: z.string().max(80).optional(),
  storedBy: z.string().max(80).optional(),
  // use_spell_slot: who a healing spell or a buff lands on when they have no
  // sheet for heal or cast_buff to write to (issue 1568). use_resource: who a
  // healing or bolstering feature is used on, the same way (issue 1681).
  onNpc: z.string().max(80).optional(),
  // use_spell_slot, internal: which cast tool is calling, and a check that
  // writes nothing (src/lib/dm/cast-guard.ts). Not in the tool schema.
  via: z.enum(["slot", "enemy", "buff", "aoe", "attack", "heal", "reaction"]).optional(),
  dryRun: z.boolean().optional(),
  // use_spell_slot, internal: false when the cast tool found the casting
  // outside a free grant's limits (Shapechanger's "only yourself, challenge
  // rating 1 or lower"), so a slot pays instead (src/lib/dm/cast-guard.ts).
  freeFits: z.boolean().optional(),
  // use_spell_slot, internal: how many of the casting's shares this call
  // resolves (Magic Missile's darts at one target).
  uses: z.coerce.number().int().min(1).max(700).optional(),
  units: z.coerce.number().int().min(1).max(100).optional(),
  // use_spell_slot, internal: the damage type the cast tool was asked for
  // (Awakened Spellbook's swap, src/lib/dm/ar-ws-awakened.ts).
  swapType: z.string().max(30).optional(),
  // use_spell_slot, internal: the dead character this casting returns to
  // life (heal-spell.ts revive), so Warrior of the Gods' "needs no material
  // component" is asked of them (cast-guard.ts). Not in the tool schema.
  revives: z.string().max(80).optional(),
  ...zoneArgsSchema,
  // heal: temporary hit points instead of healing.
  temp: z.coerce.boolean().optional(),
  // heal: the owner's pet is healed instead (pet-heal.ts).
  petName: z.string().trim().min(1).max(60).optional(),
  delta: z.coerce.number().int().optional(),
  // party_award: XP for each character, and gold in all.
  xp: z.coerce.number().int().optional(),
  // party_award / award_xp, internal: what the AI gate says about an award it
  // paid at the level's ceiling (src/lib/dm/story-xp.ts), for the answer.
  // Not in the tool schema.
  sized: z.string().max(600).optional(),
  gold: z.coerce.number().int().optional(),
  // modify_gold / purchase in the coins' codes: "340 sp", "2 pp 5 sp".
  // Parsed to copper by src/lib/srd/currency.ts, and it wins over `delta`
  // when both are sent, because it is the more specific of the two.
  coins: z.string().max(60).optional(),
  name: z.string().optional(),
  // grant_item: the party cannot tell what this is yet.
  unidentified: z.coerce.boolean().optional(),
  // reveal_item: what it actually turns out to be.
  revealedName: z.string().optional(),
  // grant_item, reveal_item: the SRD or pack item it is, by its English
  // name, when its name is the table's (src/lib/srd/item-tags.ts).
  srdName: z.string().max(80).optional(),
  // grant_item, reveal_item: what the item is (src/lib/srd/item-tags.ts).
  tags: z.array(z.enum(ITEM_TAGS)).max(12).optional(),
  // grant_item, reveal_item: what one is worth, in gold pieces. A worth of
  // nothing is no worth sent: a small model writes "worth":0 for a thing of
  // no value (a rusted key, live table of 2026-12-12), and refused for it the
  // item never reached the sheet.
  worth: z.preprocess(unsetWhenNothing, z.coerce.number().positive().max(100000).optional()),
  qty: z.coerce.number().int().optional(),
  // use_item / purchase / use_resource.
  item: z.string().optional(),
  // use_item: charges a charged item spends (src/lib/dm/item-use.ts).
  charges: z.coerce.number().int().min(1).max(50).optional(),
  targetCharacterId: z.string().optional(),
  // use_resource: the creature a feature is aimed at (Intimidating Presence).
  targetEnemyId: z.string().optional(),
  // use_resource: the creatures of the user's choice an area feature takes
  // (Order's Demand, Champion Challenge, Conquering Presence, Dreadful Aspect).
  targetEnemyIds: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  // use_resource: the square a feature moves its holder to (Misty Wanderer,
  // Gathered Swarm's move; src/lib/dm/feature-move.ts). Sent by the console
  // and the Hand; the model's tool description leaves it out (the compact
  // budget), and a move it leaves out is credited to move_token as before.
  x: z.coerce.number().int().min(0).max(500).optional(),
  y: z.coerce.number().int().min(0).max(500).optional(),
  // purchase: gold each, for a thing no list prices (half a gold piece is 0.5).
  price: z.coerce.number().min(0).max(100000).optional(),
  resource: z.string().optional(),
  // use_resource, Wild Shape: the beast form's stat block.
  form: z.string().optional(),
  formHp: z.coerce.number().int().min(1).max(300).optional(),
  formAc: z.coerce.number().int().min(1).max(30).optional(),
  formCr: z.coerce.number().min(0).max(30).optional(),
  formFlies: z.coerce.boolean().optional(),
  formSwims: z.coerce.boolean().optional(),
  // use_resource: the chosen option of a feature with variants.
  variant: z.string().optional(),
  condition: z.string().optional(),
  // set_condition durations: rounds for combat-scale effects, minutes or
  // hours for the ones the in-world clock runs down (all stored as rounds).
  rounds: z.coerce.number().int().min(1).max(100).optional(),
  minutes: z.coerce.number().int().min(1).max(1440).optional(),
  hours: z.coerce.number().int().min(1).max(24).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  saveAbility: z.preprocess(
    normalizeAbility,
    z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  ),
  saveDc: z.coerce.number().int().min(1).max(30).optional(),
  level: z.coerce.number().int().optional(),
  spell: z.string().optional(),
  // heal: who cast the healing spell, when it lands on someone else.
  casterId: z.string().optional(),
  // learn_spell: add|remove; purchase: buy|sell.
  action: z.enum(["add", "remove", "buy", "sell"]).optional(),
  // learn_spell: where a wizard copies the spell from (scroll-copy.ts).
  from: z.enum(["scroll", "book", "own"]).optional(),
  reason: z.string().optional(),
});

export const MUTATION_CAP_PER_TURN = 10;
export const MUTATION_CAP_REFUSAL: ToolError = { error: "Mutation limit reached for this turn.", refused: "limit" };

// How far back update_sheet looks for its own earlier edits of a sheet when
// it judges the ceiling on direct edits.
const UPDATE_SHEET_WINDOW_MS = 10 * 60 * 1000;

// Re-exported for the callers that have always found it here.
export { canonicalCondition };

type MutationOutcome = { result: ToolResult };

// `sheet` is the freshly resolved pre-mutation state; it doubles as the
// undo pre-image. `patch` is exactly what patchSheet was given.
export function audit(
  campaign: Campaign,
  turnId: string,
  sheet: CharacterSheet,
  kind: string,
  delta: Record<string, unknown>,
  reason: string,
  patch: Record<string, unknown>,
) {
  const entry = insertSheetAudit({
    campaignId: campaign.id,
    characterId: sheet.id,
    turnId,
    kind,
    delta,
    reason,
    seq: allocateSeq(campaign.id),
    before: sheet,
    patch,
  });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: sheet.name });
}

// An award sent to steeds and summoned creatures alone (earnsExperience).
function noShareFor(creatures: readonly CharacterSheet[]): ToolError {
  const makers = [...new Set(creatures.map((creature) => creature.summon?.casterName).filter(Boolean))];
  return {
    error: `${creatures.map((creature) => creature.name).join(", ")}: a creature a spell or a feature made takes no experience and no share. Award it to the heroes${makers.length ? ` (${makers.join(", ")} brought ${creatures.length === 1 ? "it" : "them"})` : ""}, or narrate on. Nothing changed.`,
    refused: "rules",
  };
}

function publishSheet(campaign: Campaign, sheetId: string) {
  const updated = patchSheet(sheetId, {});
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
  return updated;
}

// The cast guard asked without spending (src/lib/dm/cast-guard.ts): the
// refusal the cast would meet, or null. A spell tool asks it before its own
// questions and options, so nobody is asked which beast, which targets or
// whether to drop Overchannel for a cast the caster, the turn or the slots
// bar.
export function castBarred(
  campaign: Campaign,
  turnId: string,
  // `ritual` as the cast itself will be asked: a ritual needs no slot and a
  // wizard reads it from the book, so a preflight without it refused a legal
  // Find Familiar for a spent slot or an unprepared spell.
  cast: { characterId: string; spell: string; level?: number; via: string; units?: number; ritual?: boolean; swapType?: string },
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolError | null {
  const check = applyDmMutation(campaign, turnId, "use_spell_slot", JSON.stringify({ ...cast, dryRun: true }), sheets, sheetsById).result;
  return typeof check.error === "string" ? toolError(check) : null;
}

// A whole-gold delta whose reason counts the same number in another coin is
// that coin's amount, asked for again in the codes (currency.ts
// otherCoinCounted): for the call, and for the offer made of it under
// inventory approvals (offerArgsRefusal below).
function goldInAnotherCoin(args: { delta?: unknown; coins?: unknown; reason?: unknown }, undone: string): ToolError | null {
  const move = coinMove(args.delta, args.coins);
  const amount = Math.abs(Number(args.delta) || 0);
  const coin = String(args.coins ?? "").trim() || "problem" in move ? null : otherCoinCounted(args.reason, amount);
  if (!coin || "problem" in move) {
    return null;
  }
  return {
    error: `modify_gold: delta counts whole gold pieces, but the reason counts ${amount} ${coin}. Send the amount as coins in their code instead, like "${move.copper < 0 ? "-" : "+"}${amount} ${coin}", or name the gold in the reason. ${undone}`,
    retry: true,
  };
}

// What applyDmMutation would refuse in a call stored to run later, before any
// sheet is read: an offer under inventoryApprovals is replayed through it on
// approval, and one made from arguments it refuses could never be accepted.
// A live table's scroll bought with grant_item was offered with worth 0, and
// then with srdName "Scroll of Shield", which no list holds (issue 1317). The
// arguments, then the item a grant or a buy names, as their cases below read
// it; what the sheet decides is left to approval.
export function offerArgsRefusal(campaign: Campaign, toolName: string, input: unknown): ToolError | null {
  const parsed = argsSchema.safeParse(input);
  if (!parsed.success) {
    return invalidArguments("Invalid arguments. No offer was made.", parsed.error, input);
  }
  const args = parsed.data;
  // A gold delta counted in another coin: offered, the player was shown
  // "Give 3 gp" for three copper, and accepting it was refused.
  if (toolName === "modify_gold") {
    return goldInAnotherCoin(args, "No offer was made.");
  }
  const name = fitItemName(args.item ?? "");
  if (!name || !(toolName === "grant_item" || (toolName === "purchase" && args.action === "buy"))) {
    return null;
  }
  const coin = toolName === "grant_item" ? coinGrantProblem(name, args.srdName, toolName) : null;
  if (coin) {
    return coin;
  }
  const listed = srdNameFor(args.srdName, toolName, name);
  if ("error" in listed) {
    return listed;
  }
  const priced = toolName === "grant_item" ? worthProblem({ name, ...listed }, args.worth, toolName) : null;
  if (priced) {
    return priced;
  }
  const tags = sentItemTags({ name, ...listed }, args.tags, args.spell);
  const scroll = scrollSpellFor(campaign, { name, ...listed, tags }, args.spell, toolName);
  return "error" in scroll ? scroll : null;
}

// Applies one mutation tool call. Returns the compact tool result the model
// narrates from. Never throws: errors come back as {error} results.
// Whose call it is, for what its damage counts toward (acting-party.ts): a
// feature's spend or an item's use that hurts a creature.
export function applyDmMutation(
  campaign: Campaign,
  turnId: string,
  toolName: string,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn?: DmTurn,
  casting?: OneCasting,
): MutationOutcome {
  return withActor(actorOfCall(toolName, rawArguments, (ref) => resolveSheetRef(ref, sheets, sheetsById)?.id), () => dmMutation(campaign, turnId, toolName, rawArguments, sheets, sheetsById, turn, casting));
}

// Every creature one casting of a healing spell reaches, inside the one call
// the list is: each entry the heal it always was, under a casting made here
// and gone when the call returns. A roll one creature's healing waits on
// holds the whole call (held-call.ts), which is rolled back and run again
// from the first entry with the dice already in, so the slot is spent once
// however many rolls the caster's player makes. The casting used to be made
// by the caller and shared by a call for each entry: an entry held for a
// roll ran again without it and paid a second time.
function healList(
  campaign: Campaign,
  turnId: string,
  each: Record<string, unknown>[],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn?: DmTurn,
): MutationOutcome {
  const refused = listRefusal("heal", each);
  if (refused) {
    return { result: refused };
  }
  const shared = oneCasting("heal", each);
  const casting = shared ? { ...shared, oneCall: true } : undefined;
  const outcomes = each.map((one) => applyDmMutation(campaign, turnId, "heal", JSON.stringify(one), sheets, sheetsById, turn, casting).result as Record<string, unknown>);
  return { result: partsResult(outcomes, PART_LISTS.heal.key) };
}

function dmMutation(
  campaign: Campaign,
  turnId: string,
  toolName: string,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The live turn, for a mutation that rolls dice the GM's message shows
  // (stabilize's Medicine check).
  turn?: DmTurn,
  // One entry of a heal list: the casting its entries share
  // (src/lib/dm/action-parts-logic.ts OneCasting).
  casting?: OneCasting,
): MutationOutcome {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return { result: badArguments("Invalid arguments.", error, rawArguments) };
  }
  // A heal list that reaches here whole is one casting over its creatures
  // (turn.ts oneCastingCall): resolved here, entry by entry.
  const listed = toolName === "heal" && !casting ? listedCalls(toolName, rawArguments) : null;
  if (listed) {
    return healList(campaign, turnId, listed, sheets, sheetsById, turn);
  }
  const parsed = argsSchema.safeParse(raw);
  if (!parsed.success) {
    return { result: invalidArguments("Invalid arguments.", parsed.error, raw) };
  }
  const args = parsed.data;
  const reason = (args.reason ?? "").slice(0, 200);
  // A companion's slot or potion for someone it is wary of (issue 503,
  // src/lib/dm/party-conduct.ts).
  const conduct = toolName === "heal" || toolName === "use_item" ? conductGate(campaign, toolName, rawArguments) : null;
  if (conduct) {
    return { result: conduct };
  }

  // Resolve by id or name, then RE-FETCH from the database: earlier
  // mutations in this same turn may have already changed the sheet.
  const resolve = (ref: string | undefined): CharacterSheet | null => {
    const trimmed = (ref ?? "").trim();
    if (!trimmed) {
      return null;
    }
    const stale =
      sheetsById.get(trimmed) ??
      sheets.find((entry) => textKey(entry.name) === textKey(trimmed)) ??
      null;
    return stale ? getSheetById(stale.id) : null;
  };

  // The spoils of one moment, split in one call. Every part of it goes
  // through the ordinary single-target mutations below, so the audit trail,
  // the level-up hooks and the character events are the same ones a run of
  // separate calls would have written.
  if (toolName === "party_award") {
    const listed = (args.characterIds ?? [])
      .map(resolve)
      .filter((entry): entry is CharacterSheet => entry !== null);
    if (!listed.length) {
      return { result: { error: "No valid characterIds from GAME STATE.", retry: true } };
    }
    // A steed or a summoned creature takes no share of the experience, nor of
    // the coin, so the party's is divided among the party.
    const targets = listed.filter(earnsExperience);
    if (!targets.length) {
      return { result: noShareFor(listed) };
    }
    const noShare = listed.filter((entry) => !earnsExperience(entry)).map((entry) => entry.name);
    // Every part is judged before any part is handed out, so a refused
    // purse does not leave the experience behind it awarded.
    const bounds =
      goldProblem(args.gold ?? 0, "party_award") ??
      ((args.item ?? "").trim() ? quantityProblem(args.qty, "party_award") : null);
    if (bounds) {
      return { result: bounds };
    }
    // A purse whose reason counts it in another coin, in all or for each of
    // them, is that coin's (modify_gold's own check below, currency.ts
    // otherCoinCounted): "gold: 3, the party finds 3 Kupfermünzen" paid
    // three gold. Judged here, before the experience is handed out, and
    // sent to modify_gold, since this call's purse is whole gold only.
    const purse = Math.abs(args.gold ?? 0);
    const counted = [purse, Math.trunc(purse / targets.length)].map((count) => ({ count, coin: otherCoinCounted(args.reason, count) })).find((entry) => entry.coin);
    if (counted) {
      return {
        result: {
          error: `party_award: gold counts whole gold pieces, but the reason counts ${counted.count} ${counted.coin}. Send that coin with modify_gold and coins in their code, like "${(args.gold ?? 0) < 0 ? "-" : "+"}${counted.count} ${counted.coin}", to each character who takes it, and send party_award again without gold for the rest; or name the gold in the reason. Nothing changed.`,
          retry: true,
        },
      };
    }
    const awarded: string[] = [];
    // What a share's own call refused (a purse cap, a pack past capacity):
    // reported, never counted as handed out.
    const refused: string[] = [];
    // What the experience reported (who can level up, who was skipped as
    // dead), passed on: the call is the party's award_xp too.
    let experience: Record<string, unknown> = {};
    const xp = args.xp ?? 0;
    if (xp > 0) {
      const outcome = applyDmMutation(
        campaign,
        turnId,
        "award_xp",
        JSON.stringify({ characterIds: targets.map((entry) => entry.id), amount: xp, reason, ...(args.sized ? { sized: args.sized } : {}) }),
        sheets,
        sheetsById,
      );
      if ("error" in outcome.result) {
        return outcome;
      }
      const { ok: _ok, awarded: _xp, ...reported } = outcome.result;
      void _ok;
      void _xp;
      experience = reported;
      awarded.push(`${xp} XP each`);
    }
    const gold = args.gold ?? 0;
    if (gold) {
      // The remainder rides on the first share so the party ends up with
      // exactly what the hoard held, not one coin less.
      const share = Math.trunc(gold / targets.length);
      const remainder = gold - share * targets.length;
      targets.forEach((entry, index) => {
        const delta = share + (index === 0 ? remainder : 0);
        if (!delta) {
          return;
        }
        const outcome = applyDmMutation(
          campaign,
          turnId,
          "modify_gold",
          JSON.stringify({ characterId: entry.id, delta, reason }),
          sheets,
          sheetsById,
        );
        if ("error" in outcome.result) {
          refused.push(`${delta} gold to ${entry.name}: ${String(outcome.result.error)}`);
        }
      });
      awarded.push(`${gold} gold split ${targets.length} ways`);
    }
    const item = (args.item ?? "").trim();
    if (item) {
      // An item cannot be split; it goes to the first character listed,
      // which is the one who found it.
      const outcome = applyDmMutation(
        campaign,
        turnId,
        "grant_item",
        JSON.stringify({ characterId: targets[0].id, item, qty: args.qty ?? 1, reason }),
        sheets,
        sheetsById,
      );
      if ("error" in outcome.result) {
        refused.push(`${item} to ${targets[0].name}: ${String(outcome.result.error)}`);
      } else {
        awarded.push(`${item} to ${targets[0].name}`);
      }
    }
    if (!awarded.length) {
      return { result: refused.length ? { error: `Nothing was awarded: ${refused.join("; ")}`, retry: true } : { error: "party_award needs xp, gold or item to hand out.", retry: true } };
    }
    // An award whose experience the chapter had no room for says so beside
    // the spoils it did hand out.
    return { result: { ok: true, awarded: awarded.join("; "), ...(refused.length ? { refused } : {}), ...(args.sized && !(xp > 0) ? { note: args.sized } : {}), ...(noShare.length ? { noShare } : {}), ...experience } };
  }

  if (toolName === "award_xp") {
    const amount = args.amount ?? 0;
    if (amount < 1) {
      return { result: { error: "Experience needs a positive amount.", retry: true } };
    }
    // Ceiling so a whispered or in-chat "give me a million XP" cannot vault a
    // character up the track in one call; realistic events award far less, and
    // level-ups still require the player's own app flow.
    const MAX_XP_PER_AWARD = 20000;
    if (amount > MAX_XP_PER_AWARD) {
      return {
        result: {
          error: `That is more experience than any single event grants; award a realistic amount (up to ${MAX_XP_PER_AWARD}).`,
          retry: true,
        },
      };
    }
    const named = (args.characterIds ?? [])
      .map(resolve)
      .filter((sheet): sheet is CharacterSheet => sheet !== null);
    if (!named.length) {
      return { result: { error: "No valid characterIds from GAME STATE.", retry: true } };
    }
    // The dead take no part in the game, its experience included.
    const heroes = named.filter(earnsExperience);
    if (!heroes.length) {
      return { result: noShareFor(named) };
    }
    const noShare = named.filter((sheet) => !earnsExperience(sheet)).map((sheet) => sheet.name);
    const targets = heroes.filter((sheet) => !sheet.deathSaves?.dead);
    const dead = heroes.filter((sheet) => sheet.deathSaves?.dead).map((sheet) => sheet.name);
    if (!targets.length) {
      return {
        result: {
          error: `${dead.join(", ")} ${dead.length === 1 ? "is" : "are"} dead and earn no experience. Award it to the living.`,
          retry: true,
        },
      };
    }
    const levelUps: string[] = [];
    const companionLevelUps: string[] = [];
    // A companion who left the party keeps pace with it while away (issue
    // 503 shadow levelling): the party's award is counted on their record.
    if (targets.some((sheet) => !sheet.isCompanion)) {
      shadowExperience(campaign.id, amount);
    }
    for (const sheet of targets) {
      const newXp = sheet.xp + amount;
      patchSheet(sheet.id, { xp: newXp });
      audit(campaign, turnId, sheet, "award_xp", { amount, newXp }, reason, { xp: newXp });
      publishSheet(campaign, sheet.id);
      if (levelForXp(newXp) > sheet.level) {
        // Companions have no level-up dialog; the server applies a plain
        // level-up right away instead of announcing an available one.
        if (sheet.isCompanion) {
          const leveled = autoLevelCompanion(campaign, sheet.id);
          if (leveled) {
            companionLevelUps.push(leveled, ...afterLevelUp(campaign, sheet.id));
          }
          continue;
        }
        levelUps.push(sheet.name);
        publishPersisted(campaign.id, "level_up_available", {
          characterId: sheet.id,
          characterName: sheet.name,
          level: levelForXp(newXp),
        });
        insertCharacterEvent({
          libraryCharacterId: sheet.libraryCharacterId,
          campaignCharacterId: sheet.id,
          campaignId: campaign.id,
          seq: allocateSeq(campaign.id),
          kind: "level_up",
          summary: `Reached enough experience for level ${levelForXp(newXp)}.`,
        });
      }
    }
    return {
      result: {
        ok: true,
        awarded: amount,
        // Why it is less than was asked (src/lib/dm/story-xp.ts).
        ...(args.sized ? { note: args.sized } : {}),
        to: targets.map((sheet) => sheet.name),
        ...(dead.length ? { skippedDead: dead } : {}),
        ...(noShare.length ? { noShare } : {}),
        ...(levelUps.length ? { levelUpAvailable: levelUps } : {}),
        ...(companionLevelUps.length ? { companionLevelUps } : {}),
      },
    };
  }

  const sheet = resolve(args.characterId);
  if (!sheet) {
    const spellOnStranger = toolName === "heal" && Boolean(args.spell?.trim());
    return { result: unknownSheetRef("characterId", args.characterId, sheets, spellOnStranger ? NPC_CAST : toolName === "heal" ? "A healing feature used on someone with no sheet (Lay on Hands) is use_resource with targetCharacterId set to their name." : "") };
  }

  switch (toolName) {
    case "apply_damage": {
      const amount = args.amount ?? 0;
      if (amount < 1) {
        return { result: { error: "apply_damage needs a positive amount.", retry: true } };
      }
      // The 200 is the rail on what a caller may SEND. The engine's own
      // dice (a fall, a creature out of air) go to applyPcDamage directly.
      // Called on its own (a hazard, harm the GM names), the damage is kept
      // for a reaction to damage taken to answer (last-hit.ts openEffect).
      const effect = calledOnItsOwn() ? openEffect(campaign.id, sheet.id) : null;
      const landed = applyPcDamage(campaign, turnId, sheet, {
        amount: Math.min(amount, 200),
        type: args.type,
        crit: args.crit === true,
        magical: args.magical === true,
        // A named spell's damage: Spell Resistance and Aura of Warding resist it.
        spell: Boolean(args.spell),
        // A creature's blow is enemy_attack or cast_at_player; this tool's
        // harm names no creature, which Emissary of Redemption does not resist.
        noCreature: true,
        reason,
      });
      // The source the harm's own dice name, when the model sent dice
      // (ai-gate.ts): both are built from the call's spell and reason.
      effect?.close({ raw: Math.min(amount, 200), type: args.type ?? "", by: harmSource(args.spell, reason, UNNAMED_HARM) });
      return { result: landed };
    }
    case "heal": {
      const unasked = characterCallUnasked(campaign.id, getDmTurn(turnId), rawArguments, "casterId");
      if (unasked) {
        return { result: unasked };
      }
      // The owner's familiar, companion or drake (pet-heal.ts).
      if (args.petName) {
        const named = args.casterId ? resolve(args.casterId) : null;
        if (args.casterId && !named) {
          return { result: unknownSheetRef("casterId", args.casterId, sheets) };
        }
        return {
          result: healPet(
            campaign,
            turnId,
            { owner: sheet, petName: args.petName, caster: named, spell: (args.spell ?? "").trim(), level: args.level, amount: args.amount ?? 0, temp: args.temp === true, reason, casting },
            (castArgs) => applyDmMutation(campaign, turnId, "use_spell_slot", JSON.stringify(castArgs), sheets, sheetsById).result,
          ),
        };
      }
      // A named healing spell is rolled by the server from the content
      // pack's own dice, exactly as a healing potion is, so the model never
      // decides how much a Cure Wounds restores.
      let amount = args.amount ?? 0;
      let healNote: string | null = null;
      const healSpell = (args.spell ?? "").trim();
      // Whose healing it is, kept on the record for the healer's Tallies
      // (src/lib/tallies-logic.ts): the spell's caster, or the healer named
      // for healing that is no spell. Plain healing nobody gave names nobody.
      let healerId: string | null = args.casterId ? (resolve(args.casterId)?.id ?? null) : null;
      if (healSpell) {
        const named = args.casterId ? resolve(args.casterId) : null;
        if (args.casterId && !named) {
          return { result: unknownSheetRef("casterId", args.casterId, sheets) };
        }
        const caster = named ?? sheet;
        healerId = caster.id;
        // Everything a healing spell asks is asked before the slot is spent
        // (src/lib/dm/heal-spell.ts): its healing can be derived, the target
        // is in reach, the dead are reached only by a revival spell inside
        // its window. A name nobody published, written on the caster's own
        // list by hand, heals by the amount sent; any other is refused.
        const outcome = castHealingSpell(
          campaign,
          turnId,
          { target: sheet, caster, spell: healSpell, level: args.level, amount: args.amount, reason, casting },
          (castArgs) =>
            applyDmMutation(campaign, turnId, "use_spell_slot", JSON.stringify(castArgs), sheets, sheetsById).result,
        );
        if (outcome && "error" in outcome) {
          return { result: toolError(outcome) };
        }
        if (outcome && "done" in outcome) {
          return { result: outcome.done };
        }
        if (outcome) {
          amount = outcome.amount;
          healNote = outcome.note;
        }
      }
      // Healing from a named healer that is no spell (a potion poured, a
      // touch) crosses no swallower's wall either (swallow.ts); a spell's
      // reach asked it above.
      if (!healSpell && args.casterId) {
        const healer = resolve(args.casterId);
        const inside = healer ? swallowCoverError(healer.id, sheet.id) : null;
        if (inside) {
          return { result: inside };
        }
      }
      // A healing spell that takes longer than an action (Prayer of Healing's
      // ten minutes) moved the clock, and those minutes rolled the dying's
      // death saves (src/lib/db/clock.ts). The sheet read before the casting
      // still showed a creature who died in them alive, and healed her back:
      // read it again.
      const target = healSpell ? (getSheetById(sheet.id) ?? sheet) : sheet;
      if (healNote && target.deathSaves?.dead && !sheet.deathSaves?.dead) {
        return {
          result: {
            ok: true,
            healed: 0,
            spell: healNote,
            note: `${target.name} died while ${healSpell} was being cast: the death saves its casting time rolled are in the chronicle. The spell is spent and heals nothing; narrate it.`,
          },
        };
      }
      if (amount < 1) {
        return {
          result: {
            error: "heal needs a positive amount, or a spell name to roll.",
            retry: true,
          },
        };
      }
      if (target.deathSaves?.dead) {
        return {
          result: {
            error: `${target.name} is DEAD. Healing cannot help; only the party lead can reverse a death.`,
            refused: "rules",
          },
        };
      }
      const blocked = args.temp ? null : regainBlockedBy(target);
      if (blocked) {
        return {
          result: {
            error:
              blocked === SUFFOCATING
                ? `${target.name} is still without air and cannot regain hit points until they can breathe. Get them to air, clear the suffocating condition, then heal them.`
                : blocked === NEGATIVE_ENERGY
                  ? `${target.name} is in the grip of negative energy and cannot regain hit points until it lifts at the end of its source's next turn.`
                  : `${target.name} is gripped by Chill Touch and cannot regain hit points until its caster's next turn starts.`,
            refused: "rules",
          },
        };
      }
      // Temporary HP: 5e non-stacking, the higher value wins.
      if (args.temp) {
        const tempHp = Math.max(target.tempHp, Math.min(amount, 200));
        if (tempHp === target.tempHp) {
          return {
            result: {
              ok: true,
              tempHp,
              note: `${target.name} keeps their existing ${tempHp} temp HP (temporary hit points do not stack; the higher value wins).`,
            },
          };
        }
        patchSheet(target.id, { tempHp });
        audit(campaign, turnId, target, "grant_temp_hp", { tempHp }, reason, { tempHp });
        publishSheet(campaign, target.id);
        return { result: { ok: true, tempHp, note: "Temporary hit points; they absorb damage first and vanish on a long rest." } };
      }
      // Healing in a beast form restores the beast: the druid's own hit
      // points wait, untouched, for the form to end.
      if (target.wildShape) {
        const shape = target.wildShape;
        const beast = healMath(shape.beastHp, shape.beastMaxHp, Math.min(amount, 200));
        const patch: FullPatchSheetInput = { wildShape: { ...shape, beastHp: beast.currentHp } };
        patchSheet(target.id, patch);
        audit(campaign, turnId, target, "heal", { amount, restored: beast.currentHp - shape.beastHp, form: shape.form, beastHp: beast.currentHp, ...(healerId ? { by: healerId } : {}) }, reason, patch);
        publishSheet(campaign, target.id);
        return {
          result: {
            ok: true,
            form: `${shape.form}: ${beast.currentHp}/${shape.beastMaxHp} HP`,
            healed: beast.currentHp - shape.beastHp,
            ...(healNote ? { spell: healNote } : {}),
            note: `The healing restores the beast form; ${target.name}'s own ${target.currentHp}/${effectiveMaxHp(target)} is untouched.`,
          },
        };
      }
      // Exhaustion level 4 halves the maximum healing can reach; Pale
      // Tincture's damage is beyond it (afflictions.ts healCeiling).
      const ceiling = healCeiling(campaign.id, target);
      const math = healMath(Math.min(target.currentHp, ceiling), ceiling, Math.min(amount, 200));
      // What came back, the maximum capping it ("A creature can't regain more
      // hit points than its hit point maximum"): the result said the amount
      // asked, so a hero 5 short told of 20 was narrated 20 (and the board
      // floated +20).
      const restored = math.currentHp - Math.min(target.currentHp, ceiling);
      // A regained hit point ends a caltrops wound in patchSheet itself
      // (condition-logic.ts endedByRegain), whichever path healed.
      patchSheet(target.id, { currentHp: math.currentHp });
      audit(campaign, turnId, target, "heal", { amount, restored, newHp: math.currentHp, ...(healerId ? { by: healerId } : {}) }, reason, {
        currentHp: math.currentHp,
      });
      publishSheet(campaign, target.id);
      {
        const pos = tokenPosition(campaign.id, target.id);
        if (pos && restored > 0) {
          publishFx(
            campaign.id,
            planHealFx({ to: pos.at, toTokenId: pos.tokenId, amount: restored }),
          );
        } else if (restored > 0) {
          soundOffBoard(campaign.id, (nowhere) => planHealFx({ to: nowhere, amount: restored }));
        }
      }
      // Any healing ends the dying state.
      const deathInfo = healDeathHook(campaign, turnId, target);
      // A druid's healing spell reaches past its target: Starry Form's
      // Chalice and the Unicorn spirit's aura (src/lib/dm/heal-after-dra.ts).
      const alsoHealed = healSpell && healNote ? afterHealingSpell(campaign, turnId, (args.casterId ? resolve(args.casterId) : null) ?? sheet, target, healSpell, args.level) : [];
      return {
        result: {
          ok: true,
          hp: `${math.currentHp}/${ceiling}`,
          healed: restored,
          ...(healNote ? { spell: healNote } : {}),
          ...(alsoHealed.length ? { alsoHealed } : {}),
          ...deathInfo,
        },
      };
    }
    case "stabilize": {
      const unasked = characterCallUnasked(campaign.id, getDmTurn(turnId), rawArguments, "healerId");
      if (unasked) {
        return { result: unasked };
      }
      return {
        result: handleStabilize(
          campaign,
          turnId,
          sheet,
          resolve(args.healerId),
          { method: args.method, reason },
          turn,
        ),
      };
    }
    case "modify_gold": {
      // Coins sent and unread are asked for again, never taken as the delta.
      const move = coinMove(args.delta, args.coins);
      const otherCoin = goldInAnotherCoin(args, "Nothing changed.");
      if (otherCoin) {
        return { result: otherCoin };
      }
      if ("problem" in move) {
        return { result: { error: `modify_gold: ${move.problem}. Nothing changed.`, retry: true } };
      }
      const moved = move.copper;
      const tooMuch = goldProblem(moved / COPPER_PER_GOLD, "modify_gold");
      if (tooMuch) {
        return { result: tooMuch };
      }
      if (sheet.gold * COPPER_PER_GOLD + sheet.copper + moved > COPPER_PURSE_MAX) {
        return {
          result: {
            error: `${sheet.name}'s purse holds at most ${COPPER_PURSE_MAX / COPPER_PER_GOLD} gp; this would pass it. Nothing changed.`,
            retry: true,
          },
        };
      }
      const change = addCopper({ gold: sheet.gold, copper: sheet.copper }, moved);
      patchSheet(sheet.id, { gold: change.purse.gold, copper: change.purse.copper });
      audit(
        campaign,
        turnId,
        sheet,
        "modify_gold",
        { delta: Math.trunc(change.applied / COPPER_PER_GOLD), copper: change.applied, gold: change.purse.gold, purseCopper: purseCopper(change.purse) },
        reason,
        { gold: change.purse.gold, copper: change.purse.copper },
      );
      publishSheet(campaign, sheet.id);
      if (change.applied) {
        playMoment(campaign, "coin");
      }
      return {
        result: {
          ok: true,
          // The amount that moved, in the words to tell it by: given only the
          // purse's new total, a narrator told "thirty-eight gold pieces" for
          // 28 (arc run 2026-12-26, F113).
          moved: `${change.applied < 0 ? "-" : "+"}${formatPrice(Math.abs(change.applied))}`,
          gold: change.purse.gold,
          purse: formatPurse(change.purse),
          // A loss the purse could not cover is floored, and said in words:
          // "ok" beside a purse of 0 was told as the toll paid in full (audit
          // of 2026-12-06, A7). This is what a person at the console gets;
          // the AI's spend past the purse is refused before it reaches here
          // (ai-gate.ts coinShort).
          ...(change.short
            ? {
                short: formatPrice(change.short),
                note: `${sheet.name}'s purse held only ${formatPrice(purseCopper({ gold: sheet.gold, copper: sheet.copper }))}: ${formatPrice(change.short)} of it was not paid. Tell it as coming up short, never as paid in full.`,
              }
            : {}),
        },
      };
    }
    case "grant_item": {
      // A thing described at length keeps a name a line can hold, and the rest
      // of the words beside it (schemas/sheet.ts namedThing).
      const { name, detail } = namedThing(args.item ?? "");
      if (!name) {
        return { result: { error: "grant_item needs an item name.", retry: true } };
      }
      const known = args.unidentified !== true;
      const badQty = quantityProblem(args.qty, "grant_item");
      if (badQty) {
        return { result: badQty };
      }
      const coin = coinGrantProblem(name, args.srdName, "grant_item");
      if (coin) {
        return { result: coin };
      }
      const listed = srdNameFor(args.srdName, "grant_item", name);
      if ("error" in listed) {
        return { result: listed };
      }
      const priced = worthProblem({ name, ...listed }, args.worth, "grant_item");
      if (priced) {
        return { result: priced };
      }
      // A tag that contradicts the thing its name says it is is left off, for
      // the AI's call alone (item-logic.ts fittingTags).
      const fitted = fittingTags({ name, ...listed }, sentItemTags({ name, ...listed }, args.tags, args.spell), getDmTurn(turnId)?.actor === "ai");
      const tags = fitted.tags;
      const scroll = scrollSpellFor(campaign, { name, ...listed, tags }, args.spell, "grant_item");
      if ("error" in scroll) {
        return { result: scroll };
      }
      // A spell component granted with no worth takes the SRD price printed
      // for it (src/lib/srd/component-worth-logic.ts), and the audit line says
      // whose: a live table's GM gave "Forked Brass Rod" for Plane Shift with
      // no worth, and the spell the story set up was refused at cast time.
      const component = args.worth === undefined && !listed.srdName ? componentWorthFor(name) : null;
      const worth = args.worth ?? component?.gp;
      const componentNote = component ? `worth ${component.gp} gp: the SRD price of the component of ${component.spells.join(", ")}` : "";
      const math = grantItemMath(sheet.equipment, name, args.qty ?? 1, { identified: known, ...listed, tags, worth, detail, ...scroll });
      const noRoom = grantProblem(sheet.name, sheet.equipment, math.equipment, name) ?? capacityProblem(sheet, math.equipment, name);
      if (noRoom) {
        return { result: noRoom };
      }
      patchSheet(sheet.id, { equipment: math.equipment });
      audit(campaign, turnId, sheet, "grant_item", { name, qty: args.qty ?? 1, ...(component ? { worth: component.gp } : {}) }, componentNote ? `${reason ? `${reason} ` : ""}(${componentNote})` : reason, {
        equipment: math.equipment,
      });
      publishSheet(campaign, sheet.id);
      insertCharacterEvent({
        libraryCharacterId: sheet.libraryCharacterId,
        campaignCharacterId: sheet.id,
        campaignId: campaign.id,
        seq: allocateSeq(campaign.id),
        kind: "item",
        summary: `Acquired ${name}${(args.qty ?? 1) > 1 ? ` x${args.qty}` : ""}.`,
      });
      // Said of a thing the call said nothing about (no row, no tag): what it
      // was taken as, and the call that says more.
      const plain = known && args.tags === undefined && isPlainStoryItem({ name, qty: 1, ...listed, tags }) && !isTableGearName(campaign.id, name);
      return {
        result: {
          ok: true,
          granted: name,
          ...(component ? { worth: component.gp, note: `${name} is ${componentNote}.` } : {}),
          ...(fitted.leftOff.length ? { tags: leftOffNote(name, fitted.leftOff) } : {}),
          ...(plain ? { as: PLAIN_ITEM_NOTE } : {}),
        },
      };
    }
    case "reveal_item": {
      const name = (args.item ?? "").trim();
      if (!name) {
        return { result: { error: "reveal_item needs the description the sheet carries now.", retry: true } };
      }
      const revealed = args.revealedName?.trim() || name;
      const listed = srdNameFor(args.srdName, "reveal_item", revealed);
      if ("error" in listed) {
        return { result: listed };
      }
      const priced = worthProblem({ name: revealed, ...listed }, args.worth, "reveal_item");
      if (priced) {
        return { result: priced };
      }
      const fitted = fittingTags({ name: revealed, ...listed }, sentItemTags({ name: revealed, ...listed }, args.tags, args.spell), getDmTurn(turnId)?.actor === "ai");
      const tags = fitted.tags;
      const scroll = scrollSpellFor(campaign, { name: revealed, ...listed, tags }, args.spell, "reveal_item");
      if ("error" in scroll) {
        return { result: scroll };
      }
      const math = revealItemMath(sheet.equipment, name, args.revealedName, { ...listed, tags, worth: args.worth, ...scroll });
      if (!math) {
        return {
          result: {
            error: `${sheet.name} is not carrying an unidentified "${name}". Only an item granted unidentified, or a story item nothing was said of yet, can be revealed.`,
            retry: true,
          },
        };
      }
      patchSheet(sheet.id, { equipment: math.equipment });
      audit(campaign, turnId, sheet, "reveal_item", { from: math.from, to: math.to }, reason, {
        equipment: math.equipment,
      });
      publishSheet(campaign, sheet.id);
      insertCharacterEvent({
        libraryCharacterId: sheet.libraryCharacterId,
        campaignCharacterId: sheet.id,
        campaignId: campaign.id,
        seq: allocateSeq(campaign.id),
        kind: "item",
        summary:
          math.from === math.to
            ? `Identified ${math.to}.`
            : `${math.from} turned out to be ${math.to}.`,
      });
      return { result: { ok: true, was: math.from, is: math.to, ...(fitted.leftOff.length ? { tags: leftOffNote(revealed, fitted.leftOff) } : {}) } };
    }
    case "remove_item": {
      const name = (args.item ?? "").trim();
      const badQty = quantityProblem(args.qty, "remove_item");
      if (badQty) {
        return { result: badQty };
      }
      const math = removeItemMath(sheet.equipment, name, args.qty ?? 1);
      if (!math) {
        return { result: notCarried(sheet.name, sheet.equipment.map((item) => item.name), name, isTableGearName(campaign.id, name)) };
      }
      patchSheet(sheet.id, { equipment: math.equipment });
      audit(campaign, turnId, sheet, "remove_item", { name: math.item.name, removed: math.removed }, reason, {
        equipment: math.equipment,
      });
      publishSheet(campaign, sheet.id);
      return { result: { ok: true, removed: math.item.name, qty: math.removed } };
    }
    case "use_item": {
      const unasked = characterCallUnasked(campaign.id, getDmTurn(turnId), rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const itemName = (args.item ?? "").trim();
      if (!itemName) {
        return { result: { error: "use_item needs an item name.", retry: true } };
      }
      const target = args.targetCharacterId ? resolve(args.targetCharacterId) : sheet;
      if (!target) {
        return { result: unknownSheetRef("targetCharacterId", args.targetCharacterId, sheets) };
      }
      // An item used on someone (a potion poured, a kit's bandage) crosses
      // no swallower's wall (swallow.ts).
      const walled = swallowCoverError(sheet.id, target.id);
      if (walled) {
        return { result: walled };
      }
      // A Healer's kit use heals (src/lib/dm/stabilize.ts); null otherwise.
      const kitHeal = healerKitUse(campaign, turnId, sheet, target, itemName);
      if (kitHeal) {
        if ("error" in kitHeal) {
          return { result: kitHeal };
        }
        const healed = applyDmMutation(
          campaign,
          turnId,
          "heal",
          JSON.stringify({ characterId: target.id, amount: kitHeal.amount, reason: "Healer: a healer's kit" }),
          sheets,
          sheetsById,
        ).result;
        return { result: { ok: true, note: kitHeal.note, ...healed } };
      }
      // Without the Healer feat, a healer's kit stabilizes a dying creature
      // with one of its uses (src/lib/dm/stabilize.ts).
      const kitStabilize = healerKitStabilize(campaign, turnId, sheet, target, itemName);
      if (kitStabilize) {
        return { result: kitStabilize };
      }
      // A Ring of Spell Storing casts what it holds; null for anything else.
      const released = releaseStoredSpell(campaign, sheet, itemName, args.spell, turnId);
      if (released) {
        return { result: released };
      }
      // A cast this item has already paid for spends nothing more (item-use.ts).
      const paid = paidItemCast(sheet, itemName, args.spell, turnId);
      if (paid) {
        return { result: paid };
      }
      // A charged item (a wand, a staff) spends charges and stays in the
      // pack (src/lib/dm/item-use.ts); null for anything else.
      const charged = chargedItemUse(campaign, turnId, sheet, itemName, args.charges, args.spell);
      if (charged) {
        return { result: charged };
      }
      // The player's own words lit it as the turn opened (posted-light.ts):
      // the storyteller's call for the same words is not the putting out.
      const named = findCarriedItem(sheet.equipment, itemName);
      if (getDmTurn(turnId)?.actor === "ai" && litByPost(sheet.id, named)) {
        return { result: { ok: true, used: named?.name, lit: true, applied: `${sheet.name}'s ${named?.name} is lit already: the server lit it from the player's own words as this turn began. Nothing more is needed for it.` } };
      }
      // Using an object is an action, and only for someone who can take one
      // (src/lib/dm/object-actions.ts); asked before anything is rolled.
      const objectCharge = prepareUseItem(campaign, sheet, target, itemName);
      if ("error" in objectCharge) {
        // A rope tied out of a fight is used and still theirs (item-logic.ts
        // usedAndKept): the AI is told so, not sent back to say it again. In
        // a fight the use is an action, which take_action spends.
        const kept = findCarriedItem(sheet.equipment, itemName);
        if (kept && usedAndKept(kept) && !getActiveEncounter(campaign.id) && getDmTurn(turnId)?.actor === "ai") {
          return { result: { ok: true, used: kept.name, kept: true, note: `${sheet.name} uses ${kept.name} and keeps it: nothing was spent. Narrate its use; gear like this needs no use_item.` } };
        }
        return { result: objectCharge };
      }
      // A scroll off the reader's class list stays unread (consumables.ts).
      const unreadable = consumableRefusal(sheet, findCarriedItem(sheet.equipment, itemName) ?? { name: itemName });
      if (unreadable) {
        return { result: unreadable };
      }
      // A torch or a candle is lit, burning on the clock (light-timers.ts).
      const lit = target.id === sheet.id ? lightCarriedLight(campaign.id, sheet, findCarriedItem(sheet.equipment, itemName), getClock(campaign.id).instant) : null;
      if (lit) {
        return { result: { ...lit, ...objectCharge.commit() } };
      }
      const outcome = computeUseItem(campaign, sheet, target, itemName);
      if ("error" in outcome) {
        return { result: outcome };
      }
      patchSheet(sheet.id, outcome.patch);
      Object.assign(outcome.result, objectCharge.commit());
      playMoment(campaign, usedSound(findCarriedItem(sheet.equipment, itemName)));
      // What the potion or scroll does, applied by the engine.
      const used = String(outcome.result.used ?? itemName);
      Object.assign(outcome.result, applyConsumable(campaign, turnId, sheet, target, sheet.equipment.find((item) => item.name === used) ?? { name: used }) ?? {});
      // A bag of caltrops or ball bearings lies on the board (gear-zones.ts).
      const spread = spreadGear(campaign, sheet, used);
      if (spread) {
        outcome.result.spread = spread;
      }
      audit(campaign, turnId, sheet, "use_item", { item: itemName }, reason, outcome.patch);
      publishSheet(campaign, sheet.id);
      // Potion healing rides the standard heal mutation so the death engine
      // wakes a dying drinker; recursion is safe (different tool name).
      if (outcome.healTarget) {
        const healed = applyDmMutation(
          campaign,
          turnId,
          "heal",
          JSON.stringify({
            characterId: outcome.healTarget.characterId,
            amount: outcome.healTarget.amount,
            reason: itemName,
          }),
          sheets,
          sheetsById,
        ).result;
        return { result: { ...outcome.result, ...healed } };
      }
      return { result: outcome.result };
    }
    case "purchase": {
      const itemName = (args.item ?? "").trim();
      const action = args.action === "sell" ? "sell" : args.action === "buy" ? "buy" : null;
      if (!itemName || !action) {
        return { result: { error: "purchase needs item and action buy|sell.", retry: true } };
      }
      const badQty = quantityProblem(args.qty, "purchase");
      if (badQty) {
        return { result: badQty };
      }
      // The row a bought item is, as grant_item takes it; a sold one is the
      // carried line.
      const listed = action === "buy" ? srdNameFor(args.srdName, "purchase", (args.item ?? "").trim()) : {};
      if ("error" in listed) {
        return { result: listed };
      }
      // What bought goods no list has are, and a scroll's spell, as
      // grant_item reads them: the coin and the goods in one step (#1317).
      const fitted = fittingTags({ name: itemName, ...listed }, action === "buy" ? sentItemTags({ name: itemName, ...listed }, args.tags, args.spell) : undefined, getDmTurn(turnId)?.actor === "ai");
      const tags = fitted.tags;
      const scroll = action === "buy" ? scrollSpellFor(campaign, { name: itemName, ...listed, tags }, args.spell, "purchase") : {};
      if ("error" in scroll) {
        return { result: scroll };
      }
      const outcome = computePurchase(sheet, {
        item: itemName,
        price: args.price,
        qty: args.qty ?? 1,
        action,
        srdName: listed.srdName,
        tags,
        ...scroll,
      });
      if ("error" in outcome) {
        return { result: outcome };
      }
      const noRoom = outcome.patch.equipment
        ? grantProblem(sheet.name, sheet.equipment, outcome.patch.equipment, itemName) ?? capacityProblem(sheet, outcome.patch.equipment, itemName, { gold: outcome.patch.gold ?? sheet.gold, copper: outcome.patch.copper ?? sheet.copper })
        : null;
      if (noRoom) {
        return { result: noRoom };
      }
      patchSheet(sheet.id, outcome.patch);
      audit(
        campaign,
        turnId,
        sheet,
        "purchase",
        { item: itemName, ...(args.price !== undefined ? { price: args.price } : {}), qty: args.qty ?? 1, action },
        reason,
        outcome.patch,
      );
      publishSheet(campaign, sheet.id);
      playMoment(campaign, "coin");
      if (outcome.event) {
        insertCharacterEvent({
          libraryCharacterId: sheet.libraryCharacterId,
          campaignCharacterId: sheet.id,
          campaignId: campaign.id,
          seq: allocateSeq(campaign.id),
          kind: "item",
          summary: outcome.event,
        });
      }
      return { result: { ...outcome.result, ...(fitted.leftOff.length ? { tags: leftOffNote(itemName, fitted.leftOff) } : {}), ...(action === "buy" ? stillToBuy(campaign, sheet, itemName) : {}) } };
    }
    case "use_resource": {
      const unasked = characterCallUnasked(campaign.id, getDmTurn(turnId), rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const resourceName = (args.resource ?? "").trim();
      if (!resourceName) {
        return { result: { error: "use_resource needs a resource name.", retry: true } };
      }
      // A feature chosen after a roll, on the card, has no roll to ride here
      // (after-roll.ts bareSpendRefusal, issue #1732).
      const afterRoll = bareSpendRefusal(sheet, "use_resource", [resourceName, args.variant ?? ""], sheetCounter(resourceName, sheet)?.id ?? null);
      if (afterRoll) {
        return { result: afterRoll };
      }
      // A workshop feature's action, or the uses its actions spend: played
      // through the spell tools (src/lib/dm/feature-action-doors.ts).
      const actionDoor = actionDoorRefusal(sheet, resourceName);
      if (actionDoor) {
        return { result: actionDoor };
      }
      const helps = featureHelpsAnother(sheet, resourceName);
      // Someone the story knows and no sheet answers to, named where a
      // character goes, is who the feature is used on (feature-on-npc.ts).
      const stranger = helps && args.targetCharacterId && !resolve(args.targetCharacterId) ? strangerNamed(campaign.id, args.targetCharacterId) : null;
      const target = args.targetCharacterId && !stranger ? resolve(args.targetCharacterId) : sheet;
      if (!target) {
        return { result: unknownSheetRef("targetCharacterId", args.targetCharacterId, sheets, helps ? NPC_FEATURE : noSheetToMove(sheet, resourceName)) };
      }
      // An amount is a whole number of at least one; none at all means one.
      if (args.amount !== undefined && args.amount < 1) {
        return {
          result: {
            error: `use_resource spends a whole number of uses or points, 1 or more; ${args.amount} is not a spend. Nothing was spent.`,
            retry: true,
          },
        };
      }
      // One used on someone with no sheet (feature-on-npc.ts, issue 1681).
      const onNpc = stranger ?? (args.onNpc ?? "").trim();
      if (onNpc && (stranger || !args.targetCharacterId)) {
        return {
          result: spendFeatureOnNpc(campaign, turnId, sheet, resourceName, { onNpc, amount: args.amount, variant: args.variant, level: args.level }, { sheets, sheetsById }, {
            record: (delta, patch) => audit(campaign, turnId, sheet, "use_resource", delta, reason || `${resourceName} on ${onNpc}`, patch),
            publish: () => publishSheet(campaign, sheet.id),
          }),
        };
      }
      // A feature aimed across a swallower's wall (Lay on Hands, Bardic
      // Inspiration, a Rally, Intimidating Presence) does not reach
      // (swallow.ts).
      const walled = swallowCoverError(sheet.id, target.id) ?? (args.targetEnemyId ? swallowCoverError(sheet.id, args.targetEnemyId.trim()) : null);
      if (walled) {
        return { result: walled };
      }
      // A healing feature reaches the character targetCharacterId names, and its
      // user when none is named: aimed at a creature on the board alone, Lay on
      // Hands healed the paladin instead, from the pool (audit 1116, A08).
      const healer = !args.targetCharacterId && args.targetEnemyId?.trim() ? characterHealNamed(sheet, resourceName) : null;
      if (healer) {
        return { result: { error: `${healer} heals a character: pass their targetCharacterId from GAME STATE, or none for ${sheet.name}. It does not reach ${args.targetEnemyId}, and nobody else is healed in its place. ${NPC_FEATURE} Nothing was spent.`, retry: true } };
      }
      // Intimidating Presence, Holy Nimbus and Divine Intervention resolve in
      // the fight (src/lib/dm/combat-features.ts).
      const combatSpend = combatFeatureSpend(campaign, turnId, sheet, resourceName, args.targetEnemyId);
      if (combatSpend) {
        return { result: combatSpend };
      }
      // Peerless Skill, Quivering Palm, Draconic Presence, Hide in Plain
      // Sight, Primeval Awareness (src/lib/dm/srd-feature-spends.ts).
      // Shell Defense, a changeling's Shapechanger, Feline Agility, Celestial
      // Revelation (src/lib/dm/mt-species-spends.ts).
      const speciesSpend = speciesTraitSpend(campaign, turnId, sheet, resourceName, args);
      if (speciesSpend) {
        return { result: speciesSpend };
      }
      const srdSpend = srdFeatureSpend(campaign, turnId, sheet, resourceName, args);
      if (srdSpend) {
        return { result: srdSpend };
      }
      // A creature warded by Bastion of Law spends the ward's dice off a blow
      // on record, for no reaction (src/lib/dm/ar-ws-bastion.ts).
      const wardSpend = spendWardDice(campaign, turnId, sheet, resourceName, args, sheets, sheetsById);
      if (wardSpend) {
        return { result: wardSpend };
      }
      // The feats with a door of their own (War Caster's spell, Telekinetic's
      // shove...), Spirit Session and Limited Wish's spell (src/lib/dm/ar-wbf-doors.ts).
      const featSpend = wbfDoorSpend(campaign, turnId, sheet, resourceName, args);
      if (featSpend) {
        return { result: featSpend };
      }
      // Authored subclass features the engine resolves (src/lib/dm/authored-spends.ts).
      const authoredSpend = authoredFeatureSpend(campaign, turnId, sheet, resourceName, args, reason);
      if (authoredSpend) {
        return { result: authoredSpend };
      }
      // Channel Divinity's options and Indomitable resolve in the engine
      // (src/lib/dm/feature-spends.ts); everything else takes the generic path.
      const featureSpend = featureVariantSpend(campaign, turnId, sheet, resourceName, args.variant, args.targetCharacterId, reason, args.targetEnemyId, args.targetEnemyIds);
      if (featureSpend) {
        return { result: featureSpend };
      }
      // A reaction counter that acts on the hit that triggered it, or on
      // dropping to 0 (src/lib/dm/reaction-counters.ts): its trigger is
      // checked before anything is spent, its effect applied after.
      const counter = sheetCounter(resourceName, sheet);
      const reacting = counter
        ? planCounterReaction({ campaign, turnId, sheet: getSheetById(sheet.id) ?? sheet, defId: counter.id, targetCharacterId: args.targetCharacterId, targetEnemyId: args.targetEnemyId, variant: args.variant, sheets, sheetsById })
        : null;
      if (reacting && "error" in reacting) {
        return { result: reacting };
      }
      // An option of a pool whose options cost different things (Channel
      // Divinity's, Psionic Energy's, a maneuver's) costs its own part of
      // the turn (src/lib/dm/option-costs.ts); a Font of Magic conversion is
      // a bonus action. A Channel Divinity in a fight names its option.
      const fighting = (() => {
        const live = getActiveEncounter(campaign.id);
        return Boolean(live && (live.kind ?? "fight") === "fight");
      })();
      // War Priest, Unwavering Mark and Hungry Jaws are spent by the attack
      // they buy (src/lib/dm/feature-bonus-attacks.ts).
      if (counter && BONUS_ATTACK_COUNTERS.includes(counter.id)) {
        return {
          result: {
            error: `${counter.displayName} is spent by its bonus-action attack: a pc_attack entry with feature "${counter.displayName}"${counter.id === "race_hungry_jaws" ? ' and weapon "bite"' : ""}. Nothing was spent.`,
            retry: true,
          },
        };
      }
      const option = optionCost(counter?.id, [args.variant ?? "", resourceName], fighting);
      if (option && "refused" in option) {
        return { result: option.refused };
      }
      const pool = counter ? sheet.resources[counter.id] : undefined;
      // An option the sheet holds that the cost table does not list (a
      // workshop subclass's own) is still an option named, at the cost its
      // feature keeps.
      const heldChannel = counter?.id === "channel_divinity" && !option
        ? channelOptions(sheet).find((entry) => [args.variant ?? "", nameChoice(resourceName) ?? ""].some((name) => name && isNamed(name, entry.name)))
        : undefined;
      // A bare Channel Divinity spend does nothing in a fight or out of one,
      // so it is refused with the options, spending nothing (gap study WAVE2
      // D1: "A bare Channel Divinity spend (no option named) does nothing, in
      // a fight or out: refuse it with a pointer to the options, spending
      // nothing (R10 extended)").
      if (!option && !heldChannel && counter?.id === "channel_divinity" && pool) {
        // The uses and the turn before the option: which one is moot when
        // none can be paid for. The turn is held to the cheapest option.
        const payment = payForUse(sheet, counter, pool, 1);
        if ("error" in payment) {
          return { result: payment };
        }
        // One chosen on the card after a roll (Guided Strike) refuses a call of
        // its own (after-roll.ts bareSpendRefusal), so it is not offered here.
        const options = channelOptions(sheet);
        const callable = options.filter((entry) => !isAfterRollChannelOption(entry.name));
        const costs = callable.map((entry) => entry.cost);
        const cheapest = (["none", "bonus", "reaction", "action"] as const).find((cost) => costs.includes(cost)) ?? "action";
        const turnGate = prepareResourceCharge(campaign, sheet, resourceName, cheapest);
        if ("error" in turnGate) {
          return { result: turnGate };
        }
        const held = optionsInWords(callable);
        // Worded for the seat: one with no card has no card to wait for (after-roll.ts).
        const onCard = channelOnCardNote(sheet, options);
        const unknown = args.variant?.trim() ? `"${args.variant.trim()}" is not a Channel Divinity option ${sheet.name} holds. ` : "";
        return {
          result: {
            error: `${unknown}Channel Divinity is always one of its options, each with its own cost: name it in variant${held.length ? ` (${sheet.name} has ${held.join(", ")})` : ""}. Ask the player which, unless they named one.${onCard} Nothing was spent.`,
            retry: true,
          },
        };
      }
      const heldCost = heldChannel && heldChannel.cost !== "ritual" ? heldChannel.cost : undefined;
      const optionCharge = option?.cost ?? heldCost ?? (counter?.id === "sorcery_points" && fontOfMagicDirection(args.variant) ? "bonus" : undefined);
      // Embodiment of the Law and the genre surges move the next spell to
      // the bonus action (src/lib/dm/resource-turn.ts castMarkCharge).
      const castMark = castMarkCharge(campaign, sheet, counter?.id);
      if (castMark && "error" in castMark) {
        return { result: castMark };
      }
      // What the feature costs of the turn is checked before anything is
      // spent or rolled, and charged once the spend has gone through.
      // A Chef's treat is the eater's bonus action (ar-wbf-feat-treats.ts).
      const charge = prepareResourceCharge(campaign, turnPayer(counter?.id, sheet, target), resourceName, optionCharge);
      if ("error" in charge) {
        return { result: charge };
      }
      const outcome = computeUseResource(
        campaign,
        sheet,
        target,
        resourceName,
        args.amount ?? 1,
        {
          name: args.form,
          hp: args.formHp,
          ac: args.formAc,
          cr: args.formCr,
          flies: args.formFlies,
          swims: args.formSwims,
        },
        args.variant,
        { beforeDrop: charge.beforeDrop },
        { turnId, targetEnemyId: args.targetEnemyId, targetEnemyIds: args.targetEnemyIds },
        { ...(args.x !== undefined && args.y !== undefined ? { square: { x: args.x, y: args.y } } : {}), ...(args.level !== undefined ? { slotLevel: args.level } : {}) },
      );
      if ("error" in outcome) {
        // Aimed at nobody, a healing feature is its user's own, and a paladin
        // tending a traveller was told only that they were unhurt themselves:
        // the story healed the traveller and the pool stayed full.
        return { result: helps && !args.targetCharacterId ? { ...outcome, error: `${outcome.error} ${NPC_FEATURE}` } : outcome };
      }
      patchSheet(sheet.id, outcome.patch);
      if (outcome.patch.wildShape) {
        makeRoom(campaign.id, sheet.id);
      }
      // A Metamagic option paid rides the next spell cast (mt-srd-metamagic.ts).
      markPaidOption(campaign, sheet.id, args.variant, { points: typeof outcome.result.spent === "number" ? outcome.result.spent : undefined, pool: counter?.id });
      Object.assign(outcome.result, holdConcentration(campaign, turnId, sheet.id, outcome));
      Object.assign(outcome.result, charge.commit());
      if (castMark) {
        Object.assign(outcome.result, castMark.apply());
      }
      if (reacting) {
        Object.assign(outcome.result, reacting.apply());
      }
      if (outcome.shapeHours) {
        recordShapeEnd(campaign.id, sheet.id, outcome.shapeHours);
      }
      audit(
        campaign,
        turnId,
        sheet,
        "use_resource",
        { resource: resourceName, spent: args.amount ?? 1 },
        reason,
        outcome.patch,
      );
      publishSheet(campaign, sheet.id);
      // What rides this counter's spend for the holder of another feature
      // (Arcane Charge, Rallying Cry, a storm herald's aura: mt-fb-counter-riders.ts).
      if (counter) {
        Object.assign(outcome.result, afterCounterSpend({ campaign, turnId, sheet, defId: counter.id, args, reason }));
      }
      // What the use bought beside its counter (Limited Wish's spell, ar-wbf-doors.ts).
      Object.assign(outcome.result, wbfAfterSpend(campaign, sheet, counter?.id, args));
      // The Fathomless Plunge takes the warlock and the party near them off
      // the board (fathomless-plunge.ts).
      Object.assign(outcome.result, plungeAfterSpend(campaign, sheet, counter?.id));
      // A Spirit Projection leaves the body on the board (spirit-projection.ts).
      Object.assign(outcome.result, projectionAfterSpend(campaign, sheet, counter?.id));
      // A feature that lands on someone else (Bardic Inspiration) patches
      // the second sheet the same audited way.
      if (outcome.patchTarget) {
        patchSheet(outcome.patchTarget.characterId, outcome.patchTarget.patch);
        const recipient = resolve(outcome.patchTarget.characterId);
        if (recipient) {
          audit(
            campaign,
            turnId,
            recipient,
            "use_resource",
            { resource: resourceName, from: sheet.name },
            reason,
            outcome.patchTarget.patch,
          );
        }
        publishSheet(campaign, outcome.patchTarget.characterId);
      }
      // Feature healing rides the standard heal mutation so the death
      // engine sees it; recursion is safe (different tool name).
      if (outcome.healTarget) {
        const healed = applyDmMutation(
          campaign,
          turnId,
          "heal",
          JSON.stringify({
            characterId: outcome.healTarget.characterId,
            amount: outcome.healTarget.amount,
            reason: resourceName,
          }),
          sheets,
          sheetsById,
        ).result;
        return { result: { ...outcome.result, ...healed } };
      }
      return { result: outcome.result };
    }
    case "set_condition": {
      if (args.petName) {
        return { result: setPetCondition(campaign, turnId, sheet, args.petName, args) };
      }
      // A condition a creature lays from the other side of a swallower's
      // wall does not land (swallow.ts): a legendary action's prone on a
      // hero inside a worm, a goblin's fear from outside it. Inspiration,
      // passed between players, is no creature's effect. The swallow's own
      // conditions are laid past this door (swallow.ts swallowCreature).
      const layer = (args.sourceEnemyId ?? args.sourceCharacterId ?? "").trim();
      const walled = layer && !isConditionNamed(args.condition ?? "", "inspiration") ? swallowCoverError(layer, sheet.id) : null;
      if (walled) {
        return { result: walled };
      }
      return { result: handleSetCondition(campaign, turnId, sheet, args, reason) };
    }
    case "clear_condition": {
      if (args.petName) {
        return { result: clearPetCondition(campaign, sheet, args.petName, args.condition ?? "") };
      }
      // "concentration" is not a real condition: clearing it ends the
      // tracked spell (a caster dropping concentration voluntarily).
      const rawCondition = (args.condition ?? "").trim().toLowerCase();
      // A casting held across turns is its concentration (long-casting-logic.ts):
      // letting go of either ends it, and the spell fails with no slot spent.
      const casting = isConditionNamed(rawCondition, CASTING) ? castingHeldBy(sheet, sheet.concentratingOn) : null;
      if (isConditionNamed(rawCondition, "concentration") || casting) {
        const ended = breakConcentration(campaign, turnId, sheet.id, "ended voluntarily");
        return ended
          ? { result: { ok: true, cleared: `concentration (${ended})`, ...(casting ? { failed: `${casting.spell} fails; no slot is spent.` } : {}) } }
          : { result: { error: `${sheet.name} is not concentrating on anything.`, retry: true } };
      }
      // Exhaustion clears one level at a time (greater restoration, a long
      // rest); level 0 is fully recovered.
      if (namesExhaustion(rawCondition)) {
        if (sheet.exhaustion <= 0 && !sheet.conditions.some(namesExhaustion)) {
          return { result: { error: `${sheet.name} has no exhaustion.`, retry: true } };
        }
        const nextLevel = exhaustionPatch(sheet, sheet.exhaustion - 1).exhaustion;
        // Legacy string entries clear alongside the leveled field.
        const cleanedConditions = sheet.conditions.filter((entry) => !namesExhaustion(entry));
        const patch = { exhaustion: nextLevel, conditions: cleanedConditions };
        patchSheet(sheet.id, patch);
        audit(campaign, turnId, sheet, "clear_condition", { condition: "exhaustion", level: nextLevel }, reason, patch);
        publishSheet(campaign, sheet.id);
        return {
          result: {
            ok: true,
            cleared: nextLevel === 0 ? "exhaustion (fully recovered)" : `one level (now ${describeExhaustion(nextLevel)})`,
          },
        };
      }
      // Fatigue and strife ease one level at a time too (level-up-tracks.ts).
      const track = tracksPlayed(campaign) ? namedTrack(rawCondition)?.track : undefined;
      if (track) {
        return { result: easeTrack(campaign, turnId, sheet, track, reason) };
      }
      // The condition by its whole name, with or without a bracket note:
      // "aided" clears "aided (+10)"; a miss lists what the sheet holds.
      const wanted = canonicalCondition(args.condition ?? "");
      const matches = (entry: string) => entry === wanted || canonicalCondition(entry) === wanted || isConditionNamed(entry, wanted);
      const removed = wanted ? sheet.conditions.filter(matches) : [];
      if (!removed.length) {
        return {
          result: {
            error: `${sheet.name} is not ${wanted || "under that condition"}.`,
            retry: true,
            currentConditions: sheet.conditions,
          },
        };
      }
      // The AI clearing prone is the character standing up; a person at the
      // console keeps a free hand to correct the board.
      if (removed.some((entry) => canonicalCondition(entry) === PRONE) && getDmTurn(turnId)?.actor !== "human_dm") {
        const refusal = payToStand(campaign.id, sheet);
        if (refusal) {
          return { result: refusal };
        }
      }
      // A grapple lifted by hand takes the restraint it brought (a
      // crocodile's bite) with it, as an escape does: lifted alone, the
      // restraint stayed with nothing left to end it.
      const loosed = isConditionNamed(wanted, "grappled") ? withoutGrapples(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, () => true) : null;
      if (loosed) {
        removed.splice(0, removed.length, ...loosed.ended);
      }
      const withoutCondition = loosed ? loosed.conditions.filter((entry) => !matches(entry)) : sheet.conditions.filter((entry) => !matches(entry));
      const prunedMeta = pruneMeta(withoutCondition, loosed ? loosed.meta : sheet.conditionMeta);
      patchSheet(sheet.id, { conditions: withoutCondition, conditionMeta: prunedMeta });
      audit(campaign, turnId, sheet, "clear_condition", { condition: removed.join(", ") }, reason, {
        conditions: withoutCondition,
        conditionMeta: prunedMeta,
      });
      publishSheet(campaign, sheet.id);
      return { result: { ok: true, cleared: removed.join(", ") } };
    }
    case "use_spell_slot": {
      // storedBy is an NPC's casting: the character only carries the ring.
      const unasked = args.storedBy ? null : characterCallUnasked(campaign.id, getDmTurn(turnId), rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const level = args.level ?? 0;
      // A missing spell is tolerated (weak tool calling must not break
      // casting, and Divine Smite burns a slot with no spell): the slot
      // alone is spent.
      const spell = (args.spell ?? "").trim();
      // Combat Wild Shape: while transformed, a slot becomes 1d8 healing per
      // slot level, restoring the beast form's pool. Called as
      // use_spell_slot with spell="Combat Wild Shape".
      if (isNamed(spell, "combat wild shape")) {
        const hasFeature = holdsFeature(sheet, "Combat Wild Shape");
        if (!hasFeature) {
          return { result: { error: `${sheet.name} has no Combat Wild Shape.`, refused: "rules" } };
        }
        if (!sheet.wildShape) {
          return {
            result: {
              error: `${sheet.name} is not wild shaped; the bonus-action healing works only while transformed.`,
              refused: "rules",
            },
          };
        }
        // A bonus action (SRD 5.1, Circle of the Moon): the turn before which
        // slot to burn.
        const encounter = getActiveEncounter(campaign.id);
        const fighting = encounter && (encounter.kind ?? "fight") === "fight" ? encounter : null;
        const able = fighting ? canAct({ sheet, encounter: fighting, kind: "bonus" }) : null;
        if (able && !able.ok) {
          return { result: toolError(able) };
        }
        const heldOff = heldTurnRefusal(fighting, sheet);
        if (heldOff) {
          return { result: heldOff };
        }
        const budget = fighting ? budgetFor(fighting, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions)) : null;
        const bonus = budget ? spendAction(budget, "bonus", "Combat Wild Shape", sheet.name) : null;
        if (bonus && !bonus.ok) {
          return { result: toolError(bonus) };
        }
        if (level < 1) {
          return {
            result: {
              error: `Combat Wild Shape healing needs the slot level to burn. ${freeSlotsLine(sheet.spellcasting, 1, false)} Ask the player which, unless they named one.`,
              retry: true,
            },
          };
        }
        const slot = sheet.spellcasting?.slots[String(level)];
        const math = slot ? spendSlotMath(slot) : null;
        if (!math) {
          return { result: spentSlotRefusal(sheet.name, sheet.spellcasting, { level, lowest: 1, what: "Combat Wild Shape", withPact: false }) };
        }
        const healed = rollHealing(campaign, sheet, dicedParts(featureUsed("Combat Wild Shape"), `${level}d8`), `${level}d8`);
        const beastHp = Math.min(
          sheet.wildShape.beastMaxHp,
          sheet.wildShape.beastHp + Math.max(1, healed),
        );
        const patch: FullPatchSheetInput = {
          spellcasting: sheet.spellcasting
            ? { ...sheet.spellcasting, slots: { ...sheet.spellcasting.slots, [String(level)]: math } }
            : sheet.spellcasting,
          wildShape: { ...sheet.wildShape, beastHp },
        };
        patchSheet(sheet.id, patch);
        if (fighting && bonus?.ok) {
          storeBudget(fighting, bonus.budget);
        }
        audit(
          campaign,
          turnId,
          sheet,
          "use_spell_slot",
          { level, spell: "Combat Wild Shape", healed, beastHp },
          reason,
          patch,
        );
        publishSheet(campaign, sheet.id);
        return {
          result: {
            ok: true,
            healingRolled: healed,
            form: `${sheet.wildShape.form}: ${beastHp}/${sheet.wildShape.beastMaxHp} HP`,
            slot: `level ${level}: ${math.max - math.used}/${math.max} left`,
            note: "A bonus action; the healing lands on the beast form's pool.",
          },
        };
      }
      // Cast into a Ring of Spell Storing, paid for through the same guard.
      if (args.storeIn?.trim()) {
        if (!spell) {
          return { result: { error: "storeIn needs the spell being stored.", retry: true } };
        }
        const holder = args.storeInCharacterId ? resolve(args.storeInCharacterId) : sheet;
        if (!holder) {
          return { result: unknownSheetRef("storeInCharacterId", args.storeInCharacterId, sheets) };
        }
        return {
          result: storeSpell(
            campaign,
            turnId,
            sheet,
            holder,
            { storeIn: args.storeIn.trim(), spell, ...(args.level !== undefined ? { level: args.level } : {}), ...(args.storedBy ? { storedBy: args.storedBy } : {}) },
            (input) =>
              castSpell(campaign, turnId, sheet, input, {
                record: (delta, patch) => audit(campaign, turnId, sheet, "use_spell_slot", delta, reason, patch),
                publish: () => publishSheet(campaign, sheet.id),
              }),
          ),
        };
      }
      // Everything else is a cast, and every cast goes through the one guard
      // (src/lib/dm/cast-guard.ts): who may cast, what they hold, what it
      // costs of the slots, the purse and the turn.
      const onNpc = (args.onNpc ?? "").trim();
      const paidFor = (slotLevel: number | undefined) => ({ slotLevel: slotLevel || null, ...(reason ? { what: reason } : {}) });
      // Whoever it is cast on saves against it, sheet or none (story-saves.ts).
      const story = !spell || (args.via ?? "slot") !== "slot" || args.dryRun ? null : storyCastOf(campaign, sheet, spell, onNpc, turnId, args.level);
      if (story && "error" in story) {
        return { result: story };
      }
      if (story?.standing) {
        return { result: { ok: true, spell: story.spell, slot: "none spent: the spell still stands", ...rollStoryCast(campaign, turnId, sheet, story, paidFor(args.level)) } };
      }
      const cast = castSpell(
          campaign,
          turnId,
          sheet,
          {
            spell,
            ...(args.level !== undefined ? { level: args.level } : {}),
            ...(args.ritual ? { ritual: true } : {}),
            ...(args.concentration !== undefined ? { concentration: args.concentration } : {}),
            ...(args.via ? { via: args.via } : {}),
            ...(args.dryRun ? { dryRun: true } : {}),
            ...(args.freeFits === false ? { freeFits: false } : {}),
            ...(args.uses ? { uses: args.uses } : {}),
            ...(args.units ? { units: args.units } : {}),
            ...(args.swapType ? { swapType: args.swapType } : {}),
            ...(args.revives ? { revives: args.revives } : {}),
            ...(reason || onNpc ? { reason: reason || `${spell} on ${onNpc}` } : {}),
            ...zonePlacement(args),
          },
          {
            record: (delta, patch) => audit(campaign, turnId, sheet, "use_spell_slot", onNpc ? { ...delta, target: onNpc } : delta, reason, patch),
            publish: () => publishSheet(campaign, sheet.id),
          },
        );
      // Heard as it is cast; what strikes or heals is heard where it lands.
      if (spell && typeof cast.error !== "string" && !cast.casting && !args.dryRun && ["slot", "buff", "reaction"].includes(args.via ?? "slot")) {
        const named = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) });
        playMoment(campaign, castSound(spellFactsFor(spell, spellAuthorsFor(campaign))?.runsAs ?? named?.name ?? spell, named?.mech ?? null, Boolean(getActiveEncounter(campaign.id))));
      }
      if (story && typeof cast.error !== "string" && !cast.casting) {
        // What the tables leave to the GM is said again only while nothing is rolled.
        const { manual, ...paid } = cast;
        const rolled = rollStoryCast(campaign, turnId, sheet, story, paidFor(typeof cast.slotLevel === "number" ? cast.slotLevel : args.level));
        return { result: { ...paid, ...(manual && !rolled.saves ? { manual } : {}), ...(onNpc ? { target: onNpc } : {}), ...rolled } };
      }
      // One that asks no save and changes a mind all the same, and magic that
      // frees one (mind-hold.ts).
      const minds = spell && onNpc && cast.ok && !cast.dryRun && !cast.casting ? unresistedOnMinds(campaign, turnId, sheet, spell, onNpc, typeof cast.slotLevel === "number" ? cast.slotLevel : null) : [];
      if (minds.length) {
        return { result: { ...cast, target: onNpc, onTarget: minds.join(" ") } };
      }
      return {
        result:
          onNpc && typeof cast.error !== "string"
            ? { ...cast, target: onNpc, onTarget: `${onNpc} has no sheet, so the server keeps no hit points or conditions of theirs: the spell is cast and paid, and you tell what it does for them, with no figure.` }
            : cast,
      };
    }
    case "learn_spell": {
      // A spell named with no action is one being learned.
      const spell = (args.spell ?? "").trim().slice(0, 80);
      const action = args.action ?? (spell ? "add" : undefined);
      if (!spell || (action !== "add" && action !== "remove")) {
        return { result: { error: "learn_spell needs a spell name and action add|remove.", retry: true } };
      }
      // A ritual for a ritual book (the Ritual Caster feat's, a warlock's Book
      // of Ancient Secrets) is written there: no class list or count is asked
      // (ritual-copy.ts, issue #1769).
      const ritualFacts = action === "add" ? spellFactsFor(spell, spellAuthorsFor(campaign)) : null;
      const tableExtras = subclassExtrasForTable(campaign.id, sheet.userId);
      if (goesInRitualBook(sheet, ritualFacts, args.from, tableExtras)) {
        return {
          result: writeRitual(
            campaign,
            sheet,
            ritualFacts,
            args.from,
            { extras: tableExtras, campaignId: campaign.id, spellOf: (name) => spellFactsFor(name, spellAuthorsFor(campaign)), turn },
            (patch, detail, learned) => {
              patchSheet(sheet.id, patch);
              audit(campaign, turnId, sheet, "learn_spell", { action, spell: ritualFacts.name, ...detail }, reason, patch);
              publishSheet(campaign, sheet.id);
              if (learned) {
                insertCharacterEvent({
                  libraryCharacterId: sheet.libraryCharacterId,
                  campaignCharacterId: sheet.id,
                  campaignId: campaign.id,
                  seq: allocateSeq(campaign.id),
                  kind: "achievement",
                  summary: `Wrote the ritual ${ritualFacts.name} in the ritual book.`,
                });
              }
            },
          ),
        };
      }
      if (!sheet.spellcasting) {
        return {
          result: { error: `${sheet.name} has no spellcasting; they cannot learn spells.`, refused: "rules" },
        };
      }
      const known = sheet.spellcasting.known;
      const prepared = sheet.spellcasting.prepared;
      const cantrips = sheet.spellcasting.cantrips ?? [];
      const book = sheet.spellcasting.spellbook ?? [];
      const pending = sheet.spellcasting.pending ?? [];
      const matches = (entry: string) => textKey(entry) === textKey(spell);
      if (action === "add" && args.from === "own") {
        const authors = spellAuthorsFor(campaign);
        return {
          result: copyFromOwnBook(campaign, sheet, spell, { facts: spellFactsFor(spell, authors), school: spellSchoolFor(spell, authors) }, (patch, detail) => {
            patchSheet(sheet.id, patch);
            audit(campaign, turnId, sheet, "learn_spell", { action, spell, ...detail }, reason, patch);
            publishSheet(campaign, sheet.id);
          }),
        };
      }
      if (action === "add") {
        if (known.some(matches) || prepared.some(matches) || cantrips.some(matches) || book.some(matches) || pending.some(matches)) {
          return { result: { ok: true, note: `${sheet.name} already knows ${spell}.` } };
        }
        // A spell taught in play is one the class can cast: on its list, of a
        // level it has slots for, and a cantrip only with room in the column
        // (src/lib/dm/learn-rules.ts).
        const facts = spellFactsFor(spell, spellAuthorsFor(campaign));
        const unlearnable = learnProblem(sheet, spell, facts, subclassExtrasForTable(campaign.id, sheet.userId));
        if (unlearnable) {
          return { result: unlearnable };
        }
        // Known-casters track spells in `known`; prepared casters keep the
        // whole list in `prepared` (known stays empty by convention).
        const intoKnown = known.length > 0;
        if ((intoKnown ? known.length >= 80 : prepared.length >= 60)) {
          return { result: { error: `${sheet.name}'s spell list is full. They must give one up first: ask the player which, then call learn_spell with action=remove for it.`, retry: true } };
        }
        // The class's real 5e ceiling. Cantrips do not count against it, and
        // an unknown class (custom catalog) has no table to enforce.
        // Multiclass: the spell joins a caster entry with allowance headroom
        // at ITS class level (the first that has room); the legacy fields
        // stay the union mirror.
        // The table's spells, as the facts above read them: a cantrip the DM
        // wrote was looked up among the player's own homebrew, found
        // nothing, and was filed as a levelled spell against the allowance.
        const packRow = searchSpells({ q: spell, userIds: spellAuthorsFor(campaign), limit: 10 }).find((entry) =>
          spellNameMatches(entry, spell),
        );
        const spellLevel = facts?.level ?? packRow?.level;
        const casters = sheet.spellcasting.casters ?? [];
        // Cantrips have their own list and never touch the spell allowance.
        if (spellLevel === 0 || (spellLevel === undefined && isCantripName(spell))) {
          if (args.from === "scroll") {
            return { result: { error: `${spell} is a cantrip, and only a spell of 1st level or higher is copied from a scroll into a spellbook. Nothing changed.`, refused: "rules" } };
          }
          if (cantrips.length >= 40) {
            return { result: { error: `${sheet.name}'s cantrip list is full. They must give one up first: ask the player which, then call learn_spell with action=remove for it.`, retry: true } };
          }
          const nextSpellcasting = {
            ...sheet.spellcasting,
            cantrips: [...cantrips, spell],
            ...(casters.length
              ? {
                  casters: casters.map((caster, index) =>
                    index === 0 ? { ...caster, cantrips: [...(caster.cantrips ?? []), spell] } : caster,
                  ),
                }
              : {}),
          };
          patchSheet(sheet.id, { spellcasting: nextSpellcasting });
          audit(campaign, turnId, sheet, "learn_spell", { action, spell }, reason, {
            spellcasting: nextSpellcasting,
          });
          publishSheet(campaign, sheet.id);
          insertCharacterEvent({
            libraryCharacterId: sheet.libraryCharacterId,
            campaignCharacterId: sheet.id,
            campaignId: campaign.id,
            seq: allocateSeq(campaign.id),
            kind: "achievement",
            summary: `Learned the cantrip ${spell}.`,
          });
          return { result: { ok: true, learned: spell, cantrip: true } };
        }
        // A wizard copies a new spell into the spellbook: no ceiling, and it
        // is prepared like any other, after a long rest (spell-prep.ts). On a
        // multiclass sheet the book takes only spells on the wizard list;
        // a cleric spell taught by the story joins the cleric's list below.
        const views = casterViewsOf(sheet);
        const onWizardList =
          views.length < 2 ||
          (packRow
            ? packRow.classes.some((entry) => entry.toLowerCase() === "wizard")
            : checklistClassSpell(spell, "wizard", 9) !== null);
        const bookView = onWizardList ? views.find((view) => view.style === "spellbook") : undefined;
        if (bookView) {
          // A copy from a scroll the wizard carries needs their Intelligence
          // (Arcana) check against 10 + the spell's level, which the server
          // rolls (scroll-copy.ts): left to the GM, a See Invisibility scroll
          // was copied against DC 8, not 12. With the scroll in the pack and
          // no source named, the GM says which, so a scroll is never used up
          // for a copy made from a book.
          const copyLevel = facts?.level ?? spellLevel ?? 1;
          const scrollRow = scrollHolding(sheet.equipment, facts?.name ?? spell);
          if (args.from === "scroll" && !scrollRow) {
            return { result: { error: `${sheet.name} carries no Spell Scroll of ${spell} to copy from. Give them the scroll first, or name from "book" for a copy from another spellbook or a teacher. Nothing changed.`, retry: true } };
          }
          if (!args.from && scrollRow) {
            return { result: { error: `${sheet.name} carries a scroll of ${spell}. Copied from the scroll, call learn_spell again with from "scroll": the server rolls their Intelligence (Arcana) check against DC ${scrollCopyDc(copyLevel)}, and the scroll is used up whatever the roll; never ask for that check yourself. From another spellbook or a teacher, from "book". Nothing changed.`, retry: true } };
          }
          // Copying costs 50 gp and two hours a spell level, paid now; the
          // hours are not something a fight has room for.
          const cost = facts ? copyCost(facts, { features: sheet.features, school: spellSchoolFor(facts.name, spellAuthorsFor(campaign)) }) : { gold: 0, hours: 0 };
          const live = getActiveEncounter(campaign.id);
          if (cost.hours && live && live.status === "active" && (live.kind ?? "fight") === "fight") {
            return {
              result: {
                error: `Copying ${spell} into the spellbook takes ${cost.hours} hours; it cannot be done in the middle of a fight.`,
                refused: "rules",
              },
            };
          }
          const purse = purseCopper({ gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 });
          if (purse < cost.gold * COPPER_PER_GOLD) {
            return {
              result: {
                error: `Copying ${spell} into the spellbook costs ${cost.gold} gp in inks and materials, and ${sheet.name} has ${formatPurse({ gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 })}. Nothing was written.`,
                refused: "rules",
              },
            };
          }
          // The check is rolled before anything is written (scroll-copy.ts).
          // SRD 5.1: the scroll is destroyed whether the check succeeds or
          // fails, and the time and the inks are spent in the attempt (the
          // wizard's cost "represents material components you expend as you
          // experiment with the spell").
          const fromScroll = args.from === "scroll" ? scrollRow : null;
          const check = fromScroll ? rollScrollCopy(campaign, sheet, facts?.name ?? spell, copyLevel, turn) : null;
          if (check && "error" in check) {
            return { result: check };
          }
          const copied = !check || check.passed;
          const left = fromCopper(purse - cost.gold * COPPER_PER_GOLD);
          const nextSpellcasting = withCasterViews(
            sheet.spellcasting,
            views.map((view) =>
              view === bookView ? { ...view, spellbook: [...spellbookOf(view), spell] } : view,
            ),
          );
          const bookPatch = {
            ...(copied ? { spellcasting: nextSpellcasting } : {}),
            ...(cost.gold ? { gold: left.gold, copper: left.copper } : {}),
            ...(fromScroll ? { equipment: withoutOneScroll(sheet.equipment, fromScroll) } : {}),
          };
          patchSheet(sheet.id, bookPatch);
          audit(campaign, turnId, sheet, "learn_spell", { action, spell, ...(cost.gold ? { cost } : {}), ...(check ? { from: "scroll", check } : {}) }, reason, bookPatch);
          publishSheet(campaign, sheet.id);
          if (cost.hours) {
            advanceClock(campaign.id, cost.hours, "hours");
          }
          if (check && !check.passed) {
            return {
              result: {
                ok: true,
                copied: false,
                rolled: check.rolled,
                dc: check.dc,
                note: `${sheet.name}'s Arcana check (${check.rolled}) misses DC ${check.dc}: ${spell} is not written, and the scroll is destroyed in the attempt${cost.gold ? `, with the ${cost.gold} gp and ${cost.hours} hours of work spent` : ""}.`,
              },
            };
          }
          insertCharacterEvent({
            libraryCharacterId: sheet.libraryCharacterId,
            campaignCharacterId: sheet.id,
            campaignId: campaign.id,
            seq: allocateSeq(campaign.id),
            kind: "achievement",
            summary: `Copied ${spell} into the spellbook.`,
          });
          return {
            result: {
              ok: true,
              learned: spell,
              spellbook: true,
              ...(check ? { rolled: check.rolled, dc: check.dc } : {}),
              note: `${check ? `${sheet.name}'s Arcana check (${check.rolled}) meets DC ${check.dc}, and the scroll is used up. ` : ""}${spell} is written in the spellbook${cost.gold ? `, for ${cost.gold} gp and ${cost.hours} hours of work` : ""}. ${sheet.name} can prepare it after a long rest.`,
            },
          };
        }
        // Only a wizard's book takes a spell copied from a scroll; a
        // sorcerer, a bard or a cleric learns from levels and the story.
        if (args.from === "scroll") {
          return { result: { error: `Only a wizard copies a scroll's spell into a spellbook, and ${sheet.name} keeps no spellbook for ${spell}. A spell the story teaches them is learned without from. Nothing changed.`, refused: "rules" } };
        }
        let targetCaster: (typeof casters)[number] | null = null;
        // The ceilings as the sheet's views read them: an Eldritch Knight's
        // spells known (src/lib/srd/spell-prep.ts spellCapOf), where the
        // fighter's own count is none at all.
        const learnerViews = casterViewsOf(sheet, subclassExtrasForTable(campaign.id, sheet.userId));
        // A warlock's Mystic Arcanum sits beside the spells known: an open
        // arcanum level takes its spell whatever the count, a taken one takes
        // no second, and the arcana held are left out of the count
        // (src/lib/srd/spell-prep.ts arcanumSplit).
        const learnLevelOf = (name: string) => spellFactsFor(name, spellAuthorsFor(campaign))?.level ?? null;
        // The spells the feats teach (Fey Touched's misty step and its pick)
        // are known on top of the class's own and are left out of the count,
        // as the creation check and a level-up count them.
        const featTaught = heldFeatSpellNames(
          sheet,
          (feat) => featFactsFor(feat, spellAuthorsFor(campaign))?.desc ?? "",
          (name) => spellFactsFor(name, spellAuthorsFor(campaign)),
        );
        const arcanumFor = (classId: string, level: number, list: string[]) => {
          const split = arcanumSplit({ classId, level }, list, learnLevelOf);
          const levels = mysticArcanumLevels({ classId, level });
          const asArcanum = Boolean(facts && split.open.includes(facts.level));
          const taken = Boolean(facts && levels.includes(facts.level) && !asArcanum);
          return { held: split.arcanum, asArcanum, taken };
        };
        const arcanumTaken = (name: string, level: number) => ({
          result: {
            error: `${sheet.name}'s Mystic Arcanum holds one spell of each level from 6th, and the level ${level} one is already chosen, so ${name} cannot be learned.`,
            refused: "rules" as const,
          },
        });
        if (casters.length) {
          const classLevels = Object.fromEntries(
            (sheet.classes ?? []).map((entry) => [entry.id.toLowerCase(), entry.level]),
          );
          // The views come one per caster entry, in its order.
          for (const [index, caster] of casters.entries()) {
            const level = classLevels[caster.classId.toLowerCase()] ?? sheet.level;
            const view = learnerViews[index];
            const cap = view
              ? spellCapOf(view, countingScores(sheet))
              : suggestedSpellCount(spellRulesClassFor(caster.classId), level, abilityMod(countingScores(sheet)[caster.ability]));
            const classEntry = (sheet.classes ?? []).find(
              (entry) => entry.id.toLowerCase() === caster.classId.toLowerCase(),
            );
            const arcana = arcanumFor(caster.classId, level, caster.known.length ? caster.known : caster.prepared);
            if (arcana.taken && facts) {
              return arcanumTaken(facts.name, facts.level);
            }
            const held = spellsAgainstLimit(
              caster.known.length ? caster.known : caster.prepared,
              [...subclassSpellsFor(caster.classId, classEntry?.subclass ?? "", level, subclassExtrasForTable(campaign.id, sheet.userId), sheet.features), ...arcana.held, ...featTaught],
            );
            if (!cap || arcana.asArcanum || held < cap.count) {
              targetCaster = caster;
              break;
            }
          }
          if (!targetCaster) {
            return {
              result: {
                error: `${sheet.name}'s caster classes are all at their spells-held ceiling. They must give one up first: ask the player which, then call learn_spell with action=remove for the spell they drop.`,
                retry: true,
              },
            };
          }
        } else {
          const ceiling = learnerViews[0]
            ? spellCapOf(learnerViews[0], countingScores(sheet))
            : suggestedSpellCount(spellRulesClassFor(sheet.class), sheet.level, abilityMod(countingScores(sheet)[sheet.spellcasting.ability]));
          const arcana = arcanumFor(sheet.class, sheet.level, intoKnown ? known : prepared);
          if (arcana.taken && facts) {
            return arcanumTaken(facts.name, facts.level);
          }
          const current = spellsAgainstLimit(
            intoKnown ? known : prepared,
            [...subclassSpellsFor(sheet.class, sheet.subclass, sheet.level, subclassExtrasForTable(campaign.id, sheet.userId), sheet.features), ...arcana.held, ...featTaught],
          );
          if (ceiling && !arcana.asArcanum && current >= ceiling.count) {
            return {
              result: {
                error: `${sheet.name} already has ${current} ${ceiling.label}, the most a level ${sheet.level} ${classWords(sheet.class)} may hold. They must give one up first: ask the player which, then call learn_spell with action=remove for the spell they drop.`,
                retry: true,
              },
            };
          }
        }
        const nextSpellcasting = {
          ...sheet.spellcasting,
          known: intoKnown ? [...known, spell] : known,
          prepared: intoKnown ? prepared : [...prepared, spell],
          ...(targetCaster
            ? {
                casters: casters.map((caster) =>
                  caster === targetCaster
                    ? caster.known.length
                      ? { ...caster, known: [...caster.known, spell] }
                      : { ...caster, prepared: [...caster.prepared, spell] }
                    : caster,
                ),
              }
            : {}),
        };
        patchSheet(sheet.id, { spellcasting: nextSpellcasting });
        audit(campaign, turnId, sheet, "learn_spell", { action, spell }, reason, {
          spellcasting: nextSpellcasting,
        });
        publishSheet(campaign, sheet.id);
        insertCharacterEvent({
          libraryCharacterId: sheet.libraryCharacterId,
          campaignCharacterId: sheet.id,
          campaignId: campaign.id,
          seq: allocateSeq(campaign.id),
          kind: "achievement",
          summary: `Learned the spell ${spell}.`,
        });
        return { result: { ok: true, learned: spell } };
      }
      if (!known.some(matches) && !prepared.some(matches) && !cantrips.some(matches) && !book.some(matches) && !pending.some(matches)) {
        // A spell the rules know is one they lack; a name nobody knows is the
        // call's to fix, from the spells they hold.
        const held = [...new Set([...cantrips, ...known, ...prepared, ...book, ...pending])];
        return {
          result: spellFactsFor(spell, spellAuthorsFor(campaign))
            ? { error: `${sheet.name} does not know "${spell}".`, refused: "rules" }
            : {
                error: `No spell called "${spell}" is known. ${sheet.name} holds ${held.join(", ") || "no spells"}: send the one meant, by the name on the sheet.`,
                retry: true,
              },
        };
      }
      const nextSpellcasting = {
        ...sheet.spellcasting,
        known: known.filter((entry) => !matches(entry)),
        prepared: prepared.filter((entry) => !matches(entry)),
        cantrips: cantrips.filter((entry) => !matches(entry)),
        ...(sheet.spellcasting.spellbook ? { spellbook: book.filter((entry) => !matches(entry)) } : {}),
        ...(sheet.spellcasting.pending ? { pending: pending.filter((entry) => !matches(entry)) } : {}),
        // A removal comes off every caster entry that lists it, keeping the
        // per-class lists and the union mirror agreeing.
        ...(sheet.spellcasting.casters?.length
          ? {
              casters: sheet.spellcasting.casters.map((caster) => ({
                ...caster,
                known: caster.known.filter((entry) => !matches(entry)),
                prepared: caster.prepared.filter((entry) => !matches(entry)),
                cantrips: (caster.cantrips ?? []).filter((entry) => !matches(entry)),
                ...(caster.spellbook ? { spellbook: caster.spellbook.filter((entry) => !matches(entry)) } : {}),
                ...(caster.pending ? { pending: caster.pending.filter((entry) => !matches(entry)) } : {}),
              })),
            }
          : {}),
      };
      const unchosen = ritualUnchosen(sheet, spell);
      const removal = { spellcasting: nextSpellcasting, ...(unchosen ? { featChoices: unchosen } : {}) };
      patchSheet(sheet.id, removal);
      audit(campaign, turnId, sheet, "learn_spell", { action, spell }, reason, removal);
      publishSheet(campaign, sheet.id);
      return { result: { ok: true, removed: spell, ...(unchosen ? { note: `It was one of the two rituals ${ANCIENT_SECRETS} gives: ${sheet.name} may choose another 1st-level ritual in its place, at no cost.` } : {}) } };
    }
    case "update_sheet": {
      let rawArgs: Record<string, unknown>;
      try {
        rawArgs = JSON.parse(rawArguments || "{}") as Record<string, unknown>;
      } catch (error) {
        return { result: badArguments("Invalid arguments.", error, rawArguments) };
      }
      delete rawArgs.characterId;
      delete rawArgs.reason;
      // The console's form names one field and what it becomes.
      const folded = foldFieldValue(rawArgs, sheet.abilities);
      if ("error" in folded) {
        return { result: toolError(folded) };
      }
      rawArgs = folded.args;
      // A pet is on its owner's sheet, and so is its name (pet-name.ts).
      if (typeof rawArgs.petName === "string" && rawArgs.petName.trim()) {
        if (typeof rawArgs.name !== "string") {
          return { result: { error: "Say the pet's new name in name.", retry: true } };
        }
        const renamed = renameCreature(campaign, sheet, rawArgs.petName, rawArgs.name);
        const pets = getSheetById(sheet.id)?.pets ?? sheet.pets;
        if (!("error" in renamed) && pets.some((pet, index) => pet.name !== sheet.pets[index]?.name)) {
          audit(campaign, turnId, sheet, "update_sheet", { petName: renamed.was, name: renamed.name }, reason, { pets });
        }
        return { result: "error" in renamed ? toolError(renamed) : { ok: true, renamed: `${renamed.was} is ${renamed.name} now, on the sheet and to every tool.` } };
      }
      const parsedPatch = updateSheetPatchSchema.safeParse(rawArgs);
      if (!parsedPatch.success) {
        const issue = parsedPatch.error.issues[0];
        return {
          result: { error: `Invalid update_sheet field ${issue?.path.join(".")}: ${issue?.message}`, retry: true },
        };
      }
      const patch: typeof parsedPatch.data & {
        conditionMeta?: CharacterSheet["conditionMeta"];
      } = parsedPatch.data;
      if (patch.conditions) {
        patch.conditions = [...new Set(patch.conditions.map(canonicalCondition).filter(Boolean))];
        // A full conditions replacement drops metadata for anything removed.
        patch.conditionMeta = pruneMeta(patch.conditions, sheet.conditionMeta);
      }
      const changed = Object.keys(patch).filter(
        (key) => patch[key as keyof typeof patch] !== undefined,
      );
      if (!changed.length) {
        return {
          result: { error: "update_sheet changed nothing; include at least one field.", retry: true },
        };
      }
      // From the model this is a story tool, not a correction: the fields
      // the rules move are refused (src/lib/dm/update-sheet-ai.ts). A person
      // at the console keeps the whole of it.
      if (getDmTurn(turnId)?.actor !== "human_dm") {
        const refusal = aiSheetFieldRefusal(changed);
        if (refusal) {
          return { result: refusal };
        }
      }
      // A manual's or tome's reading, and the maximum it raised, is written
      // only by use_item as the book is read (src/lib/srd/studied-books.ts).
      if (patch.features && studiedRecords(patch.features).join("|") !== studiedRecords(sheet.features).join("|")) {
        return {
          result: { error: "A manual or tome read is recorded by use_item when the character reads the book; update_sheet neither adds nor removes that record. Nothing was changed.", refused: "rules" },
        };
      }
      // The ceiling is on what one story moment gives, however the edit is
      // split: it is measured from the sheet as it stood before the first
      // update_sheet of this turn, or of the last ten minutes at a console
      // where every adjudication is a turn of its own.
      const earlier = [
        ...listAuditForTurn(campaign.id, turnId),
        ...listAuditSince(campaign.id, new Date(Date.now() - UPDATE_SHEET_WINDOW_MS).toISOString()),
      ]
        .filter(
          (entry) =>
            entry.characterId === sheet.id && entry.kind === "update_sheet" && !entry.revertedAt,
        )
        .sort((a, b) => a.seq - b.seq)[0];
      const baseline = (earlier ? getAuditPreImage(earlier.id)?.before : null) ?? sheet;
      const buffError = sheetBuffViolation(
        {
          name: sheet.name,
          level: Math.min(sheet.level, baseline.level),
          maxHp: Math.min(sheet.maxHp, baseline.maxHp),
          gold: Math.min(sheet.gold, baseline.gold),
          // A score already past 20 (a manual read, Primal Champion) may stay.
          abilities: Object.fromEntries(ABILITIES.map((ability) => [ability, Math.max(sheet.abilities[ability], baseline.abilities[ability])])),
        },
        patch,
        typeof patch.xp === "number" ? levelForXp(patch.xp) : undefined,
      );
      if (buffError) {
        return { result: buffError };
      }
      // A Constitution, Tough or a hill dwarf's blood changed by the story
      // moves the maximum for every level held, and a level the GM sets
      // brings its hit points by the table's method (update-sheet-hp-logic.ts).
      // A feat the story gives is a gift beyond what the level earned (issue
      // 1542): it comes with what it fixes (training, Tough's hit points) and
      // says it is extra, so the next improvement is still the player's. The
      // hit points a feat moves are counted there, not here.
      Object.assign(patch, storyEditHp(sheet, { ...patch, feats: undefined }, { hpMethod: campaign.gameSettings.hpMethod, rollDie: defaultRng }) ?? {});
      const named = patch.maxHp !== undefined && changed.includes("maxHp") ? patch.maxHp : null;
      const gifted = withGifts(sheet, patch, undefined, { by: "", campaignId: campaign.id });
      // What the gift made of the list is what is written, never the list as
      // it was sent: a name sent twice would sit on the sheet twice.
      if (gifted.ok) delete patch.feats;
      Object.assign(patch, gifted.ok ? gifted.patch : {}, named === null ? {} : { maxHp: named });
      patchSheet(sheet.id, patch);
      if (patch.name) renameInFight(campaign.id, sheet.id, patch.name);
      audit(
        campaign,
        turnId,
        sheet,
        "update_sheet",
        patch as Record<string, unknown>,
        reason,
        patch as Record<string, unknown>,
      );
      publishSheet(campaign, sheet.id);
      return { result: { ok: true, changed } };
    }
    default:
      return { result: { error: `Unknown mutation tool ${toolName}.`, retry: true } };
  }
}
