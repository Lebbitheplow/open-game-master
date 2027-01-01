// The model's own calls to the raw damage, healing and condition tools
// (docs/dnd-rules-audit-2026-10-09-extent.md, F17), held to the rules of
// src/lib/dm/ai-boundary.ts before they reach the engine:
//
//   - damage and healing are dice the server rolls now (`dice`), or a total
//     the model asked the server to roll this turn (request_roll) that has
//     paid for nothing yet;
//   - a condition that binds a creature lands only after the save the server
//     rolls (saveAbility and saveDc);
//   - a binding condition the engine keeps (a save, a duration, a spell, a
//     source decides when it ends) is not lifted by hand;
//   - an item granted or revealed says what it is when its name does not;
//   - an advantage claimed with its reason names where it comes from.
//
// Only the model's calls pass through here: those the AI's turn runs itself
// (resolveModelCall in src/lib/dm/turn-resolve.ts) and the rest through
// dispatchAdjudication. The engine's own paths call the handlers directly,
// and the console and the party lead keep their free hand.

import { unsaidKinds } from "@/lib/srd/item-families";
import { coinMove, formatPrice, purseCopper } from "@/lib/srd/currency";
import { splitParts } from "@/lib/dm/action-parts-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { payOnTurn, type DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { allyComesIn } from "@/lib/dm/fight-away";
import { awayRefusal, canCrossAway } from "@/lib/dm/fight-away-logic";
import { sceneCallRefusal } from "@/lib/dm/party-split";
import { LOOK_GATED, lentGearHeld, lookedOnly, lootLookedOnly, moveUnstated, spendUnasked } from "@/lib/dm/player-word";
import { isValidExpression } from "@/lib/dice";
import { spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { castUnasked } from "@/lib/dm/cast-unasked";
import { slotRedirect } from "@/lib/dm/cast-redirect";
import { castSpell } from "@/lib/dm/cast-guard";
import { spellHeldProblem } from "@/lib/dm/cast-rules";
import { fightPurseTwice } from "@/lib/dm/fight-purse";
import { treasureCall } from "@/lib/dm/hoard";
import { questPayRefusal } from "@/lib/dm/quest-reward";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { strangerNamed } from "@/lib/dm/feature-on-npc";
import { healElsewhere, healSourceNamed } from "@/lib/dm/sheet-name-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { sourceDamage, wordedCard } from "@/lib/dm/roll-card";
import { harmSource, UNNAMED_HARM } from "@/lib/roll-sources";
import { rollCharacterSave } from "@/lib/dm/forced-save";
import { canonicalCondition } from "@/lib/dm/set-condition";
import { trapHoldOn } from "@/lib/dm/trap-escape";
import { instancesOf, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { isStranded, strandedSources } from "@/lib/dm/grapple-logic";
import { isCreatureId } from "@/lib/dm/stranded-restraint";
import { AI_BIND_REFUSAL, AI_CLEAR_REFUSAL, AI_NUMBER_REFUSAL, bindsCreature, engineKept } from "@/lib/dm/ai-boundary";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { listedAgainst } from "@/lib/dm/roll-about";
import { heldSaveTraits } from "@/lib/srd/trait-rules";
import { unnamedRollKeys } from "@/lib/srd/roll-keys";
import { HEALING_POTIONS, hasItemTag, itemRow } from "@/lib/srd/item-tags";
import { listedItemTags } from "@/lib/schemas/item-tags";
import { sentItemTags } from "@/lib/dm/item-logic";
import { isTableGearName, tableItemEntry } from "@/lib/db/homebrew";
import { gearFromHomebrewData } from "@/lib/homebrew/item-data";
import { unrevealedLine } from "@/lib/dm/mutation-math";
import { enemyHoldsItem } from "@/lib/dm/gear-ground";
import { listAuditSince } from "@/lib/db/sheet-audit";
import { foePaidAlready, storyAwardGate } from "@/lib/dm/story-xp";
import { textKey } from "@/lib/language/text-logic";
import { stems } from "@/lib/language/language";
import { conditionUsed, effectUsed, foeTarget, healingOnParts, keptTarget, namedUsed, rollAbility, rollSkill, saveSaid, sheetTarget, thrownSaid, unnamedTarget, unseenTarget, type RollTarget } from "@/lib/roll-parts";

export type GateContext = {
  campaign: Campaign;
  turn: DmTurn;
  sheetsById: Map<string, CharacterSheet>;
  // The server's own call, carried out for something the narration or a
  // player's words already settled (turn.ts runItemCall, a slotless cast):
  // the players'-words gates below hold the model's calls, never the
  // engine's, and no read of those words is made for it.
  engine?: boolean;
};

// The call to run (its arguments, perhaps with the server's own roll in
// them), or the answer that stands in for it.
export type GateOutcome = { args: string } | { result: ToolResult };

const SAVE_ABILITIES = new Set(["str", "dex", "con", "int", "wis", "cha"]);

const CASTING = new Set(["cast_buff", "cast_at_enemy", "cast_area", "use_spell_slot"]);

const NUMBER_TOOLS = new Set(["apply_damage", "heal", "damage_enemy", "split_damage", "damage_pet"]);

// A call that lists its parts is asked whole, before it is split: a part
// refused later would come after the others had landed and spent.
export function awayCall(name: string, args: Record<string, unknown>, ctx: Pick<GateContext, "campaign" | "sheetsById">): ToolError | null {
  const fight = canCrossAway(name, args) ? getActiveEncounter(ctx.campaign.id) : null;
  const door = new Set(fight?.legendary.door ?? []);
  const beyond = [...(fight?.awayIds ?? []), ...door].flatMap((id) => {
    const row = ctx.sheetsById.has(id) ? null : getEnemy(id);
    return ctx.sheetsById.get(id) ?? (row ? { id, name: row.displayName } : []);
  });
  // Nor does it cross between the groups of a party that split up (issue
  // 951): a call names only who is in the scene.
  const error = (beyond.length ? awayRefusal(name, args, beyond, door) : null) ?? sceneCallRefusal(ctx.campaign, name, args, ctx.sheetsById);
  return error ? { error, retry: true } : null;
}

// Whether a heal list's dice are all the server's to roll from the spell
// itself: a spell the content pack knows, and no entry sending dice of its
// own. Such a list passes the gate below whole, as each of its entries
// passed it; any other is split, so each entry's number is still held to the
// gate (turn.ts oneCastingCall).
export function healListRolledByServer(each: readonly Record<string, unknown>[]): boolean {
  const spell = typeof each[0]?.spell === "string" ? each[0].spell.trim() : "";
  return Boolean(spell) && Boolean(spellFactsFor(spell)) && each.every((entry) => entry.dice === undefined);
}

export function gateAiCall(name: string, rawArguments: string, ctx: GateContext): GateOutcome {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArguments || "{}") as Record<string, unknown>;
  } catch {
    return { args: rawArguments };
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return { args: rawArguments };
  }
  // Reach does not cross the edge of a fight (issue 740), whoever sends it.
  const beyond = awayCall(name, args, ctx);
  if (beyond) {
    return { result: beyond };
  }
  allyComesIn(ctx.campaign, ctx.turn, name, args);
  // Dice sent to a damage or healing tool are rolled by the server whoever
  // sends them (the console's forms take dice too).
  if (ctx.turn.actor !== "ai" || ctx.engine) {
    return NUMBER_TOOLS.has(name) && typeof args.dice === "string" ? number(ctx, args, name === "heal" ? "healing" : "damage", targetOf(name, args)) : { args: rawArguments };
  }
  // A stand-in plays a lent hero with what it carries; giving its gear away
  // is its own player's (issue 997, player-word.ts lentGearHeld).
  const lent = lentGearHeld(ctx.campaign, name, args, ctx.sheetsById);
  if (lent) {
    return { result: lent };
  }
  // Words that only look or ask change nothing (player-word.ts lookedOnly).
  if (LOOK_GATED.has(name)) {
    const ref = String((typeof args.characterId === "string" ? args.characterId : args.token) ?? "");
    const looked = ref ? lookedOnly(ctx.campaign.id, ctx.turn, resolveSheetRef(ref, [...ctx.sheetsById.values()], ctx.sheetsById) ?? null, changeOf(name, args)) : null;
    if (looked) {
      return { result: looked };
    }
  }
  // Nor does a hero cast what nobody asked for (cast-unasked.ts).
  if (CASTING.has(name) && typeof args.spell === "string") {
    const caster = String((typeof args.casterId === "string" ? args.casterId : args.characterId) ?? "");
    const unasked = castUnasked(ctx.campaign, ctx.turn, resolveSheetRef(caster, [...ctx.sheetsById.values()], ctx.sheetsById) ?? undefined, args.spell);
    if (unasked) {
      return { result: unasked };
    }
  }
  switch (name) {
    case "apply_damage":
      return number(ctx, args, "damage", String(args.characterId ?? ""));
    case "heal": {
      // A healing spell the server knows is rolled from its own dice.
      const spell = typeof args.spell === "string" ? args.spell.trim() : "";
      if (spell && spellFactsFor(spell)) {
        return { args: rawArguments };
      }
      // Healing that is a potion's, a feature's or a held spell's is spent
      // where that is spent, before any dice are rolled for it here.
      const elsewhere = healNamedElsewhere(ctx, args);
      if (elsewhere) {
        return { result: elsewhere };
      }
      // Someone with no sheet has no hit points to restore, and the handler
      // says so (mutations.ts): dice thrown first were shown to the table for
      // a healing that was then refused.
      const ref = String(args.characterId ?? "");
      if (!args.petName && !resolveSheetRef(ref, [...ctx.sheetsById.values()], ctx.sheetsById) && !getEnemy(ref) && strangerNamed(ctx.campaign.id, ref)) {
        return { args: rawArguments };
      }
      // A spell name nobody knows and no list of the caster's holds is the
      // handler's to refuse, with that list (heal-spell.ts): no dice are
      // thrown for it first.
      const caster = ctx.sheetsById.get(String((typeof args.casterId === "string" ? args.casterId : args.characterId) ?? ""));
      if (spell && caster && spellHeldProblem(caster, spell, null)) {
        return { args: rawArguments };
      }
      return number(ctx, args, "healing", String(args.characterId ?? ""));
    }
    case "damage_enemy":
      // A fall is rolled by the server already.
      return args.fallFeet !== undefined ? { args: rawArguments } : number(ctx, args, "damage", String(args.enemyId ?? ""));
    case "split_damage":
      return number(ctx, args, "damage", "");
    // A pet's damage is rolled like any other, now that apply_damage takes a
    // pet beside a character and an enemy (issue #471): it used to take the
    // model's number as sent.
    case "damage_pet":
      return number(ctx, args, "damage", String(args.characterId ?? ""));
    case "set_condition":
      return bind(ctx, args);
    case "clear_condition":
      return lift(ctx, args, rawArguments);
    case "grant_item":
    case "reveal_item":
      return itemFacts(ctx, name, args, rawArguments);
    case "purchase":
      return args.action === "buy" ? itemFacts(ctx, name, args, rawArguments) : { args: rawArguments };
    // What an enemy lets fall reaches a sheet when it is picked up.
    case "handle_item":
      return args.enemyId && args.action === "drop" && !enemyHoldsItem(ctx.campaign.id, String(args.enemyId), String(args.item ?? ""))
        ? itemFacts(ctx, name, args, rawArguments)
        : { args: rawArguments };
    // Each of pc_attack's parts claims its own advantage.
    case "pc_attack":
      for (const part of splitParts(name, args, null)) {
        const claimed = claimSource(part.args, rawArguments);
        if ("result" in claimed) {
          return claimed;
        }
      }
      return { args: rawArguments };
    case "enemy_attack":
      // No advantage claimed for a creature counts, whatever it names
      // (first-strike.ts creatureClaim), so there is nothing to ask for.
      return args.advantage === "advantage" ? { args: rawArguments } : claimSource(args, rawArguments);
    case "request_roll":
      return claimSource(args, rawArguments);
    case "use_spell_slot":
      return slotCast(ctx, args, rawArguments);
    // A won fight's experience is the server's (fightXpTwice below).
    case "award_xp":
    case "party_award": {
      const twice = fightXpTwice(ctx, name, args) ?? questPayRefusal(ctx.campaign, ctx.turn, name, args, ctx.sheetsById) ?? awardPurseTwice(ctx, name, args);
      // Then by the foes' names, and sized by level (story-xp.ts).
      return twice ? { result: twice } : storyAwardGate(ctx, name, args, rawArguments);
    }
    // Loot answers a find, never a look or a count of one's own purse; a party
    // moves when a player says it goes (player-word.ts).
    case "roll_treasure":
    case "move_party": {
      const held = name === "roll_treasure" ? lootLookedOnly(ctx.campaign.id, ctx.turn) : moveUnstated(ctx.campaign.id, ctx.turn, String(args.name ?? ""));
      const left = held ?? (name === "roll_treasure" ? treasureCall(ctx.campaign, ctx.turn, args) : null);
      return left ? { result: left } : { args: rawArguments };
    }
    // Coin a purse does not hold is not paid (coinShort below).
    case "modify_gold": {
      const short = coinShort(ctx, args) ?? questPayRefusal(ctx.campaign, ctx.turn, name, args, ctx.sheetsById) ?? samePurseTwice(ctx, args);
      return short ? { result: short } : { args: rawArguments };
    }
    // A question about a thing or a feature uses neither up
    // (player-word.ts spendUnasked).
    case "use_item":
    case "use_resource": {
      const sheet = ctx.sheetsById.get(String(args.characterId ?? ""));
      const asked = sheet ? spendUnasked(ctx.campaign.id, ctx.turn, sheet) : null;
      return asked ? { result: asked } : { args: rawArguments };
    }
    default:
      return { args: rawArguments };
  }
}

