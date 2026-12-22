// Suggest: a coach beside a player who does not know what to do next (issue
// 1410). In a fight it picks among the cards the player's Hand already holds,
// each with the creatures the engine says it can reach from where the
// character stands, so a pick is a card to play and never a sentence to type.
// Out of a fight it drafts a few things the character could try, from the
// chronicle the whole table reads and the character's own sheet, for the
// player to edit and send as their own words.
//
// Two rules keep it from costing the table anything. It reads only what the
// player's own screen shows (no plan, no secret, no enemy numbers), so it has
// nothing to give away. And it decides nothing: a fight pick goes through the
// card's own checks when it is played, and a scene idea is a draft in the
// message box that the GM rules on as on anything typed.
//
// Pure: the request's shape, the prompts and the reading of the reply. The
// model call is src/lib/dm/suggest.ts.
import { z } from "zod";
import { readAskRecord } from "@/lib/dm/ask-logic";

export const SUGGEST_MAX_MOVES = 24;
export const SUGGEST_MAX_TARGETS = 12;
export const SUGGEST_MAX_PICKS = 3;
// The most card and creature pairs the engine is asked about for one press.
export const SUGGEST_MAX_PAIRS = 96;
const WHY_MAX = 160;
const LABEL_MAX = 48;
const IDEA_MAX = 240;

const text = (max: number) => z.string().trim().min(1).max(max);

// A card as the player's Hand holds it: its id on their screen (handed back
// with a pick), its name and headline for the coach to read, the card itself
// as the actions route takes it, and the creatures the Hand offers it.
//
// The rest is what the card's own face and aim bar already tell the player,
// in fixed words so a screen can add nothing of its own to the coach's
// prompt: whether the card hurts, heals or does neither (a coach that did not
// know called a feature that deals no damage a way to finish an enemy), and
// the creatures its attack roll meets with advantage or at a disadvantage
// (hand-odds.ts previewAdvantage: a bow with an enemy at the elbow, a shot
// past normal range). An older screen sends neither and nothing is said.
const fightMoveSchema = z.object({
  id: text(200),
  name: text(80),
  detail: z.string().trim().max(280).default(""),
  intent: z.unknown(),
  aim: z.enum(["enemy", "ally", "self", "none"]),
  targets: z.array(text(120)).max(SUGGEST_MAX_TARGETS).default([]),
  effect: z.enum(["damage", "heal", "none"]).optional(),
  easy: z.array(text(120)).max(SUGGEST_MAX_TARGETS).default([]),
  hard: z.array(text(120)).max(SUGGEST_MAX_TARGETS).default([]),
});

export const suggestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("fight"),
    characterId: text(80),
    moves: z.array(fightMoveSchema).min(1).max(SUGGEST_MAX_MOVES),
  }),
  z.object({
    mode: z.literal("scene"),
    characterId: text(80).optional(),
  }),
]);

export type FightMoveInput = z.infer<typeof fightMoveSchema>;

