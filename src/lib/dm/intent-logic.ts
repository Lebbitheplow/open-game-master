// The structured half of a player's action: the card they played from their
// hand (src/lib/battlemap/hand-play.ts intentBody), carried beside the
// sentence it composed.
//
// The sentence alone left the whole action to the model: a card resolved only
// if the model called the right tool with the right ids, and nothing checked
// that it did. Kept on the message, the card does three things. The actions
// route asks the engine up front whether it may be played at all
// (src/lib/dm/intent-check.ts), the prompt shows it to the model as a
// structured line naming the tool, and a turn that answered an attack or a
// cast with no call that carried it out gets one corrective call
// (src/lib/dm/turn.ts).
//
// Pure: the schema, the prompt line and the correction are testable without
// a database.
import { z } from "zod";
import { HAND_GEAR_ACTIONS, HAND_INTENT_ACTIONS, describeHandExtras, handExtraArgs, handIntentExtras } from "@/lib/battlemap/hand-intent";
import { textKey } from "@/lib/language/text-logic";
import { BEAD_SLOT, isBeadSlot } from "@/lib/srd/ar-ws-conjured";
import { PART_LISTS } from "@/lib/dm/action-parts-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { asideNote } from "@/lib/dm/fight-aside-logic";
import { matchResource } from "@/lib/srd/class-resources";
import { isNamed } from "@/lib/srd/feature-names";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { lastingAreaCall, riderArgs, selfBuffCall, summonCall, utilityCall } from "@/lib/dm/direct-card-logic";

const text = (max: number) => z.string().trim().min(1).max(max);

export const messageIntentSchema = z.object({
  ...handIntentExtras,
  card: z.enum(["attack", "rider", "spell", "feature", "basic", "reaction", "gear"]),
  weapon: text(80).optional(),
  offHand: z.boolean().optional(),
  rider: text(80).optional(),
  spell: text(80).optional(),
  slotLevel: z.number().int().min(0).max(9).nullable().optional(),
  resourceId: text(80).optional(),
  action: z
    .enum(["dodge", "dash", "disengage", "help", "hide", "ready", "grapple", "shove", "use-object", "end-turn", ...HAND_INTENT_ACTIONS, ...HAND_GEAR_ACTIONS])
    .optional(),
  targetId: text(120).optional(),
  targetName: text(120).optional(),
  targetKind: z.enum(["enemy", "ally", "self"]).optional(),
  riders: z.array(text(80)).max(6).optional(),
  // A card that rides with a message the player typed, outside a fight
  // (discussion 1762): the card's own sentence, as the Hand wrote it. The
  // message's content is then the player's words, which every reader of
  // them asks for through src/lib/dm/typed-words-logic.ts. Absent on a card
  // played alone, whose content is that sentence.
  attached: text(400).optional(),
  // How much a card spent by amount takes from its pool (Lay on Hands' hit
  // points), use_resource's `amount`. Only a card attached to a message
  // carries one: in a fight the player finishes that sentence in the box.
  amount: z.number().int().min(1).max(999).optional(),
  // A line said out of turn in a fight (fight-aside-logic.ts): set by the
  // actions route only, never read from a client's card.
  aside: z.literal(true).optional(),
  // Where in the fight the card was played: stamped by the actions route,
  // never taken from the client (direct-card-logic.ts cardStillDue).
  declared: z
    .object({
      encounterId: z.string().max(120).nullable(),
      round: z.number().int().min(0).max(100_000),
      actingId: z.string().max(120).nullable(),
    })
    .optional(),
});

export type MessageIntent = z.infer<typeof messageIntentSchema>;

