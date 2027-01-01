// The engine boundary: one authoritative statement of which facts the server
// owns, plus the deterministic guard that rules on what the DM's finished
// prose claims against the outcomes the turn's tools actually resolved. The
// prose itself is read by a model, in the table's language
// (dm/claims-logic.ts, dm/claims.ts); the ruling is here.
//
// Pure by design: no "@/" imports and no I/O, so scripts/test-engine-boundary.mjs
// can import it directly. The DB/model rim lives in dm/narration-guard.ts.
//
// The guard exists because ODM already owns the ground truth (every hit, every
// damage number, every HP total came from a tool result in this same turn) and
// used to throw it away the moment the narration was assembled. Nothing here
// mutates mechanical state; a detection at most costs one corrective model call.

import type { NarrationClaim } from "./claims-logic.ts";
import { ownSwing } from "./claim-facts-logic.ts";
import type { MadeRoll } from "./rolls.ts";
import { FIGHT_BEGUN_NOTE, RIGHT_NOW_HEADING, THIS_FIGHT_HEADING, THIS_MOMENT_HEADING, THIS_ROUND_HEADING, THIS_TURN_HEADING } from "../prompt-boundary.ts";
import { textKey, WORD_CHAR, words } from "../language/text-logic.ts";
import { splitParts } from "./action-parts-logic.ts";
import { isLanguageNote } from "./table-language-logic.ts";
import { withoutLeadingStopWords } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { FACT_MAX_CHARS } from "./fact-logic.ts";

// ---------------------------------------------------------------------------
// Part 1: the contract block
// ---------------------------------------------------------------------------

// Consolidates rules that were (and still are) scattered through DM_SYSTEM,
// ENCOUNTER_RULES and the held-dice block (held-dice-logic.ts) into one
// labelled contract the rest can point at. Nothing was deleted: the detailed per-tool rules still carry the
// argument-level instructions the model needs, and this block states the
// principle they all share, in one place, at the top of the prompt where it is
// hardest to lose. Consolidated here: never state a die result yourself
// (DM_SYSTEM, dice rule), never decide whether an attack hits (ENCOUNTER_RULES,
// pc_attack rule), sheets change only through tools (DM_SYSTEM, sheet rule),
// never narrate a death the tools have not reported (DM_SYSTEM, dying rule),
// the slot and resource spend rule, the condition-tool rule, the XP and
// level-up rule, the purchase and loot rule, and the DM-SECRET enemy numbers
// rule (ENCOUNTER_RULES).
export const ENGINE_BOUNDARY_RULES = `ENGINE BOUNDARY (read this first; the numbered rules below are all applications of it):
The server is the rules engine and you are its voice. It rolls the dice, adjudicates the attacks, and holds every number on every sheet and stat block. Your job is the prose; the engine's job is the math. These eleven kinds of fact are ENGINE-OWNED: you ask for them with a tool, you read the result, and you narrate exactly that. You never compute them, invent them, override them, pre-empt them, or quote the raw numbers behind them.
- Dice outcomes. Every die is rolled by the server through a tool. You choose what is uncertain and how hard it is; the number and the success or failure are not yours.
- Hit and miss. Whether an attack lands is decided by the server rolling against real AC. A reported miss is narrated as a miss even when the moment begs for a hit.
- Damage numbers. The server rolls and applies damage. Narrate a wound as grave as the damage reported, and never say the number.
- HP and death. Current hit points, dropping to 0, death saves, stabilizing, and dying are all server-tracked. A creature is dead, down, or recovered ONLY when a tool result says so.
- Spell slots and resources. Slots, pact slots, limited-use features, and consumables are spent by their tools before the effect exists. A spell narrated without its tool call was never cast.
- Conditions and durations. Conditions land, tick, and expire through their tools, on characters and enemies alike. Never narrate one taking hold or lifting without the call that records it.
- XP and level. The server awards XP and reports when a level-up is available. You never set a level, hit points, armor class, or a level's features and spells yourself: the player levels up from their sheet. A lasting gift the story grants is a story feature through update_sheet, and a spell the story teaches is learn_spell.
- Gold and inventory. Coins, loot, purchases, and items move through their tools, which refuse what a purse cannot cover. Never let money or gear change hands in narration alone.
- The weather and the hour. The clock and the sky in GAME STATE are what the world is doing; minutes pass by themselves, hours through travel, rests and pass_time, and the sky rolls with it. Never narrate a dusk or a storm the state does not show.
- Faction standing. The party's reputation with each faction moves only through adjust_reputation; a member's welcome and the DCs they set follow it.
- Shop prices. What a shelf asks and pays is the server's; purchase and haggle move the coin and the goods. Never quote a price of your own.
If a tool result has not come back, the thing it decides has NOT happened yet: call the tool, or write around it. If a tool refuses on the rules (refused "rules"), the game says no and nothing was tried: tell them plainly why and what they can do, never as a spell that fizzles or an act that fails unless the result says the attempt was made; if it marks the error retry, nothing happened and the fix is yours: send the call again fixed, or, when it says to ask the player, ask and wait, never choosing for them, or go on without the part it names and tell them that part did not apply, and never narrate the refused call. If an expected number is simply absent, proceed without it and never fabricate the value. Enemy stat-block numbers exist so you can run the fight and are never spoken aloud.`;

// Appended to the contract only when the table leaves the guard on, so the
// prompt never promises a check that is switched off.
export const ENGINE_BOUNDARY_CHECK = ` The server compares your finished narration against the results it actually returned before the table sees it, so prose that contradicts a tool result comes straight back to you for a rewrite.`;

// ---------------------------------------------------------------------------
// Part 2: reading the turn's ground truth
// ---------------------------------------------------------------------------

// Structurally what a chat conversation entry looks like, declared locally so
// this module needs no imports.
export type GuardMessage = {
  role?: string;
  content?: unknown;
  tool_calls?: unknown;
  tool_call_id?: string;
};

export type ToolExchange = {
  name: string;
  arguments: string;
  result: Record<string, unknown> | null;
};

export type CreatureFact = {
  // The name as the engine printed it ("Goblin 2"), for the message.
  display: string;
  hp: number | null;
  maxHp: number | null;
  dead: boolean;
  downed: boolean;
  // Two different creatures whose names collapse to the same key (Goblin 1 and
  // Goblin 2) make every claim about "the goblin" unattributable, so the whole
  // key is skipped.
  ambiguous: boolean;
  // Each creature under this key by the name the engine prints, with what is
  // known of it: three drowned sailors share one key, and a death told of
  // "the drowned sailor" is ruled against the ones this turn's calls touched
  // (ruleClaims). `touched`: a result of this turn named it.
  members?: Map<string, CreatureMember>;
};

export type CreatureMember = { hp: number | null; maxHp: number | null; dead: boolean; downed: boolean; touched: boolean };

export type AttackFact = {
  display: string;
  hit: boolean;
  // Set when the turn resolved conflicting outcomes against this target, or
  // when one call rolled several swings that did not agree (a Multiattack that
  // missed once and hit once).
  ambiguous: boolean;
  // Whether any call or swing this turn hit a creature under this name; a
  // blow the prose lands on it is unrolled when none did, ambiguous or not.
  anyHit?: boolean;
  // Set when the only call at this target this turn was refused: nothing
  // was rolled, so neither a hit nor a miss happened.
  refused?: boolean;
};

// The encounter as it stands when the narration is checked, read by the rim
// (dm/narration-guard.ts). It is what makes a claim checkable on a turn
// whose tools said nothing about a creature: a kill narrated with no call
// at all, or a hit on an attack the engine refused.
// `bound`: a condition keeps it from acting or moving (foesHeldInWords).
// `heldBy`: the party character who holds it in a grapple, by name, as the
// board has it now: what a grapple told as broken is ruled against
// (brokenGrapples).
export type LiveEnemy = { id: string; name: string; hp: number; maxHp: number; status: string; bound?: boolean; heldBy?: string };
// The attacks the acting combatant's turn rolled before this DM reply
// (action-budget.ts TurnBudget.struck): a player's later word in the same
// turn gets narration that may recall them ("your blade already bit").
// `by`: who swung, where the record says.
export type EarlierSwing = { target: string; hit: boolean; damage?: number; by?: string };
// `party`: the characters fighting for the party, by sheet id and name. A
// blow the prose lands on one of them with no enemy call behind it is no
// blow (issue 931: the guard's round-1 hit on the hero was told again as new
// when its real swing, rolled after, missed).
// `hp`: their hit points as the sheet stands, and `out` when a condition has
// them unconscious with hit points left (a Sleep spell): what a drop or a
// death told of them is ruled against (ruleClaims). Left out for a character
// whose hit points are not the sheet's own (a wild shape's).
export type LiveParty = { id: string; name: string; hp?: number; out?: boolean };
export type LiveState = { enemies: readonly LiveEnemy[]; struck?: readonly EarlierSwing[]; party?: readonly LiveParty[] };

