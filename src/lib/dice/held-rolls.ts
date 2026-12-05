// Whose rolls the game parks instead of rolling at once. Two reasons put a
// player here, and both produce the same pending-roll card:
//
// - real dice: the player opted in and the campaign's dice policy allows it
//   (the numbers are typed or reported by a Pixels die, so trust is the
//   campaign's call);
// - digital dice: the player asked for their rolls to wait for them, then
//   rolls each on screen themselves (the Roll button, a throw of the die, a
//   shake of the phone). The server still draws every number, so no policy
//   gates it. Stored as "held".
//
// A player chooses for all their rolls at once or kind by kind (DiceChoices
// below): initiative on screen and the rest by the server, say.
//
// Pure and alias-import-free so scripts/test-held-rolls.mjs can load it.

// What a player rolling real dice is asked for, said wherever they opt in.
// Every d20 a GM's call throws for a character goes through one door
// (src/lib/dm/character-roll.ts), which holds the call for the card: a
// request_roll and a pc_attack park their own, and every other check, save,
// contest and attack waits the same way, the saves the engine forces and
// concentration included ("A seat on physical dice rolls its own saves,
// including saves the engine forces", maintainer decision R5 of the
// 2026-11-09 gap sweep, after issue #896). A roll made outside any of the
// GM's calls (a death save as the turn passes once the GM has spoken, a
// disease's save at a rest) has no call to hold, and is still thrown.
// The healing dice of a character's own feature, potion, spell or Healer's
// kit, and the temporary hit points a feature or spell gives, go through the
// same door (character-roll.ts rollOwnDice; issue 902: Second Wind was rolled
// for a seat on physical dice). The sentence does not name them; its second
// half is what holds them. One healing spell over several creatures is one
// call, so each creature's roll waits in turn (mutations.ts healList).
// Hit dice at a short rest are the player's own request, with no call to
// hold: the sheet takes the dice where the player asks for them
// (sheet/hit-dice/route.ts), and the GM's spend for a player at the table
// goes through the door (hit-dice.ts).
// Not yet held: a character's other dice inside a call (the damage of a
// spell that makes no attack roll, a reaction's or a rider's dice) are thrown
// where they stand. scripts/test-enforce-sweep-dice-sites.mjs lists them as
// class "D".
export const REAL_DICE_SCOPE =
  "You roll your attacks and their damage, initiative, and every check and save your character makes, the saves a spell, trap or monster forces on you included. Only a roll that comes between the GM's moves, such as a death save as your turn begins, may be rolled for you.";

// Who throws a roll, in the three kinds of dice a table has:
//
// - "server": the game rolls it the moment it is called (server dice);
// - "digital": the roll waits on a card and the player rolls it on screen, by
//   pressing Roll, throwing the die or shaking a phone (digital dice). The
//   server still draws every number;
// - "physical": the player rolls real dice and types the faces, or a
//   Bluetooth die reports them (physical dice), where the table allows it.
export const DICE_HANDS = ["server", "digital", "physical"] as const;
export type DiceHand = (typeof DICE_HANDS)[number];

// The kinds of roll a player may choose a hand for. An attack and its damage
// are one choice: a to-hit roll the player made is followed by damage they
// make, and the server's d20 by the server's damage (pc-attack-parked.ts).
export const ROLL_GROUPS = ["initiative", "attack", "check", "save", "other"] as const;
export type RollGroup = (typeof ROLL_GROUPS)[number];
export type DiceChoices = Record<RollGroup, DiceHand>;

// The choice a stored roll kind falls under. Healing, hit dice and every
// other die of the character's own ("custom") are "other".
export function rollGroupOf(kind: string | null | undefined): RollGroup {
  switch (kind) {
    case "initiative":
      return "initiative";
    case "attack":
    case "damage":
      return "attack";
    case "skill_check":
    case "ability_check":
      return "check";
    case "saving_throw":
    case "death_save":
      return "save";
    default:
      return "other";
  }
}

export function sameDiceForAll(hand: DiceHand): DiceChoices {
  return { initiative: hand, attack: hand, check: hand, save: hand, other: hand };
}

// The one hand every kind of roll uses, or null when they differ.
export function uniformDiceHand(choices: DiceChoices): DiceHand | null {
  const first = choices[ROLL_GROUPS[0]];
  return ROLL_GROUPS.every((group) => choices[group] === first) ? first : null;
}

// A stored or posted choice, read strictly: every kind named, each with a
// hand the game knows. Anything else is no choice at all.
export function readDiceChoices(raw: unknown): DiceChoices | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const from = raw as Record<string, unknown>;
  const choices = {} as DiceChoices;
  for (const group of ROLL_GROUPS) {
    const hand = from[group];
    if (hand !== "server" && hand !== "digital" && hand !== "physical") {
      return null;
    }
    choices[group] = hand;
  }
  return choices;
}

export type HeldRollMember = {
  userId: string;
  useRealDice: boolean;
  holdRolls: boolean;
  // The hand for each kind of roll, once the player has chosen with the dice
  // picker. Absent for a member who never has (and from a host older than the
  // picker): the two flags above then say it for every kind alike.
  diceRolls?: DiceChoices | null;
};

// Why one roll was parked. It is written on the pending roll when it is
// parked, because the two reasons are answered differently: real dice are
// typed by the player and believed, a held roll is thrown by the server the
// moment the player lets it go.
//
// The third reason is the game's own: the server has thrown the dice and the
// roll waits on what the player does with them (src/lib/dm/after-roll.ts).
//
// The fourth is too: no die is thrown yet, and the player may replace it with
// a number Portent foretold (src/lib/dm/foretold-logic.ts).
//
// The fifth holds no roll of this player's at all: another creature is about
// to roll, and the player watching for Portent may answer (src/lib/dm/foresight.ts).
//
// The sixth holds no roll either: a creature is walking out of the player's
// reach, and they decide whether to spend their reaction on an opportunity
// attack (src/lib/dm/opportunity-ask.ts).
export type ParkReason = "real_dice" | "held" | "after_roll" | "foretold" | "watch" | "opportunity";

