// Who is acting in the engine call running now: the character or creature
// whose tool call it is (pc_attack's characterId, enemy_attack's enemyId, an
// area's caster). Damage applied while the call runs is theirs, which is how
// the damage a swallowed creature deals its swallower from inside is counted
// wherever it lands (src/lib/dm/swallow.ts noteBlowFromInside, called from
// enemy-damage.ts applyEnemyDamage): a weapon, a smite or a Sneak Attack
// riding it, a spell, an area, a reaction or a feature's spend.
//
// Set around the synchronous handlers only (encounter-tools.ts
// applyEncounterCall, mutations.ts applyDmMutation), so no other request's
// call can run while it is set.

// `using`: what they act with, where the call names it: a weapon, a spell, an
// item. Kept on a foe they fell (db/encounters.ts patchEnemyHp).
export type ActingParty = { kind: "sheet" | "enemy"; ref: string; using?: string };

let acting: ActingParty | null = null;
let means = "";

// How many engine calls are running one inside another: a tool's handler is
// the first, and a call it makes of another tool (an attack applying its
// damage through apply_damage) the second. A call is counted only where
// withActor runs: the two tool doors (encounter-tools.ts applyEncounterCall,
// mutations.ts applyDmMutation) and the features that name who acts. A
// handler reached another way starts at no depth: apply_hazard
// (invoke-dispatch.ts), a trap a hero walks onto or an opportunity attack
// they draw through the board's move route, an enemy's turn the backstop
// plays.
let depth = 0;

// How many asPartOfAHit calls are running.
let inAHit = 0;

export function withActor<T>(party: ActingParty | null, run: () => T): T {
  const before = acting;
  const outermost = depth === 0;
  const strikerBefore = striker;
  const meansBefore = means;
  acting = party ?? before;
  // Another's answer inside a blow is not dealt with the blow's weapon.
  means = party?.using ?? (outermost || (party && party.ref !== before?.ref) ? "" : means);
  // A tool call reached from outside starts knowing nothing of what struck.
  // One called inside it shares its caller's: cast_at_enemy pays for an
  // item's action through the cast guard's own call, and the damage lands
  // after that inner call has returned.
  if (outermost) striker = null;
  depth += 1;
  try {
    return run();
  } finally {
    acting = before;
    means = meansBefore;
    if (outermost) striker = strikerBefore;
    depth -= 1;
  }
}

// What the acting character struck with, where the engine path knows it: a
// weapon attack's weapon (attack-blow.ts, opportunity-strike.ts), the item
// whose action is being played (feature-action-cast.ts). `item: null` means
// it is known that no item struck (an unarmed strike, a natural weapon, a
// class feature's action). A kill credits only that item's growth
// (src/lib/dm/item-growth.ts); where nothing is known (a spell from the
// character's own slots, an area, a reaction), every growing item they wield
// is credited, since a focus or wand may have carried it.
export type Striker = { sheetId: string; item: string | null };

let striker: Striker | null = null;

export function withStriker<T>(next: Striker | null, run: () => T): T {
  const before = striker;
  striker = next ?? before;
  try {
    return run();
  } finally {
    striker = before;
  }
}

// Whether the blow landing now is a melee one, for what asks how near the
// striker stood where no board can say (foe-falls.ts, Touch of Death).
let inMelee = false;

export function withMeleeBlow<T>(melee: boolean, run: () => T): T {
  const before = inMelee;
  inMelee = melee;
  try {
    return run();
  } finally {
    inMelee = before;
  }
}

export function struckInMelee(): boolean {
  return inMelee;
}

// For the rest of the tool call running now: the cast guard pays for an
// item's action before the spell tool that plays it lands its damage. Outside
// any tool call there is no scope to end it, so nothing is kept.
export function noteStriker(next: Striker): void {
  if (depth > 0) striker = next;
}

export function currentStriker(): Striker | null {
  return striker;
}