// What a heal's words name among the party's own (sheet-name-logic.ts): a
// carried healing item, a healing feature, a healing spell one of them holds.
// The dice sent with it healed for free: the potion stayed in the pack, the
// Second Wind unspent, the slot unspent (audit of 2026-12-06, B6). The words
// are the reason and a `spell` that is no spell the server knows.
function healNamedElsewhere(ctx: GateContext, args: Record<string, unknown>): ToolError | null {
  const ref = String(args.characterId ?? "").trim();
  const target = resolveSheetRef(ref, [...ctx.sheetsById.values()], ctx.sheetsById) ?? null;
  const said = [args.spell, args.reason].flatMap((value) => (typeof value === "string" && value.trim() ? [value.trim()] : []));
  if (!ref || !said.length || args.petName) {
    return null;
  }
  const healer = ctx.sheetsById.get(String((typeof args.casterId === "string" ? args.casterId : args.healerId) ?? ""));
  const sheets = [...new Set([...(healer ? [healer] : []), ...(target ? [target] : []), ...ctx.sheetsById.values()])];
  const authors = spellAuthorsFor(ctx.campaign);
  // The words are the table's language's, and the sheet's names English: a
  // heal whose reason was "Лечение ран" healed with no slot spent (issue 1568).
  const locale = localeOfTableLanguage(ctx.campaign.gameSettings.tableLanguage);
  const source = healSourceNamed(
    said,
    sheets,
    (spell) => spellMechanicsFor({ spell, userIds: authors })?.mech.resolution === "heal",
    (kind, name) => contentName(kind, name, locale),
  );
  return source ? healElsewhere(source, target ?? { npc: ref }, Number(args.amount) >= 1 ? Number(args.amount) : undefined) : null;
}