type DicePreferences = Pick<HeldRollMember, "useRealDice" | "holdRolls" | "diceRolls">;

// What the player asked for, kind by kind, before the table's policy is
// asked: their own choices, or what the two flags say for every kind.
export function diceChoicesOf(member: DicePreferences | null | undefined): DiceChoices {
  if (member?.diceRolls) {
    return member.diceRolls;
  }
  return sameDiceForAll(member?.useRealDice ? "physical" : member?.holdRolls ? "digital" : "server");
}

// The flags a choice shows to a screen older than the picker, which reads
// only them: physical when any kind is, held when any kind is digital.
export function diceFlagsOf(choices: DiceChoices): { useRealDice: boolean; holdRolls: boolean } {
  return {
    useRealDice: ROLL_GROUPS.some((group) => choices[group] === "physical"),
    holdRolls: ROLL_GROUPS.some((group) => choices[group] === "digital"),
  };
}

// Who throws this kind of roll for this player at this table, now. Physical
// dice need the table's leave: where the policy is closed, a player who also
// rolls some of their dice on screen rolls these there too, and anyone else's
// go back to the server, as they did before a player could choose by kind.
export function diceHandFor(
  dicePolicy: string,
  member: DicePreferences | null | undefined,
  group: RollGroup,
): DiceHand {
  if (!member) {
    return "server";
  }
  const asked = diceChoicesOf(member)[group];
  if (asked === "physical" && dicePolicy !== "real_allowed") {
    return member.holdRolls ? "digital" : "server";
  }
  return asked;
}

const REASON_OF_HAND: Record<DiceHand, ParkReason | null> = { server: null, digital: "held", physical: "real_dice" };

// Why a roll of this kind parks for this player, or null when the server
// throws it. With no kind, the strongest reason any of their rolls parks
// for: real dice win when a player asked for both, since at a table that
// allows them the player has dice in hand.
export function parkReasonFor(
  dicePolicy: string,
  member: DicePreferences | null | undefined,
  kind?: string | null,
): ParkReason | null {
  if (!member) {
    return null;
  }
  if (kind) {
    return REASON_OF_HAND[diceHandFor(dicePolicy, member, rollGroupOf(kind))];
  }
  const hands = ROLL_GROUPS.map((group) => diceHandFor(dicePolicy, member, group));
  return hands.some((hand) => hand === "physical") ? "real_dice" : hands.some((hand) => hand === "digital") ? "held" : null;
}

// Whether faces a player typed are believed for this parked roll. The roll
// must have been parked for real dice, and the table must still allow them
// for this player and this kind of roll now: a policy closed while the roll
// waited closes this too. A roll parked before the reason was recorded (null)
// is judged by what the table and the player say today.
export function mayTypeFaces(
  parkedFor: ParkReason | null,
  dicePolicy: string,
  member: DicePreferences | null | undefined,
  kind?: string | null,
): boolean {
  if (parkedFor === "held" || parkedFor === "after_roll" || parkedFor === "foretold" || parkedFor === "watch" || parkedFor === "opportunity") {
    return false;
  }
  return parkReasonFor(dicePolicy, member, kind) === "real_dice";
}

// The players some roll parks for, with the kinds it parks for each. A plain
// set of their ids to code that asks only "does this player roll anything of
// their own" (the GM's prompt), and asked by kind through seatHolds.
export class HeldSeats extends Set<string> {
  private readonly groups = new Map<string, Set<RollGroup>>();

  hold(userId: string, group: RollGroup) {
    this.add(userId);
    const held = this.groups.get(userId) ?? new Set<RollGroup>();
    held.add(group);
    this.groups.set(userId, held);
  }

  holds(userId: string, kind: string): boolean {
    return this.groups.get(userId)?.has(rollGroupOf(kind)) ?? false;
  }
}

// Whether a roll of this kind parks for this player. A plain set (a test's,
// a caller that never heard of kinds) holds every kind for those it names.
export function seatHolds(held: ReadonlySet<string>, userId: string | null | undefined, kind: string): boolean {
  if (!userId) {
    return false;
  }
  return held instanceof HeldSeats ? held.holds(userId, kind) : held.has(userId);
}

export function heldRollUserIds(
  dicePolicy: string,
  members: ReadonlyArray<HeldRollMember>,
): HeldSeats {
  const seats = new HeldSeats();
  for (const member of members) {
    for (const group of ROLL_GROUPS) {
      if (diceHandFor(dicePolicy, member, group) !== "server") {
        seats.hold(member.userId, group);
      }
    }
  }
  return seats;
}

// The hands a player rolls with themselves at this table, each with the
// kinds of roll it covers in ROLL_GROUPS order: physical first, then digital,
// and nothing for the kinds the server rolls. Empty for a player whose every
// roll the server throws. What the GM's prompt says about a seat
// (src/lib/dm/held-dice-logic.ts) is read off this, so a player who rolls
// initiative on screen and nothing else is described as exactly that.
export type HeldHand = { hand: Exclude<DiceHand, "server">; groups: RollGroup[] };

export function heldHandsOf(dicePolicy: string, member: DicePreferences | null | undefined): HeldHand[] {
  const hands: HeldHand[] = [];
  for (const hand of ["physical", "digital"] as const) {
    const groups = ROLL_GROUPS.filter((group) => diceHandFor(dicePolicy, member, group) === hand);
    if (groups.length) {
      hands.push({ hand, groups });
    }
  }
  return hands;
}