function clip(value: unknown, max: number): string {
  const flat = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

// ---- the fight ----

// A creature a card may be aimed at, as the player's screen shows it: an
// enemy by its health word, one of the party by hit points.
export type CoachCreature = { id: string; name: string; kind: "enemy" | "ally" | "self"; note: string };

// A card the engine would take now, with the creatures it reaches (their
// places in the creature list); none for a card aimed at nobody. `kind` sets
// apart the two the coach is told about in their own words: a card that only
// moves gear between hand and pack, and End turn. `easy` and `hard` are the
// reached creatures the card's roll meets with advantage and at a
// disadvantage.
export type CoachMove = {
  id: string;
  name: string;
  detail: string;
  aim: "enemy" | "ally" | "self" | "none";
  reaches: number[];
  kind?: "gear" | "end";
  effect?: "damage" | "heal" | "none";
  easy?: number[];
  hard?: number[];
};

export type FightPick = { cardId: string; targetId: string | null; why: string };

export const FIGHT_COACH_SYSTEM = `You are a friendly tactics coach beside a player who is new to 5e combat. It is their character's turn in a fight. From the numbered moves, choose up to ${SUGGEST_MAX_PICKS} worth making THIS turn, best first. Fewer is right when fewer are worth making: never fill the list with a move that does nothing useful.

Rules:
- Choose only from the list, by number. A move that names creatures takes one of exactly those; a move that names none takes null.
- Keep the party alive first: help an ally who is dying or badly hurt, then finish the most hurt or the most dangerous enemy. When the character is about to fall, getting safe is a good move.
- A move marked "At a disadvantage against" a creature will probably miss it. Use another move on that creature when one is listed without the mark, and never rank the marked one above it.
- Do not spend something rare (a high spell slot, a feature with few uses) where a plain move does the job.
- Choose different moves, not the same one at three creatures. A bonus action or a free move that goes well with the first pick is a good second pick; when one sets the other up, put the one to do first ahead.
- A "Gear only" move just puts an item in the character's hand. Choose one only when they need that item for a better move; an attack already draws its own weapon.
- "End turn" finishes the turn. While the action is unused, leave it out unless nothing else on the list can help. Once the action is used, put first any bonus action or free move that still helps, then End turn last; when nothing else helps, choose End turn alone.
- "why" is one short sentence said to the player as "you". It tells them what the move gets them right now and names the creature it is for, like "The bandit beside you is nearly down, so one more hit should finish it." Plain words, no dice math, no rules terms a newcomer would not know. Say only what the move's own line says it does: a move marked "Deals no damage" does not hurt or finish anyone, and only a move marked "Heals" heals. Add nothing that is not in the data.
- Each "why" is shown alone on its own card, and stays after the other picks are played or gone. Never refer to another pick or to doing something "first", "then" or "after".
- Moving is not on the list: the player walks their own token. When they have movement left you may say in a "why" where to step, such as closer to a hurt ally. Walking away from an enemy next to them gives that enemy a free swing, so say to step away from one only in the "why" of a move that stops that swing, such as Disengage.
- For End turn, the "why" says they have done what they can this turn. It may say they still have movement to use, but never tells them to step away from an enemy next to them.

Reply with ONLY a strict JSON object, no code fences, shaped exactly:
{"picks": [{"move": number, "target": number or null, "why": string}]}`;

const EFFECT_WORDS: Record<NonNullable<CoachMove["effect"]>, string> = { damage: "Deals damage.", heal: "Heals.", none: "Deals no damage." };

// The data the fight coach reads. Everything in it is on the player's own
// screen: their cards, the creatures' names and health words, the party's
// hit points, and how far each stands on the board.
export function fightCoachData(input: { actor: string; state: string; turn: string; moves: CoachMove[]; creatures: CoachCreature[] }): string {
  const creature = (entry: CoachCreature, index: number) =>
    `${index + 1}. ${entry.name} (${entry.kind === "self" ? "yourself" : entry.kind}): ${entry.note}`;
  const numbers = (places: number[]) => places.map((at) => at + 1).join(", ");
  const move = (entry: CoachMove, index: number) => {
    if (entry.kind === "end") {
      return `${index + 1}. ${entry.name}: finishes the turn; nothing more is done after it. No creature; target null.`;
    }
    const reach = entry.reaches.length
      ? `Takes one of: ${numbers(entry.reaches)}.`
      : entry.aim === "self"
        ? "On yourself; target null."
        : "No creature; target null.";
    const hard = (entry.hard ?? []).filter((at) => entry.reaches.includes(at));
    const easy = (entry.easy ?? []).filter((at) => entry.reaches.includes(at) && !hard.includes(at));
    const parts = [
      `${index + 1}. ${entry.name}${entry.detail ? `: ${entry.detail.replace(/[.\s]+$/, "")}` : ""}.`,
      entry.kind === "gear" ? "Gear only." : entry.effect ? EFFECT_WORDS[entry.effect] : "",
      reach,
      hard.length ? `At a disadvantage against: ${numbers(hard)}.` : "",
      easy.length ? `With advantage against: ${numbers(easy)}.` : "",
    ];
    return parts.filter(Boolean).join(" ");
  };
  return [
    `[you] ${input.actor}: ${input.state}`,
    `[this turn] ${input.turn}`,
    `[moves]\n${input.moves.map(move).join("\n")}`,
    input.creatures.length ? `[creatures]\n${input.creatures.map(creature).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// What the turn has spent so far, in the words the coach is told, and the
// movement still in hand where the board counts it: with none left the coach
// has no step to offer, and with the action spent it is most of what is.
export function turnSpentLine(
  turn: { actionUsed?: boolean; bonusUsed?: boolean; attacksMade?: number; attacksAllowed?: number; interactionUsed?: boolean } | null | undefined,
  movementFeet?: number | null,
): string {
  const spent: string[] = [];
  if (turn?.actionUsed) spent.push("action used");
  if (turn?.bonusUsed) spent.push("bonus action used");
  if (turn?.attacksMade) spent.push(`${turn.attacksMade} of ${turn.attacksAllowed ?? 1} attacks made`);
  if (turn?.interactionUsed) spent.push("free item handling used");
  const line = spent.length ? `${spent.join(", ")}.` : "Nothing used yet.";
  if (movementFeet === null || movementFeet === undefined) return line;
  return `${line} ${movementFeet > 0 ? `${movementFeet} ft of movement left.` : "No movement left."}`;
}

// How far a creature stands from the character, as the board shows it.
export function distanceWords(feet: number): string {
  return feet <= 5 ? "next to you" : `${feet} ft away`;
}

function wholeNumber(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) ? number : null;
}

// The coach's picks, read leniently and held to the list it was given: a
// move that is not on it, or a creature the move does not reach, is no pick.
// A move with one creature in reach takes it when the reply names none; with
// several, a pick that names none is dropped, since choosing for the coach
// could send a healing at the wrong ally. A pick that names a creature the
// move does not reach is dropped too, even with one in reach: its reason was
// written for somebody else.
//
// End turn is held to its place. While the action is unused (`actionOpen`) a
// pick of it beside a real move is dropped: "Do it for me" plays the first
// pick, and a coach that ranked End turn first by mistake would throw the
// turn away. Chosen alone it stands, since a hand with nothing worth playing
// has that answer. Once the action is spent it stands wherever it was ranked.
export function parseFightPicks(raw: string, moves: CoachMove[], creatures: CoachCreature[], actionOpen = false): FightPick[] {
  const list = readAskRecord(raw)?.picks;
  if (!Array.isArray(list)) return [];
  const picks: FightPick[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const at = wholeNumber(entry.move);
    const move = at === null ? undefined : moves[at - 1];
    if (!move) continue;
    let targetId: string | null = null;
    if (move.reaches.length) {
      const named = wholeNumber(entry.target);
      const reached = named !== null ? (move.reaches.includes(named - 1) ? named - 1 : null) : move.reaches.length === 1 ? move.reaches[0] : null;
      if (reached === null) continue;
      targetId = creatures[reached].id;
    }
    const key = `${move.id}|${targetId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picks.push({ cardId: move.id, targetId, why: clip(entry.why, WHY_MAX) });
    if (picks.length >= SUGGEST_MAX_PICKS) break;
  }
  const ends = new Set(moves.filter((move) => move.kind === "end").map((move) => move.id));
  return actionOpen && picks.some((pick) => !ends.has(pick.cardId)) ? picks.filter((pick) => !ends.has(pick.cardId)) : picks;
}

// ---- the scene ----

export type SceneIdea = { label: string; text: string };

export const SCENE_COACH_SYSTEM = `You are a friendly coach beside a player who is new to tabletop roleplaying. The party is not in a fight and the player is not sure what to do. Offer ${SUGGEST_MAX_PICKS} different things their character could try next, as drafts the player will edit and send as their own.

Rules:
- Build only on what the data shows: the people, places and things the story has named and what the character's sheet says. Never add a person, a place, an object, a clue or a fact the story has not named.
- Each draft is something the character tries or asks. Never say how it turns out, what is found, or what anyone answers: the Game Master decides that.
- No theories about secrets, twists or what is "really" going on, and no guessing at what comes next.
- Make the three different in kind: one that learns more (look closer, ask someone something), one that moves things along (go somewhere, follow up on what was offered, make a plan), and one that shows who the character is (something they are good at, how they feel, their background).
- Nothing that attacks, robs or harms anyone unless the story has plainly made them a threat, nothing that walks away from the party, and nothing that speaks or acts for another player's character.
- "text" is what the player would type to the Game Master: first person, one or two short sentences, plain words. Name a skill only if the sheet lists it, never a number.

Reply with ONLY a strict JSON object, no code fences, shaped exactly:
{"ideas": [{"label": string (at most 5 words), "text": string}]}`;

// The character as the scene coach is told of them: who they are and what
// they are good at, nothing a party member could not read off their sheet.
export function sceneCharacterLine(sheet: { name: string; race: string; class: string; level: number; background: string; skills: string[] }): string {
  const who = [`level ${sheet.level}`, sheet.race, sheet.class].filter(Boolean).join(" ");
  const parts = [`${sheet.name}, ${who}`];
  if (sheet.background) parts.push(`background: ${sheet.background}`);
  if (sheet.skills.length) parts.push(`good at: ${sheet.skills.slice(0, 8).join(", ")}`);
  return `${parts.join("; ")}.`;
}

export type ChronicleLine = { who: string; text: string };

// The newest lines of the chronicle within a budget: the latest whole as far
// as it goes, older ones only while there is room, each long one keeping its
// end (what just happened).
export function recentChronicle(lines: ChronicleLine[], budgetChars: number, lineChars: number): string[] {
  const kept: string[] = [];
  let left = budgetChars;
  for (let index = lines.length - 1; index >= 0 && left > 0; index -= 1) {
    const flat = lines[index].text.replace(/\s+/g, " ").trim();
    if (!flat) continue;
    const room = Math.min(lineChars, left);
    const shown = flat.length > room ? `…${flat.slice(-(room - 1))}` : flat;
    kept.unshift(`${lines[index].who}: ${shown}`);
    left -= shown.length;
  }
  return kept;
}

export function sceneCoachData(input: { character: string; recent: string[] }): string {
  return [`[you] ${input.character}`, `[story] The last of what the table has read, oldest first:\n${input.recent.join("\n")}`].join("\n\n");
}

// The coach's drafts, read leniently: an idea with no words is skipped, one
// with no label is named by its opening words, and repeats are dropped.
export function parseSceneIdeas(raw: string): SceneIdea[] {
  const list = readAskRecord(raw)?.ideas;
  if (!Array.isArray(list)) return [];
  const ideas: SceneIdea[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const said = clip(entry.text, IDEA_MAX);
    if (!said || seen.has(said)) continue;
    seen.add(said);
    ideas.push({ label: clip(entry.label, LABEL_MAX) || clip(said, LABEL_MAX), text: said });
    if (ideas.length >= SUGGEST_MAX_PICKS) break;
  }
  return ideas;
}

// ---- how often ----

// The most new answers one player may ask of one table in the window. A
// press on the same state is answered from the last answer and counts for
// nothing, so this is only met by a screen asking over and over with new
// words: the host's model is not a chat window.
export const SUGGEST_WINDOW_MS = 10 * 60_000;
export const SUGGEST_PER_WINDOW = 12;

// The asks still inside the window, and whether one more may be made.
export function withinBudget(asks: number[], now: number): { asks: number[]; allowed: boolean } {
  const recent = asks.filter((at) => now - at < SUGGEST_WINDOW_MS);
  return { asks: recent, allowed: recent.length < SUGGEST_PER_WINDOW };
}
