// Enemy intent, the engine's half (docs/visual-overhaul-plan.md 5.6): what an
// enemy looks likely to do next, and which intents one viewer may be told.
//
// Pure: no database, no events. src/lib/battlemap/view.ts feeds it the rows
// it has already read, and scripts/test-intent.mjs drives it directly. It
// must not import map-tools (which imports view.ts); the attack's reach is the
// engine's own reading (src/lib/dm/enemy-profile.ts).
//
// Wits (issue 1501, step 4) live here too: whom a creature goes for, by the
// Intelligence on its stat block and whether its side's leader stands. One
// ranking (rankAims) answers the three places the server picks an enemy's
// target, so they cannot disagree: the badge on the board (likelyIntent),
// the turn the server plays for an enemy the storyteller skipped
// (encounter-tools.ts) and the console's "run the monsters"
// (delegate.ts), which both ask through src/lib/dm/wits-turn.ts. The
// storyteller is told none of it and no call of its own is refused for it.
import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import type { EncounterIntents } from "@/lib/db/encounter-intents";
import type { IntentVerbKind, TokenIntent } from "@/lib/battlemap/intent";
import { enemySpeedTiles } from "@/lib/dm/enemy-speed";
import { footprintCentre, footprintDistance, type Footprint } from "@/lib/battlemap/footprint";
import { averageDetail } from "@/lib/srd/odds";
import { textKey } from "@/lib/language/text-logic";
import { enemyAttackProfile } from "@/lib/dm/enemy-profile";
import type { CombatSide } from "@/lib/dm/combat-sides-logic";
import type { LeadFalls } from "@/lib/dm/lead-ways-logic";
import { rallyLeader } from "@/lib/dm/rally-logic";
import type { CompanyJob } from "@/lib/worldforge/company";

// An attack's kind from its stat block: a spell attack, else whether it
// reaches at range (a thrown weapon does), else a melee blow.
export function attackVerbKind(attack: EnemyAttack | null | undefined): IntentVerbKind {
  if (!attack) {
    return "other";
  }
  if (attack.spellAttack) {
    return "spell";
  }
  return enemyAttackProfile(attack).ranged ? "ranged" : "melee";
}

// The kind of a DECLARED verb, which is free text in the table's language. A
// name the stat block lists is that attack's kind; otherwise the kind the
// call names, or "other" rather than one guessed from the verb's words.
export function declaredVerbKind(
  verb: string,
  attacks: EnemyAttack[],
  kind: IntentVerbKind | undefined,
): IntentVerbKind {
  const wanted = textKey(verb);
  const listed = attacks.find((entry) => textKey(entry.name) === wanted);
  return listed ? attackVerbKind(listed) : (kind ?? "other");
}

// The average of a damage expression, rounded for a badge; null when the
// expression does not parse, so a number is never invented.
export function expectedDamage(expression: string | null | undefined): number | null {
  const text = (expression ?? "").trim();
  if (!text) {
    return null;
  }
  const detail = averageDetail(text);
  if (!detail.exact && detail.average === 0) {
    return null;
  }
  return Number.isFinite(detail.average) && detail.average > 0 ? Math.round(detail.average) : null;
}

// ---- wits ----

// How a creature picks whom it goes for, read from its stat block's
// Intelligence in the bands the issue gave:
//   animal    1 to 4: mindless or animal-minded;
//   dim       5 to 7, or 8 to 9 with no leader standing: undisciplined;
//   ordinary  10 and up, or 8 to 9 while its side's leader stands: a
//             creature of ordinary sense or better.
// What each does is rankAims below.
export type Wits = "animal" | "dim" | "ordinary";

export const ANIMAL_INTELLIGENCE = 4;
export const DIM_INTELLIGENCE = 7;
// The band a leader lifts: 8 and 9. Lower, nobody's orders make it think;
// higher, it needs none.
export const LED_INTELLIGENCE = 9;