// Reads a stored or posted intent; anything malformed is no intent at all,
// so an older client or a damaged row costs the turn nothing.
export function parseMessageIntent(raw: unknown): MessageIntent | null {
  const parsed = messageIntentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const SPELL_TOOLS = [
  "cast_at_enemy",
  "cast_buff",
  "aoe_damage",
  "pc_attack",
  "heal",
  "use_spell_slot",
  "use_reaction",
];

// A card that casts a spell from an item (a Ring of Spell Storing, a wand, a scroll,
// src/lib/battlemap/hand-ring.ts, hand-items.ts): use_item draws it, and the spell's
// own tool casts it with no slot.
export function isStoredCast(intent: MessageIntent): boolean {
  return (intent.card === "spell" || intent.card === "reaction") && Boolean(intent.spell && intent.item);
}

const KI_TECHNIQUES = ["Flurry of Blows", "Patient Defense", "Step of the Wind"];

// The counter a feature card spends. The Hand names it; a card that names the
// feature alone ("Divine Sense") was nobody's to resolve, so its use was told
// and never spent (arc run 2026-12-28, #95). A ki technique is the variant of
// the ki it spends.
export function cardCounter(intent: MessageIntent): { resource: string; variant?: string } | null {
  if (intent.resourceId) {
    return { resource: intent.resourceId, ...(intent.variant ? { variant: intent.variant } : {}) };
  }
  const feature = intent.card === "feature" ? intent.feature : undefined;
  if (!feature) {
    return null;
  }
  if (isNamed(feature, ...KI_TECHNIQUES)) {
    return { resource: "ki", variant: feature };
  }
  const def = matchResource(feature);
  return def ? { resource: def.id, ...(intent.variant ? { variant: intent.variant } : {}) } : null;
}

// A Flurry of Blows card that names the creature it strikes.
export const isFlurryAt = (intent: MessageIntent): boolean =>
  intent.card === "feature" && intent.targetKind === "enemy" && Boolean(intent.targetId) && isNamed(cardCounter(intent)?.variant ?? "", "Flurry of Blows");

// The tools that resolve a card. Empty for a card with nothing to resolve.
export function intentTools(intent: MessageIntent): string[] {
  switch (intent.card) {
    case "attack":
    case "rider":
      return ["pc_attack"];
    case "spell":
      return SPELL_TOOLS;
    case "feature":
      // Arcane Abeyance's bead is filled by a casting (directCardCall).
      return intent.resourceId && isBeadSlot(intent.resourceId) ? ["use_spell_slot"] : isFlurryAt(intent) ? ["pc_attack", "use_resource"] : ["use_resource"];
    case "basic":
      return intent.action === "end-turn"
        ? ["end_turn"]
        : intent.action === "stand-up"
          ? ["clear_condition"]
          : intent.action === "stabilize"
            ? ["stabilize"]
            : intent.action === "dismount"
              ? ["dismount"]
              : intent.action === "mount"
                ? ["mount_up"]
              : ["take_action"];
    case "reaction":
      return ["use_reaction"];
    case "gear":
      return intent.action === "use" ? ["use_item"] : ["handle_item"];
  }
}

// What the engine needs to know beyond the card to resolve it itself:
// whether a fight is on (a card aimed at an enemy outside one is the model's,
// since a fight has to start first), and how the card's spell resolves when
// the content knows (SpellMech.resolution), which names the spell's tool.
export type DirectContext = {
  inFight: boolean;
  resolution?: SpellMech["resolution"] | null;
  // The spell fills an area (SpellMech.area): a Fireball aimed at one goblin
  // is the model's to place with aoe_damage over everyone in the burst, since
  // cast_at_enemy at the goblin rolls that one creature alone.
  area?: boolean;
  // An instant blast on a battle map, by what its caster picks
  // (src/lib/battlemap/area-shape.ts BlastPick): laid on its squares, it is
  // the engine's, which catches everyone standing in them (issue 570).
  // Absent with no board, and for a lasting area or none.
  blast?: "point" | "wall" | "direction" | "none";
  // How one casting is shared out among creatures (SpellMech darts, attacks,
  // targets), so a card's shares become one call each (issue 570), and
  // whether its creatures must stand together (Acid Splash), which only
  // aoe_damage checks.
  shareKind?: "darts" | "attacks" | "targets";
  cluster?: boolean;
  // The spell makes creatures (src/lib/srd/summon-spells.ts, and Find
  // Familiar): only one kind ("one", Unseen Servant), or a kind the card must
  // name ("choose").
  summon?: "one" | "choose";
  // Its casting time is a minute or more (SRD 5.1, Longer Casting Times).
  long?: boolean;
  // The spell leaves a lasting area (src/lib/battlemap/zones-spells.ts): how
  // its square is picked on this fight's battle map, "off" with none, and
  // whether creatures standing in it when it appears are caught then.
  lasting?: { pick: "point" | "wall" | "direction" | "none" | "off"; catches?: boolean };
  // The spell's range is Self.
  selfOnly?: boolean;
  // Its row is the save of an unwilling creature (Levitate, Resilient Sphere):
  // cast_buff lays it on a willing one (src/lib/srd/unwilling-saves.ts).
  willing?: boolean;
  // Dispel Magic: cast_buff resolves it against a target.
  dispel?: boolean;
  // Aimed at what the caster's held beam is connected to (Witch Bolt,
  // src/lib/dm/witch-bolt.ts): cast_at_enemy strikes, with no slot and no roll.
  beam?: boolean;
  // A spell of a minute or more out of a Ring of Spell Storing, in a fight and
  // not yet cast: use_item begins it, and nothing resolves it until it is done.
  ringBegins?: boolean;
};

export type DirectCall = { name: string; args: Record<string, unknown> };

const atEnemy = (intent: MessageIntent): boolean => intent.targetKind === "enemy" && Boolean(intent.targetId);
const onAlly = (intent: MessageIntent): boolean => (intent.targetKind === "ally" || intent.targetKind === "self") && Boolean(intent.targetId);
const laysArea = (intent: MessageIntent): boolean => intent.atX !== undefined || intent.towardX !== undefined;

// The squares a card laid its area on, under the tools' own names.
function placement(intent: MessageIntent): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of ["atX", "atY", "towardX", "towardY"] as const) {
    if (intent[key] !== undefined) out[key] = intent[key];
  }
  return out;
}

// Whether the card laid its blast where the engine can catch creatures: on
// a point for a burst, a way for a cone or a line, nothing for a burst
// around the caster.
function blastLaid(intent: MessageIntent, blast: DirectContext["blast"]): boolean {
  switch (blast) {
    case "none":
      return true;
    case "point":
    case "wall":
      return intent.atX !== undefined && intent.atY !== undefined;
    case "direction":
      return intent.towardX !== undefined && intent.towardY !== undefined;
    default:
      return false;
  }
}

// The square a card's move goes to (Mantle of Inspiration's stride, a
// feature that moves a creature: picked on the board as a point, hand-area.ts
// HandArea.move), under the tool's own x and y.
function moveSquare(intent: MessageIntent): Record<string, number> {
  return intent.atX !== undefined && intent.atY !== undefined ? { x: intent.atX, y: intent.atY } : {};
}