export type ResolvedOutcomes = {
  attacks: Map<string, AttackFact>;
  creatures: Map<string, CreatureFact>;
  // A fight is running: a damage figure in prose then needs a roll behind
  // it even on a turn whose tools produced no numbers at all.
  liveFight?: boolean;
  // Every number the engine produced this turn, from anywhere in any result.
  numbers: Set<number>;
  // The subset that plausibly reads as damage or healing in prose; used to
  // allow narration that sums several hits into one figure.
  damageNumbers: number[];
  // The numbers from every result but a check's (request_roll, group_check):
  // a d20 total is never hit points regained. Unset, every number counts.
  effectNumbers?: Set<number>;
  // Spells the turn actually accounted for: a slot spent, a ritual declared, a
  // cantrip acknowledged, a resource burned.
  spells: Set<string>;
  // Every call that resolved for a character this turn, by what it names
  // (spentName): what a spell the reader saw in the prose may really have
  // been (a feature, a potion, an action), when the reader ties the cast to
  // one (dm/claims-logic.ts checkClaims).
  spends: Array<{ characterId: string; name: string }>;
  toolResultCount: number;
  // Every creature this turn's own results named (an attack, a spell's save,
  // an area's damage, a refused swing), by its key: a blow the prose lands on
  // anyone else had no tool behind it.
  touched?: Set<string>;
  // The party's fighters in a running fight, by the key a creature is given
  // (normalizeCreatureName), with their sheet id and name (LiveState.party).
  party?: Map<string, { id: string; display: string; hp?: number; out?: boolean }>;
  // Everyone who rolled an attack this turn, by their key: a claim that files
  // one of them as the target of their own swing is no blow on them
  // (claim-facts-logic.ts ownSwing).
  strikers?: Set<string>;
  // Whether a result of this turn made creatures save (a burst, a breath): who
  // it did not reach was never attacked, so nobody missed them.
  area?: boolean;
  // Prose is judged by English phrasings at an English table only.
  english?: boolean;
};

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// Pairs each assistant tool call with the tool result that answered it. Calls
// that parked (a physical-dice pc_attack) keep a null result; results whose
// call id never matched still surface, so their payload is not lost.
export function collectExchanges(conversation: readonly GuardMessage[]): ToolExchange[] {
  const calls: Array<{ id: string; name: string; args: string }> = [];
  const results = new Map<string, Record<string, unknown> | null>();
  const orphans: Array<Record<string, unknown> | null> = [];

  for (const message of conversation) {
    if (Array.isArray(message.tool_calls)) {
      for (const raw of message.tool_calls) {
        const call = raw as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
        const name = typeof call?.function?.name === "string" ? call.function.name : "";
        if (!name) {
          continue;
        }
        calls.push({
          id: typeof call.id === "string" ? call.id : "",
          name,
          args: typeof call.function?.arguments === "string" ? call.function.arguments : "",
        });
      }
    }
    if (message.role === "tool") {
      const id = typeof message.tool_call_id === "string" ? message.tool_call_id : "";
      const parsed = parseJsonObject(message.content);
      if (id) {
        results.set(id, parsed);
      } else {
        orphans.push(parsed);
      }
    }
  }

  const exchanges: ToolExchange[] = calls.map((call) => ({
    name: call.name,
    arguments: call.args,
    result: call.id ? results.get(call.id) ?? null : null,
  }));
  for (const orphan of orphans) {
    exchanges.push({ name: "", arguments: "", result: orphan });
  }
  return exchanges;
}

// "Goblin 2" and "the Goblin" are the same creature to prose; the trailing
// designator and any article (the table language's) are dropped so the
// matchers can look for the word a narrator would actually write.
export function normalizeCreatureName(raw: string, language: TableLanguage): string {
  const key = textKey(raw)
    .replace(/\s+(?:#\s*\d+|\d+|[a-z])$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return withoutLeadingStopWords(key, language);
}

// Models decorate spell names freely ("Hunter's Mark" with a curly apostrophe,
// "Fireball (3rd level)"), and a name that fails to match its own tool call
// would read as a spell nobody paid for. Everything is folded to one shape
// before either side is compared.
export function normalizeSpellName(raw: string): string {
  return textKey(raw.replace(/\([^)]*\)|\d+/g, " "));
}

function hpPair(raw: unknown): { hp: number; maxHp: number } | null {
  if (typeof raw !== "string") {
    return null;
  }
  const match = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(raw.trim());
  return match ? { hp: Number(match[1]), maxHp: Number(match[2]) } : null;
}

// Keys whose values really are damage or healing. A bare `total` is excluded on
// purpose: request_roll returns d20 totals under that name, and letting attack
// rolls into the subset sums below would allow almost any two-digit figure.
const DAMAGE_KEYS = new Set([
  "damage",
  "totalDamage",
  "damageApplied",
  "amount",
  "healed",
  "healing",
]);

// The tools that roll a check and change nothing: their totals are no
// figure of damage or healing.
const CHECK_TOOLS = new Set(["request_roll", "group_check"]);

function walkNumbers(value: unknown, numbers: Set<number>, damage: number[], key = "") {
  if (typeof value === "number" && Number.isFinite(value)) {
    numbers.add(value);
    if (DAMAGE_KEYS.has(key)) {
      damage.push(value);
    }
    return;
  }
  if (typeof value === "string") {
    const pair = hpPair(value);
    if (pair) {
      numbers.add(pair.hp);
      numbers.add(pair.maxHp);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkNumbers(entry, numbers, damage, key);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>)) {
      walkNumbers(entryValue, numbers, damage, entryKey);
    }
  }
}

function recordCreature(
  creatures: Map<string, CreatureFact>,
  display: string,
  update: { hp?: number | null; maxHp?: number | null; dead?: boolean; downed?: boolean },
  language: TableLanguage,
  // From one of this turn's results (the default), or only from the board as
  // it stands (false).
  touched = true,
) {
  const key = normalizeCreatureName(display, language);
  if (key.length < 3) {
    return;
  }
  const existing = creatures.get(key);
  const members = existing?.members ?? new Map<string, CreatureMember>();
  const member = members.get(display) ?? { hp: null, maxHp: null, dead: false, downed: false, touched: false };
  members.set(display, {
    hp: update.hp ?? member.hp,
    maxHp: update.maxHp ?? member.maxHp,
    dead: member.dead || update.dead === true,
    downed: member.downed || update.downed === true,
    touched: member.touched || touched,
  });
  if (!existing) {
    creatures.set(key, {
      display,
      hp: update.hp ?? null,
      maxHp: update.maxHp ?? null,
      dead: update.dead === true,
      downed: update.downed === true,
      ambiguous: false,
      members,
    });
    return;
  }
  // Later results win on hit points; death and downing are sticky, so a
  // creature this turn killed can never be un-killed by an earlier line.
  existing.dead = existing.dead || update.dead === true;
  existing.downed = existing.downed || update.downed === true;
  if (update.hp !== undefined && update.hp !== null) {
    existing.hp = update.hp;
  }
  if (update.maxHp !== undefined && update.maxHp !== null) {
    existing.maxHp = update.maxHp;
  }
  if (existing.display !== display) {
    existing.ambiguous = true;
  }
}

// Creature state hides in nested payloads too (aoe_damage lists a row per
// target), so this walks the whole result rather than the top level only.
function walkCreatures(value: unknown, creatures: Map<string, CreatureFact>, language: TableLanguage) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkCreatures(entry, creatures, language);
    }
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  const record = value as Record<string, unknown>;
  const dead = record.dead === true || record.slain === true;
  const downed = record.dropped === true || record.downed === true;
  const name = typeof record.name === "string" ? record.name : "";
  const target = typeof record.target === "string" ? record.target : "";
  const ownHp = hpPair(record.hp);
  // aoe_damage writes one row per victim as { target, hp, dead }, so a bare
  // `hp` belongs to the target when the row names nobody else.
  const targetHp = hpPair(record.targetHp) ?? (name ? null : hpPair(record.hp));

  if (name && (ownHp || dead)) {
    recordCreature(creatures, name, {
      hp: ownHp?.hp ?? null,
      maxHp: ownHp?.maxHp ?? null,
      dead,
      // A `dropped` flag next to a `name` belongs to that name only when no
      // separate target is named in the same payload.
      downed: downed && !target,
    }, language);
  }
  if (target && (targetHp || downed)) {
    recordCreature(creatures, target, {
      hp: targetHp?.hp ?? null,
      maxHp: targetHp?.maxHp ?? null,
      dead: dead && !name,
      downed,
    }, language);
  }
  for (const entry of Object.values(record)) {
    if (entry && typeof entry === "object") {
      walkCreatures(entry, creatures, language);
    }
  }
}

const SPELL_ACCOUNTING_TOOLS = new Set([
  "use_spell_slot",
  "cast_buff",
  "cast_at_enemy",
  "cast_at_player",
  "aoe_damage",
  "pc_attack",
  "heal",
  "use_resource",
  "use_item",
]);

// What a call spent, as the claims reader is shown it, the same way for
// every tool: the words its arguments name ("Hexblade's Curse", "Wild Shape /
// dire wolf", "hide"). Ids, numbers and flags name nothing, and the reason is
// the model's own prose; a long value is cut, since it is only there to say
// what was spent.
function spentName(args: Record<string, unknown>): string {
  return Object.entries(args)
    .flatMap(([key, value]) => (typeof value === "string" && value.trim() && !/Ids?$/.test(key) && key !== "reason" ? [value.trim().slice(0, 80)] : []))
    .join(" / ");
}

