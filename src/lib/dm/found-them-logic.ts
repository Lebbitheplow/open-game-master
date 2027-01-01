// What finds the party while time passes (world-tick-logic.ts
// timeskipDisturbance). The roll only said that something did, and the
// storyteller told a quiet row of two hours: nobody at the table could know
// that the ten hours had stopped for a reason (full epic run 2027-01-01, #36).
// The server names it, the table reads it in the journey's own line, and the
// storyteller plays it or tells how it passes them by.
//
// Each is a start and no more: what it is, what it wants and whether it means
// harm are the storyteller's. Pure.

export type FoundWhere = "water" | "road" | "wild_day" | "wild_night" | "settled" | "underground";

export const FOUND_THEM: Readonly<Record<FoundWhere, readonly string[]>> = {
  water: [
    "a boat on a course that closes with theirs",
    "something large moving under the keel",
    "a light low on the water that answers no hail",
    "wreckage ahead, and somebody clinging to it",
    "a fog coming down over the water all at once",
  ],
  road: [
    "riders coming up fast from behind",
    "a patrol that wants names and business",
    "a traveller in trouble beside the way",
    "a beast that has caught their scent",
    "a barrier across the way that did not fall there by chance",
  ],
  wild_day: [
    "a beast that has caught their scent",
    "hunters who did not expect to meet anyone here",
    "smoke close by, where no camp should be",
    "somebody watching them from cover",
  ],
  wild_night: [
    "a beast circling close by",
    "footsteps that stop whenever they listen",
    "a fire where no camp should be",
    "somebody creeping up on them in the dark",
  ],
  settled: [
    "a knock, and a voice that gives no name",
    "a thief at their packs",
    "a noise from where nobody should be",
    "watchmen who want to know who is here",
    "somebody who has been looking for them",
  ],
  underground: [
    "something moving in the dark, coming nearer",
    "stones falling where somebody has stepped",
    "voices from a way they had not seen",
    "a cold draught, and a smell of something alive",
  ],
};

export function pickFound(where: FoundWhere, roll: () => number): string {
  const all = FOUND_THEM[where];
  return all[Math.min(all.length - 1, Math.max(0, Math.floor(roll() * all.length)))];
}