// `led`: its side's leader stands (standingLeader). Null for a block with no
// Intelligence on it (homebrew, an older block, one the engine made up for a
// challenge rating): that creature goes for the nearest, as every creature
// did before wits.
export function witsOf(intelligence: number | null | undefined, led: boolean): Wits | null {
  if (typeof intelligence !== "number" || !Number.isFinite(intelligence)) {
    return null;
  }
  if (intelligence <= ANIMAL_INTELLIGENCE) {
    return "animal";
  }
  if (intelligence <= DIM_INTELLIGENCE) {
    return "dim";
  }
  return intelligence <= LED_INTELLIGENCE && !led ? "dim" : "ordinary";
}

// The leader that lifts its side's wits: the one morale and rally read
// (morale-logic.ts leaderOf: the one creature whose challenge rating is above
// every other's), while it stands, its nerve holds and it can act. So a side
// of equals is lifted by nobody, and a leader that is down, has fled, broke
// and runs, or lies stunned or asleep gives no orders. One a spell turned to
// the party's side is not in `side` at all. It lifts itself with the rest:
// a creature others look to does not fight as a rabble while it commands.
// `side`: every enemy fighting on that side, fallen ones included, as morale
// reads it. `falls`: where the side's author said the next one takes over
// when its leader falls (lead-ways-logic.ts), that one lifts them in turn.
export function standingLeader(
  side: ReadonlyArray<{ id: string; cr: number; standing: boolean; broken: boolean; helpless?: boolean; leads?: boolean }>,
  falls?: LeadFalls,
): string | null {
  const leader = rallyLeader(side, falls);
  return side.some((creature) => creature.id === leader && !creature.helpless) ? leader : null;
}

// How each band fights, in a sentence for the model that plays one monster
// in assisted mode (delegate.ts): that small call's own prompt and never the
// storyteller's.
export const WITS_WORDS: Record<Wits, string> = {
  animal: "Animal-minded: it goes for whoever is nearest.",
  dim: "Dim and undisciplined: it goes for whoever is nearest and does not coordinate.",
  ordinary: "Ordinary sense or better: it picks its target and finishes one already hurt that it can reach, without leaving a hero beside it.",
};

// ---- jobs ----

// A creature's job in its side (issue 1500, part 2: "the ranged keep back,
// the caster stays behind the line"). The job comes from the usual company
// its prepared fight was filled from (src/lib/dm/template-apply.ts writes it
// on the creature's row as the fight opens); a creature with none plays as
// every creature did before jobs.
//
// Two jobs change a turn: ranged and caster keep back. Keeping back is the
// choice of attack and nothing else: the attack that needs no walk into the
// line. The walk follows from it, since the server walks a creature only as
// far as the attack it makes needs (enemy-approach.ts approachTarget): an
// archer in range shoots from where it stands. The other jobs (line,
// skirmisher, mounted, leader) are read by nothing here yet.
export function keepsBack(job: CompanyJob | null | undefined): boolean {
  return job === "ranged" || job === "caster";
}

// What the board says of the swing. `beside`: the mark stands beside the
// creature, where a shot or a spell attack is made at disadvantage (SRD 5.1,
// Ranged Attacks in Close Combat): kept back no longer, it fights as its
// block's order has it. `lands`: whether an attack can land on the mark this
// turn; left out by the badge, which guesses.
export type StandoffBoard<Attack> = { beside: boolean; lands?: (attack: Attack) => boolean };