// The target arguments most tools read: an enemy under targetEnemyId, a
// character under targetCharacterId.
function targetArgs(intent: MessageIntent): Record<string, unknown> {
  if (atEnemy(intent)) {
    return { targetEnemyId: intent.targetId };
  }
  if (onAlly(intent)) {
    return { targetCharacterId: intent.targetId };
  }
  return {};
}

// The tool call a card stands for when every choice the engine needs is on
// the card (issue 570): a weapon attack at a named enemy (its class options
// ride under pc_attack's own names); a spell at one enemy, on one ally or on
// oneself whose tool the content names; a class feature; the basic actions;
// a reaction to a hit; a thing drawn, dropped, handed over or drunk. The turn
// runs it before the narrator is asked (src/lib/dm/turn-cards.ts directCards), so
// the dice land at once and the first model call narrates from the result,
// and a human DM's own card resolves on the spot (the actions route).
//
// An instant blast laid on the battle map (Fireball on a square, Burning
// Hands toward one) goes to aoe_damage with its squares and nobody named:
// the engine catches everyone standing in them (aoe-shape.ts
// creaturesInBlast). Aimed at creatures with no square picked, it goes with
// those creatures named, and the server lays it over them (area-lay.ts).
//
// Issue 685 brought the rest the engine takes whole (direct-card-logic.ts):
// a summon, a utility spell, a lasting area laid on the board, a buff whose
// range is Self with nobody named, and the riders pc_attack takes (Divine
// Smite's slot, one maneuver).
//
// Null leaves the card to the model, or at a table a person runs to the GM:
// a rider card alone, a target the card did not fix, a blast with no board
// or with neither a square nor a creature picked, a lasting area that catches whoever stands in it as it appears
// off the board or with nothing to roll (a Wall of Stone), a spell the content has no resolution for, a summon whose
// creatures the GM picks, Ready with no trigger, and anything aimed at an
// enemy when no fight is on, since the fight has to start first. A card the
// engine then refuses comes back as the tool's own refusal, which the model
// narrates.
export function directCardCall(intent: MessageIntent, characterId: string, context: DirectContext = { inFight: true }): DirectCall | null {
  const { inFight } = context;
  const level = intent.slotLevel ? { level: intent.slotLevel } : {};
  const variant = intent.variant ? { variant: intent.variant } : {};
  switch (intent.card) {
    case "attack": {
      const riders = riderArgs(intent);
      if (!inFight || !atEnemy(intent) || !riders) {
        return null;
      }
      return {
        name: "pc_attack",
        args: {
          characterId,
          targetEnemyId: intent.targetId,
          ...(intent.weapon ? { weapon: intent.weapon } : {}),
          ...(intent.offHand ? { offHand: true } : {}),
          // The magic ammunition the card picked (hand-ammo.ts).
          ...(intent.item ? { ammo: intent.item } : {}),
          ...(intent.attack ?? {}),
          ...riders,
        },
      };
    }
    case "spell": {
      if (!intent.spell) {
        return null;
      }
      const spell = intent.spell;
      // A spell that makes creatures is cast_buff's whatever its mechanics
      // row says (Arcane Hand's is a spell attack): the casting brings them.
      if (context.summon) {
        return summonCall(intent, characterId, context);
      }
      // A buff that leaves something on the board, laid on the square the
      // player tapped (Spiritual Weapon's weapon): cast_buff takes the square
      // and the cast guard lays it there. Sent to the model, the card's
      // square was never cast at all at a table a person runs.
      if (context.resolution === "buff" && laysArea(intent) && !context.area && inFight && onAlly(intent)) {
        return { name: "cast_buff", args: { characterId, spell, targetCharacterIds: [intent.targetId], ...level, ...variant, ...placement(intent) } };
      }
      const lasting = lastingAreaCall(intent, characterId, context);
      if (lasting !== undefined) {
        return lasting;
      }
      if (laysArea(intent) || context.area) {
        const blasts = context.resolution === "save" || context.resolution === "auto";
        if (!inFight || !blasts) {
          return null;
        }
        if (blastLaid(intent, context.blast)) {
          return { name: "aoe_damage", args: { casterCharacterId: characterId, spell, ...level, ...placement(intent) } };
        }
        // Aimed at creatures on a board, with no square: the card names who it
        // is for and the server lays it over them (area-lay.ts). Left to the
        // model, a Call Lightning at two soldiers struck the four heroes too.
        return context.blast && atEnemy(intent)
          ? { name: "aoe_damage", args: { casterCharacterId: characterId, spell, ...level, enemyIds: intent.shares?.length ? intent.shares.map((share) => share.id) : [intent.targetId] } }
          : null;
      }
      switch (context.resolution) {
        case "attack":
          if (context.beam && inFight && atEnemy(intent)) {
            return { name: "cast_at_enemy", args: { characterId, targetEnemyId: intent.targetId, spell } };
          }
          // A workshop action's weapon strike carries Divine Smite as a
          // swing does (hand-actions.ts ridden); any other rider is no call.
          return inFight && atEnemy(intent) && riderArgs(intent) ? { name: "pc_attack", args: { characterId, targetEnemyId: intent.targetId, spell, ...level, ...riderArgs(intent) } } : null;
        case "save":
        case "auto":
          if (context.willing && onAlly(intent)) {
            return { name: "cast_buff", args: { characterId, spell, targetCharacterIds: [intent.targetId], ...level } };
          }
          return inFight && atEnemy(intent)
            ? { name: "cast_at_enemy", args: { characterId, targetEnemyId: intent.targetId, spell, ...level, ...variant, ...(intent.condition ? { condition: intent.condition } : {}) } }
            : null;
        case "heal":
          // heal's characterId is the one healed; the caster is casterId.
          return onAlly(intent) ? { name: "heal", args: { characterId: intent.targetId, casterId: characterId, spell, ...level } } : null;
        case "buff":
          if (atEnemy(intent)) {
            return inFight ? { name: "cast_buff", args: { characterId, spell, targetEnemyId: intent.targetId, ...level, ...variant } } : null;
          }
          return onAlly(intent) ? { name: "cast_buff", args: { characterId, spell, targetCharacterIds: [intent.targetId], ...level, ...variant } } : selfBuffCall(intent, characterId, context);
        case "utility":
          return utilityCall(intent, characterId, context);
        default:
          return null;
      }
    }
    case "feature": {
      // A feature spent by amount (Lay on Hands) is finished in the composer
      // in a fight and posts no card; attached to a message outside one, its
      // card carries the amount. Either way a card here carries every choice.
      // Arcane Abeyance's card names the spell for the bead: the casting that
      // fills it is use_spell_slot's, so the cast guard prices it as any
      // casting (src/lib/dm/ar-ws-abeyance.ts).
      if (intent.resourceId && isBeadSlot(intent.resourceId)) {
        return intent.variant ? { name: "use_spell_slot", args: { characterId, spell: intent.variant, storeIn: BEAD_SLOT } } : null;
      }
      const counter = cardCounter(intent);
      if (inFight && isFlurryAt(intent)) {
        // Both strikes, at the creatures the card names: the ki and the bonus
        // action are spent with the first (pc-attack-parts.ts). One creature is
        // one entry, and the server makes the other strike (attack-rest.ts).
        const strikes = intent.shares?.length ? intent.shares.flatMap((share) => Array.from({ length: share.count }, () => share.id)) : [intent.targetId];
        const { openHand } = intent.attack ?? {};
        return { name: "pc_attack", args: { characterId, attacks: strikes.map((targetEnemyId) => ({ targetEnemyId, feature: "Flurry of Blows", ...(openHand ? { openHand } : {}) })) } };
      }
      // The square a feature moves a creature to, picked on the card
      // (hand-paid-move.ts), under use_resource's own x and y.
      return counter ? { name: "use_resource", args: { characterId, resource: counter.resource, ...(counter.variant ? { variant: counter.variant } : {}), ...targetArgs(intent), ...moveSquare(intent), ...(intent.amount ? { amount: intent.amount } : {}) } } : null;
    }
    case "basic": {
      const bonus = intent.bonus ? { bonus: true } : {};
      switch (intent.action) {
        case "dodge":
        case "dash":
        case "disengage":
          return { name: "take_action", args: { characterId, action: intent.action, ...bonus } };
        case "hide":
          // Out of a fight take_action answers Hide with instructions for the
          // GM (a Stealth check and whoever is watching), which a person
          // playing the card cannot follow: the GM takes it, as grapple and
          // escape are taken there.
          return inFight ? { name: "take_action", args: { characterId, action: "hide", ...bonus } } : null;
        case "search":
          return { name: "take_action", args: { characterId, action: "search", ...(intent.skill ? { skill: intent.skill } : {}), ...bonus } };
        case "help":
          return intent.targetId ? { name: "take_action", args: { characterId, action: "help", ...targetArgs(intent), ...bonus } } : null;
        case "grapple":
        case "shove":
          return inFight && atEnemy(intent) ? { name: "take_action", args: { characterId, action: intent.action, targetEnemyId: intent.targetId, ...bonus } } : null;
        case "escape":
          return inFight ? { name: "take_action", args: { characterId, action: "escape" } } : null;
        case "ready":
          // The card's first pick, "An attack", names nothing: take_action
          // readies an attack when nothing is named, so the trigger alone is
          // the call (SRD 5.1, Ready). It used to wait for the GM. Ready is a
          // fight's action: out of one the GM takes it.
          if (!intent.trigger || !inFight) {
            return null;
          }
          return {
            name: "take_action",
            args: {
              characterId,
              action: "ready",
              trigger: intent.trigger,
              ...(intent.readyAction ? { readied: intent.readyAction } : {}),
              ...(intent.readySpell ? { spell: intent.readySpell, ...(intent.readyLevel ? { level: intent.readyLevel } : {}) } : {}),
            },
          };
        case "stand-up":
          return { name: "clear_condition", args: { characterId, condition: "prone" } };
        case "stabilize":
          return intent.targetId ? { name: "stabilize", args: { characterId: intent.targetId, healerId: characterId } } : null;
        case "wake":
          return intent.targetId ? { name: "take_action", args: { characterId, action: "wake", targetCharacterId: intent.targetId } } : null;
        case "study":
          // Studying the enemy for its leader is take_action's Search with
          // Insight (issue 1501, step 5, leader.ts): the engine rolls it, and
          // it needs a fight. Out of one the GM hears the sentence.
          return inFight ? { name: "take_action", args: { characterId, action: "search", skill: "insight" } } : null;
        case "steady-aim":
          return inFight ? { name: "take_action", args: { characterId, action: "steady_aim" } } : null;
        case "dismount":
          return { name: "dismount", args: { characterId } };
        case "mount":
          // The card names a creature the rider called up or their drake
          // (hand-mount-logic.ts); with none named the GM hears the sentence.
          return intent.mount ? { name: "mount_up", args: { characterId, mount: intent.mount } } : null;
        case "end-turn":
          return inFight ? { name: "end_turn", args: { characterId } } : null;
        default:
          // Use an object is finished in the composer and posts no card.
          return null;
      }
    }
    case "reaction":
      return intent.feature
        ? { name: "use_reaction", args: { characterId, feature: intent.feature, ...(intent.spell ? { spell: intent.spell } : {}), ...level, ...variant, ...targetArgs(intent), ...(intent.hit ? { hit: intent.hit } : {}), ...moveSquare(intent) } }
        : null;
    case "gear": {
      if (!intent.item) {
        return null;
      }
      if (intent.action === "use") {
        return { name: "use_item", args: { characterId, item: intent.item, ...(onAlly(intent) && intent.targetKind === "ally" ? { targetCharacterId: intent.targetId } : {}) } };
      }
      if (intent.action === "hand") {
        return intent.targetId ? { name: "handle_item", args: { characterId, action: "hand", item: intent.item, toCharacterId: intent.targetId } } : null;
      }
      return { name: "handle_item", args: { characterId, action: intent.action ?? "equip", item: intent.item } };
    }
    default:
      return null;
  }
}

