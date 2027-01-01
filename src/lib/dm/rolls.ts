import { idMeant } from "@/lib/dm/id-copy-logic";
import type { LentRoll } from "@/lib/srd/genre-a-lent";
import { GLIB_NOTE, glibFloor } from "@/lib/srd/glib-tongue";
import { juryRigged } from "@/lib/dm/genre-cc-a-fixer";
import { partyKeen } from "@/lib/dm/party-traits-logic";
import { listedAgainst, named } from "@/lib/dm/roll-about";
import { LUCK_SPEND, computeAbilityScore, INSPIRATION_SPEND, toolProficiencyBonus } from "@/lib/dm/roll-riders";
import { saveAuraRiders, type GenreSaveAura } from "@/lib/dm/genre-b-aura-logic";
import { luckPointsLeft } from "@/lib/srd/class-resources";
import { featCheckRider } from "@/lib/srd/feat-combat";
import { dimLightSpares } from "@/lib/dm/dim-sight";
import { d20Expression, type Advantage } from "@/lib/dice";
import {
  exhaustionRollState,
  mergeAdvantage,
  rollDerivation,
  wearsHeavyArmor,
} from "@/lib/dm/condition-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { heldHelp } from "@/lib/dm/help-logic";
import { encumbranceCovers, encumbranceFor } from "@/lib/srd/encumbrance";
import { authoredCarryFactor } from "@/lib/srd/carry-jump-effects";
import { purseCoins } from "@/lib/srd/currency";
import { conditionRollRiders } from "@/lib/srd/condition-effects";
import {
  defenseRiders,
  halfProficiencyBonus,
  hasHalflingLuck,
} from "@/lib/srd/feature-effects";
import { strengthCheckFloor } from "@/lib/srd/trait-rules";
import { rollFeatureRiders } from "@/lib/dm/roll-feature-riders";
import type { RollArgs } from "@/lib/dm/roll-args";
import { DM_TOOL_NAME_PATTERN, invokeToolCallRegex, toolTextRegex, withoutIdArguments, withoutServerLines, withoutTokenCalls, xmlToolCallRegex } from "@/lib/dm/tool-text";
import { findTokenCalls } from "@/lib/dm/token-calls";
import { MORE_TOOLS } from "@/lib/dm/tool-profiles";
import { acBreakdownFor, computeSheetDerived, findSkill, SRD_SKILLS } from "@/lib/srd";
import { CALCULATED_ANSWER, calculatedAnswer } from "@/lib/dm/genre-gb-calculated";
import { squash, withoutSentences, type NarrationClaim } from "@/lib/dm/claims-logic";
import { collectExchanges, type GuardMessage } from "@/lib/dm/engine-boundary";
import { normalizeAbility } from "@/lib/dm/arg-coerce";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { Light } from "@/lib/dm/notice-logic";
import type { StreamedToolCall } from "@/lib/model-client";
import { senseCheckFailure } from "@/lib/srd/sense-checks";
import { sightRotPenalty } from "@/lib/srd/afflictions";
import { unknownRef, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { namesRoll } from "@/lib/dm/asked-check-logic";
import { askedParts, checkParts, deathSaveParts, initiativeParts, rollAbility, rollSkill, type RollParts, type RollSaid } from "@/lib/roll-parts";
import type { StoredRoll } from "@/lib/db/rolls";
import { authoredCheckFloor } from "@/lib/srd/authored-effects-more";
import { authoredCheckSwap } from "@/lib/srd/authored-effects";
import { tranceResolved } from "@/lib/dm/ar-ws-trance-floor";
import { horrorCheckRider } from "@/lib/srd/genre-a-horror-holds";

export { rollArgsSchema, rollDcFor, type RollArgs } from "@/lib/dm/roll-args";

export type ParsedToolCall = {
  id?: string;
  name: string;
  rawArguments: string;
};

export function extractToolCalls(toolCalls: unknown): ParsedToolCall[] {
  if (!Array.isArray(toolCalls)) {
    return [];
  }
  const parsed: ParsedToolCall[] = [];
  for (const call of toolCalls) {
    const raw = call as StreamedToolCall & { function?: { name?: unknown; arguments?: unknown } };
    const name = typeof raw?.function?.name === "string" ? raw.function.name : "";
    if (!name) {
      continue;
    }
    const args =
      typeof raw.function?.arguments === "string"
        ? raw.function.arguments
        : JSON.stringify(raw.function?.arguments ?? {});
    parsed.push({ id: typeof raw.id === "string" ? raw.id : undefined, name, rawArguments: args });
  }
  return parsed;
}

// Parses "key=value key2=value with spaces" bodies from leaked textual tool
// calls. Values run until the next "key=" boundary; bare ints and booleans
// are coerced so the results satisfy the tools' JSON schemas.
function parseKeyValueArgs(body: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const boundaries = [...body.matchAll(/(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)=/g)];
  for (let index = 0; index < boundaries.length; index += 1) {
    const match = boundaries[index];
    const start = match.index! + match[0].length;
    const end = index + 1 < boundaries.length ? boundaries[index + 1].index! : body.length;
    const key = match[1];
    let value = body.slice(start, end).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (/^-?\d+$/.test(value)) {
      args[key] = Number(value);
    } else if (value === "true" || value === "false") {
      args[key] = value === "true";
    } else {
      args[key] = value;
    }
  }
  return args;
}

const KNOWN_TOOL_NAMES = new Set(DM_TOOL_NAME_PATTERN.split("|"));

// Coerce a leaked parameter value the way the tools' JSON schemas expect:
// bare ints and booleans, JSON for array/object payloads, else the string.
function coerceLeakValue(raw: string): unknown {
  const value = raw.trim();
  if (/^-?\d+$/.test(value)) {
    return Number(value);
  }
  if (value === "true" || value === "false") {
    return value === "true";
  }
  if (value.startsWith("[") || value.startsWith("{")) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

// The Anthropic-style dialect an agent program writes as text is read from
// prose, not called (issue 794). Only a call that hands the floor over and
// changes nothing in the game runs from it: damage, gold or conditions
// written this way are stripped and never applied, and widening this list is
// a decision of its own.
const INVOKE_TEXT_TOOLS: ReadonlySet<string> = new Set(["request_player_input"]);

// qwen3.6's chat template instructs the model to emit tool calls in an XML
// dialect: <tool_call><function=name><parameter=key>value</parameter>...
// </function></tool_call>. llama-server normally extracts these into
// structured tool_calls, but its parser intermittently misses and the raw
// XML lands in message content. Since this is the model's DOCUMENTED
// format, parse it deterministically here: matched blocks become synthetic
// calls, all tags are stripped from the narration, and unknown tool names
// are stripped but never dispatched. A JSON body inside <tool_call>
// ({"name":...,"arguments":{...}}, the older Qwen dialect) is also accepted.
// The Anthropic-style dialect is parsed here too, under INVOKE_TEXT_TOOLS.
// So is a call in control tokens (token-calls.ts, issue 1581), Gemma's own
// format as this one is Qwen's, so any known tool runs from it.
export function salvageXmlToolCalls(reply: string): {
  text: string;
  calls: ParsedToolCall[];
} {
  const tokenCalls = reply ? findTokenCalls(reply) : [];
  const text = reply ? withoutTokenCalls(reply) : reply;
  if (text === reply && (!text || (!/<\/?(?:tool_call|function[=>]|parameter=)/i.test(text) && !invokeToolCallRegex().test(text)))) {
    return { text, calls: [] };
  }
  const calls: ParsedToolCall[] = [];

  const addCall = (name: string, args: Record<string, unknown>) => {
    // more_tools opens the rest of a small window's tools. It is no tool of
    // the game's, so the names a story is searched for do not hold it.
    if (!KNOWN_TOOL_NAMES.has(name) && name !== MORE_TOOLS) {
      return;
    }
    calls.push({
      id: `xml-salvaged-${calls.length}`,
      name,
      rawArguments: JSON.stringify(args),
    });
  };

  for (const call of tokenCalls) {
    if (call.args) {
      addCall(call.tool, call.args);
    }
  }

  const parseFunctionBlocks = (block: string) => {
    const functionRe = /<function=([^>\s]+)>([\s\S]*?)(?:<\/function>|$)/gi;
    let fn: RegExpExecArray | null;
    while ((fn = functionRe.exec(block))) {
      const args: Record<string, unknown> = {};
      const paramRe = /<parameter=([^>\s]+)>([\s\S]*?)(?:<\/parameter>|(?=<parameter=)|$)/gi;
      let param: RegExpExecArray | null;
      while ((param = paramRe.exec(fn[2]))) {
        args[param[1]] = coerceLeakValue(param[2]);
      }
      addCall(fn[1], args);
    }
  };

  const blockRe = /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/gi;
  let block: RegExpExecArray | null;
  let sawWrappedFunction = false;
  while ((block = blockRe.exec(text))) {
    const body = block[1];
    if (body.includes("<function=")) {
      sawWrappedFunction = true;
      parseFunctionBlocks(body);
      continue;
    }
    // JSON dialect: {"name": "...", "arguments": {...}}.
    const jsonStart = body.indexOf("{");
    if (jsonStart >= 0) {
      try {
        const parsed = JSON.parse(body.slice(jsonStart).trim()) as {
          name?: unknown;
          arguments?: unknown;
        };
        if (typeof parsed.name === "string") {
          addCall(
            parsed.name,
            parsed.arguments && typeof parsed.arguments === "object"
              ? (parsed.arguments as Record<string, unknown>)
              : {},
          );
        }
      } catch {
        // Malformed JSON body: strip it below, dispatch nothing.
      }
    }
  }
  // Bare <function=...> blocks outside any <tool_call> wrapper.
  if (!sawWrappedFunction && !text.includes("<tool_call")) {
    parseFunctionBlocks(text);
  }

  // Only a block that closed: a call cut off mid-argument is not one to act on.
  const invokeRe = /<(?:[\w-]+:)?invoke\s+name\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?invoke\s*>/gi;
  for (const invoke of text.matchAll(invokeRe)) {
    // The harness shows its tools as mcp__odm__name or odm_name (harness/render.ts).
    const name = invoke[1].replace(/^(?:mcp__.+?__|odm_)/, "");
    if (!INVOKE_TEXT_TOOLS.has(name)) {
      continue;
    }
    const args: Record<string, unknown> = {};
    const paramRe = /<(?:[\w-]+:)?parameter\s+name\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)(?:<\/(?:[\w-]+:)?parameter\s*>|(?=<(?:[\w-]+:)?parameter\s)|$)/gi;
    for (const param of invoke[2].matchAll(paramRe)) {
      args[param[1]] = coerceLeakValue(param[2]);
    }
    addCall(name, args);
  }

  const cleaned = text
    .replace(xmlToolCallRegex(), "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: cleaned, calls };
}

// Some models emit tool calls as literal narration text instead of
// structured tool_calls, e.g. "[request_roll characterId=... kind=custom
// expression=1d20+3 reason=...]". Salvage them: strip the bracket text from
// the narration and return synthetic calls that run through the normal tool
// pipeline, so dice actually roll instead of raw brackets reaching players.
export function salvageTextualToolCalls(text: string): {
  text: string;
  calls: ParsedToolCall[];
} {
  if (!text) {
    return { text, calls: [] };
  }
  const calls: ParsedToolCall[] = [];
  // A card line copied into the reply goes first (issue 900), and every other
  // line of the server's: it names a tool and its arguments in words, and is
  // neither a call to run nor the story, so the claims reader must not find a
  // blow or a roll in it either. The ids it leaves go once the calls are read.
  const read = withoutServerLines(text)
    .replace(toolTextRegex(), (_match, name: string, body: string) => {
      const args = parseKeyValueArgs(body);
      if (Object.keys(args).length) {
        calls.push({
          id: `salvaged-${calls.length}`,
          name,
          rawArguments: JSON.stringify(args),
        });
      }
      return "";
    });
  const cleaned = withoutIdArguments(read).replace(/[ \t]{2,}/g, " ").trim();
  return { text: cleaned, calls };
}

const CHECK_KIND = {
  skill: "skill_check",
  ability: "ability_check",
  save: "saving_throw",
  initiative: "initiative",
} as const;

// Sentences like "**Avery, make an Intelligence (Investigation) check,
// DC 15.**" are the model asking for dice in prose instead of calling
// request_roll (a residual qwen failure the bracket salvage cannot catch:
// there is no bracket to find). The claims reader (src/lib/dm/claims.ts)
// reads them as roll_ask claims in any language; each becomes a synthetic
// request_roll call for its character, or every character for "all", and
// the sentence holding it is stripped: the roll card carries the ask.
//
// Never a roll this turn already made (issue 1193). The reply that tells a
// roll's result ("Her Wisdom (Insight) check comes up 5") was read as asking
// it again, in German and in English, by gpt-oss-20b at temperature 0: the
// Insight check was rolled a second time, a Wisdom save nobody asked for
// came with it, and the telling of the first result was dropped for theirs.
// So an ask for the same roll of the same character as one the turn made
// (made), or whose words hold that character's total, rolls nothing and its
// sentence stays in the story. One sentence asks one roll of a character.
export function rollAsksFromClaims(
  text: string,
  claims: readonly NarrationClaim[],
  sheets: readonly CharacterSheet[],
  made: readonly MadeRoll[] = [],
  // Rolls of earlier turns the prompt still lists as recent: words that hold
  // one's total tell it again and ask nothing (audit 2026-12-06, E2: last
  // turn's Insight 5, told as "With a 5 on her Insight check", rolled
  // Insight again). Held to the told total alone, never to being the same
  // roll, so a fresh attempt asked in words still rolls.
  recent: readonly MadeRoll[] = [],
  // The table's language: words that name no roll ask for none
  // (asked-check-logic.ts namesRoll).
  language: string = "",
): { text: string; calls: ParsedToolCall[] } {
  // A difficulty the words themselves state is a roll's, however they name
  // it ("Der Schwierigkeitsgrad liegt bei 15"): the reader gives a dc only
  // when one is stated, and a closing question states none.
  const statesDc = (claim: Extract<NarrationClaim, { kind: "roll_ask" }>) =>
    claim.dc !== undefined && new RegExp(`(?<!\\d)${claim.dc}(?!\\d)`).test(claim.quote);
  const asks = claims
    .filter((claim): claim is Extract<NarrationClaim, { kind: "roll_ask" }> => claim.kind === "roll_ask")
    .filter((claim) => namesRoll(claim.quote, language) || statesDc(claim));
  if (!text || !asks.length) {
    return { text, calls: [] };
  }
  const calls: ParsedToolCall[] = [];
  const rolled: MadeRoll[] = [...made];
  const asked = new Set<string>();
  const kept: string[] = [];
  for (const ask of asks) {
    const base: Record<string, unknown> = { kind: CHECK_KIND[ask.check] };
    if (ask.check === "skill") {
      base.skill = ask.skill;
    }
    if (ask.check === "ability" || ask.check === "save") {
      base.ability = ask.ability;
    }
    if (ask.dc !== undefined && ask.check !== "initiative") {
      base.dc = ask.dc;
    }
    const targets = ask.character === "all" ? sheets.map((sheet) => sheet.id) : [ask.character];
    const quote = squash(ask.quote);
    let any = false;
    for (const characterId of targets) {
      const roll: MadeRoll = { characterId, kind: CHECK_KIND[ask.check], skill: ask.skill ?? null, ability: ask.ability ?? null, total: null };
      if (
        asked.has(`${characterId}\n${quote}`) ||
        rolled.some((earlier) => sameRoll(earlier, roll) || toldTotal(ask, earlier, characterId)) ||
        recent.some((earlier) => toldTotal(ask, earlier, characterId))
      ) {
        continue;
      }
      asked.add(`${characterId}\n${quote}`);
      rolled.push(roll);
      any = true;
      calls.push({
        id: `prose-roll-${calls.length}`,
        name: "request_roll",
        rawArguments: JSON.stringify({ ...base, characterId }),
      });
    }
    if (any) {
      kept.push(ask.quote);
    }
  }
  return {
    text: kept.length ? withoutSentences(text, kept) : text,
    calls,
  };
}

// A d20 roll this turn already made, or put in front of its player, for one
// character: from request_roll or group_check, as rollsMade reads them, or
// from the rolls the turn recorded (rollsRecorded).
export type MadeRoll = {
  characterId: string;
  kind: (typeof CHECK_KIND)[keyof typeof CHECK_KIND];
  // An SRD skill id, for a skill check.
  skill: string | null;
  ability: string | null;
  // The total, once its dice are in.
  total: number | null;
};

export function skillId(name: unknown): string | null {
  return typeof name === "string" && name.trim() ? (findSkill(textKey(name).replace(/[\s-]+/g, "_"))?.id ?? null) : null;
}

// The same roll asked again: the same kind with the same skill or ability,
// or a bare check of the ability a skill check made just now (a Wisdom
// check read from the words that told the Wisdom (Insight) check).
function sameRoll(earlier: MadeRoll, ask: MadeRoll): boolean {
  if (earlier.characterId !== ask.characterId) {
    return false;
  }
  if (earlier.kind === ask.kind) {
    return earlier.kind === "initiative" || (earlier.kind === "skill_check" ? earlier.skill === ask.skill : earlier.ability === ask.ability);
  }
  const skillAbility = earlier.kind === "skill_check" && earlier.skill ? SRD_SKILLS.find((entry) => entry.id === earlier.skill)?.ability : undefined;
  return ask.kind === "ability_check" && skillAbility !== undefined && skillAbility === ask.ability;
}

// Words that hold the total of a roll this character made this turn tell
// that roll's result: a number in them other than the DC they ask.
function toldTotal(ask: Extract<NarrationClaim, { kind: "roll_ask" }>, earlier: MadeRoll, characterId: string): boolean {
  if (earlier.characterId !== characterId || earlier.total === null) {
    return false;
  }
  return [...ask.quote.matchAll(/\d+/g)].some((found) => Number(found[0]) === earlier.total && Number(found[0]) !== ask.dc);
}

// The rolls the turn already made, named for the model where a correction
// sends it back to the dice (turn.ts WRITTEN_ROLL_CORRECTION). A reply that
// told the Insight check it had just rolled, with a roll marker written
// beside it, was told it "rolls nothing", and gpt-oss-20b rolled the same
// Insight check again in three replies of six; with the rolls named, in none
// (issue 1193). Empty when the turn rolled nothing.
export function madeRollsLine(made: readonly MadeRoll[], sheets: readonly CharacterSheet[]): string {
  const said = made.map((roll) => {
    const who = sheets.find((sheet) => sheet.id === roll.characterId)?.name ?? roll.characterId;
    const ability = roll.ability ? (ABILITY_NAMES[roll.ability] ?? roll.ability) : "";
    const skill = roll.skill ? (SRD_SKILLS.find((entry) => entry.id === roll.skill)?.name ?? roll.skill) : "";
    const what = roll.kind === "skill_check" ? `${skill} check` : roll.kind === "saving_throw" ? `${ability} saving throw` : roll.kind === "initiative" ? "initiative" : `${ability} check`;
    return `${who}'s ${what.trim()}${roll.total === null ? "" : ` (${roll.total})`}`;
  });
  return said.length ? `The rolls this turn already made stand and are never rolled again: ${said.join(", ")}.` : "";
}

// The d20 rolls the turn's calls made or put in front of a player, by
// character: a request_roll answered with anything but an error, and each
// character a group_check rolled. A roll the model never got to send (its
// call refused) asked nothing of anyone.
export function rollsMade(conversation: readonly GuardMessage[], sheets: readonly CharacterSheet[]): MadeRoll[] {
  const byId = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const refOf = (ref: unknown) => (typeof ref === "string" ? resolveSheetRef(ref, [...sheets], byId)?.id ?? null : null);
  const made: MadeRoll[] = [];
  for (const exchange of collectExchanges(conversation)) {
    if (!exchange.result || "error" in exchange.result || (exchange.name !== "request_roll" && exchange.name !== "group_check")) {
      continue;
    }
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(exchange.arguments || "{}") as Record<string, unknown>;
    } catch {
      continue;
    }
    const named = normalizeAbility(args.ability);
    const ability = typeof named === "string" ? named : null;
    const total = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
    if (exchange.name === "request_roll") {
      const characterId = refOf(args.characterId);
      const kind = Object.values(CHECK_KIND).find((entry) => entry === args.kind);
      if (characterId && kind) {
        made.push({ characterId, kind, skill: kind === "skill_check" ? skillId(args.skill) : null, ability, total: total(exchange.result.total) });
      }
      continue;
    }
    const skill = skillId(args.skill);
    const results = Array.isArray(exchange.result.results) ? (exchange.result.results as Array<{ name?: unknown; total?: unknown }>) : [];
    const ids = Array.isArray(args.characterIds) && args.characterIds.length ? args.characterIds.map(refOf) : sheets.map((sheet) => sheet.id);
    for (const characterId of ids) {
      if (characterId) {
        const name = byId.get(characterId)?.name;
        const entry = results.find((result) => typeof result.name === "string" && name !== undefined && textKey(result.name) === textKey(name));
        made.push({ characterId, kind: skill ? "skill_check" : "ability_check", skill, ability: skill ? null : ability, total: total(entry?.total) });
      }
    }
  }
  return made;
}

// The d20 rolls among stored rolls, each by the party character who made it
// and by its skill or its ability: what a turn rolled inside any tool, read
// from the rolls it recorded. rollsMade reads two tools' calls, so a
// Persuasion check social_check rolled, the save set_condition rolls, a
// relationship beat, a stabilizing Medicine check and a contest's check were
// each told by the next reply, read as an ask and rolled a second time
// (audit 2026-12-06, E1). An attack or a damage roll is no check, and a roll
// with no party character is a foe's own.
export function rollsRecorded(rolls: readonly Pick<StoredRoll, "characterId" | "kind" | "total" | "parts" | "detail">[], sheets: readonly CharacterSheet[]): MadeRoll[] {
  const party = new Set(sheets.map((sheet) => sheet.id));
  const made: MadeRoll[] = [];
  for (const roll of rolls) {
    const kind = Object.values(CHECK_KIND).find((entry) => entry === roll.kind);
    if (!kind || !roll.characterId || !party.has(roll.characterId)) {
      continue;
    }
    made.push({
      characterId: roll.characterId,
      kind,
      skill: kind === "skill_check" ? rollSkill(roll) : null,
      ability: kind === "saving_throw" || kind === "ability_check" ? rollAbility(roll) : null,
      total: roll.total,
    });
  }
  return made;
}

// The advantage a resolved d20 roll is made with, every source merged (an
// item, a trait, a condition, the call's own ask), or undefined for a roll
// with no d20 (damage, a custom roll): what the record and the player's roll
// card say (src/lib/dice.ts rolledAdvantage).
export function resolvedAdvantage(resolved: object): Advantage | undefined {
  return (resolved as { advantage?: Advantage }).advantage;
}

// Resolve a request_roll call into a canonical expression using the sheet as
// the only source of modifiers. Conditions on the sheet auto-derive
// advantage/disadvantage (poisoned checks, restrained DEX saves) and can
// auto-fail outright (paralyzed STR/DEX saves); the model's situational
// advantage claim merges in as one more source.
// Trance of Order floors the d20 of whatever this resolves
// (src/lib/dm/ar-ws-trance-floor.ts), at the one place every branch returns through.
export function resolveRollExpression(...input: Parameters<typeof resolveUnfloored>): ReturnType<typeof resolveUnfloored> {
  return tranceResolved(input[1], input[0].kind, resolveUnfloored(...input));
}

function resolveUnfloored(
  args: RollArgs,
  sheet: CharacterSheet | null,
  // Context this pure module cannot read itself: an ally's aura covering
  // the roller (dm/aura.ts, saving throws only) and the table's optional
  // encumbrance rule. Callers with campaign access pass them; test doubles
  // and modifier-only callers omit them.
  extras?: {
    saveBonus?: number;
    saveNote?: string;
    // An ally's aura that gives advantage on saves of these abilities, and on
    // death saves (Exalted Champion, src/lib/dm/exalted-aura.ts).
    allyAdvantage?: { saves: string[]; death: boolean; note: string } | null;
    // A Spirit Totem's aura the roller stands in (src/lib/dm/spirit-totem.ts):
    // advantage on saves and checks of these abilities and on these skills.
    totemAdvantage?: { saves: string[]; checks: string[]; skills: string[]; note: string } | null;
    // What allies' auras lend this roll (src/lib/dm/genre-a-auras.ts).
    lent?: LentRoll[];
    // An ally's genre aura on a save against one thing (src/lib/dm/genre-b-auras.ts).
    saveAuras?: GenreSaveAura[];
    encumbrance?: boolean;
    // Active effects riding on the roller for THIS kind of roll
    // (src/lib/dm/effects-logic.ts). Passed in for the same reason the aura
    // is: this module is pure and cannot read the effect table itself. The
    // caller has already resolved the stack, so the advantage flags here are
    // post-cancellation and simply join the merge below.
    effectBonus?: number;
    effectNote?: string;
    effectAdvantage?: boolean;
    effectDisadvantage?: boolean;
    // A drow with Sunlight Sensitivity standing in direct sunlight
    // (src/lib/dm/sunlight.ts): disadvantage on Perception by sight.
    sunlight?: boolean;
    // Standing in an obscured spell area (src/lib/dm/zone-rules.ts): the same.
    obscured?: string | null;
    // The light the roller sees by off the board (src/lib/dm/place-light.ts),
    // read by a check that names `by: "sight"`.
    light?: Light | null;
    // Who gave the held Help (src/lib/dm/forced-save.ts helperOf).
    helper?: Pick<CharacterSheet, "name" | "proficiencies"> | null;
    // The roller moved no more than half their speed this turn (Supreme
    // Sneak, src/lib/srd/check-traits.ts); the caller reads the board.
    movedLittle?: boolean;
    // The roll can wait on its player (src/lib/dm/after-roll.ts).
    keepHeldDie?: boolean;
    // A death saving throw (src/lib/dm/death.ts): a saving throw tied to no
    // ability, so no ability modifier and no proficiency, while every rider
    // a save takes (Bless, an aura, exhaustion, Lucky) still applies.
    death?: boolean;
    // The creature a check is aimed at, when this roller charmed it
    // (enemy-profile.ts charmedBy): advantage on a Charisma check with it.
    charmedTarget?: string;
    // Every source of the roller's fear is out of sight on the board
    // (attack-light.ts fearAsRolled): frightened costs the check nothing.
    fearOutOfSight?: boolean;
    // Emboldening Bond's d4 (src/lib/dm/emboldening-bond.ts): the die, its
    // note, and the carrier the caller's spendRollCarriers stamps as spent.
    bondDie?: { dice: string; note: string; spend: string } | null;
    // A die on a check to escape a hold, and the holds it answers
    // (Supernatural Defense, src/lib/dm/prey-escape.ts).
    escapeDie?: { dice: string; note: string; against: string[] } | null;
    // An ally's aura on the roller's initiative (Aura of the Sentinel,
    // src/lib/dm/divine-auras.ts), read by the caller as the save aura is.
    initiativeBonus?: number;
    initiativeNote?: string;
  },
):
  | {
      expression: string;
      detail: string;
      // What the roll is, as fields, for the site that records it: a check's
      // skill or ability, a save's ability and what it resists
      // (src/lib/roll-parts.ts). None where no rule reads anything back.
      parts?: RollParts;
      // What the roll says of itself where it is shown under the resolver's
      // own word (a roll asked for by name: request_roll, a player's own from
      // their sheet): the same fields with how the roll is said beside them,
      // which make its words in the reader's language (issue #1064), or the
      // words a GM typed for a roll that has an expression of its own. A
      // caller that says its roll in fields of its own (a death save with
      // what rode it, initiative as a fight opens) hands the door those,
      // never this: the door takes no sentence.
      said: RollSaid<RollParts>;
      conditionNotes?: string[];
      // Condition name the caller must clear: an inspiration die was folded
      // into the expression and is now spent.
      spendInspiration?: string;
      // A d20 roll's merged advantage (resolvedAdvantage).
      advantage?: Advantage;
    }
  | { autoFail: true; detail: string; notes: string[] }
  | ToolError {
  const derivationKind =
    args.kind === "skill_check" ||
    args.kind === "ability_check" ||
    args.kind === "saving_throw" ||
    args.kind === "initiative"
      ? args.kind
      : null;
  // A skill check is driven by the skill's own ability (Athletics is
  // Strength), which rage and other ability-keyed effects need to see.
  const skillAbility =
    args.kind === "skill_check"
      ? findSkill((args.skill ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"))?.ability
      : undefined;
  const derivationAbility = args.ability ?? skillAbility;
  // Rage gives nothing in heavy armor, its advantage on Strength included.
  const derivation =
    sheet && derivationKind
      ? rollDerivation(extras?.fearOutOfSight ? sheet.conditions.filter((entry) => !isConditionNamed(entry, "frightened")) : sheet.conditions, derivationKind, derivationAbility, {
          rageSuppressed: wearsHeavyArmor(sheet.equipment),
        })
      : { advantage: "none" as const, sources: [], autoFail: false, notes: [] };
  if (derivation.autoFail) {
    return { autoFail: true, detail: args.ability ?? "", notes: derivation.notes };
  }
  // Blinded or deafened: a check that needs the lost sense fails (srd/sense-checks.ts).
  const senseless = sheet && (derivationKind === "skill_check" || derivationKind === "ability_check") ? senseCheckFailure(sheet.conditions, { by: named(args.by) }) : null;
  if (senseless) {
    return { autoFail: true, detail: args.skill ?? args.ability ?? "", notes: [senseless] };
  }
  // Darkness with no light and no darkvision: SRD 5.1 Vision and Light, "A
  // creature effectively suffers from the blinded condition when trying to
  // see something in that area", and a blinded creature fails a check that
  // requires sight. check_notice's passive gate already counts them out.
  const bySight = named(args.by) === "sight";
  if (sheet && bySight && extras?.light === "dark" && (derivationKind === "skill_check" || derivationKind === "ability_check")) {
    return { autoFail: true, detail: args.skill ?? args.ability ?? "", notes: ["darkness: sees nothing without a light or darkvision"] };
  }
  const exhaustion =
    sheet && derivationKind
      ? exhaustionRollState(sheet.exhaustion ?? 0, derivationKind)
      : { advantage: "none" as const, note: null };
  // A held Help die: the ally's assistance gives advantage on the next
  // check, and is spent by taking it (src/lib/dm/action-tools.ts).
  // Help is for an ability check or an attack roll, never a saving throw,
  // which leaves the held Help where it is for the roll it was given for.
  const heldForCheck =
    sheet && derivationKind && derivationKind !== "initiative" && derivationKind !== "saving_throw"
      ? heldHelp(sheet, { check: true })
      : null;
  // A tool check is helped only by one trained with the tool (SRD 5.1,
  // Working Together: "trying to open a lock requires proficiency with
  // thieves' tools, so a character who lacks that proficiency can't help
  // another character in that task"). The Help stays for a check they can.
  const untrainedHelper =
    heldForCheck && args.kind === "ability_check" && args.tool && extras?.helper && !toolProficiencyBonus(extras.helper, args.tool, 0)
      ? extras.helper.name
      : null;
  const helped = untrainedHelper ? null : heldForCheck;
  // Feature-driven roll riders: Reliable Talent floors a proficient check,
  // Jack of All Trades adds half proficiency.
  const defense =
    sheet && sheet.class
      ? defenseRiders({ class: sheet.class, level: sheet.level, features: sheet.features })
      : { saveAdvantage: new Set<string>(), halfProficiency: null, halfScopes: [] };
  // Halfling Lucky: attacks, checks, and saves reroll a natural 1 once. It
  // rides the leading d20 term as the grammar's "r1" reroll suffix (placed
  // before any Reliable Talent floor, which raises the surviving face).
  const lucky = sheet && derivationKind ? hasHalflingLuck(sheet) : false;
  // Lucky's point: an extra d20 in the pool, the best kept, whatever the
  // advantage (the feat lets them choose among all the dice).
  const luckPoint = Boolean(args.luck) && sheet !== null && sheet !== undefined && derivationKind !== null && luckPointsLeft(sheet.resources) > 0;
  const withLuck = (expression: string) =>
    luckPoint ? expression.replace(/^(\d+)d20(?:k[hl]\d+)?/, (_, count) => `${Number(count) + 1}d20kh1`) : expression;
  // The features, traits, items and held dice that ride this roll
  // (src/lib/dm/roll-feature-riders.ts).
  const riders = rollFeatureRiders(sheet, args, {
    kind: derivationKind,
    ability: derivationAbility,
    movedLittle: extras?.movedLittle,
    keepHeldDie: extras?.keepHeldDie,
    lent: extras?.lent,
  });
  if ("error" in riders) {
    return riders;
  }
  // What the character is wearing, for the armor rules below. Test doubles
  // and partial sheets without equipment skip these.
  const wornBreakdown =
    sheet && sheet.class && Array.isArray(sheet.equipment) && derivationKind
      ? acBreakdownFor(sheet)
      : null;
  // Initiative is a Dexterity check (SRD 5.1 Using Ability Scores,
  // Initiative), so the riders keyed to a check's ability read it as one.
  const physicalAbility = derivationKind === "initiative" ? "dex" : derivationAbility;
  // SRD: armor worn without training = disadvantage on every STR- or
  // DEX-based ability check, skill check, and saving throw.
  const armorUntrained =
    Boolean(wornBreakdown?.unproficient) &&
    (physicalAbility === "str" || physicalAbility === "dex");
  // Variant: Encumbrance. Past 10x Strength in pounds every physical roll
  // is at disadvantage; the pack is weighed from the sheet, and the table's
  // rule switch is the one thing the caller has to supply.
  const load =
    extras?.encumbrance && sheet && derivationKind
      ? encumbranceFor({
          strength: sheet.abilities.str,
          equipment: sheet.equipment ?? [],
          coins: purseCoins({ gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 }),
          // A feature that doubles what they carry (Peerless Athlete) lifts the tiers.
          carryFactor: authoredCarryFactor(sheet),
          wearer: sheet,
        })
      : null;
  const overloaded =
    Boolean(load?.disadvantage) && encumbranceCovers(physicalAbility ?? null);
  // Effect conditions (bless, bane, guidance, haste...) add their dice and
  // advantage to the holder's own rolls; one-shot riders land in `spent`.
  const effectKind =
    derivationKind === "saving_throw"
      ? ("save" as const)
      : derivationKind === "skill_check" || derivationKind === "ability_check"
        ? ("check" as const)
        : derivationKind === "initiative"
          ? ("initiative" as const)
          : null;
  const effects =
    sheet && effectKind
      ? conditionRollRiders(
          sheet.conditions,
          effectKind,
          derivationAbility,
          // Pass without Trace's +10 rides Stealth checks only.
          derivationKind === "skill_check" ? findSkill((args.skill ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"))?.id : undefined,
        )
      : { diceSuffix: "", advantageSources: [], notes: [], spent: [] };
  // "The charmer has advantage on any ability check to interact socially
  // with the creature" (SRD 5.1, Conditions, Charmed): the Charisma checks
  // (Deception, Intimidation, Performance, Persuasion) aimed at it.
  const charming =
    extras?.charmedTarget && (derivationKind === "skill_check" || derivationKind === "ability_check") && derivationAbility === "cha"
      ? extras.charmedTarget
      : null;
  // Exalted Champion's allies: a Wisdom save, or a death save (exalted-aura.ts).
  const ally = args.kind === "saving_throw" ? extras?.allyAdvantage : null;
  const allyAdvantaged = Boolean(ally && (extras?.death ? ally.death : ally.saves.includes(String(derivationAbility ?? ""))));
  // Spirit Totem: the Bear's Strength checks and saves, the Hawk's
  // Perception, the Unicorn's checks to find a creature, in the aura.
  const totem = extras?.totemAdvantage;
  const totemSkill = derivationKind === "skill_check" ? findSkill(textKey(args.skill ?? "").replace(/[\s-]+/g, "_"))?.id : undefined;
  const totemAdvantaged = Boolean(
    totem &&
      (derivationKind === "saving_throw"
        ? !extras?.death && totem.saves.includes(String(derivationAbility ?? ""))
        : (derivationKind === "skill_check" || derivationKind === "ability_check") && (totem.checks.includes(String(derivationAbility ?? "")) || Boolean(totemSkill && totem.skills.includes(totemSkill)))),
  );
  // Steadying Presence, Fear No Rust, Walk Through the Valley: a die or
  // advantage on a save against what the ally's aura names.
  const genreAura = derivationKind === "saving_throw" ? saveAuraRiders(extras?.saveAuras, named(args.against)) : saveAuraRiders(undefined, undefined);
  const advantage: Advantage = mergeAdvantage([
    args.advantage ?? "none",
    ...(genreAura.advantage ? ["advantage" as const] : []),
    ...(charming ? ["advantage" as const] : []),
    ...(extras?.effectAdvantage ? ["advantage" as const] : []),
    ...(extras?.effectDisadvantage ? ["disadvantage" as const] : []),
    ...derivation.sources,
    exhaustion.advantage,
    ...effects.advantageSources,
    ...(helped ? ["advantage" as const] : []),
    ...riders.advantageSources,
    ...(armorUntrained ? ["disadvantage" as const] : []),
    ...(overloaded ? ["disadvantage" as const] : []),
    ...(allyAdvantaged ? ["advantage" as const] : []),
    ...(totemAdvantaged ? ["advantage" as const] : []),
  ]);
  const bond = extras?.bondDie && derivationKind ? extras.bondDie : null;
  // A check named against the hold it escapes (`against: "grappled"`).
  const escapes = (derivationKind === "skill_check" || derivationKind === "ability_check") && extras?.escapeDie && extras.escapeDie.against.includes(named(args.against) ?? "") ? extras.escapeDie : null;
  const bonusDie = `${riders.dice}${effects.diceSuffix}${bond ? `+${bond.dice}` : ""}${escapes ? `+${escapes.dice}` : ""}${genreAura.dice}`;
  // Difference Engine Mind's calculated answer: this INT check's d20 counts
  // as a 20, and the check spends it (genre-gb-calculated.ts).
  const calculated = sheet && derivationKind ? calculatedAnswer(sheet, derivationKind, derivationAbility) : false;
  // All one-shot carriers are spent the same way: the caller clears them.
  const spent = [
    calculated ? CALCULATED_ANSWER : null,
    riders.inspirationCondition,
    riders.peerless,
    helped,
    ...effects.spent,
    ...genreAura.spent,
    ...riders.authoredSpent,
    riders.inspired ? INSPIRATION_SPEND : null,
    bond?.spend ?? null,
  ].filter(Boolean) as string[];
  const carriersSpent = [...spent, ...(luckPoint ? [LUCK_SPEND] : [])];
  const inspirationFields = carriersSpent.length ? { spendInspiration: carriersSpent.join("|") } : {};

  const allNotes = [
    ...(charming ? [`${charming} is charmed by them: advantage on a social check with it`] : []),
    ...derivation.notes,
    ...(exhaustion.note ? [exhaustion.note] : []),
    ...riders.inspirationNotes,
    ...effects.notes,
    ...(helped ? [extras?.helper ? `with ${extras.helper.name}'s help: advantage (the Help they gave is spent)` : "spends the Help their ally gave them: advantage"] : []),
    ...(untrainedHelper ? [`${untrainedHelper}'s Help gives nothing here: they are not trained with ${args.tool}`] : []),
    ...riders.notes,
    ...(bond ? [bond.note] : []),
    ...(escapes ? [escapes.note] : []),
    ...genreAura.notes,
    ...(armorUntrained
      ? ["wearing armor they are not trained in: disadvantage on STR and DEX rolls"]
      : []),
    ...(overloaded && load?.note ? [load.note] : []),
    ...(lucky ? ["Lucky: a natural 1 on the d20 is rerolled once"] : []),
    ...(luckPoint ? ["Lucky: a luck point buys an extra d20, the best kept"] : []),
  ];
  const conditionNotes = allNotes.length ? allNotes : undefined;

  if (args.kind === "skill_check") {
    if (!sheet) {
      return { error: "skill_check needs a valid characterId from GAME STATE.", retry: true };
    }
    // Models often send display names ("Sleight of Hand"); normalize to ids.
    const normalizedSkill = (args.skill ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const skill = normalizedSkill ? findSkill(normalizedSkill) : null;
    if (!skill) {
      return { error: `Unknown skill "${args.skill ?? ""}". Use a 5e skill id like "stealth".`, retry: true };
    }
    const derived = computeSheetDerived(sheet);
    // Reliable Talent: a proficient check treats a d20 face of 9 or lower
    // as a 10, via the dice engine's floor suffix.
    // A skill a feature trains (Beguiling Influence) or lends (Knowledge of
    // the Ages) adds the bonus too, as the derived skill's parts say.
    const proficientSkill =
      sheet.proficiencies.skills.includes(skill.id) ||
      (sheet.proficiencies.expertise ?? []).includes(skill.id) ||
      (derived.parts.skills[skill.id] ?? []).some((part) => part.label === "proficiency" || part.label === "expertise");
    const reliable =
      proficientSkill &&
      Boolean(
        (defense as { reliableTalent?: boolean }).reliableTalent,
      );
    // Worn armor tagged noisy (scale, plate...) imposes disadvantage on
    // Stealth checks; the AC breakdown already knows what is worn.
    const armorStealth = skill.id === "stealth" && Boolean(wornBreakdown?.stealthDisadvantage);
    const sunlit = skill.id === "perception" && Boolean(extras?.sunlight);
    // Skulker and the Eagle's aspect: dim light costs their Perception
    // nothing (dim-sight.ts).
    const spares = skill.id === "perception" ? dimLightSpares(sheet) : null;
    const veiledBy = skill.id === "perception" ? (extras?.obscured ?? null) : null;
    const veiled = veiledBy && spares && /dim light/i.test(veiledBy) ? null : veiledBy;
    // Dim light: disadvantage on Perception that relies on sight (SRD 5.1,
    // Vision and Light), which they waive.
    const dimSight = skill.id === "perception" && bySight && extras?.light === "dim" && !spares;
    // The feats' check riders: an expertise die, an advantage, a doubled
    // proficiency (src/lib/srd/feat-combat.ts).
    const featRider = featCheckRider(sheet, skill.id, { about: named(args.about), creature: named(args.creature) });
    // A wolf's nose, on a druid in its shape or a conjured one (party-traits.ts).
    const keen = skill.id === "perception" ? partyKeen(sheet, named(args.by)) : null;
    const finalAdvantage = mergeAdvantage([
      advantage,
      ...(keen ? ["advantage" as const] : []),
      ...(armorStealth || sunlit || veiled || dimSight ? ["disadvantage" as const] : []),
      ...(featRider?.advantage ? ["advantage" as const] : []),
    ]);
    // A skill check is an ability check: a lasting effect on checks counts,
    // and so does an item that rides checks.
    const skillEffect = (extras?.effectBonus ?? 0) + riders.checkBonus;
    // Variant, Skills with Different Abilities (SRD 5.1): a Constitution
    // (Athletics) check keeps the Athletics proficiency and takes the
    // Constitution modifier in place of Strength's.
    const checkAbility = args.ability ?? skill.ability;
    const abilitySwap =
      checkAbility !== skill.ability
        ? (derived.abilityMods[checkAbility] ?? 0) + authoredCheckSwap(sheet, checkAbility, derived.abilityMods) - (derived.abilityMods[skill.ability] ?? 0) - authoredCheckSwap(sheet, skill.ability as typeof checkAbility, derived.abilityMods)
        : 0;
    // Sight rot: its penalty rides the checks that rely on sight.
    const sightRot = skill.id === "perception" || skill.id === "investigation" ? sightRotPenalty(sheet.conditions) : 0;
    // The horror classes' check riders (Forbidden Lore, Desperate Strength).
    const horror = horrorCheckRider(sheet, skill.id, checkAbility);
    const doubled = featRider?.expertise || horror.expertise;
    const featProficiency =
      doubled && !proficientSkill ? 2 * derived.proficiencyBonus : doubled && !(sheet.proficiencies.expertise ?? []).includes(skill.id) ? derived.proficiencyBonus : 0;
    const skillModifier = (derived.skills[skill.id] ?? 0) + abilitySwap + skillEffect - sightRot + featProficiency + horror.bonus;
    // Indomitable Might: a Strength check never totals below the score.
    const mightFloor =
      checkAbility === "str"
        ? strengthCheckFloor(sheet, computeAbilityScore(sheet, "str"), skillModifier)
        : null;
    // Silver Tongue, Ear for Deceit: a skill's own floor (authored-effects-more.ts).
    // Starry Form's Dragon: a floor on every Intelligence and Wisdom check.
    // Ear for Deceit's floor holds only on a check about a lie (args.about).
    const floor = Math.max(reliable ? 10 : 0, mightFloor ?? 0, authoredCheckFloor(sheet, skill.id, checkAbility, named(args.about)), glibFloor(sheet, checkAbility), calculated ? 20 : 0);
    // Reroll (Lucky) comes before floor (Reliable Talent): the 1 is rerolled,
    // then the surviving face is raised to 10 if still low.
    const d20Mods = `${lucky ? "r1" : ""}${floor > 1 ? `f${floor}` : ""}`;
    const base = withLuck(d20Expression(skillModifier, finalAdvantage)).replace(
      /^(\d+d20(?:k[hl]\d+)?)/,
      `$1${d20Mods}`,
    );
    const skillNotes = [
      ...(conditionNotes ?? []),
      ...horror.notes,
      ...(sightRot ? [`sight rot: -${sightRot} on a check that relies on sight`] : []),
      ...(checkAbility !== skill.ability ? [`a ${checkAbility.toUpperCase()} (${skill.name}) check: ${checkAbility.toUpperCase()} in place of ${skill.ability.toUpperCase()}, the skill's proficiency kept`] : []),
      ...(reliable ? ["Reliable Talent: a d20 face below 10 counts as 10"] : []),
      ...(glibFloor(sheet, checkAbility) ? [GLIB_NOTE] : []),
      ...(calculated ? ["Difference Engine Mind: the calculated answer, the d20 counted as a 20"] : []),
      ...(armorStealth ? ["their armor imposes disadvantage on Stealth"] : []),
      ...(featRider ? [featRider.note] : []),
      ...(keen ? [keen] : []),
      ...((veiledBy && !veiled) || (spares && bySight && extras?.light === "dim") ? [`${spares}: dim light costs their Perception nothing`] : []),
      ...(sunlit ? ["Sunlight Sensitivity: disadvantage on Perception in direct sunlight"] : []),
      ...(veiled ? [veiled] : []),
      ...(dimSight ? ["dim light: disadvantage on Perception by sight"] : []),
      ...(extras?.effectNote ? [extras.effectNote] : []),
    ];
    return {
      expression: `${base}${bonusDie}${featRider?.die ? `+${featRider.die}` : ""}`,
      // What the d20 is rolled with, every source merged: what the roll is
      // recorded with (a luck point's extra die is no advantage).
      advantage: finalAdvantage,
      detail: skill.id,
      parts: checkParts({ skill: skill.id }),
      said: { parts: askedParts("skill_check", checkParts({ skill: skill.id })) },
      ...(skillNotes.length ? { conditionNotes: skillNotes } : {}),
      ...inspirationFields,
    };
  }

  if (args.kind === "saving_throw" && extras?.death) {
    if (!sheet) {
      return { error: "A death save needs a character.", retry: true };
    }
    // What rides every saving throw whatever its ability: a paladin's own
    // aura (the "features" part) and a Ring or Cloak of Protection.
    const general = (computeSheetDerived(sheet).parts.saves.con ?? [])
      .filter((part) => part.label === "features" || part.label === "magic items")
      .reduce((sum, part) => sum + part.value, 0);
    const modifier = general + (extras.saveBonus ?? 0) + (extras.effectBonus ?? 0);
    const luckyBase = withLuck(d20Expression(modifier, advantage)).replace(
      /^(\d+d20(?:k[hl]\d+)?)/,
      `$1${lucky ? "r1" : ""}`,
    );
    const deathNotes = [
      ...(conditionNotes ?? []),
      ...(extras.saveBonus && extras.saveNote ? [extras.saveNote] : []),
      ...(extras.effectNote ? [extras.effectNote] : []),
    ];
    return {
      expression: `${luckyBase}${bonusDie}`,
      advantage,
      detail: "death",
      // In fields, as its one caller says it, which adds what rode it
      // (src/lib/dm/death.ts, roll-parts.ts deathSaveParts).
      said: { parts: deathSaveParts([]) },
      ...(deathNotes.length ? { conditionNotes: deathNotes } : {}),
      ...inspirationFields,
    };
  }

  if (args.kind === "saving_throw" || args.kind === "ability_check") {
    if (!sheet) {
      return { error: `${args.kind} needs a valid characterId from GAME STATE.`, retry: true };
    }
    if (!args.ability) {
      return { error: `${args.kind} needs an ability (str, dex, con, int, wis, cha).`, retry: true };
    }
    const derived = computeSheetDerived(sheet);
    // Jack of All Trades / Remarkable Athlete: raw ability checks never
    // carry proficiency, so a covered ability always gets the half bonus.
    // Jack of All Trades rounds down; Remarkable Athlete (the physical
    // scope) rounds up; a sheet with both takes the better.
    const halfBonus =
      args.kind === "ability_check" ? halfProficiencyBonus(defense.halfScopes ?? [], args.ability, derived.proficiencyBonus) : 0;
    const auraBonus = args.kind === "saving_throw" ? (extras?.saveBonus ?? 0) : 0;
    const effectBonus = extras?.effectBonus ?? 0;
    // A check made with a tool the character is trained in adds proficiency
    // (twice with expertise in it), in place of the half a bard would add.
    const tool =
      args.kind === "ability_check" && args.tool ? toolProficiencyBonus(sheet, args.tool, derived.proficiencyBonus) : null;
    const checkBonus =
      args.kind === "ability_check" ? (tool ? tool.bonus : halfBonus) + riders.checkBonus + horrorCheckRider(sheet, null, args.ability).bonus : 0;
    const modifier =
      (args.kind === "saving_throw"
        ? derived.saves[args.ability]
        : derived.abilityMods[args.ability] + authoredCheckSwap(sheet, args.ability, derived.abilityMods)) +
      (args.kind === "saving_throw" ? halfBonus : checkBonus) +
      auraBonus +
      effectBonus;
    // Indomitable Might: a Strength check never totals below the score.
    const mightFloor =
      args.kind === "ability_check" && args.ability === "str"
        ? strengthCheckFloor(sheet, computeAbilityScore(sheet, "str"), modifier)
        : null;
    // Reliable Talent: "Whenever you make an ability check that lets you add
    // your proficiency bonus" (SRD 5.1, Rogue), a tool the rogue is trained
    // with among them. Only skill checks read it, so a rogue's thieves'
    // tools check on a 2 stayed a 2.
    const reliable = Boolean(tool) && Boolean((defense as { reliableTalent?: boolean }).reliableTalent);
    const glib = args.kind === "ability_check" ? glibFloor(sheet, args.ability) : 0;
    const floor = Math.max(reliable ? 10 : 0, mightFloor ?? 0, glib);
    const abilityNotes = [
      ...(conditionNotes ?? []),
      ...(halfBonus && !tool ? [`half proficiency on ability checks: +${halfBonus}`] : []),
      ...(tool ? [tool.note] : []),
      ...(reliable ? ["Reliable Talent: a d20 face below 10 counts as 10"] : []),
      ...(glib ? [GLIB_NOTE] : []),
      ...(auraBonus && extras?.saveNote ? [extras.saveNote] : []),
      ...(extras?.effectNote ? [extras.effectNote] : []),
      ...(mightFloor ? ["Indomitable Might: the check totals at least their Strength score"] : []),
      ...(calculated ? ["Difference Engine Mind: the calculated answer, the d20 counted as a 20"] : []),
    ];
    const luckyBase = withLuck(d20Expression(modifier, advantage)).replace(
      /^(\d+d20(?:k[hl]\d+)?)/,
      `$1${lucky ? "r1" : ""}${calculated ? "f20" : floor > 1 ? `f${floor}` : ""}`,
    );
    const read: RollParts = { ...checkParts({ ability: args.ability }), ...(args.kind === "saving_throw" && listedAgainst(named(args.against)) ? { resists: listedAgainst(named(args.against)) } : {}) };
    return {
      // Jury-Rig: "gives a tool user +1d4 for 1 hour" (genre-cc-a-spends.ts).
      expression: `${luckyBase}${bonusDie}${args.kind === "ability_check" && args.tool && juryRigged(sheet) ? "+1d4" : ""}`,
      advantage,
      detail: args.ability,
      parts: read,
      said: { parts: askedParts(args.kind, read) },
      ...(abilityNotes.length ? { conditionNotes: abilityNotes } : {}),
      ...inspirationFields,
    };
  }

  if (args.kind === "initiative") {
    if (!sheet) {
      return { error: "initiative needs a valid characterId from GAME STATE.", retry: true };
    }
    const derived = computeSheetDerived(sheet);
    // A lasting effect on initiative (Gift of Alacrity) adds to the roll.
    // An ally's Aura of the Sentinel adds to it too (extras.initiativeBonus).
    // What rides a Dexterity check flat rides initiative too (a Stone of
    // Good Luck: roll-feature-riders.ts).
    const initiativeEffect = (extras?.effectBonus ?? 0) + (extras?.initiativeBonus ?? 0) + riders.checkBonus;
    const luckyBase = withLuck(d20Expression(derived.initiative + initiativeEffect, advantage)).replace(
      /^(\d+d20(?:k[hl]\d+)?)/,
      lucky ? "$1r1" : "$1",
    );
    const initiativeNotes = [
      ...(conditionNotes ?? []),
      ...(extras?.effectNote ? [extras.effectNote] : []),
      ...(extras?.initiativeBonus && extras.initiativeNote ? [extras.initiativeNote] : []),
    ];
    return {
      expression: `${luckyBase}${effects.diceSuffix}${bond ? `+${bond.dice}` : ""}`,
      advantage,
      detail: "initiative",
      said: { parts: initiativeParts() },
      ...(initiativeNotes.length ? { conditionNotes: initiativeNotes } : {}),
      ...inspirationFields,
    };
  }

  // attack / damage / custom: the model supplies the expression (NPC stat
  // blocks live in its narration for now); the dice library enforces sanity.
  if (!args.expression) {
    return { error: `${args.kind} needs a dice expression like "1d20+4" or "2d6+2".`, retry: true };
  }
  // The words are the GM's or the model's own, shown as they were typed.
  const typed = args.reason?.slice(0, 60) ?? "";
  return { expression: args.expression, detail: typed, said: { detail: typed } };
}

// A custom roll that is really a check, a save or an attack: a d20 with a
// modifier added, or one whose reason names an ability, a skill or a kind of
// roll. Qwen3.6-35B rolled "1d20+3" for "Dexterity (Physical)" as a custom
// roll (issue 942), so the sheet's modifier, its conditions and proficiency,
// and the DC never came into it, and the card read "Roll (Dexterity
// (Physical))". A bare d20 for a table to roll on stays a custom roll.
const CHECK_WORDS = new RegExp(
  `\\b(?:str|dex|con|int|wis|cha|strength|dexterity|constitution|intelligence|wisdom|charisma|checks?|saves?|saving|throws?|initiative|attacks?|to[- ]hit|${SRD_SKILLS.map((skill) => skill.id.replaceAll("_", "[ _-]")).join("|")})\\b`,
  "i",
);

export function customRollIsCheck(args: Pick<RollArgs, "kind" | "expression" | "reason">): boolean {
  const expression = (args.expression ?? "").replace(/\s+/g, "");
  if (args.kind !== "custom" || !/d20(?!\d)/i.test(expression)) {
    return false;
  }
  return /d20(?:k[hl]\d+)?[+-]\d/i.test(expression) || CHECK_WORDS.test(args.reason ?? "");
}

// Finds the sheet a model-supplied character reference points at: exact id
// first, then case-insensitive name (models often send names), then an id
// copied wrong that can be only one of theirs (id-copy-logic.ts).
export function resolveSheetRef(
  requested: string | undefined,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): CharacterSheet | null {
  const trimmed = (requested ?? "").trim();
  if (!trimmed) {
    return null;
  }
  return (
    sheetsById.get(trimmed) ??
    sheets.find((entry) => textKey(entry.name) === textKey(trimmed)) ??
    sheetsById.get(idMeant(trimmed, sheets.map((entry) => entry.id)) ?? "") ??
    null
  );
}

// The refusal of a character ref resolveSheetRef found nothing for, listing
// the party.
export function unknownSheetRef(field: string, ref: string | undefined, sheets: readonly CharacterSheet[], tail = ""): ToolError {
  return unknownRef(field, ref, sheets.map((sheet) => ({ id: sheet.id, name: sheet.name })), tail);
}