// A fight's own experience awarded again. The server shares out what a fight
// was worth as it ends (enemy-damage.ts, reason "encounter victory" or
// "encounter ended: ..."), and its result says so; Qwen awarded the same
// goblin fight twice more, 25 and then 50 XP each (play-test 2026-12-18).
// Within ten minutes of that share, an AI award to any of the same
// characters whose reason names the fight is refused; an award for
// something else (a quest, a deed) stands. An award of the share's own
// amount that names no fight is asked about once for each share, and stands
// when it comes again with a reason that says what it is for: refused every
// time, a quest worth what the fight was worth could not be awarded at all,
// whatever reason it gave, and the refusal's own advice ("a reason that says
// what") was no way out. A share undone in the sheet log is no share.
// The words are a fight's own: "victor" and "sieg" read as openings took an
// errand for a man named Victor and a king's seal brought back ("Siegel")
// for the fight, and no rewording that kept the name got through.
const FIGHT_XP_WINDOW_MS = 10 * 60 * 1000;
const FIGHT_WORDS = new RegExp(
  "(?<![\\p{L}\\p{N}_])(?:fight|battle|combat|victor(?:y|ies|ious)|encounter|defeat|kampf|kämpf|gefecht|sieg(?:e|es|en|reich\\p{L}*)?(?![\\p{L}])|besieg|schlacht|victoire|bataille|combate|victoria|batalla|pelea)",
  "iu",
);
// The reasons the server writes for its own share, whole (enemy-damage.ts).
const FIGHT_SHARE = /^encounter (?:victory$|ended: )/;
// The shares an award of the same amount was already asked about, by the
// share's audit row. A restart forgets them, and the question is asked once
// more, which costs the turn one call.
const SHARES_ASKED = 64;
const sharesAsked = new Set<string>();