// Only a card that resolves an attack or a cast is chased with a
// corrective call: those are the ones whose outcome a model most often
// narrates instead of rolling.
export function intentNeedsTool(intent: MessageIntent): boolean {
  return intent.card === "attack" || intent.card === "spell" || (intent.card === "reaction" && !isTypedReaction(intent));
}

// A reaction typed in the player's own words (the composer's Speaking as,
// issue 685): marked as a reaction the way a card is, so it is no word on
// that hero's own turn (src/lib/dm/player-word.ts), but naming no feature, so
// nothing resolves it on its own, no correction chases it and no card goes
// back to a hand. The narrator reads it as their words.
export const TYPED_REACTION: MessageIntent = { card: "reaction" };

export function isTypedReaction(intent: MessageIntent | null | undefined): boolean {
  return intent?.card === "reaction" && !intent.feature && !intent.spell;
}

function target(intent: MessageIntent): string {
  if (!intent.targetName && !intent.targetId) {
    return "";
  }
  if (intent.targetKind === "self") {
    return " on themselves";
  }
  const id = intent.targetId
    ? intent.targetKind === "enemy"
      ? ` (enemyId=${intent.targetId})`
      : ` (characterId=${intent.targetId})`
    : "";
  return ` ${intent.targetKind === "enemy" ? "at" : "on"} ${intent.targetName ?? "the target"}${id}`;
}