// The attack a creature that keeps back makes when none is named, or null
// to leave the pick as it was: its job is another, the mark is beside it,
// or its block has nothing made only from afar that serves. A caster reaches
// for a spell attack before a bow, an archer for the first of either its
// block lists. A javelin or a dagger is a blow in the hand that can be
// thrown, and is nobody's way of keeping back.
//
// The one reading for the badge on the board (likelyIntent) and the two
// places the server picks an attack (src/lib/dm/job-swing.ts), so they
// cannot disagree.
export function standoffAttack<Attack extends EnemyAttack>(
  job: CompanyJob | null | undefined,
  attacks: readonly Attack[],
  traits: readonly string[],
  board: StandoffBoard<Attack>,
): Attack | null {
  if (!keepsBack(job) || board.beside) {
    return null;
  }
  const afar = attacks.filter((attack) => {
    const profile = enemyAttackProfile(attack, [...traits]);
    return !attack.bonusAction && profile.ranged && !profile.melee && (board.lands?.(attack) ?? true);
  });
  return (job === "caster" ? afar.find((attack) => attack.spellAttack) : undefined) ?? afar[0] ?? null;
}

// `moveTiles`: the squares its walk allows, as the board counts them
// (src/lib/dm/enemy-speed.ts enemyMoveBudget: its flying speed aloft, its
// Dashes). Without it, its printed speed through its conditions.
// `broken`: its nerve failed (issue 1501, src/lib/dm/morale.ts), so what it
// looks likely to do is get away.
// `wits`: its band (witsOf), or none for a block with no Intelligence.
// `side`: the side it fights on now, the foes' unless said: its marks are
// whoever stands on the other.
// `waits`: an NPC travelling with the party. Whether it strikes is the
// narrator's to play and the server never swings for it, so nothing is
// guessed for it. So too for a creature that can make no attack now
// (stunned, calmed).
// `sentAt`: the token of the creature its master's Dominate sends it at.
// `holds`: what keeps it from a mark, by the mark's token (Aim below).
// `lands`: whether a blow reaches that mark this turn, walls and bodies
// counted (rankAims).
// `job`: its job in its side, when its prepared fight gave it one
// (standoffAttack).
export type IntentActor = {
  stats: Pick<EnemyStats, "attacks" | "speed"> & { traits?: string[] };
  conditions: string[];
  moveTiles?: number;
  broken?: boolean;
  wits?: Wits | null;
  side?: CombatSide;
  waits?: boolean;
  sentAt?: string | null;
  holds?: (tokenId: string) => AimHold;
  lands?: (tokenId: string) => boolean;
  job?: CompanyJob | null;
};
// `footprint`: the squares it fills a side, one unless said.
export type IntentPosition = { id: string; x: number; y: number; footprint?: Footprint };
// A creature's token as the guess sees it. `down` is a PC at 0 HP: on the
// board, but not something a monster spends its turn on. `side`: the side it
// fights on, the party's unless said. `unseen`: its place is known but it is
// not seen (invisible), so it is anyone's mark only when nobody seen is left.
// `hp` and `maxHp`: its hit points, for the creature that finishes the hurt.
export type IntentMark = IntentPosition & { hidden?: boolean; down?: boolean; side?: CombatSide; unseen?: boolean; hp?: number; maxHp?: number };

// One creature an enemy could go for. `at`: its square, or null with no
// token on a board (a fight played without one). `ac`: its armour class,
// which orders only creatures no square tells apart.
export type Aim = { id: string; at: AimSpot | null; unseen?: boolean; hp?: number; maxHp?: number; ac?: number } & AimHold;
export type AimSpot = { x: number; y: number; footprint?: Footprint };
// What keeps a creature from an aim (src/lib/dm/wits.ts aimHold). `barred`:
// no attack of its can be made at them (it is charmed by them, they are in
// another creature's belly). `feared`: it will not walk closer to them.
// `aside`: they are in the room and not in the fight (legendary-logic.ts
// keepsAside).
export type AimHold = { barred?: boolean; feared?: boolean; aside?: boolean };
// `barred`: it can strike none of these this turn. `why`: on the one it goes
// for first, what sends it there, for the table's line (issue 1786): it is
// the nearest, or already hurt and in reach. Left out with no board, where
// nothing says who is near.
export type RankedAim = { id: string; tiles: number | null; barred?: true; why?: "near" | "hurt" };

