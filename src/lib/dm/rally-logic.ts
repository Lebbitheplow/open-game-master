// Rally, the rules (issue 1501, step 3): who may call a broken side back,
// who rolls when it does, and what the call's result says. The engine rolls
// each save itself (src/lib/dm/rally.ts); a creature that passes turns back
// and fights.
//
// As ruled on the issue: one more value in the action list take_action
// already has, the leader's action, and the turn the engine plays for a
// leader whose side has broken (src/lib/dm/morale-turn.ts rallyTurn).
//
// Pure: no database and no dice, so scripts/test-rally-logic.mjs loads it
// directly.
import type { LeadFalls } from "@/lib/dm/lead-ways-logic";
import { leaderNow, MORALE_DC } from "@/lib/dm/morale-logic";
import type { ToolError } from "@/lib/dm/tool-errors";

// The save a rallied creature makes: the Wisdom save that broke it, against
// the plain morale number, with the leader's Charisma added. Never the
// harder number: that one is for the moment a leader falls, and a side whose
// leader has fallen has nobody to rally it. A first number, tuned with
// morale's after live play.
export const RALLY_DC = MORALE_DC;

// "Helped by the leader's Charisma": its modifier on each roll, and never
// under 0. A leader of low Charisma helps nobody, but its call does not make
// a creature less likely to turn back than its own save would.
export function rallyHelp(charisma: number | null | undefined): number {
  return typeof charisma === "number" && Number.isFinite(charisma) ? Math.max(0, Math.floor((charisma - 10) / 2)) : 0;
}

// One creature of the side as the rules here see it. `standing`: still in the
// fight, so one that has left the map is gone. `rallied`: a rally has reached
// it once already in this fight. `hears`: it can hear the call (not deafened,
// not asleep, and no Silence on it or on the one calling).
export type RallyCreature = {
  id: string;
  name: string;
  cr: number;
  standing: boolean;
  broken: boolean;
  rallied: boolean;
  hears: boolean;
  // Its prepared fight names it the leader (EncounterEnemy.leads).
  leads?: boolean;
};

// The creature that may rally the side: its leader, while it stands and its
// own nerve holds ("a leader or officer who held"). Null for a side with no
// leader, and for one whose leader is down or has broken. `falls`: where the
// side's author said the next one takes over (lead-ways-logic.ts), the one
// who did may rally too.
export function rallyLeader(side: ReadonlyArray<Pick<RallyCreature, "id" | "cr" | "standing" | "broken" | "leads">>, falls?: LeadFalls): string | null {
  const leaderId = leaderNow(side, falls);
  return side.find((creature) => creature.id === leaderId && creature.standing && !creature.broken)?.id ?? null;
}

// Why a rally cannot be made. `not_leader` and `broken` are who may rally,
// which the engine holds only the AI to (`held`); the rest is that there is
// nobody for the call to reach, which is true whoever makes it.
export type RallyBar = "broken" | "not_leader" | "nobody_broken" | "rallied_already" | "unheard";

export type RallyPlan =
  // `rollers`: who rolls, in the side's order. `unheard`: broken creatures
  // the call does not reach; they keep their one rally for a later call.
  | { ok: true; rollers: string[]; unheard: string[] }
  // `leader`: the side's leader if it has one standing whose nerve held.
  | { ok: false; why: RallyBar; leader: string | null };

// Whether `rallierId` can rally its side now, and who rolls.
//
// `side`: every enemy fighting on that side, fallen ones included, as morale
// reads it (morale.ts moraleSide), so the leader is the same creature here
// as there: one whose challenge rating is above every other's. A side of
// equals has none, and neither has a creature alone, so nobody rallies
// those; and the next highest does not become the leader when the first
// falls, so a side whose leader is down cannot be rallied at all.
// `held`: the caller is the AI, which is held to the leader. A person
// running the table keeps a free hand over who calls (an officer, a
// sergeant), as with the other rules the engine holds only the model to.
// `falls`: what the side's author said happens when its leader falls; with
// "next" the leader is whoever took over.
export function rallyPlan(side: readonly RallyCreature[], rallierId: string, held: boolean, falls?: LeadFalls): RallyPlan {
  const rallier = side.find((creature) => creature.id === rallierId);
  const leader = rallyLeader(side, falls);
  const barred = (why: RallyBar): RallyPlan => ({ ok: false, why, leader });
  if (!rallier || !rallier.standing) {
    return barred("not_leader");
  }
  if (held && rallier.broken) {
    return barred("broken");
  }
  if (held && leaderNow(side, falls) !== rallier.id) {
    return barred("not_leader");
  }
  const broken = side.filter((creature) => creature.standing && creature.broken && creature.id !== rallier.id);
  if (!broken.length) {
    return barred("nobody_broken");
  }
  const fresh = broken.filter((creature) => !creature.rallied);
  if (!fresh.length) {
    return barred("rallied_already");
  }
  const rollers = fresh.filter((creature) => creature.hears).map((creature) => creature.id);
  if (!rollers.length) {
    return barred("unheard");
  }
  return { ok: true, rollers, unheard: fresh.filter((creature) => !creature.hears).map((creature) => creature.id) };
}