// Whether an award the reply sent beside a roll is for a fight already paid: no
// roll's result makes that one due, so it is answered as paid at once and not
// "send it again" with the calls that wait on the roll (turn.ts).
export function awardAlreadyPaid(ctx: GateContext, name: string, args: Record<string, unknown>): boolean {
  if (name !== "award_xp" && name !== "party_award") {
    return false;
  }
  return FIGHT_WORDS.test(String(args.reason ?? "")) ? Boolean(fightXpTwice(ctx, name, args)) : Boolean(foePaidAlready(ctx, name, args));
}

function fightXpTwice(ctx: GateContext, name: string, args: Record<string, unknown>): ToolError | null {
  const ids = new Set(Array.isArray(args.characterIds) ? args.characterIds.map(String) : []);
  const amount = Number(args.xp ?? args.amount ?? 0);
  if (!ids.size || !(amount > 0)) {
    return null;
  }
  const since = new Date(Date.now() - FIGHT_XP_WINDOW_MS).toISOString();
  const shared = listAuditSince(ctx.campaign.id, since).filter((entry) => entry.kind === "award_xp" && !entry.revertedAt && FIGHT_SHARE.test(entry.reason) && ids.has(entry.characterId));
  const last = shared[shared.length - 1];
  if (!last) {
    return null;
  }
  const told = `The fight's experience was already awarded by the server as it ended (${Number(last.delta.amount ?? 0)} XP each, "${last.reason}").`;
  // The spoils that ride the same call are not the fight's experience: the
  // gold of "Sieg über die Goblins, 50 XP and 20 gold" was dropped with it,
  // and nothing said to send it again.
  const spoils = name === "party_award" && (Number(args.gold) || (typeof args.item === "string" && args.item.trim())) ? " Nothing in this call was handed out: send party_award again without xp to give its gold and its item." : "";
  if (FIGHT_WORDS.test(String(args.reason ?? ""))) {
    const error = `${told} Do not award it again: narrate it. Award XP only for something other than the fight (a quest, a deed), with a reason that names that and not the fight.${spoils}`;
    // A call with nothing else in it is over, not one to mend: answered
    // "retry", the same fight's experience was sent again reworded, reply
    // after reply (arc run 2026-12-28, #69).
    return spoils ? { error, retry: true } : { error, refused: "rules" };
  }
  if (!shared.some((entry) => Number(entry.delta.amount ?? 0) === amount) || sharesAsked.has(last.id)) {
    return null;
  }
  sharesAsked.add(last.id);
  if (sharesAsked.size > SHARES_ASKED) {
    sharesAsked.delete(sharesAsked.values().next().value as string);
  }
  return {
    error: `${told} This award is the same amount again, so it was not made. If it is the fight's, leave it out and narrate. If it is for something else (a quest, a deed), send it again with a reason that says so in other words than these, and it will stand.${spoils}`,
    retry: true,
  };
}

// Which way a call that only answers a look moves coin or an item
// (player-word.ts lookedOnly): coin in, or something out.
function changeOf(name: string, args: Record<string, unknown>): { gain?: boolean; loss?: string } {
  if (name === "remove_item") {
    return { loss: `${name} ${String(args.item ?? "")}` };
  }
  const move = name === "modify_gold" ? coinMove(args.delta, args.coins) : null;
  return !move || "problem" in move ? {} : move.copper < 0 ? { loss: name } : { gain: true };
}

// A spend the purse cannot cover is refused, with nothing taken: nobody at a
// table pays 50 gp out of 5, and the purchase tool and the server's own
// hand-off already refuse it (purchase-math.ts, item-claims-logic.ts). The
// AI's modify_gold used to empty the purse and answer ok, and the toll was
// told as paid (audit of 2026-12-06, A7). Coin that is TAKEN, not paid (a
// cutpurse, a seizure, a fine collected by force), takes what is there: the
// refusal says to send that amount. A person at the console keeps the floor
// (mutations.ts), since they see the purse as they type.
function coinShort(ctx: GateContext, args: Record<string, unknown>): ToolError | null {
  const sheet = resolveSheetRef(String(args.characterId ?? ""), [...ctx.sheetsById.values()], ctx.sheetsById);
  const move = coinMove(args.delta, args.coins);
  if (!sheet || "problem" in move || move.copper >= 0) {
    return null;
  }
  const held = purseCopper({ gold: sheet.gold, copper: sheet.copper });
  if (-move.copper <= held) {
    return null;
  }
  return {
    error: `${sheet.name} has ${formatPrice(held)} and cannot pay ${formatPrice(-move.copper)}. Nothing changed. Tell it as coming up short: the price is not met. Only if the coin is taken from them, not paid (a theft, a seizure), send the ${formatPrice(held)} they have.`,
    refused: "rules",
  };
}