type Weighed = { aim: Aim; index: number; tiles: number | null; crow: number };

// The nearer of two. On a board: grid distance first, the straight line to
// break a tie, then the square itself, left before right and up before down.
// The square and not the id: an id is drawn afresh for every fight, so the
// same board would send the same goblin at a different hero each time it was
// set up. The id is left for two that share a square (a rider and its
// mount), so every caller still gets one answer. A creature with no square
// comes after every one that has one; among those, the lower armour class
// and then the order they were given in, as the server's own play ordered a
// fight with no board before wits.
function nearer(a: Weighed, b: Weighed): number {
  if (a.tiles !== null && b.tiles !== null && a.aim.at && b.aim.at) {
    return (
      a.tiles - b.tiles ||
      a.crow - b.crow ||
      a.aim.at.x - b.aim.at.x ||
      a.aim.at.y - b.aim.at.y ||
      (a.aim.id < b.aim.id ? -1 : a.aim.id > b.aim.id ? 1 : 0)
    );
  }
  if (a.tiles !== null || b.tiles !== null) {
    return a.tiles !== null ? -1 : 1;
  }
  const ac = (a.aim.ac ?? Number.MAX_SAFE_INTEGER) - (b.aim.ac ?? Number.MAX_SAFE_INTEGER);
  return ac || a.index - b.index;
}

const apart = (a: AimSpot, b: AimSpot) => footprintDistance(a, a.footprint ?? 1, b, b.footprint ?? 1);
// The straight line between the middles of the two, squared.
function crowLine(a: AimSpot, b: AimSpot): number {
  const from = footprintCentre(a, a.footprint ?? 1);
  const to = footprintCentre(b, b.footprint ?? 1);
  return (from.x - to.x) ** 2 + (from.y - to.y) ** 2;
}

// How far its attacks reach from where it stands, in squares: the longest
// reach or long range on its block, a step for a block that lists none.
function longestReach(stats: IntentActor["stats"]): number {
  return Math.max(1, ...(stats.attacks ?? []).map((attack) => {
    const profile = enemyAttackProfile(attack, stats.traits ?? []);
    return Math.max(profile.reachTiles, profile.ranged ? profile.longRangeTiles : 0);
  }));
}

const hurt = (aim: Aim) => typeof aim.hp === "number" && typeof aim.maxHp === "number" && aim.hp > 0 && aim.hp < aim.maxHp;