// Every creature a result names as the target of what it did, at any depth
// (an enemy's swing on a hero, an opportunity attack a walk drew): touched,
// whether or not hit points came with it.
function walkTargets(value: unknown, into: Set<string>, language: TableLanguage) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkTargets(entry, into, language);
    }
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "target" && typeof entry === "string") {
      const named = normalizeCreatureName(entry, language);
      if (named.length >= 3) {
        into.add(named);
      }
    } else if (entry && typeof entry === "object") {
      walkTargets(entry, into, language);
    }
  }
}

// The walker an opportunity attack's line names, in the server's own words.
const OPPORTUNITY_WALKER = / takes an opportunity attack as (.+?) pulls away\b/;

// Tools whose refusal means a blow never landed on the enemy they named.
const ATTACK_TOOLS = new Set(["pc_attack", "cast_at_enemy", "pet_attack"]);

export function resolveOutcomes(
  exchanges: readonly ToolExchange[],
  live: LiveState | null,
  language: TableLanguage,
): ResolvedOutcomes {
  const attacks = new Map<string, AttackFact>();
  const creatures = new Map<string, CreatureFact>();
  const numbers = new Set<number>();
  const damageNumbers: number[] = [];
  const effectNumbers = new Set<number>();
  const spells = new Set<string>();
  const spends: ResolvedOutcomes["spends"] = [];
  const refusedTargets: string[] = [];
  const targeted = new Set<string>();
  const strikers = new Set<string>();
  const strikes = (name: unknown) => {
    const key = typeof name === "string" ? normalizeCreatureName(name, language) : "";
    if (key.length >= 3) {
      strikers.add(key);
    }
  };
  let area = false;
  let toolResultCount = 0;

  // A call carrying a declaration's parts is read part by part, each as the
  // one-part call it stands for: its target, its spell, its hit.
  const parts = exchanges.flatMap((exchange) =>
    splitParts(exchange.name, parseJsonObject(exchange.arguments) ?? {}, exchange.result).map((part) => ({ name: exchange.name, ...part })),
  );
  for (const exchange of parts) {
    const args = exchange.args;
    if (ATTACK_TOOLS.has(exchange.name) && exchange.result && "error" in exchange.result) {
      if (typeof args.targetEnemyId === "string") {
        refusedTargets.push(args.targetEnemyId);
      }
    }
    // A named spell counts as accounted for the moment its tool ran without an
    // error, whether that spent a slot, a pact slot, a resource, or nothing at
    // all (rituals and cantrips legitimately spend nothing).
    // use_reaction names the reaction spell it casts (Shield, Hellish Rebuke)
    // as its feature, and the server spends that slot; its spell argument is
    // the enemy's spell a Counterspell answers, never the party's.
    const spellArg = exchange.name === "use_reaction" ? "feature" : SPELL_ACCOUNTING_TOOLS.has(exchange.name) ? "spell" : null;
    if (spellArg) {
      const value = args[spellArg];
      const named = typeof value === "string" ? normalizeSpellName(value) : "";
      if (named && !(exchange.result && "error" in exchange.result)) {
        spells.add(named);
      }
    }
    const result = exchange.result;
    if (!result || "error" in result) {
      continue;
    }
    toolResultCount += 1;
    const spent = spentName(args);
    const characterId = args.characterId;
    if (typeof characterId === "string" && spent && !spends.some((entry) => entry.characterId === characterId && entry.name === spent)) {
      spends.push({ characterId, name: spent });
    }
    walkNumbers(result, numbers, damageNumbers);
    if (!CHECK_TOOLS.has(exchange.name)) {
      walkNumbers(result, effectNumbers, []);
    }
    walkCreatures(result, creatures, language);
    walkTargets(result, targeted, language);
    // enemy_attack's answer names only the target; the call names who swung.
    if (exchange.name === "enemy_attack") {
      strikes(live?.enemies.find((enemy) => enemy.id === args.enemyId)?.name);
    } else {
      strikes(result.attacker);
    }
    area ||= exchange.name === "aoe_damage" || Array.isArray(result.saves);
    // An opportunity attack a walk drew is said as a line, not a record
    // (opportunity.ts: "Goblin 1 takes an opportunity attack as Lament
    // Greaves pulls away and misses (8 vs AC 19)."): the walker it struck at
    // was touched, and the prose telling it is no blow nobody rolled (play
    // test 2026-12-19, a correction asked for a miss the server had rolled).
    for (const line of Array.isArray(result.opportunityAttacks) ? result.opportunityAttacks : []) {
      const walker = typeof line === "string" ? OPPORTUNITY_WALKER.exec(line)?.[1] : undefined;
      const key = walker ? normalizeCreatureName(walker, language) : "";
      if (key.length >= 3) {
        targeted.add(key);
      }
    }

    if (typeof result.hit === "boolean") {
      const display =
        typeof result.target === "string"
          ? result.target
          : typeof result.name === "string"
            ? result.name
            : "";
      const key = normalizeCreatureName(display, language);
      if (key.length >= 3) {
        // A Multiattack routine resolves several swings inside one call; when
        // they disagree, no single clause about "the blow" can be checked.
        const swings = Array.isArray(result.swings) ? result.swings : [];
        const swingOutcomes = swings
          .map((swing) =>
            swing && typeof swing === "object"
              ? (swing as Record<string, unknown>).hit
              : undefined,
          )
          .filter((value): value is boolean => typeof value === "boolean");
        const mixedSwings =
          swingOutcomes.length > 1 && swingOutcomes.some((value) => value !== swingOutcomes[0]);
        const landed = result.hit || swingOutcomes.some(Boolean);
        const existing = attacks.get(key);
        if (!existing) {
          attacks.set(key, { display, hit: result.hit, ambiguous: mixedSwings, anyHit: landed });
        } else {
          existing.ambiguous =
            existing.ambiguous ||
            mixedSwings ||
            existing.hit !== result.hit ||
            existing.display !== display;
          existing.anyHit = Boolean(existing.anyHit) || landed;
        }
      }
    }
  }

  // What the same turn rolled before this reply counts as rolled: recalling
  // it is no blow the prose made up (Qwen3.6-35B wrote "Avery has already
  // struck the goblin" after a refused second swing, was told no tool rolled
  // it, and rewrote the hit into a miss). A creature this reply's own calls
  // attacked is ruled on those alone.
  const fromReply = new Set(attacks.keys());
  for (const swing of live?.struck ?? []) {
    strikes(swing.by);
    const key = normalizeCreatureName(swing.target, language);
    if (key.length < 3 || fromReply.has(key)) {
      continue;
    }
    const existing = attacks.get(key);
    if (existing) {
      existing.ambiguous = existing.ambiguous || existing.hit !== swing.hit || existing.display !== swing.target;
      existing.anyHit = Boolean(existing.anyHit) || swing.hit;
    } else {
      attacks.set(key, { display: swing.target, hit: swing.hit, ambiguous: false, anyHit: swing.hit });
    }
    if (swing.hit && typeof swing.damage === "number") {
      numbers.add(swing.damage);
      damageNumbers.push(swing.damage);
    }
  }

  const touched = new Set([...creatures.keys(), ...attacks.keys(), ...targeted]);
  const party = new Map<string, { id: string; display: string; hp?: number; out?: boolean }>();
  for (const member of live?.party ?? []) {
    const key = normalizeCreatureName(member.name, language);
    if (key.length >= 3 && !party.has(key)) {
      party.set(key, { id: member.id, display: member.name, ...(member.hp === undefined ? {} : { hp: member.hp }), ...(member.out ? { out: true } : {}) });
    }
  }

  if (live) {
    // How many live enemies answer to each name a narrator would write: two
    // goblins make "the goblin" nobody in particular.
    const perKey = new Map<string, number>();
    for (const enemy of live.enemies) {
      const key = normalizeCreatureName(enemy.name, language);
      perKey.set(key, (perKey.get(key) ?? 0) + 1);
    }
    // A refused attack landed nothing. It is a fact about the target only
    // when no call this turn resolved an attack on it (a retried swing that
    // hit is the truth then), and when no result of the turn named the
    // target at all. A spell that asks a save answers no hit or miss
    // (cast_at_enemy's `saved`, aoe_damage's rows): a cast_at_enemy refused
    // for its arguments and then cast, or a blast sent again through
    // aoe_damage, left the refusal as the only fact, and the flames the
    // second call rolled were sent back as a blow nothing rolled, to be
    // rewritten and then cut.
    const resolvedOn = new Set(touched);
    for (const id of refusedTargets) {
      const enemy = live.enemies.find((entry) => entry.id === id);
      const key = enemy ? normalizeCreatureName(enemy.name, language) : "";
      if (enemy && key.length >= 3) {
        touched.add(key);
      }
      if (enemy && key.length >= 3 && !attacks.has(key) && !resolvedOn.has(key)) {
        attacks.set(key, { display: enemy.name, hit: false, ambiguous: (perKey.get(key) ?? 0) > 1, anyHit: false, refused: true });
      }
    }
    // The encounter's own hit points come last, so they win: they are the
    // state after every call this turn made.
    //
    // A corpse from an earlier turn does not stand in for a namesake still on
    // its feet. Sprite 2 lay dead from the round before; a mace blow on
    // Sprite 1 that no call rolled was told as a kill, and it stood, with
    // Sprite 1 alive on the board and the next player told there was nothing
    // left to shoot (live table of 2026-12-12). Both are "sprite" here, death
    // is sticky, and so the name read as a dead creature: a blow on it was a
    // blow on nobody and its death no news. Nothing this turn touched the
    // name, so whatever the prose tells of it now it tells of the one
    // standing. When a call of this turn did touch it, the dead one may be
    // this turn's kill, and both are kept as before.
    const standing = new Set(live.enemies.filter((enemy) => enemy.status === "alive").map((enemy) => normalizeCreatureName(enemy.name, language)));
    for (const enemy of live.enemies) {
      if (enemy.status !== "alive" && enemy.status !== "dead") {
        continue;
      }
      const key = normalizeCreatureName(enemy.name, language);
      if (enemy.status === "dead" && standing.has(key) && !touched.has(key)) {
        continue;
      }
      recordCreature(creatures, enemy.name, {
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        dead: enemy.status === "dead",
      }, language, false);
    }
  }

  // Two enemies whose names collapse together (Goblin 1 and Goblin 2) make
  // every claim about "the goblin" unattributable, whichever map noticed the
  // collision, so the doubt propagates both ways.
  for (const [key, creature] of creatures) {
    const attack = attacks.get(key);
    if (!attack) {
      continue;
    }
    if (creature.ambiguous) {
      attack.ambiguous = true;
    }
    if (attack.ambiguous) {
      creature.ambiguous = true;
    }
  }

  return {
    attacks,
    creatures,
    liveFight: Boolean(live?.enemies.length),
    numbers,
    damageNumbers,
    effectNumbers,
    spells,
    spends,
    toolResultCount,
    touched,
    ...(party.size ? { party } : {}),
    strikers,
    area,
    english: language === "english",
  };
}