// A casting shared out, in the card line: "at Goblin 1 (enemyId=g1, 2) and
// Goblin 2 (enemyId=g2, 1)", the count being that creature's darts, rays or
// beams (one each for creatures a Bless or a Hold Person takes).
function sharedTargets(intent: MessageIntent): string {
  const key = intent.targetKind === "enemy" ? "enemyId" : "characterId";
  const named = (intent.shares ?? []).map((share) => `${share.name ?? share.id} (${key}=${share.id}, ${share.count})`);
  return ` ${intent.targetKind === "enemy" ? "at" : "on"} ${named.slice(0, -1).join(", ")} and ${named.at(-1)}, shared out as the counts say`;
}

function what(intent: MessageIntent): string {
  switch (intent.card) {
    case "attack":
      return `${intent.offHand ? "an off-hand attack" : "an attack"} with ${intent.weapon ?? "their weapon"}${target(intent)}${intent.riders?.length ? `, with ${intent.riders.join(" and ")}` : ""}`;
    case "rider":
      return `${intent.rider ?? "a rider"} on their next hit`;
    case "spell":
      return `${intent.spell ?? "a spell"}${isStoredCast(intent) ? ` out of ${intent.item}${intent.slotLevel ? `, at level ${intent.slotLevel}` : ""} with no slot` : intent.slotLevel ? ` from a level ${intent.slotLevel} slot` : ""}${intent.shares && intent.shares.length > 1 ? sharedTargets(intent) : target(intent)}`;
    case "feature":
      return intent.targetKind === "enemy" && intent.shares?.length
        ? `the feature ${intent.resourceId ?? ""} on the creatures they choose, and no others: ${intent.shares!.map((share) => `${share.name ?? share.id} (enemyId=${share.id})`).join(", ")}`
        : `the feature ${intent.resourceId ?? ""}${target(intent)}`.trim();
    case "basic":
      if (intent.action === "stabilize") {
        return `stabilizing ${intent.targetName ?? "a dying ally"}${intent.targetId ? ` (stabilize characterId=${intent.targetId}, the actor as healerId)` : ""}`;
      }
      return `the ${intent.action ?? "basic"} action${target(intent)}`;
    case "reaction":
      return `the reaction ${intent.feature ?? intent.spell ?? ""}${isStoredCast(intent) ? ` out of ${intent.item}, with no slot` : ""}${target(intent)}`;
    case "gear": {
      const item = intent.item ?? "an item";
      switch (intent.action) {
        case "hand":
          return `handing ${item} to ${intent.targetName ?? "an ally"}${intent.targetId ? ` (handle_item action=hand, toCharacterId=${intent.targetId})` : ""}`;
        case "use":
          return `using ${item}${target(intent)}`;
        default:
          return `handle_item action=${intent.action ?? "equip"} on ${item}`;
      }
    }
  }
}