// The refusal for a rally that cannot be made, in the engine's two kinds of
// "no" (tool-errors.ts): each is the game saying no, and each says that the
// action was not spent, so the leader still has it for something else.
export function rallyRefusal(name: string, bar: RallyBar, leaderName: string | null): ToolError {
  const said: Record<RallyBar, string> = {
    broken: `${name} is broken itself: its nerve failed, so it rallies nobody. It runs (take_action dash or disengage, move_token away, enemy_flees to leave the fight) or yields.`,
    not_leader: leaderName
      ? `${name} is not its side's leader: only the leader rallies, and that is ${leaderName}, on its own turn.`
      : `${name} is not its side's leader, and the side has none standing whose nerve held: nobody rallies it.`,
    nobody_broken: `Nobody on ${name}'s side is broken: there is no one to rally.`,
    rallied_already: `Every broken creature on ${name}'s side has been rallied once in this fight, and none is rallied twice.`,
    unheard: `No broken creature can hear ${name} (deafened, asleep, or Silence on one of them): the rally reaches nobody.`,
  };
  return { error: `${said[bar]} Nothing was spent.`, refused: "rules" };
}

const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export type RallyRoll = { name: string; total: number | null; back: boolean };

// What the take_action call's result says of a rally, for the GM alone: who
// turned back, who stayed broken, and that none of them is asked again.
// Said once, here, when it happens: a creature that turned back simply loses
// its one word in the fight state.
export function rallyReport(leaderName: string, help: number, rolled: readonly RallyRoll[], unheard: readonly string[] = []): string {
  const said = (entry: RallyRoll) => `${entry.name} (WIS save ${entry.total ?? "failed"})`;
  const back = rolled.filter((entry) => entry.back);
  const stayed = rolled.filter((entry) => !entry.back);
  const parts = [`Rally, DC ${RALLY_DC}${help > 0 ? `, +${help} for ${leaderName}'s Charisma` : ""}.`];
  if (back.length) {
    parts.push(`${listed(back.map(said))} ${back.length === 1 ? "turns" : "turn"} back and ${back.length === 1 ? "fights" : "fight"} on.`);
  }
  if (stayed.length) {
    parts.push(`${listed(stayed.map(said))} ${stayed.length === 1 ? "stays" : "stay"} broken.`);
  }
  parts.push(rolled.length === 1 ? "It is not rallied again in this fight." : "None of them is rallied again in this fight.");
  if (unheard.length) {
    parts.push(`${listed(unheard)} did not hear it.`);
  }
  return parts.join(" ");
}

// The line the table reads when the engine plays the rally for a leader
// whose turn nobody played: who called, and how it went, with no numbers.
// `leaderName`: null for a leader the party has not found (issue 1501, step
// 5, leader-logic.ts), whose call the table hears without being told whose
// it was.
export function rallyLine(leaderName: string | null, rolled: readonly RallyRoll[]): string {
  const back = rolled.filter((entry) => entry.back).map((entry) => entry.name);
  const stayed = rolled.filter((entry) => !entry.back).map((entry) => entry.name);
  const parts = [leaderName ? `${leaderName} rallies its side.` : "A voice among the enemy calls its side back."];
  if (back.length) {
    parts.push(`${listed(back)} ${back.length === 1 ? "turns" : "turn"} back to fight.`);
  }
  if (stayed.length) {
    parts.push(`${listed(stayed)} ${stayed.length === 1 ? "keeps" : "keep"} running.`);
  }
  return parts.join(" ");
}