// ---------------------------------------------------------------------------
// Part 3: ruling on what the narration claims
// ---------------------------------------------------------------------------

// The claims arrive already checked against the narration and the engine's
// refs (dm/claims-logic.ts); what follows decides, from the engine's own
// state alone, which of them contradict it.

export type Contradiction = {
  // "card": a card from the Hand no call carried out (issue 570), which goes
  // back to its player; nothing in the prose is quoted for it.
  // "hold": a grapple the prose breaks while the board keeps it.
  kind: "hit" | "miss" | "death" | "number" | "spell" | "card" | "hold";
  detail: string;
  clause: string;
  // A spell's: who the prose has casting it, so the one their player asked
  // for can be cast instead of written out (slotless-cast-logic.ts).
  cast?: { casterId: string; caster: string; spell: string };
};

// Every subset sum of the turn's damage numbers, so prose that adds two hits
// into one figure ("nine damage in all") is never called a contradiction.
// A healing figure is held to what the effects produced: a check's total of
// 8 let "healing 8 hit points" through on a short rest that healed nobody
// (#932).
function allowedNumbers(outcomes: ResolvedOutcomes, of: "damage" | "healing" = "damage"): Set<number> {
  const allowed = new Set(of === "healing" && outcomes.effectNumbers ? outcomes.effectNumbers : outcomes.numbers);
  const damage = outcomes.damageNumbers.slice(0, 6);
  for (let mask = 1; mask < 1 << damage.length; mask += 1) {
    let sum = 0;
    for (let index = 0; index < damage.length; index += 1) {
      if (mask & (1 << index)) {
        sum += damage[index];
      }
    }
    allowed.add(sum);
  }
  return allowed;
}

// Several foes under one name ("Drowned Sailor 1", "2" and "3" are all "the
// drowned sailor" to a narrator): a death or a drop told of that name was
// never ruled on, so in a fight with two of a kind nothing was checked. A
// sailor at 5 hit points "folds into the silt ... then stills. That leaves
// the burning one", and the table believed one foe was left while two stood
// (four times in three rounds of one fight, full arc run 2026-12-26). The
// claim is about the ones this turn's calls touched, or about any of them
// when it touched none: it contradicts when every one of those stands with
// hit points left. One of them dead or down may be the one meant, and a
// corpse from an earlier turn may be the one described: then nothing is
// said. Returns the standing ones as words, or null.
function namesakesStanding(creature: CreatureFact): string | null {
  const members = [...(creature.members ?? [])];
  const touched = members.filter(([, member]) => member.touched);
  const judged = touched.length ? touched : members;
  if (!judged.length || judged.some(([, member]) => member.dead || member.downed || member.hp === null || member.hp <= 0)) {
    return null;
  }
  const names = judged.map(([name, member]) => `${name} at ${member.hp}${member.maxHp === null ? "" : `/${member.maxHp}`} HP`);
  return `${names.join(" and ")} ${judged.length === 1 ? "is" : "are"}`;
}

// The claims without the blows that were never told on anyone (full arc run
// 2026-12-28): an attacker filed as the target of their own swing, somebody a
// burst did not reach filed as missed, and what a hit failed to do besides (a
// stun held off, a push that did not take) filed as the hit missing.
function toldBlows(claims: readonly NarrationClaim[], outcomes: ResolvedOutcomes): NarrationClaim[] {
  const landed = new Set(claims.flatMap((claim) => (claim.kind === "hit" ? [claim.target] : [])));
  const fighters = [...[...outcomes.creatures.values()].map((creature) => creature.display), ...[...(outcomes.party?.values() ?? [])].map((member) => member.display)];
  return claims.filter((claim) => {
    if (claim.kind !== "hit" && claim.kind !== "miss") {
      return true;
    }
    if (outcomes.english && outcomes.strikers?.has(claim.target)) {
      const display = outcomes.creatures.get(claim.target)?.display ?? outcomes.party?.get(claim.target)?.display ?? claim.target;
      if (ownSwing(claim.quote, display, fighters)) {
        return false;
      }
    }
    const attack = outcomes.attacks.get(claim.target);
    if (claim.kind === "miss" && attack?.hit && !attack.refused && landed.has(claim.target)) {
      return false;
    }
    return !(claim.kind === "miss" && !attack && outcomes.area);
  });
}

