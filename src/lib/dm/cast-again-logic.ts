// A buff cast again on a creature that still has it from the same caster
// (arc run F112): Mage Armor went on Ilvane at 8:40 and again one turn later,
// nobody having asked, and cast_buff took a second 1st-level slot for a
// spell with close to eight hours left. A table would say "it is still up".
// The cast is refused unspent with the time left. A casting the caster's own
// player asked for this turn is never refused (cast-buff.ts): the check is
// for a recast nobody asked for, and the player's word is how the AI GM
// casts it again. `renew` is the console's "Cast it again" for a human GM;
// it is not in the model's tool text, where every word is paid on every
// turn and the 48K budget has none to spare.
//
// Pure: the conditions and their records come in.

import { textKey } from "../language/text-logic.ts";

export type RunningRecord = { spell?: string; source?: string; rounds?: number; slotLevel?: number };

type Holder = { name: string; conditions: readonly string[]; conditionMeta?: Record<string, RunningRecord | undefined> | null };

// The record of `spell` laid by `casterId` as `condition` (or a form of it:
// "aid (+5)") that the creature still holds, or null.
export function runningFrom(holder: Holder, condition: string, spell: string, casterId: string): RunningRecord | null {
  const wanted = textKey(condition);
  for (const held of holder.conditions) {
    const record = holder.conditionMeta?.[held];
    if (record && record.source === casterId && textKey(record.spell ?? "") === textKey(spell) && textKey(held).startsWith(wanted)) {
      return record;
    }
  }
  return null;
}

// How long a count of rounds is, in the words a table uses: rounds inside a
// minute, then minutes, then hours.
export function timeLeftWords(rounds: number | undefined): string {
  if (rounds === undefined) {
    return "no end set";
  }
  if (rounds < 10) {
    return `${rounds} round${rounds === 1 ? "" : "s"} left`;
  }
  const minutes = Math.round(rounds / 10);
  if (minutes < 60) {
    return `about ${minutes} minute${minutes === 1 ? "" : "s"} left`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} hour${hours === 1 ? "" : "s"}${rest ? ` ${rest} minutes` : ""} left`;
}

// The refusal, when every creature named still has the spell from this
// caster at the slot level asked or higher. One who lacks it, or a higher
// slot, makes it a real new casting.
export function castAgainProblem(input: {
  caster: { id: string; name: string };
  spell: string;
  condition: string;
  slotLevel: number | null;
  targets: readonly Holder[];
}): string | null {
  if (!input.targets.length) {
    return null;
  }
  const running = input.targets.map((target) => runningFrom(target, input.condition, input.spell, input.caster.id));
  if (running.some((record) => record === null || (input.slotLevel !== null && (record.slotLevel ?? 0) < input.slotLevel))) {
    return null;
  }
  const lines = input.targets.map((target, index) => `${target.name} (${timeLeftWords(running[index]!.rounds)})`);
  return `${input.spell} from ${input.caster.name} is still running on ${lines.join(", ")}. Nothing was cast or spent. Tell the table it is still up. It is cast again, its time started over, when the caster's player asks for it (at the console: Cast it again).`;
}