// The fallen's purse in a party_award's gold, which it splits among them.
function awardPurseTwice(ctx: GateContext, name: string, args: Record<string, unknown>): ToolError | null {
  const named = Array.isArray(args.characterIds) ? args.characterIds : [];
  const share = Math.floor((Number(args.gold) || 0) * 100 / Math.max(1, named.length));
  if (name !== "party_award" || share <= 0) {
    return null;
  }
  const sheets = named.flatMap((ref) => resolveSheetRef(String(ref), [...ctx.sheetsById.values()], ctx.sheetsById) ?? []);
  return sheets.reduce<ToolError | null>((found, sheet) => found ?? fightPurseTwice(ctx.campaign, sheet, share, String(args.reason ?? ""), true), null);
}

// The same find paid a second time (arc run 2026-12-26, F117). A hero found
// 28 gp "from a hidden compartment behind the drowned shelves"; a turn later
// their player counted the purse aloud, and the GM paid "the hidden
// compartment behind the drowned shelves: six platinum pieces" on top. The
// look-only gate (player-word.ts lookedOnly) holds a gain only while every
// player only looks, and three others had acted. So a gain whose reason
// names what an earlier gain of the same hero named, in another turn of the
// last half hour, is asked about once: another sum from another source goes
// through with additional (the tool's own field), and the same find is
// already in the purse. Reasons are compared by their stems in the table's
// language; a reason of one or two words names nothing to compare.
const SAME_FIND_WINDOW_MS = 30 * 60 * 1000;
const SAME_FIND_STEMS = 3;
const SAME_FIND_SHARE = 0.6;

function samePurseTwice(ctx: GateContext, args: Record<string, unknown>): ToolError | null {
  const move = coinMove(args.delta, args.coins);
  const sheet = resolveSheetRef(String(args.characterId ?? ""), [...ctx.sheetsById.values()], ctx.sheetsById);
  const why = typeof args.reason === "string" ? args.reason : "";
  if (!sheet || "problem" in move || move.copper <= 0 || args.additional === true || !why.trim()) {
    return null;
  }
  const fallen = fightPurseTwice(ctx.campaign, sheet, move.copper, why);
  if (fallen) {
    return fallen;
  }
  const language = ctx.campaign.gameSettings.tableLanguage;
  const mine = new Set(stems(why, language));
  const since = new Date(Date.now() - SAME_FIND_WINDOW_MS).toISOString();
  const before = listAuditSince(ctx.campaign.id, since).filter(
    (entry) => entry.kind === "modify_gold" && !entry.revertedAt && entry.characterId === sheet.id && entry.turnId !== ctx.turn.id && Number(entry.delta.copper ?? 0) > 0,
  );
  const same = before.findLast((entry) => {
    const theirs = new Set(stems(entry.reason, language));
    const shared = [...mine].filter((stem) => theirs.has(stem)).length;
    return shared >= SAME_FIND_STEMS && shared >= Math.min(mine.size, theirs.size) * SAME_FIND_SHARE;
  });
  if (!same) {
    return null;
  }
  return {
    error: `${sheet.name} was already paid for this a moment ago: ${formatPrice(Number(same.delta.copper ?? 0))} ("${same.reason.slice(0, 120)}"). The purse holds it, and counting or telling it again pays nothing: nothing changed. Only if this is another sum from a different source, send it again with additional true.`,
    retry: true,
  };
}

// A spell another tool rolls or applies, sent to use_spell_slot out of a
// fight (cast-redirect.ts slotRedirect). In a fight the slot spent here opens
// the casting on the caster's turn and the spell's own tool finishes it at no
// further cost (cast-guard.ts sharesLeft), so that two-step is left as it is;
// out of one no turn holds the casting open, and the second call paid again.
// A spell cast into a ring is stored, not resolved. Only a cast that would
// have been paid is sent on: one the caster cannot make (no such spell held,
// no slot left) keeps the guard's own refusal, which says why. One cast on
// someone with no sheet (onNpc) is paid here, since no other tool can carry
// it; a party character or a pet named there has hit points of their own, and
// goes on to the tool that writes them.
function slotCast(ctx: GateContext, args: Record<string, unknown>, rawArguments: string): GateOutcome {
  const spell = typeof args.spell === "string" ? args.spell.trim() : "";
  const storing = typeof args.storeIn === "string" && Boolean(args.storeIn.trim());
  const encounter = getActiveEncounter(ctx.campaign.id);
  const fighting = Boolean(encounter && encounter.status === "active" && (encounter.kind ?? "fight") === "fight");
  if (!spell || storing || fighting) {
    return { args: rawArguments };
  }
  const onNpc = typeof args.onNpc === "string" ? args.onNpc.trim() : "";
  const sheets = [...ctx.sheetsById.values()];
  const kept = Boolean(resolveSheetRef(onNpc, sheets, ctx.sheetsById)) || sheets.some((entry) => (entry.pets ?? []).some((pet) => textKey(pet.name) === textKey(onNpc)));
  const redirect = slotRedirect(spellMechanicsFor({ spell, userIds: spellAuthorsFor(ctx.campaign) }), Boolean(onNpc) && !kept);
  const sheet = redirect ? resolveSheetRef(String(args.characterId ?? ""), sheets, ctx.sheetsById) : null;
  if (!redirect || !sheet) {
    return { args: rawArguments };
  }
  const level = Number(args.level);
  const paid = castSpell(ctx.campaign, ctx.turn.id, sheet, { spell, ...(level >= 1 ? { level } : {}), ...(args.ritual === true ? { ritual: true } : {}), dryRun: true }, { record: () => {}, publish: () => {} });
  return typeof paid.error === "string" ? { args: rawArguments } : { result: redirect };
}