export function ruleClaims(told: readonly NarrationClaim[], outcomes: ResolvedOutcomes): Contradiction[] {
  const claims = toldBlows(told, outcomes);
  const found: Contradiction[] = [];
  const seen = new Set<string>();
  const add = (contradiction: Contradiction) => {
    const key = `${contradiction.kind}|${contradiction.detail}`;
    if (!seen.has(key)) {
      seen.add(key);
      found.push(contradiction);
    }
  };
  // A figure is only checked when the turn produced numbers or a fight is
  // running: with no ground truth there is nothing to contradict, and in a
  // fight a figure no roll produced is invented whether or not a tool ran.
  const checked = outcomes.numbers.size || outcomes.liveFight;
  const allowed = checked ? allowedNumbers(outcomes) : null;
  const allowedHealing = checked ? allowedNumbers(outcomes, "healing") : null;

  for (const claim of claims) {
    switch (claim.kind) {
      // 1. A hit claimed on a resolved miss, a miss claimed on a resolved hit.
      case "hit":
      case "miss": {
        const attack = outcomes.attacks.get(claim.target);
        if (!attack) {
          // In a fight, a blow on an enemy no tool touched this turn was
          // never rolled at all.
          const unrolled = unrolledBlowOn(claim.target, outcomes);
          if (unrolled) {
            add({ kind: claim.kind, detail: `no attack on ${unrolled} was rolled this turn, but the narration resolves one`, clause: claim.quote });
          }
          break;
        }
        // A refused attack rolled nothing: a miss told on it is a shot that
        // never happened ("Ein Pfeil pfeift durch die Luft, aber das Goblin
        // weicht aus" after the crossbow was refused, play-test 2026-12-18),
        // as a hit told on it is a blow that never landed.
        // The rewrite is told what to tell in its place. Told the refused
        // shot had MISSED, the play-test's narrator turned the hit into a
        // dodge, and a rewrite that still resolves the shot either way
        // leaves the sentence to be cut from the story.
        if (attack.refused) {
          add({
            kind: claim.kind,
            detail: `the attack on ${attack.display} was refused and nothing was rolled, but the narration resolves one; tell that it could not be made, for the reason its tool result gives, with no hit and no miss`,
            clause: claim.quote,
          });
          break;
        }
        if (attack.ambiguous) {
          // Two creatures under one name (Bandit 1 and Bandit 2), or swings
          // that disagree: the clause cannot be pinned to one roll. But when
          // nothing this turn hit any of them, a blow the prose lands on that
          // name landed on nobody (Qwen3.6-35B at Q2 wrote a stab home after
          // its swing was refused as out of reach).
          if (claim.kind === "hit" && attack.anyHit === false) {
            add({ kind: "hit", detail: `no attack on ${attack.display} hit this turn, but the narration lands one`, clause: claim.quote });
          }
          break;
        }
        if (claim.kind === "hit" && !attack.hit) {
          add({ kind: "hit", detail: `the attack on ${attack.display} MISSED, but the narration lands it`, clause: claim.quote });
        }
        if (claim.kind === "miss" && attack.hit) {
          add({ kind: "miss", detail: `the attack on ${attack.display} HIT, but the narration has it miss`, clause: claim.quote });
        }
        break;
      }
      // 2. A death or a drop claimed against live, resolved hit points.
      case "dies":
      case "downed": {
        const creature = outcomes.creatures.get(claim.target);
        // One of the party (claims-logic.ts checkClaims files them under
        // their key): down means 0 hit points on the sheet, or a condition
        // that has them unconscious.
        const member = creature ? undefined : outcomes.party?.get(claim.target);
        if (member?.hp !== undefined && member.hp > 0 && !member.out) {
          add({
            kind: "death",
            detail:
              claim.kind === "dies"
                ? `${member.display} is alive at ${member.hp} HP, but the narration kills them`
                : `${member.display} is still up at ${member.hp} HP, but the narration drops them`,
            clause: claim.quote,
          });
        }
        if (creature?.ambiguous) {
          const standing = namesakesStanding(creature);
          if (standing) {
            add({
              kind: "death",
              detail: `${standing} still up, but the narration ${claim.kind === "dies" ? "kills" : "drops"} one of them; a blow that leaves a foe standing is told as one it takes and stays up from`,
              clause: claim.quote,
            });
          }
          break;
        }
        if (!creature || creature.dead || creature.downed) {
          break;
        }
        if (creature.hp === null || creature.hp <= 0) {
          break;
        }
        const hpLabel = `${creature.hp}${creature.maxHp === null ? "" : `/${creature.maxHp}`}`;
        add({
          kind: "death",
          detail:
            claim.kind === "dies"
              ? `${creature.display} is alive at ${hpLabel} HP, but the narration kills it`
              : `${creature.display} is still up at ${hpLabel} HP, but the narration drops it`,
          clause: claim.quote,
        });
        break;
      }
      // 3. A stated damage or healing figure the engine never produced.
      case "amount":
        if (claim.of === "healing" ? allowedHealing && !allowedHealing.has(claim.value) : allowed && !allowed.has(claim.value)) {
          add({
            kind: "number",
            // The rewrite tells the harm in words: asked only to match the
            // results, it put the real figure where the wrong one stood.
            detail: `the narration states ${claim.value} ${claim.of}, which no roll this turn produced; tell the ${claim.of === "healing" ? "healing" : "harm"} in words, with no figure`,
            clause: claim.quote,
          });
        }
        break;
      // 4. A party character casting a leveled spell the turn never
      // accounted for. Enemy casters are never claims (their spells run
      // through other tools and spend nothing).
      case "cast":
        if (!outcomes.spells.has(normalizeSpellName(claim.spell))) {
          add({
            kind: "spell",
            detail: `${claim.caster} casts ${claim.spell}, but no spell slot or resource was spent for it this turn`,
            clause: claim.quote,
            ...(claim.casterId ? { cast: { casterId: claim.casterId, caster: claim.caster, spell: claim.spell } } : {}),
          });
        }
        break;
      case "fight_start":
      case "fight_end":
      case "flees":
      case "roll_ask":
        break;
    }
  }
  return found;
}

// The ground truth the claims are ruled against: the turn's tool exchanges
// and the encounter as it stands.
export function guardOutcomes(conversation: readonly GuardMessage[], live: LiveState | null, language: TableLanguage): ResolvedOutcomes {
  return resolveOutcomes(collectExchanges(conversation), live, language);
}

// The correction the model is asked to make. Kept here so the wording is
// testable without a model call.
export function buildCorrectionPrompt(contradictions: readonly Contradiction[]): string {
  const lines = contradictions
    .slice(0, 6)
    .map((entry) => `- ${entry.detail}.${entry.clause ? ` You wrote: "${entry.clause}"` : ""}`)
    .join("\n");
  return `[System] Your narration contradicts what the dice and tools actually resolved this turn. The tool results are the truth; the prose is what is wrong.
${lines}
Rewrite the whole narration so it matches the real results exactly. Keep everything else: the same scene, the same length, the same voice, the same closing beat. Change only what contradicts the results. Do not call any tool, do not mention this correction, and reply with the corrected narration only.`;
}

// ---------------------------------------------------------------------------
// Part 4: fights announced in prose alone
// ---------------------------------------------------------------------------

// The model sometimes writes the encounter it was supposed to start:
// "**Start Encounter: Ward Construct (CR 1/4)** **Enemies:** 1x ..." with no
// start_encounter call behind it. Nothing exists behind that text: no
// enemies, no initiative order, no HP, and the next player action has nothing
// to swing at. The reader reports it as a fight_start claim: an announcement,
// a call for initiative, or a stat-block style roster; never mere talk of
// fighting.
export function fightAnnounced(claims: readonly NarrationClaim[]): boolean {
  return claims.some((claim) => claim.kind === "fight_start");
}

// A call for initiative with no fight running is a fight starting, whichever
// kind the reader filed it under. Read as a roll ask, it rolled initiative for
// a fight that did not exist, and the rolls sent the turn on to narrate them,
// past the check above (gpt-oss-20b filed "Roll initiative!" as a roll ask in
// two reads of three, 2026-10-20). start_encounter rolls everyone's.
export function initiativeStartsFight(claims: readonly NarrationClaim[]): NarrationClaim[] {
  return claims.map((claim) => (claim.kind === "roll_ask" && claim.check === "initiative" ? { kind: "fight_start", quote: claim.quote } : claim));
}

// What the turn loop sends back when a fight was announced with no
// start_encounter behind it, quoting the words that read as one. The model
// may answer that nobody attacked: told only to start the fight, gpt-oss-20b
// started one over a bouncer's toll in three replays of three; with the way
// out it still started gx-1's real ambush in three of three and the toll in
// none (2026-10-20). Kept beside the other correction text so the wording is
// testable without a model call.
const FAKE_ENCOUNTER_OPENING = "[System] Your narration reads as a fight starting";

export function fakeEncounterPrompt(claims: readonly NarrationClaim[]): string {
  const quote = claims.find((claim) => claim.kind === "fight_start")?.quote ?? "";
  return `${FAKE_ENCOUNTER_OPENING}${quote ? ` ("${quote}")` : ""}, but you never called start_encounter, so no encounter exists: no enemies, no initiative, no hit points. Combat runs only on server-tracked enemies. If a fight is starting, call start_encounter now with those enemies, then narrate the fight breaking out from the tool results. If nobody has attacked anyone, call no tool and give the same narration again. Do not restate enemy counts, CR, or stat-block details in prose; the encounter panel shows the table those.`;
}

// The send-back above needs a call with tools after it. A fight the turn's
// last reply told (after the turn's calls, or after a start_encounter the
// engine refused) has none, and its foes were the prose's alone: goblins
// threw axes that rolled no die, and the next turn attacked an enemy id that
// never existed (play-test 2026-12-19, Qwen3.6-35B). The end-of-turn read of
// the narration that stands looks for such a fight unless the turn already
// sent its fight back and nothing it then called was refused: a model that
// answered nobody attacked has ruled.
export function fightStartOwed(conversation: readonly GuardMessage[]): boolean {
  const sentBack = conversation.some((message) => message.role === "user" && typeof message.content === "string" && message.content.startsWith(FAKE_ENCOUNTER_OPENING));
  return !sentBack || collectExchanges(conversation).some((exchange) => exchange.name === "start_encounter" && typeof exchange.result?.error === "string");
}

// The GM-only note the next turn reads for it (fight-told.ts
// noteUnstartedFight), whole within a fact's length (fact-logic.ts
// FACT_MAX_CHARS). Its way out is to start nothing, as fakeEncounterPrompt's
// is to tell the moment again: the reader may have read a fight into a
// threat or a standoff, and told to "leave them out" a narrator drops the
// foes from a scene they still stand in.
export const UNSTARTED_FIGHT = "Unstarted fight";

export function unstartedFightNote(claims: readonly NarrationClaim[]): string | null {
  const quote = claims.find((claim) => claim.kind === "fight_start")?.quote;
  if (quote === undefined) {
    return null;
  }
  const note = (words: string) =>
    `Your last narration started a fight ("${words}") with no start_encounter: no foe, initiative or hit points exist. If they attack, call start_encounter before you narrate it; if nobody attacks after all, start nothing and tell no blow.`;
  const room = FACT_MAX_CHARS - note("").length;
  return note(quote.length > room ? `${quote.slice(0, room - 3)}...` : quote);
}

// The other side of the same mistake: a fight the prose ends while the
// encounter runs on. A supervisor said "The exercise is stopped" and told
// the sentinel powering down, with no end_encounter behind it, and the board
// kept round 1, the player's turn and the sentinel at full hit points, after
// a reload too (issue 1316). The reader reports it as a fight_end claim: a
// fight called off, stood down, given up or fled; never a talk of stopping,
// nor a last foe killed, which the server ends itself.
export function fightEnded(claims: readonly NarrationClaim[]): boolean {
  return claims.some((claim) => claim.kind === "fight_end");
}