// The apply_damage run inside this lands damage that is part of a hit some
// door already deals: a save's damage and a spell's darts (cast-at-player.ts),
// the damage an attack prints beside its blow (enemy-hit.ts resolveOnHit).
// Whether that hit is kept on record is the door's to say (last-hit.ts
// openEffect, openLastHit; a blow on a steed keeps none), so apply_damage
// keeps none of its own, whatever called the door. Depth alone said so only
// for a door inside a counted call: at no depth the apply_damage read as
// called on its own, and one hit was on record twice (two hits in the Hand,
// and a ward spending a second die on damage it had already answered).
export function asPartOfAHit<T>(run: () => T): T {
  inAHit += 1;
  try {
    return run();
  } finally {
    inAHit -= 1;
  }
}

// Whether the handler running now was called on its own (by the GM, the
// console or a card), not by another tool's handler. apply_damage keeps a
// record of its damage for a reaction to answer only then (last-hit.ts
// openEffect): inside an attack, the attack's own record holds it. A door
// that calls it for part of its own hit says so (asPartOfAHit).
export function calledOnItsOwn(): boolean {
  return depth <= 1 && inAHit === 0;
}

export function currentActor(): ActingParty | null {
  return acting;
}

// Damage that lands under a name of its own, whoever it is credited to: a
// running spell, a feature's lasting harm.
export function withMeans<T>(name: string, run: () => T): T {
  const before = means;
  means = name || before;
  try {
    return run();
  } finally {
    means = before;
  }
}

// What the blow landing now is dealt with, or "" where nothing says.
export function currentMeans(): string {
  return means || striker?.item || "";
}

// Whose turn the engine is working through when the fight's own state does
// not say it: a creature's turn ends as the pointer moves on past the
// character after it (turn-end.ts), so the mark that burns as its turn ends
// (Acid Arrow) is dealt on that creature's turn, not on the character's the
// pointer leaves (src/lib/dm/swallow.ts counts damage from inside so).
let turnOf: string | null = null;

export function withTurnOf<T>(id: string, run: () => T): T {
  const before = turnOf;
  turnOf = id;
  try {
    return run();
  } finally {
    turnOf = before;
  }
}

export function turnInHand(): string | null {
  return turnOf;
}

// The field naming who acts, by tool: a character's own calls, and the
// creature's.
const SHEET_FIELDS: Record<string, string> = {
  pc_attack: "characterId",
  cast_at_enemy: "characterId",
  use_reaction: "characterId",
  use_resource: "characterId",
  use_item: "characterId",
  take_action: "characterId",
  aoe_damage: "casterCharacterId",
};
const ENEMY_FIELDS: Record<string, string> = {
  enemy_attack: "enemyId",
  cast_at_player: "casterEnemyId",
  aoe_damage: "casterEnemyId",
  take_action: "enemyId",
};

// What a call says it is done with.
const MEANS_FIELDS = ["spell", "weapon", "attack", "item"];

// Read before the tool validates its arguments, so anything JSON can hold
// (null, an array, a number) names no one here and the tool's own schema
// refuses it.
//
// `sheetIdOf` turns a character's name into their sheet id, as the handlers
// read it (rolls.ts resolveSheetRef): a call may name either, and what a fall
// pays its killer needs the sheet.
export function actorOfCall(name: string, rawArguments: string, sheetIdOf: (ref: string) => string | undefined = () => undefined): ActingParty | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArguments || "{}");
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const args = parsed as Record<string, unknown>;
  const text = (field: string | undefined) => (field && typeof args[field] === "string" && (args[field] as string).trim() ? (args[field] as string).trim() : null);
  const said = MEANS_FIELDS.map((field) => text(field)).find(Boolean);
  const using = said ? { using: said.slice(0, 80) } : {};
  const sheet = text(SHEET_FIELDS[name]);
  if (sheet) {
    return { kind: "sheet", ref: sheetIdOf(sheet) ?? sheet, ...using };
  }
  const enemy = text(ENEMY_FIELDS[name]);
  return enemy ? { kind: "enemy", ref: enemy, ...using } : null;
}