// What a granted or revealed item is, when its name alone does not tell the
// engines, which read an item by its row or its tags and never the words of
// its name (src/lib/srd/item-tags.ts): the row a thing no table knows by name
// is (srdName) or its tags, and the spell a scroll holds. Asked for rather
// than lost, as a roll's fields are (src/lib/srd/roll-keys.ts): a potion
// named in the table's language with neither would heal no one, a scroll
// with no spell would cast nothing.
function itemFacts(ctx: GateContext, name: string, args: Record<string, unknown>, rawArguments: string): GateOutcome {
  const described = String(args.item ?? "").trim();
  const itemName = (name === "reveal_item" && typeof args.revealedName === "string" && args.revealedName.trim()) || described;
  if (!itemName || args.unidentified === true) {
    return { args: rawArguments };
  }
  // A revealed item keeps the tags it was granted with.
  const equipment = name === "reveal_item" ? (ctx.sheetsById.get(String(args.characterId ?? ""))?.equipment ?? []) : [];
  const carried = equipment[unrevealedLine(equipment, described)];
  const srdName = typeof args.srdName === "string" && args.srdName.trim() ? args.srdName.trim() : undefined;
  const spell = typeof args.spell === "string" ? args.spell : undefined;
  const tags = sentItemTags({ name: itemName, srdName }, Array.isArray(args.tags) ? listedItemTags(args.tags) : undefined, spell) ?? carried?.tags;
  const item = { name: itemName, ...(srdName ? { srdName } : {}), ...(tags ? { tags } : {}) };
  // handle_item takes no spell: a scroll it cannot say, grant_item does.
  const grants = name !== "handle_item";
  // A name no list knows, sent with nothing said of what it is, is a plain
  // story thing: it is taken as one on the first call, and the tool's answer
  // says so (item-logic.ts PLAIN_ITEM_NOTE). Asked for instead, a small model
  // sent the same call back until the turn ran out: a signet ring, two
  // papers and the brass anchor an act turned on were each told as found and
  // reached no pack (arc run 2026-12-26, F53, F114, F119, F170). Only a
  // purchase is still asked, and only for what no default can say: the price
  // of goods no list prices. Goods bought are sent whole in one purchase:
  // sent to grant_item and modify_gold, a stall's wares became two offers,
  // and the coin was taken with no goods (issue 1317).
  const unknown = !tags && !srdName && !itemRow(item) && !isTableGearName(ctx.campaign.id, itemName);
  if (unknown && name === "purchase" && !(Number(args.price) > 0)) {
    return {
      result: {
        error: `purchase: no list prices "${itemName}", so send it again with price, the gold each agreed (and srdName, when it is an SRD or pack item by another name). Nothing changed yet.`,
        retry: true,
      },
    };
  }
  // What a foe lets fall is its own gear, a weapon or armor far more often
  // than a keepsake, and a blade picked up as a plain thing cuts nothing: it
  // is still asked what it is.
  if (unknown && name === "handle_item") {
    return {
      result: {
        error: `${name}: send it again with srdName, the SRD or pack item "${itemName}" is by its English name, or, for loot no list has, tags naming what it is (tags [] when none fits); a spell scroll is granted with grant_item, its spell in spell. No item the game knows has that name. Nothing changed yet.`,
        retry: true,
      },
    };
  }
  // A thing that calls itself a scroll and names no spell is still asked for
  // it: taken as a plain thing, a "Spell Scroll of Cure Wounds" would cast
  // nothing when read. Its name is read only to ask, never to make it one.
  if (unknown && !spell?.trim() && SCROLL_NAMED.test(itemName)) {
    return {
      result: {
        error: `${name}: ${grants ? "send it again with" : "grant it with grant_item, naming"} the spell "${itemName}" holds in spell, as the spell lists name it; a scroll the party cannot read yet is granted unidentified. Nothing changed yet.`,
        retry: true,
      },
    };
  }
  // A healing potion heals by its kind, which only its row says: no tag
  // names a tier. A workshop item says what it heals in its own entry
  // (its "Heals"), which the sheet reads when it lands; a published name
  // ("Healer's Kit") is no entry, and heals by no row.
  const entry = () => tableItemEntry(ctx.campaign.id, itemName);
  if (hasItemTag(item, "healing_potion") && !itemRow(item)?.potion && !entry()) {
    return {
      result: {
        error: `${name}: send it again with srdName naming the potion's kind (${HEALING_POTIONS.join(", ")}): its kind sets what it heals. Nothing changed yet.`,
        retry: true,
      },
    };
  }
  // One name for several items (item-families.ts): which it is sets what it
  // does, and only the GM knows.
  const kinds = entry() ? null : unsaidKinds(item);
  if (kinds) {
    return {
      result: {
        error: `${name}: send it again saying which ${itemName} it is, for its kind sets what it does: ${kinds.join(", ")}. Put that name in ${name === "reveal_item" ? "revealedName" : "item"}, or in srdName beside a name of the table's own${name === "grant_item" ? "; one the party cannot tell yet is granted unidentified" : ""}. Nothing changed yet.`,
        retry: true,
      },
    };
  }
  // A workshop scroll that names the spell it holds ("The spell it holds")
  // carries it onto the sheet.
  if (hasItemTag(item, "scroll") && !spell?.trim() && !heldSpell(entry())) {
    const how = grants ? "send it again with" : "grant it with grant_item, naming";
    return {
      result: {
        error: `${name}: ${how} the spell "${itemName}" holds in spell, as the spell lists name it; a scroll the party cannot read yet is granted unidentified. Nothing changed yet.`,
        retry: true,
      },
    };
  }
  return { args: rawArguments };
}