// The call that comes before the spell's own tool for a spell held in an item.
function drawFirst(intent: MessageIntent): string {
  return isStoredCast(intent) ? `use_item with item=${intent.item} and spell=${intent.spell}, then ` : "";
}

export const ENGINE_RESOLVED = "The engine has resolved it: its call and result are in this conversation. Narrate from that result and do not call the tool again.]";

const ATTACHED_WORDS = "[The player's words above were typed beside the card and are their own action: answer them after the card, with the card's effect in place, as any typed action.]";
const ATTACHED_WORDS_STAND = "[The player's words above still stand: answer them as any typed action, without the card.]";

// The line the model reads under the player's words. For a card the engine
// resolved before the model was asked (turn.ts directCards), the line says
// so instead of asking for the call: the call and its result stand above in
// the conversation, and a model that called the tool again would cast the
// spell or swing the sword twice.
export function describeIntent(intent: MessageIntent, characterId: string | null, options: { resolved?: boolean; returned?: boolean } = {}): string {
  if (intent.aside) {
    return asideNote(characterId);
  }
  const tools = intentTools(intent);
  const who = characterId ? ` for characterId=${characterId}` : "";
  if (isTypedReaction(intent)) {
    return `[A reaction${who}, in their player's words above: if it is one the rules give them against an open hit in GAME STATE, resolve it with use_reaction. It is no action on their own turn.]`;
  }
  const card = `[Card played${who}: ${what(intent)}${intent.amount ? ` (amount=${intent.amount})` : ""}${describeHandExtras(intent)}.`;
  // A card attached to a typed message (discussion 1762): the words above it
  // are a deed of the player's own, which the card's line must not swallow.
  // "Narrate from that result" alone left the search the player typed
  // unanswered, and "do not narrate it" for a card given back took the
  // words with it.
  const words = intent.attached ? ` ${options.returned ? ATTACHED_WORDS_STAND : ATTACHED_WORDS}` : "";
  if (options.resolved) {
    return `${card} ${ENGINE_RESOLVED}${words}`;
  }
  // A card given back (a halted turn's, once the fight moved on: issue 931)
  // asked for its tool here, and a later turn rolled it again.
  if (options.returned) {
    return `${card} It went back to the player's hand unplayed: it did not happen. Do not resolve it or narrate it.]${words}`;
  }
  return `${card} Resolve it with ${drawFirst(intent)}${tools.length > 1 ? `the spell's tool (${tools.join(", ")})` : tools[0]}.]${words}`;
}

// The card a turn answers, with how its spell resolves when the content
// knows (SpellMech.resolution), so the check knows which tools can cast it.
export type PlayedCard = {
  intent: MessageIntent;
  characterId: string | null;
  name: string;
  resolution?: SpellMech["resolution"] | null;
  // The player message the card came on, so one the turn never carried out
  // can be given back on it (unresolvedCards).
  messageId?: string;
};

// One call the turn made: its name, the arguments it was sent, and the
// engine's answer. The answer is null while the call waits on the table's
// dice, and for a call in the reply being read, which has not run yet.
export type TurnCall = { name: string; args: Record<string, unknown>; result: Record<string, unknown> | null };

// The spells a slot spent with use_spell_slot does not cast: the engine
// rolls their attack, their save or their healing (src/lib/dm/cast-redirect.ts).
// A buff or a summon the engine cannot apply is sent to use_spell_slot by
// cast_buff itself, and a utility spell has nothing else to call.
const ROLLED_SPELLS: ReadonlySet<SpellMech["resolution"]> = new Set(["attack", "save", "auto", "heal"]);

function slotFallsShort(card: PlayedCard): boolean {
  return card.intent.card === "spell" && Boolean(card.resolution && ROLLED_SPELLS.has(card.resolution));
}