// Whom a creature goes for, best first: the one ranking behind the badge,
// the turn the server plays and the monsters' pass in assisted mode.
//
// Everyone goes for the nearest. A creature of ordinary sense first looks
// for one to finish: of the creatures it can reach this turn, the one
// already hurt with the fewest hit points left. That alone makes a side
// focus its fire, since the first blow marks the target for the rest, and
// nothing has to remember who struck whom. It does not leave a creature
// standing beside it to do so (that walk is an opportunity attack taken for
// nothing): with one beside it, it chooses among those beside it.
//
// "Can reach" is its walk and the longest reach or range on its block,
// between the nearest squares of the two (an ogre fills four). `lands` then
// says whether a blow gets there at all, walls and bodies in the way
// counted: walking at a hurt wizard behind the fighter's shield wall spent
// the turn on nothing. Asked only of the ones it would finish. With no
// board, there are no squares to keep anyone out of reach.
//
// One it cannot strike (AimHold) comes last, and one it fears counts so
// while they are out of its reach from where it stands.
//
// Nor does it pick one who keeps out of the fighting while anyone who fights
// is there to be struck: a friend of the scene with four hit points was shot
// dead by the first arrow of the fight, with nobody having chosen it. The GM
// can still send a blow at them.
//
// A creature it cannot see is ranked only when nobody it can see is left: it
// would have to guess where they are (SRD 5.1). No dice and no clock: the
// same fight gives the same answer to every caller.
//
// Not here: the last creature that hurt it, and staying on the creature it
// attacked last. The engine keeps no record of either (a blow that lands
// does not say whose it was), so the animal and the dim bands both go for
// the nearest. Nor ground: cover, height and chokepoints are not read.
export function rankAims(
  actor: Pick<IntentActor, "stats" | "conditions" | "moveTiles" | "wits">,
  from: { x: number; y: number } | null,
  aims: readonly Aim[],
  lands: (id: string) => boolean = () => true,
): RankedAim[] {
  const reach = longestReach(actor.stats);
  const weighed: Weighed[] = aims.map((aim, index) => ({
    aim,
    index,
    tiles: from && aim.at ? apart(from, aim.at) : null,
    crow: from && aim.at ? crowLine(from, aim.at) : 0,
  }));
  const cannot = (entry: Weighed) => entry.aim.barred === true || (entry.aim.feared === true && entry.tiles !== null && entry.tiles > reach);
  const open = weighed.filter((entry) => !cannot(entry));
  const seen = open.filter((entry) => !entry.aim.unseen);
  const among = (seen.length ? seen : open).sort(nearer);
  const fighting = among.filter((entry) => !entry.aim.aside);
  const pool = fighting.length ? fighting : among;
  let why: RankedAim["why"] = pool.length > 1 && pool[0].tiles !== null ? "near" : undefined;
  if (actor.wits === "ordinary") {
    const walk = (actor.moveTiles ?? enemySpeedTiles(actor)) + reach;
    const beside = pool.filter((entry) => entry.tiles !== null && entry.tiles <= 1);
    const within = beside.length ? beside : pool.filter((entry) => !from || (entry.tiles !== null && entry.tiles <= walk));
    // The fewest hit points; the nearer of two as hurt as each other.
    const weakest = within
      .filter((entry) => hurt(entry.aim))
      .sort((a, b) => (a.aim.hp ?? 0) - (b.aim.hp ?? 0))
      .find((entry) => lands(entry.aim.id));
    if (weakest) {
      pool.splice(pool.indexOf(weakest), 1);
      pool.unshift(weakest);
      why = pool.length > 1 ? "hurt" : why;
    }
  }
  return [
    ...pool.map((entry, at) => ({ id: entry.aim.id, tiles: entry.tiles, ...(at === 0 && why ? { why } : {}) })),
    ...(pool === fighting ? among.filter((entry) => entry.aim.aside).map((entry) => ({ id: entry.aim.id, tiles: entry.tiles })) : []),
    ...weighed.filter(cannot).sort(nearer).map((entry) => ({ id: entry.aim.id, tiles: entry.tiles, barred: true as const })),
  ];
}

// What a broken creature looks likely to do, in the words a seat with no
// dictionary reads (an addon's board view): the dictionaries key it.
export const FLEE_VERB = "Flee";