// A name that says it is a spell scroll, in the lists' own words for one.
const SCROLL_NAMED = /(?<![\p{L}])(?:spell scroll|scroll of)(?![\p{L}])/iu;

function heldSpell(entry: ReturnType<typeof tableItemEntry>): string | undefined {
  return entry ? gearFromHomebrewData(entry.name, entry.data)?.scrollSpell : undefined;
}

// An advantage claimed with a reason but no advantageSource: asked whether
// the circumstance is one the server cannot see, rather than set aside, so a
// ruling is never lost to the field left out. A claim from a source the
// server decides, or with no reason, is set aside where it is read
// (pc-attack-options.ts claimedAdvantage).
function claimSource(args: Record<string, unknown>, rawArguments: string): GateOutcome {
  const reason = typeof args.advantageReason === "string" ? args.advantageReason.trim() : "";
  if ((args.advantage === "advantage" || args.advantage === "disadvantage") && reason && args.advantageSource === undefined) {
    return {
      result: {
        error: `The ${args.advantage} claimed for "${reason.slice(0, 80)}" names no advantageSource. Send advantageSource 'help' if an ally helps with a check (named in advantageReason), 'other' if it is a circumstance of the fiction the server cannot see, or leave the ${args.advantage} out: the server applies conditions, cover, light, range, flanking, spells, Inspiration and features itself. Nothing was rolled.`,
        retry: true,
      },
    };
  }
  return { args: rawArguments };
}

function targetOf(name: string, args: Record<string, unknown>): string {
  return String((name === "damage_enemy" ? args.enemyId : name === "split_damage" ? "" : args.characterId) ?? "");
}

// The rolls an AI GM asked for on this turn that have paid for nothing yet,
// oldest first: the only rolls either gate below takes. The turn keeps both
// lists (src/lib/db/dm-turns.ts askedRollIds, paidRollIds). The door a roll
// goes on record through marks one as asked for only where a site says the
// GM's own request_roll made it (src/lib/dm/roll-record.ts), so the dice of
// every other call (a blow the engine landed, a hazard's, the dice a landing
// threw) are on neither list and pay for nothing here, with no stamp put on
// them afterwards. The gates used to take any roll on the turn that nothing
// had stamped, and a site whose dice went unstamped paid for a number the
// model made up (#1006, #1061).
function askedUnpaid(turn: DmTurn): StoredRoll[] {
  const paid = new Set(turn.paidRollIds);
  return turn.askedRollIds.flatMap((id) => (paid.has(id) ? [] : (getRoll(id) ?? [])));
}

// Damage or healing: dice the server rolls now, or (from the model) a total
// it asked the server to roll this turn that has paid for nothing yet.
function number(ctx: GateContext, args: Record<string, unknown>, what: "damage" | "healing", targetId: string): GateOutcome {
  const dice = typeof args.dice === "string" ? args.dice.replace(/\s+/g, "") : "";
  if (dice) {
    // Dice, not a number dressed as them: at least one die to roll.
    if (!isValidExpression(dice) || !/\d*d\d+/i.test(dice)) {
      return { result: { error: `"${dice}" is not dice the server can roll; send it like "2d6+3".`, retry: true } };
    }
    const sheet = ctx.sheetsById.get(targetId);
    const said = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const foe = sheet ? null : getEnemy(targetId);
    // Whom it lands on, as a roll's target: a creature kept off the board is
    // "someone unseen" on the roll's own row, as its damage's words have
    // always had it. Healing's wrote the same words with a capital ("Healing
    // vs Someone unseen"), and names it as damage does now.
    const onto: RollTarget = said(args.petName) ? keptTarget("pet", { name: said(args.petName) }) : sheet ? sheetTarget(sheet) : foe ? (hiddenNow(foe.encounterId).has(foe.id) ? unseenTarget() : foeTarget(foe)) : unnamedTarget();
    // The model's own dice for harm with no creature behind it: the roll of
    // the spell it is, else of the words it gave for it, else the GM's own
    // dice. The hit's record is built from the same two arguments
    // (mutations.ts apply_damage). Whoever it lands on is its target.
    // Healing is no attack and no damage: it names no roller, and lands "on"
    // whom it heals ("Healing on Aria"; "vs" reads as an attack). It is said
    // by the words the model gave for it, shown as written, or is the
    // engine's own "Healing" where it gave none.
    const rolled =
      what === "damage"
        ? sourceDamage(ctx.campaign, ctx.turn, harmSource(said(args.spell), said(args.reason), UNNAMED_HARM), { characterId: sheet ? sheet.id : null, targets: [onto] }, thrownSaid("plain", dice, { type: said(args.type) }))
        : wordedCard(ctx.campaign, ctx.turn, sheet ? sheet.id : null, "custom", healingOnParts(said(args.reason) ? namedUsed(said(args.reason).slice(0, 60)) : effectUsed("healing"), onto), dice, null);
    // Dice the gate rolls are no roll the model asked for with request_roll:
    // the call let through below applies them, and the same total sent bare
    // afterwards finds nothing to pay for it.
    const { dice: _sent, ...rest } = args;
    void _sent;
    // SRD 5.1 gives damage no floor: dice a penalty brings to 0 or less deal
    // nothing, as every attack door and the GM's targeted roll leave it
    // (enemy-blow.ts applyBlow). The total was floored at 1, so a "1d4-2"
    // that rolled a 1 took a hit point. The damage tools take no 0, so
    // nothing is sent to them.
    if (what === "damage" && rolled.total <= 0) {
      return { result: { ok: true, damageApplied: 0, note: `The dice came to ${rolled.total}: no damage. Nothing was applied; narrate the blow doing no harm.` } };
    }
    return { args: JSON.stringify({ ...rest, amount: Math.max(1, rolled.total) }) };
  }
  const amount = Number(args.amount);
  if (!(amount >= 1) || ctx.turn.actor !== "ai") {
    return { args: JSON.stringify(args) };
  }
  const kinds = what === "damage" ? ["damage"] : ["damage", "custom"];
  // Paid, not landed: the call let through below is what lands it. The
  // payment is taken on the turn's stored row, so a roll another copy of
  // this turn has spent since this one was read pays for nothing here.
  const rolled = askedUnpaid(ctx.turn).find((roll) => kinds.includes(roll.kind) && roll.total === amount && payOnTurn(ctx.turn, roll.id));
  if (!rolled) {
    return { result: AI_NUMBER_REFUSAL(what) };
  }
  return { args: JSON.stringify(args) };
}