// The calls a card stands for (issue 570): a casting shared out among
// several creatures is one call, the way the cast tools take it: one
// cast_at_enemy whose targets are the creatures Magic Missile's darts
// strike, with how many, or those an upcast Hold Person takes; one pc_attack
// with an attack for every ray or beam; one aoe_damage when they must stand
// together (Acid Splash); one heal whose targets are the creatures healed; one cast_buff for
// every ally a Bless takes. Anything else is directCardCall's one call. Null
// leaves the card to the model.
export function directCardCalls(intent: MessageIntent, characterId: string, context: DirectContext = { inFight: true }): DirectCall[] | null {
  // Out of the ring first, then cast as any card of the spell is. A casting held
  // across turns is only begun: its card comes again when it is done.
  if (isStoredCast(intent)) {
    const draw = { name: "use_item", args: { characterId, item: intent.item, spell: intent.spell } };
    if (context.ringBegins) {
      return [draw];
    }
    const cast = directCardCalls({ ...intent, item: undefined }, characterId, context);
    return cast ? [draw, ...cast] : null;
  }
  // The creatures of the player's choice for an area feature: one use_resource
  // naming them all, the aimed one alone when no other was added.
  if (intent.card === "feature" && intent.targetKind === "enemy" && intent.shares?.length && !isFlurryAt(intent)) {
    const call = directCardCall({ ...intent, shares: undefined }, characterId, context);
    return call ? [{ ...call, args: { ...call.args, targetEnemyIds: intent.shares!.map((share) => share.id) } }] : null;
  }
  const shares = intent.card === "spell" && intent.spell && context.shareKind ? intent.shares ?? [] : [];
  if (!shares.length) {
    const call = directCardCall(intent, characterId, context);
    return call ? [call] : null;
  }
  const first = directCardCall({ ...intent, targetId: shares[0].id, shares: undefined }, characterId, context);
  if (!first) {
    return null;
  }
  const spell = intent.spell as string;
  const level = intent.slotLevel ? { level: intent.slotLevel } : {};
  const enemies = intent.targetKind === "enemy";
  switch (first.name) {
    case "pc_attack":
      return enemies
        ? [{ name: "pc_attack", args: { characterId, attacks: shares.flatMap((share) => Array.from({ length: share.count }, () => ({ targetEnemyId: share.id, spell, ...level }))) } }]
        : null;
    case "cast_at_enemy": {
      if (!enemies) return null;
      if (context.cluster) {
        return [{ name: "aoe_damage", args: { casterCharacterId: characterId, spell, ...level, enemyIds: shares.map((share) => share.id) } }];
      }
      const cast = Object.fromEntries(Object.entries(first.args).filter(([key]) => key !== "targetEnemyId"));
      return [
        {
          name: "cast_at_enemy",
          args: { ...cast, targets: shares.map((share) => ({ targetEnemyId: share.id, ...(context.shareKind === "darts" ? { darts: share.count } : {}) })) },
        },
      ];
    }
    case "heal": {
      const cast = Object.fromEntries(Object.entries(first.args).filter(([key]) => key !== "characterId"));
      return [{ name: "heal", args: { ...cast, targets: shares.map((share) => ({ characterId: share.id })) } }];
    }
    case "cast_buff":
      return enemies ? null : [{ name: "cast_buff", args: { ...first.args, targetCharacterIds: shares.map((share) => share.id) } }];
    default:
      return [first];
  }
}

// The id prefix of the tool call the turn makes for a card the engine
// resolves itself, before any model call (src/lib/dm/turn-cards.ts cardReply). A
// scorer reading a stored turn tells the engine's call from the model's by it.
export const DIRECT_CALL_ID_PREFIX = "card_";

// The words the corrective message carries, so a reader of a stored turn
// (src/lib/dm/card-score-logic.ts) can tell the calls made after it.
export const INTENT_CORRECTION_MARK = "and nothing resolved it";

// What the spell's own tool answers when use_item did not pay for the cast: run
// anyway it would find no credit, and spend a slot of a wizard's own for a spell a
// scroll has just failed to cast. Null while the cast may follow.
export function drawStopsCast(call: string, result: Record<string, unknown>): ToolError | null {
  if (call !== "use_item") {
    return null;
  }
  if (typeof result.error === "string") {
    return result.retry === true ? { error: result.error, retry: true } : { error: result.error, refused: "rules" };
  }
  return result.spellCast === false ? { error: "The item's use failed, so no spell was cast and no spell's tool ran.", refused: "rules" } : null;
}

// The tools take a creature by its id or by the name the table sees
// (resolveEnemyRef, resolveSheetRef), so a ref matches either.
function refMatches(ref: string, id: string | null | undefined, name: string | null | undefined): boolean {
  return ref.trim() === id || Boolean(name && textKey(ref) === textKey(name));
}

// A call carrying a declaration's parts (pc_attack's attacks, cast_at_enemy's
// targets) names its creatures in each part.
const PART_LIST_KEYS = [...new Set(Object.values(PART_LISTS).map((list) => list.key))];

function refsOf(args: Record<string, unknown>, keys: readonly string[]): string[] {
  const parts = PART_LIST_KEYS.flatMap((list) => {
    const value = args[list];
    return Array.isArray(value) ? value.filter((part): part is Record<string, unknown> => typeof part === "object" && part !== null && !Array.isArray(part)) : [];
  });
  return [
    ...keys.flatMap((key) => {
      const value = args[key];
      return typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
    }),
    ...parts.flatMap((part) => refsOf(part, keys)),
  ];
}

// Who acts in a call: most tools name them characterId, but heal's
// characterId is the one healed (casterId casts), and aoe_damage names a
// player's casting casterCharacterId.
function actorRef(call: TurnCall): unknown {
  return call.name === "heal" ? call.args.casterId : call.name === "aoe_damage" ? call.args.casterCharacterId : call.args.characterId;
}

const ENEMY_KEYS = ["targetEnemyId", "enemyIds"];
const ALLY_KEYS = ["targetCharacterId", "targetCharacterIds", "characterIds"];

// How a call fell short of a card: not one of the card's tools; a slot spent
// for a spell the engine rolls; sent back for a retry; made for another
// character, at another target, or with another spell.
export type CallMismatch = "tool" | "slot" | "retry" | "actor" | "target" | "spell";