// The likely intent: the monster's primary attack against the creature its
// wits send it for (rankAims), among those standing on the other side that
// its side has found. The primary attack is the first the block lists, unless
// the mark is further than a move could close and the block has something
// that reaches. Null when there is nothing to say: no attacks, or nobody
// standing that it can strike.
export function likelyIntent(
  enemy: IntentActor,
  enemyToken: IntentPosition,
  marks: IntentMark[],
): TokenIntent | null {
  // A broken creature runs: a move with no mark, the only likely intent that
  // is no attack. The board says the verb in the reader's own language
  // (BoardIntent.tsx reads the pair "likely" and "move" as this).
  if (enemy.broken) {
    return { actorTokenId: enemyToken.id, verb: FLEE_VERB, verbKind: "move", targetTokenId: null, source: "likely" };
  }
  const attacks = enemy.stats.attacks ?? [];
  if (enemy.waits || !attacks.length) {
    return null;
  }
  const mine = enemy.side ?? "foe";
  const [first] = rankAims(
    enemy,
    enemyToken,
    marks
      .filter((mark) => !mark.hidden && !mark.down && (mark.side ?? "party") !== mine)
      .filter((mark, _at, standing) => mark.id === enemy.sentAt || !standing.some((other) => other.id === enemy.sentAt))
      .map((mark) => ({ id: mark.id, at: mark, unseen: mark.unseen, hp: mark.hp, maxHp: mark.maxHp, ...enemy.holds?.(mark.id) })),
    enemy.lands,
  );
  if (!first || first.barred) {
    return null;
  }
  const tiles = first.tiles ?? 0;
  let attack = attacks[0];
  // One that keeps back shoots or casts though it could close (issue 1500).
  // With no board there is no square to be beside.
  const afar = standoffAttack(enemy.job, attacks, enemy.stats.traits ?? [], { beside: first.tiles !== null && first.tiles <= 1 });
  // The walk's own count, so the board never shows a reach the walk would
  // refuse, nor a hawk's bow when its wings carry it in (issue #621).
  const canClose = tiles <= (enemy.moveTiles ?? enemySpeedTiles(enemy)) + Math.max(1, enemyAttackProfile(attack, enemy.stats.traits ?? []).reachTiles);
  if (afar) {
    attack = afar;
  } else if (!canClose && attackVerbKind(attack) === "melee") {
    attack = attacks.find((entry) => attackVerbKind(entry) !== "melee") ?? attack;
  }
  const expected = expectedDamage(attack.damage);
  return {
    actorTokenId: enemyToken.id,
    verb: attack.name,
    verbKind: attackVerbKind(attack),
    targetTokenId: first.id,
    ...(expected !== null ? { expected } : {}),
    source: "likely",
  };
}

export type IntentProjectionInput = {
  round: number;
  declared: EncounterIntents;
  // Living enemies with a token on the board, hidden ones included: the
  // viewer's own token list decides which of them are spoken for.
  enemies: Array<IntentActor & { id: string; token: IntentPosition }>;
  // Every creature's token an enemy could be after: the player characters,
  // and the creatures fighting on a side (a dominated ogre, an NPC at the
  // party's side).
  marks: Array<IntentMark & { refId: string }>;
  // The token ids this viewer's projection contains.
  shownTokenIds: Set<string>;
  // Whether this viewer may see enemy numbers (capsFor().enemyNumbers).
  enemyNumbers: boolean;
};

// What one viewer is told. The redaction lives here and nowhere else:
// an actor the viewer's projection does not contain says nothing; a mark it
// does not contain is not named; a number goes only to a seat that may see
// enemy numbers. The DM's projection contains every token and may see
// numbers, so the same three rules hand the DM everything.
export function projectIntents(input: IntentProjectionInput): TokenIntent[] {
  const declared = input.declared.round === input.round ? input.declared.byActor : {};
  const markByRef = new Map(input.marks.map((token) => [token.refId, token]));
  const out: TokenIntent[] = [];
  for (const enemy of input.enemies) {
    if (!input.shownTokenIds.has(enemy.token.id)) {
      continue;
    }
    const said = declared[enemy.id];
    let intent: TokenIntent | null;
    if (said) {
      const targetToken = said.targetRef ? markByRef.get(said.targetRef) : undefined;
      intent = {
        actorTokenId: enemy.token.id,
        verb: said.verb,
        verbKind: said.verbKind ?? "other",
        targetTokenId: targetToken?.id ?? null,
        ...(said.expected !== null ? { expected: said.expected } : {}),
        source: "declared",
      };
    } else {
      intent = likelyIntent(enemy, enemy.token, input.marks);
    }
    if (!intent) {
      continue;
    }
    if (intent.targetTokenId && !input.shownTokenIds.has(intent.targetTokenId)) {
      intent.targetTokenId = null;
    }
    if (!input.enemyNumbers) {
      delete intent.expected;
    }
    out.push({ ...intent, round: input.round });
  }
  return out;
}