// A binding condition on a character: their save first, the condition only
// on a failure (it then ends on the same save at the end of their turns, or
// when the rounds sent run out).
function bind(ctx: GateContext, args: Record<string, unknown>): GateOutcome {
  const wanted = canonicalCondition(String(args.condition ?? ""));
  const sheet = ctx.sheetsById.get(String(args.characterId ?? ""));
  if (!sheet || !bindsCreature(wanted)) {
    return { args: JSON.stringify(args) };
  }
  const ability = String(args.saveAbility ?? "").slice(0, 3).toLowerCase();
  const dc = Number(args.saveDc);
  if (!SAVE_ABILITIES.has(ability) || !(dc >= 1)) {
    return { result: AI_BIND_REFUSAL(sheet.name, wanted) };
  }
  // Whether the binding is magic, when a trait of theirs answers it (Gnome
  // Cunning): asked for rather than guessed (src/lib/dm/roll-about.ts).
  const against = listedAgainst(wanted);
  const gaps = unnamedRollKeys({ roll: "save", ability, against, magical: args.magical === undefined ? undefined : args.magical === true }, heldSaveTraits(sheet));
  if (gaps.some((gap) => gap.field === "magical")) {
    return { result: { error: `${sheet.name} holds a trait that answers a save against magic. Name magical: true or false, as the fiction is, and send the call again. Nothing changed.`, retry: true } };
  }
  const save = rollCharacterSave(ctx.campaign, ctx.turn, sheet, ability as SaveAbility, dc, saveSaid("being", conditionUsed(wanted)), { against, ...(args.magical === true ? { magical: true } : {}) });
  if (save.success) {
    return {
      result: { ok: true, name: sheet.name, saved: true, note: `${sheet.name} makes the ${ability.toUpperCase()} save (${save.total} vs DC ${dc}): no ${wanted}.` },
    };
  }
  return { args: JSON.stringify(args) };
}

// The model does not lift a binding condition the engine keeps.
function lift(ctx: GateContext, args: Record<string, unknown>, rawArguments: string): GateOutcome {
  const sheet = ctx.sheetsById.get(String(args.characterId ?? ""));
  const wanted = canonicalCondition(String(args.condition ?? ""));
  if (!sheet || !bindsCreature(wanted)) {
    return { args: rawArguments };
  }
  const held = sheet.conditions.find((entry) => canonicalCondition(entry) === wanted);
  // A restraint whose grappler has let go (a crocodile killed before its
  // restraint went with the grapple) is kept by nothing: the AI may lift it.
  const stranded = strandedSources(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, isCreatureId);
  const kept = held && instancesOf((sheet.conditionMeta as ConditionMetaMap)[held]).some((instance) => engineKept(instance) && !isStranded(held, instance, stranded));
  if (kept && escapeRolled(ctx, sheet, wanted)) {
    return { args: rawArguments };
  }
  return kept ? { result: AI_CLEAR_REFUSAL(sheet.name, wanted) } : { args: rawArguments };
}

// A trap's hold (a falling net) the server has already seen broken: the
// model asked for a check of the character's this turn that the trap's
// escape takes (Strength or Athletics for a net), it reached the DC, and it
// has paid for nothing yet. The model that rolls the check and then lifts
// the condition is doing what the trap's rule says, as take_action escape
// does in one call. A check another tool rolled is not one it asked for.
function escapeRolled(ctx: GateContext, sheet: CharacterSheet, condition: string): boolean {
  const hold = trapHoldOn(ctx.campaign, sheet);
  if (!hold || canonicalCondition(hold.condition) !== condition) {
    return false;
  }
  // What the trap's escape takes, read off the check's fields
  // (src/lib/roll-parts.ts), never off its words.
  const fits = (check: StoredRoll) => (hold.ability === "str" ? rollSkill(check, ["athletics"]) || rollAbility(check, ["str"]) : rollSkill(check, ["acrobatics"]) || rollAbility(check, ["dex"]));
  const roll = askedUnpaid(ctx.turn).find(
    (entry) =>
      entry.characterId === sheet.id &&
      (entry.kind === "skill_check" || entry.kind === "ability_check") &&
      fits(entry) &&
      entry.total >= hold.dc &&
      payOnTurn(ctx.turn, entry.id),
  );
  return Boolean(roll);
}