// What the turn loop sends back for it, quoting the words that end the
// fight. The way back is offered as well, as fakeEncounterPrompt offers it:
// a fight that is not over is told again as still on, not ended for the
// asking. A fight both sides call off is a truce, not a victory.
export function unendedFightPrompt(claims: readonly NarrationClaim[]): string {
  const quote = claims.find((claim) => claim.kind === "fight_end")?.quote ?? "";
  return `[System] Your narration ends the fight${quote ? ` ("${quote}")` : ""}, but you never called end_encounter, so the encounter is still running: the initiative order, the turn and the foes' hit points stay on the board. If the fight is over now, call end_encounter with the outcome that fits (truce when both sides stop or it is called off, enemies_fled when the foes give up or run, party_fled when the party gets away; victory only when every foe is beaten), then narrate from the result. If the fight is not over, call no tool and tell the moment again with the fight still on.`;
}

// The same for one foe: the narration runs it off into the trees while the
// board keeps its token, its hit points and its turn in the order. A claim
// names a creature key, which several foes of one kind share ("Goblin 1" and
// "Goblin 2" are both "goblin"): every foe still standing under that key is
// listed, and only the caller knows whether it may pick among them.
export type FleeingFoe = { name: string; enemyIds: string[]; quote: string };

export function fleeingFoes(claims: readonly NarrationClaim[], live: LiveState | null, language: TableLanguage): FleeingFoe[] {
  if (!live) {
    return [];
  }
  const found: FleeingFoe[] = [];
  for (const claim of claims) {
    if (claim.kind !== "flees" || found.some((entry) => normalizeCreatureName(entry.name, language) === claim.target)) {
      continue;
    }
    // Still standing: one lying at 0 hit points is knocked out, not running.
    const standing = live.enemies.filter((enemy) => enemy.status === "alive" && enemy.hp > 0 && normalizeCreatureName(enemy.name, language) === claim.target);
    if (standing.length) {
      found.push({ name: standing.length === 1 ? standing[0].name : claim.target, enemyIds: standing.map((enemy) => enemy.id), quote: claim.quote });
    }
  }
  return found;
}

// What the turn loop sends back for it. enemy_flees holds the rules (a foe
// goes on its own turn, and a blow on the way out may stop it), so the way
// back covers a refusal too.
export function unfledFoePrompt(foes: readonly FleeingFoe[]): string {
  const names = foes.map((foe) => foe.name).join(" and ");
  const quote = foes[0]?.quote ?? "";
  const many = foes.length > 1 || foes.some((foe) => foe.enemyIds.length > 1);
  return `[System] Your narration takes ${names} out of the fight${quote ? ` ("${quote}")` : ""}, but you never called enemy_flees, so ${many ? "they are" : "it is"} still on the board, with ${many ? "their turns" : "its turn"} in the initiative order. For each one leaving the fight now, call enemy_flees with its enemyId from GAME STATE, then narrate from the result: it says whether it got away (a foe goes on its own turn, and a blow on the way out may stop it). For one that stays, or that the result keeps in the fight, call no tool for it and tell the moment again with it still in the fight.`;
}

// A grapple the prose breaks while the board holds it: "The thrall's hands
// come free of Grusha's grip", then "slips free of her grip", then "staggers
// free of Grusha's grip", three narrations running, with no escape tried and
// the thrall grappled on the board the whole time (full arc run 2026-12-26).
// The reader has no claim for it, so this is read from the words, at an
// English table: a sentence that names the holder and has someone come free
// or loose of a grip, while the board still has that foe held by them after
// every call of the turn. A try, a wish or a denial breaks nothing ("strains
// to pull free of her grip", "cannot break loose"). A table in another
// language keeps what it has today.
const FREE_OF_HOLD = /\b(?:slip|break|come|came|pull|tear|twist|stagger|wrench|wriggle|rip|jerk|work|get|got|is|are)(?:s|es|ed|ing)?\s+(?:(?:itself|himself|herself|themselves|its \p{L}+|his \p{L}+|her \p{L}+)\s+)?(?:free|loose)\s+(?:of|from)\b/iu;
const NOT_FREED = /\b(?:to|tries|try|trying|tried|cannot|can't|can’t|could not|couldn't|couldn’t|fails?|failing|failed|not|never|without|unless|if|before|almost|nearly)\s+(?:\p{L}+\s+){0,2}$/iu;