// Whether this call carried out this card, and if not, why: one of the
// card's tools, for the card's character, at the card's target, casting the
// card's spell, and not sent back to be called again. A rules refusal does
// count: the engine answered, and the refusal is what the narration tells.
// An argument the call left out is not held against it; one that names
// someone or something else is. Null means the call resolved the card.
export function callMismatch(card: PlayedCard, call: TurnCall): CallMismatch | null {
  const { intent } = card;
  const draw = call.name === "use_item" && isStoredCast(intent);
  if (!draw && !intentTools(intent).includes(call.name)) {
    return "tool";
  }
  if (call.name === "use_spell_slot" && slotFallsShort(card)) {
    return "slot";
  }
  if (call.result?.retry === true) {
    return "retry";
  }
  // Drawing a spell from an item casts nothing: it answers the card only when the
  // item refused, when the use failed (a scroll misread, its magic lost), or when
  // the casting takes turns and has begun.
  if (draw && typeof call.result?.casting !== "string" && typeof call.result?.error !== "string" && call.result?.spellCast !== false) {
    return "tool";
  }
  const actor = actorRef(call);
  if (card.characterId && typeof actor === "string" && !refMatches(actor, card.characterId, card.name)) {
    return "actor";
  }
  if (intent.targetId && (intent.targetKind === "enemy" || intent.targetKind === "ally")) {
    const aimed = refsOf(call.args, intent.targetKind === "enemy" ? ENEMY_KEYS : call.name === "heal" ? ["characterId"] : ALLY_KEYS);
    // A casting shared out may land on any of its creatures.
    const named = [{ id: intent.targetId, name: intent.targetName }, ...(intent.shares ?? []).map((share) => ({ id: share.id, name: share.name }))];
    if (aimed.length && !aimed.some((ref) => named.some((entry) => refMatches(ref, entry.id, entry.name)))) {
      return "target";
    }
  }
  // use_reaction's spell is the one it counters, not the card's own.
  const spells = refsOf(call.args, ["spell"]);
  if (intent.spell && call.name !== "use_reaction" && spells.some((spell) => textKey(spell) !== textKey(intent.spell ?? ""))) {
    return "spell";
  }
  return null;
}

// Whether any call this turn carried out the card. Matching the tool's name
// was not enough: a use_spell_slot passed for a Fireball, and so did an
// attack by another character, at another enemy, or one the tool sent back.
export function intentAnswered(card: PlayedCard, calls: Iterable<TurnCall>): boolean {
  for (const call of calls) {
    if (callMismatch(card, call) === null) {
      return true;
    }
  }
  return false;
}

// The cards no call of the turn carried out, its correction included (issue
// 570): they did not happen, so they go back to their players rather than
// leaving the story to tell them. A refusal is an answer (the engine said
// no, and the narration tells why); a call sent back for a retry is not.
export function unresolvedCards(cards: readonly PlayedCard[], calls: readonly TurnCall[]): PlayedCard[] {
  return cards.filter((card) => !intentAnswered(card, calls));
}

// Why a card came back, as its line shows it: the first sentence of the
// engine's answer when a call for it was sent back for a retry (a blast that
// caught nobody), or that nothing carried it out.
export function returnReason(card: PlayedCard, calls: readonly TurnCall[]): string {
  for (const call of calls) {
    const error = call.result?.error;
    if (typeof error === "string" && callMismatch(card, call) === "retry") {
      const end = error.indexOf(". ");
      return (end > 0 ? error.slice(0, end + 1) : error).trim();
    }
  }
  return "Nothing the GM did this turn carried it out.";
}

// What the guard's rewrite is told about a card given back
// (src/lib/dm/narration-guard.ts): the story must not tell it happening.
export function returnedCardNote(card: PlayedCard): string {
  return `${card.name}'s card (${what(card.intent)}) did not happen: no call this turn carried it out, so it goes back to ${card.name}'s hand to play again. The narration must not tell it happening or give it an outcome; it can show the moment passing`;
}

// The corrective message for a card whose attack or cast no call carried out.
export function intentCorrection(
  intent: MessageIntent,
  characterId: string | null,
  name: string,
  resolution?: SpellMech["resolution"] | null,
): string {
  const tools = intentTools(intent);
  const slotOnly = slotFallsShort({ intent, characterId, name, resolution });
  const args = [
    characterId ? `characterId=${characterId}` : "",
    intent.targetKind === "enemy" && intent.targetId ? `targetEnemyId=${intent.targetId}` : "",
    intent.weapon ? `weapon=${intent.weapon}` : "",
    intent.spell ? `spell=${intent.spell}` : "",
    intent.slotLevel ? `level=${intent.slotLevel}` : "",
    ...handExtraArgs(intent),
  ].filter(Boolean);
  return `[System] ${name} played ${what(intent)} from their hand, ${INTENT_CORRECTION_MARK}: no ${tools.length > 1 ? "spell tool" : tools[0]} call this turn carried it out (a call for another character, another target or another spell, or one that came back asking for a retry, does not count), so it has not happened.${slotOnly ? " Spending the slot with use_spell_slot does not cast it: the engine rolls it." : ""} Call ${drawFirst(intent)}${tools.length > 1 ? "the spell's tool" : tools[0]} now${args.length ? ` with ${args.join(", ")}` : ""}. If the rules forbid it the tool refuses, and that refusal is what you narrate. Then narrate from the result only.`;
}