export function brokenGrapples(text: string, live: LiveState | null, language: TableLanguage): Contradiction[] {
  const held = (live?.enemies ?? []).filter((enemy) => enemy.heldBy && enemy.status === "alive" && enemy.hp > 0);
  if (language !== "english" || !held.length) {
    return [];
  }
  const found: Contradiction[] = [];
  for (const sentence of text.match(/[^.!?\n]+[.!?]*/g) ?? []) {
    const freed = FREE_OF_HOLD.exec(sentence);
    if (!freed || NOT_FREED.test(sentence.slice(0, freed.index)) || /["\u201c\u201d\u00ab\u00bb]/.test(sentence)) {
      continue;
    }
    const prose = textKey(sentence);
    const grip = held.find((enemy) => words(enemy.heldBy ?? "").some((name) => name.length >= 3 && prose.split(" ").includes(textKey(name))));
    if (grip && !found.some((entry) => entry.clause === sentence.trim())) {
      found.push({
        kind: "hold",
        detail: `${grip.name} is still grappled by ${grip.heldBy} on the board and no escape was rolled this turn, but the narration has it come free; tell it still held`,
        clause: sentence.trim(),
      });
    }
  }
  return found;
}

// A foe told as held that nothing holds (full arc run 2026-12-28, #60): the
// Curator threw Ode's Hold Monster off, and a turn later "the hold took after
// all" and "a held creature does not swing"; a Hypnotic Pattern nobody failed
// against "catches two of the soldiers' eyes and holds them". The table then
// leaves alone a foe that is free to act. Read from the words, as a broken
// grapple is, at an English table, and only while no foe standing has any
// condition that could be meant: with one held, whose it is stays the
// narration's to say. A pause is no condition ("stands frozen for a breath").
const STILL_HELD = new RegExp(
  [
    "\\bthe hold (?:took|takes|has taken)\\b",
    "\\ba held (?:creature|foe|thing|man|woman)\\b",
    "\\b(?:stands?|is|are|remains?|lies|still|left|sits?) (?:still )?(?:frozen|held fast|paraly[sz]ed|stunned|asleep|spellbound|transfixed)\\b(?! (?:for|by surprise|at the))",
    "\\beyes?\\b[^.!?\\n]{0,30}\\bholds? (?:them|him|her|it)\\b",
  ].join("|"),
  "iu",
);
const NOT_HELD = /\b(?:not|no longer|never|isn['’]t|aren['’]t|as if|as though|like|if|until|unless|almost|nearly|no)\b/iu;

const FOE_WORDS: ReadonlySet<string> = new Set("he she it they him her them one two three both all creature creatures foe foes enemy enemies figure figures beast beasts monster monsters soldier soldiers man men woman women guard guards".split(" "));

export function foesHeldInWords(text: string, live: LiveState | null, language: TableLanguage): Contradiction[] {
  const standing = (live?.enemies ?? []).filter((enemy) => enemy.status === "alive" && enemy.hp > 0);
  if (language !== "english" || !standing.length || standing.some((enemy) => enemy.bound || enemy.heldBy)) {
    return [];
  }
  const foes = standing.flatMap((enemy) => words(enemy.name).filter((name) => name.length >= 3)).map(textKey).filter((name) => name !== "the");
  const party = (live?.party ?? []).flatMap((member) => words(member.name).filter((name) => name.length >= 3).slice(0, 1)).map(textKey);
  const found: Contradiction[] = [];
  for (const sentence of text.match(/[^.!?\n]+[.!?]*/g) ?? []) {
    const held = STILL_HELD.exec(sentence);
    if (!held || /["\u201c\u201d\u00ab\u00bb]/.test(sentence)) {
      continue;
    }
    // Whoever the clause is about: one of the party is not a foe held.
    const clause = sentence.slice(0, held.index).split(/[,;:\u2014]/).at(-1) ?? "";
    // "The lake is frozen" and "the village is still asleep" are the scene's:
    // a state told of something has to be told of a foe, by a word of its name
    // or by a word that stands for one.
    const about = textKey(clause.trim() ? clause : sentence.slice(0, held.index)).split(" ");
    if (/^(?:stands?|is|are|remains?|lies|still|left|sits?)\b/i.test(held[0]) && !about.some((word) => FOE_WORDS.has(word) || foes.some((name) => word.startsWith(name)))) {
      continue;
    }
    if (NOT_HELD.test(clause) || party.some((name) => textKey(clause).split(" ").includes(name))) {
      continue;
    }
    found.push({
      kind: "hold",
      detail: "no foe on the board is held, stunned, paralyzed or asleep, but the narration has one so; tell them free to move and act",
      clause: sentence.trim(),
    });
  }
  return found.slice(0, 2);
}

// ---------------------------------------------------------------------------
// Part 5: blows landed in prose alone
// ---------------------------------------------------------------------------

// A whole number standing on its own, never a piece of an id or of dice
// notation ("2d6", "a8b1-...") or of a word in any script.
const BARE_NUMBER = new RegExp(`(?<![${WORD_CHAR}_.-])\\d{1,3}(?![${WORD_CHAR}_-])`, "gu");

// The model sometimes resolves a blow it was supposed to ask for: "The
// Resonance Weaver attacks Alden with Resonance Blast. Hit! 8 damage." with
// no attack call behind it (issue 91). Nothing happened: the sheet keeps its
// hit points, and the fight that follows contradicts its own opening. The
// ruling above is no help outside a fight, where it has no ground truth to
// hold the figure against. This is narrower and comes earlier: a damage or
// healing figure on a turn whose tools rolled none, that nothing the model
// was shown carries either (a table note for a blow the server dealt itself,
// an earlier line being recalled). Returns the claim's quote, or null.
export function unrolledFigure(
  claims: readonly NarrationClaim[],
  conversation: readonly GuardMessage[],
  language: TableLanguage,
  // The damage the same turn rolled before this reply (earlierFigures).
  earlier: readonly number[] = [],
): string | null {
  const outcomes = resolveOutcomes(collectExchanges(conversation), null, language);
  // The turn rolled damage: a figure that misquotes it is the rewrite's to
  // fix, and sending the model back to the tools would land the blow twice.
  if (outcomes.damageNumbers.length) {
    return null;
  }
  const shown = new Set([...outcomes.numbers, ...earlier]);
  for (const message of conversation) {
    // The game state is no table note: its numbers (hit points, the last
    // rolls) are not figures the turn dealt, wherever a chat model reads it
    // (src/lib/dm/prompt.ts momentAfterHistory and stateAfterRules). Nor are
    // the fight's rules, in their own message or the mid-turn note, or the
    // distances the table-language note converts.
    if (
      message.role === "system" ||
      typeof message.content !== "string" ||
      isLanguageNote(message) ||
      message.content.startsWith(THIS_MOMENT_HEADING) ||
      message.content.startsWith(THIS_ROUND_HEADING) ||
      message.content.startsWith(RIGHT_NOW_HEADING) ||
      message.content.startsWith(THIS_TURN_HEADING) ||
      message.content.startsWith(THIS_FIGHT_HEADING) ||
      message.content.startsWith(FIGHT_BEGUN_NOTE)
    ) {
      continue;
    }
    for (const match of message.content.matchAll(BARE_NUMBER)) {
      shown.add(Number(match[0]));
    }
  }
  for (const claim of claims) {
    if (claim.kind === "amount" && !shown.has(claim.value)) {
      return claim.quote;
    }
  }
  return null;
}

// The damage figures the acting combatant's turn landed before this reply.
export function earlierFigures(live: LiveState | null): number[] {
  return (live?.struck ?? []).flatMap((swing) => (swing.hit && typeof swing.damage === "number" ? [swing.damage] : []));
}

// What the turn loop sends back for it. Kept beside the other correction
// text so the wording is testable without a model call.
// The enemy a hit or a miss names, when a fight runs and nothing this turn
// touched it: the prose resolved an attack no tool rolled (the default local
// model, asked to stab a bandit, wrote the stab landing and a second
// character's blow besides). Names are keyed the way the guard keys them, so
// Bandit 1 and Bandit 2 are both "bandit": a blow on one is unrolled only
// when the turn touched none of them, whichever the prose meant. Null when it
// touched one, when the creature is dead, or when no fight runs.
// A party fighter counts the same way (issue 931): an enemy's blow on the hero
// that no enemy call this turn made was told from the round before.
function unrolledBlowOn(target: string, outcomes: ResolvedOutcomes): string | null {
  if (!outcomes.liveFight || !outcomes.touched || outcomes.touched.has(target)) {
    return null;
  }
  const creature = outcomes.creatures.get(target);
  if (creature && !creature.dead) {
    return creature.display;
  }
  return outcomes.party?.get(target)?.display ?? null;
}

// The first blow the prose alone resolved, and whether it fell on one of the
// party (an enemy's blow, whose tool is enemy_attack) rather than on a foe.
export function unrolledBlowAt(claims: readonly NarrationClaim[], outcomes: ResolvedOutcomes): { quote: string; onParty: boolean } | null {
  for (const claim of toldBlows(claims, outcomes)) {
    if ((claim.kind === "hit" || claim.kind === "miss") && !outcomes.attacks.has(claim.target) && unrolledBlowOn(claim.target, outcomes)) {
      return { quote: claim.quote, onParty: !outcomes.creatures.has(claim.target) && Boolean(outcomes.party?.has(claim.target)) };
    }
  }
  return null;
}

export function unrolledBlow(claims: readonly NarrationClaim[], outcomes: ResolvedOutcomes): string | null {
  return unrolledBlowAt(claims, outcomes)?.quote ?? null;
}

// The first cast the reply narrates that no call this turn paid for, read
// in the loop so the spell can still be cast (issue 570,
// slotless-cast-logic.ts).
export function unpaidCast(claims: readonly NarrationClaim[], outcomes: ResolvedOutcomes): { caster: string; casterId: string; spell: string; quote: string } | null {
  for (const claim of claims) {
    if (claim.kind === "cast" && claim.casterId && !outcomes.spells.has(normalizeSpellName(claim.spell))) {
      return { caster: claim.caster, casterId: claim.casterId, spell: claim.spell, quote: claim.quote };
    }
  }
  return null;
}

// The deeds the reply settles for a party character whom no check of this
// turn rolled: the hero's sneak back into the searched camp, let
// through with no Stealth roll (issue 1226). Any check the turn made for
// that character counts as the one that decided it, whatever its skill, so
// a reply that tells a roll's result is never sent back for it. But only a
// check that could decide it: a Perception roll cleared the same hero's climb
// and a lore check the lie told beside it (epic run 2027-01-01, #6). A deed of
// the body is decided by a check of the body, a tool's or a bare ability's;
// a lie by a word's. `recent`: the checks of the last turns. A lie, a paper or
// a disguise rolled once holds until something changes: what passed at the
// gangway is not rolled again on the deck. A blow struck out of a fight (issue
// 1687) is decided as well by a fight the turn has fought (`fought`), whose
// dice the checks above are not. Each hero's first, and none told in the words
// of one before it: a party that slips past together is sent back once.
export function uncheckedAttempts(
  claims: readonly NarrationClaim[],
  made: readonly (Pick<MadeRoll, "characterId" | "kind"> & { skill?: string | null })[],
  fought = false,
  recent: readonly { characterId: string; skill?: string | null }[] = [],
): SettledDeed[] {
  const owed: SettledDeed[] = [];
  for (const claim of claims) {
    if (
      claim.kind === "settled" &&
      !(claim.skill === "attack" && fought) &&
      !made.some((roll) => roll.characterId === claim.character && roll.kind !== "initiative" && decides(roll.skill ?? null, claim.skill)) &&
      !(claim.skill === "deception" && recent.some((roll) => roll.characterId === claim.character && roll.skill === "deception")) &&
      !owed.some((other) => other.character === claim.character || other.quote === claim.quote)
    ) {
      owed.push(claim);
    }
  }
  return owed;
}

type SettledDeed = Extract<NarrationClaim, { kind: "settled" }>;

const WORD_SKILLS: ReadonlySet<string> = new Set(["deception", "persuasion", "intimidation", "performance"]);
// The checks that settle nothing the body does: what someone notices, knows or
// says.
const MIND_SKILLS: ReadonlySet<string> = new Set(["perception", "investigation", "insight", "arcana", "history", "nature", "religion", "medicine", ...WORD_SKILLS]);

function decides(rolled: string | null, deed: string): boolean {
  return rolled === null || deed === "attack" || (deed === "deception" ? WORD_SKILLS.has(rolled) || rolled === "sleight_of_hand" : !MIND_SKILLS.has(rolled));
}

// The calls that hurt or bind someone by the engine's own rules: a blow told
// beside one of them is that call's result.
const BLOW_CALLS: ReadonlySet<string> = new Set(["start_encounter", "end_encounter", "pc_attack", "cast_at_enemy", "aoe_damage", "apply_damage", "use_spell_slot", "cast_buff", "use_item"]);

export function struckByCall(conversation: readonly GuardMessage[]): boolean {
  return collectExchanges(conversation).some((exchange) => BLOW_CALLS.has(exchange.name) && exchange.result !== null && exchange.result.error === undefined);
}

// The way out when the deed truly could not fail is to tell it again as it
// was: a GM may let the certain happen with no roll.
export function uncheckedAttemptPrompt(attempt: Extract<NarrationClaim, { kind: "settled" }>): string {
  if (attempt.skill === "attack") {
    return `[System] Your narration settles ${attempt.name}'s attack ("${attempt.quote}") with no fight and no roll, so nothing has decided it yet. If the one attacked could fight back, dodge or get away, call start_encounter now with them as the enemy (ambush "party" when they never saw it coming), then resolve the attack with pc_attack for ${attempt.name} (characterId ${attempt.character}) when it is their turn, and narrate only what the results say. Keep to the attack the player declared: never make a killing blow a capture, or put words in their character's mouth. If their target truly could do nothing (bound, asleep, held fast at the blade), tell the moment again as it was.`;
  }
  if (attempt.skill === "deception") {
    return `[System] Your narration settles ${attempt.name}'s deceit with no check this turn ("${attempt.quote}"), so nothing has decided it yet. If the one it was meant for could doubt it and something hangs on it, call social_check with characterId ${attempt.character}, that person and approach "deceive" (or request_roll for ${attempt.name} with the forgery or disguise kit as its tool, or skill deception, where nobody is tracked), then narrate what the check decides. It is rolled once: while nothing changes, the same story, paper or costume is not rolled again. If nobody had a reason to doubt it, tell the moment again as it was.`;
  }
  const watched = attempt.skill === "stealth" ? " with againstMonster naming who watches and no dc (the server rolls their Perception)" : " with a difficulty";
  return `[System] Your narration tells ${attempt.name}'s attempt with no check this turn ("${attempt.quote}"), so nothing has decided it yet. If it could go either way (someone could see or hear them, a fall, a lock or a foe could stop them), call request_roll for ${attempt.name}: characterId ${attempt.character}, kind skill_check, skill ${attempt.skill} (or the skill the try truly takes)${watched}, then narrate what the check decides. check_notice does not decide it: that tests what the party notices. If nothing could have stopped it, tell the moment again as it was.`;
}

// Whether a turn moved the party: a move_party that ran and was not refused,
// or one the reply being read sends. An arrival told beside it is the map's.
export function movedParty(conversation: readonly GuardMessage[], sending: ReadonlyArray<{ name: string }> = []): boolean {
  return (
    sending.some((call) => call.name === "move_party") ||
    collectExchanges(conversation).some((exchange) => exchange.name === "move_party" && exchange.result !== null && exchange.result.error === undefined)
  );
}

// The first arrival the narration told while nothing moved the party: only
// asked of a reply when the turn made no move and can still make one
// (claims.ts readReply arrival), so any such claim is owed a move_party.
export function unmovedArrival(claims: readonly NarrationClaim[]): Extract<NarrationClaim, { kind: "arrived" }> | null {
  return claims.find((claim): claim is Extract<NarrationClaim, { kind: "arrived" }> => claim.kind === "arrived") ?? null;
}

// The party told across the brook to the pasture with no move_party stayed at
// the signpost on the map, before and after a reload (issue 1315). The way out
// when they are not there yet, or the place is part of where they stand, is
// to tell the moment again without the arrival.
// A place of another realm (issue 1352) is reached by a crossing, never by
// move_party, which refuses it: the way out named there is travel with `to`,
// which runs the voyage's days and lands the party when they are done.
export function unmovedArrivalPrompt(
  arrival: Extract<NarrationClaim, { kind: "arrived" }>,
  here: string,
  across: { place: string; realm: string } | null = null,
  // Whether the telling stays on the table while the move is made (turn.ts
  // `booking`), so that nothing is asked for but the call.
  stands = false,
): string {
  if (across) {
    return `[System] Your narration has the party arrive at ${across.place} ("${arrival.quote}"), but nothing moved them: the map still has them at ${here}, and ${across.place} lies in ${across.realm}, another realm. move_party cannot take them there. If they set out, call travel with to "${across.place}", which runs the crossing's days and lands them only when it is done, then narrate from its result. If they are not there yet, tell the moment again as it is, without the arrival.`;
  }
  const named = arrival.place ? ` (${arrival.place})` : "";
  return `[System] Your narration has the party arrive somewhere new ("${arrival.quote}"), but nothing moved them: the map still has them at ${here}, so the map and the story disagree. If they did get there, call move_party with the place's name${named} (characterIds for only those who went, when the party splits up)${stands ? ": the table keeps your narration as it is, so write nothing beside the call" : ", then narrate the arrival from its result"}. If they are not there yet (still on the way, held up, turned back), or the place is only a part of ${here}, tell the moment again as it is, without the arrival.`;
}

// The send-back above needs a call with tools after it. An arrival the turn's
// last narration told has none, and neither has one told after the turn's one
// send-back was spent: the party rowed out onto the lake, walked back to the
// ferry house and went down to the scriptorium stairs in the story while the
// map kept them where they had been, through a night's rest and a chapter
// (full arc run 2026-12-26). The narration that stands is read for it at the
// end of the turn (narration-guard.ts) and the next turn's GM reads this
// note, as for a fight the story started (unstartedFightNote). The server
// does not make the move itself: a place only seen, misread as reached, would
// put the whole party on a wrong map. Whole within a fact's length.
export const UNMOVED_ARRIVAL = "Unmoved arrival from";

export function unmovedArrivalNote(arrival: Extract<NarrationClaim, { kind: "arrived" }>, here: string): string {
  const note = (words: string) =>
    `Your last narration had the party reach ${arrival.place || "a new place"} ("${words}"), but nothing moved them: the map still has them at ${here}. If they are there, call move_party with that place before anything else; if they are not, tell it so and leave the map.`;
  const room = FACT_MAX_CHARS - note("").length;
  return note(arrival.quote.length > room ? `${arrival.quote.slice(0, Math.max(0, room - 3))}...` : arrival.quote);
}

// The tools that pass the time a rest or an hour takes: a call that ran and
// was not refused, or one the reply being read sends. A rest or hours told
// beside one of them are the clock's.
const CLOCK_TOOLS: ReadonlySet<string> = new Set(["take_rest", "pass_time", "travel"]);
export function passedTime(conversation: readonly GuardMessage[], sending: ReadonlyArray<{ name: string }> = []): boolean {
  return (
    sending.some((call) => CLOCK_TOOLS.has(call.name)) ||
    collectExchanges(conversation).some((exchange) => CLOCK_TOOLS.has(exchange.name) && exchange.result !== null && exchange.result.error === undefined)
  );
}

// The first rest or hours the narration told with no clock behind them:
// only asked of a reply when the turn moved no clock and still can
// (claims.ts readReply clock), so either is owed a tool.
export function untoldTime(claims: readonly NarrationClaim[]): Extract<NarrationClaim, { kind: "rested" | "elapsed" }> | null {
  return claims.find((claim): claim is Extract<NarrationClaim, { kind: "rested" | "elapsed" }> => claim.kind === "rested" || claim.kind === "elapsed") ?? null;
}

// A night slept in the prose alone gives back no hit points, hit dice or
// slots and leaves the sky at its hour; hours waited in it run no effect
// out and bring no dusk. The way out when it did not happen is to tell the
// moment again without it, as an arrival with no move is (issue 1315).
export function untoldTimePrompt(claim: Extract<NarrationClaim, { kind: "rested" | "elapsed" }>): string {
  if (claim.kind === "rested") {
    return `[System] Your narration has the party take a ${claim.rest} rest ("${claim.quote}"), but no take_rest ran: no one regained hit points, hit dice or spell slots and the clock has not moved, so the sheets and the sky disagree with the story. If they do rest, call take_rest with kind ${claim.rest}, then narrate the rest from its result. If the rest has not happened (only planned, cut short, or not yet begun), tell the moment again as it is, without it.`;
  }
  const span = claim.hours === 1 ? "an hour" : `about ${claim.hours} hours`;
  return `[System] Your narration lets ${span} pass ("${claim.quote}"), but nothing moved the clock, so the hour, the sky and every timed effect disagree with the story. If that time did pass, call pass_time (amount ${claim.hours}, unit hours), or travel for a march on the road, or take_rest for a night's sleep, then narrate from its result. If less time passed, tell the moment again without it.`;
}

export function unrolledBlowPrompt(clause: string): string {
  return `[System] Your narration resolves an attack that no tool rolled this turn ("${clause}"), so it has not happened: no dice were rolled and no hit points changed. Resolve only the attack the acting player declared, with its tool, and narrate from the result: pc_attack with their characterId and one entry in attacks per attack, each with its targetEnemyId and weapon (approach true when they close in on a target out of reach), cast_at_enemy for a spell; an enemy acts only on its own turn, through enemy_attack. Never act for a character whose player has not declared an action. If the attack cannot happen yet (out of reach, not their turn), say so instead of resolving it.`;
}

// An enemy's blow on one of the party that no enemy call rolled: in the turn
// of issue 931 the guard's enemy_attack was refused out of turn, end_turn then
// handed the guard over, and the model wrote the guard hitting the hero for
// last round's 6 with no call at all. The hand-off lets enemy_attack through
// (enemy-turn-order.ts), so the way out is that call, or no word of the turn.
export function unrolledEnemyBlowPrompt(clause: string): string {
  return `[System] Your narration resolves an enemy's attack on the party that no tool rolled this turn ("${clause}"), so it has not happened: no dice were rolled and no hit points changed, and a blow from an earlier round is not new. Call enemy_attack for the enemy end_turn handed you, then narrate from its result; otherwise leave its turn out. Never state a hit or a miss the server did not return, and never a figure.`;
}

export function unrolledDamagePrompt(clause: string): string {
  return `[System] Your narration states a damage or healing figure that no tool rolled this turn ("${clause}"), so it has not happened: no hit points changed, and the sheets the table reads do not show it. If that blow belongs in the story, resolve it now with its tool and narrate from the result: start_encounter first when no fight is running, then the attack or spell tool on the turn of whoever acts; apply_hazard or apply_damage for a trap, a fall or anything outside a fight. Otherwise write the moment again without it. Never state a hit or a miss the server did not return, and never a figure.`;
}
