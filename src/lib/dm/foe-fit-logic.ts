// What to send next when a roster is refused, as the call itself.
//
// "Use fewer or weaker enemies. What fits: one foe of challenge 4 at most" was
// read as an order to change the story's foe: an assassin came back as a
// bandit, two hook horrors as one renamed "cave stalker", four ghouls were
// given up though three would have passed, and one roster was sent again
// unchanged (live openings, 2026-12-31). The ceiling is the same; the refusal
// now names the largest number of these very foes that fits it, or a weaker
// creature's block to fight under the story's own name. Pure, so
// scripts/test-foe-fit.mjs runs it without a database.
import { nameSimilarity } from "@/lib/dm/entity-logic";
import { containsPhrase, textKey, words } from "@/lib/language/text-logic";
import { evaluateEncounter, highestCrThatFits, xpForCr } from "@/lib/srd/encounter-math";
import { SRD_CREATURES, type SrdCreature } from "@/lib/srd/srd-creatures";

export type FitFoe = {
  // "custom" for a creature the GM made up and rated itself.
  slug: string;
  name: string;
  cr: number;
  type?: string;
  // Somebody no other block may stand in for and no count may leave out: a
  // person of the Cast, a character's own sheet, a foe back from a fight.
  fixed?: boolean;
  // A rider's mount, or the rider: the pair is not taken apart here.
  paired?: boolean;
};

const call = (entry: Record<string, string | number | undefined>) => JSON.stringify(Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined)));

// A werewolf is a humanoid in the book and no stand-in for an assassin.
const isShifter = (creature: SrdCreature | undefined) => Boolean(creature?.traits.some((line) => /^Shapechanger\b/.test(line)));

// A weaker block like this one: of its kind, close under what fits, and built
// most like it (abilities, size, speed, what it shrugs off). Null where no
// such creature is.
export function weakerLike(foe: Pick<FitFoe, "slug" | "type" | "cr">, most: number): SrdCreature | null {
  const own = SRD_CREATURES.find((creature) => creature.slug === foe.slug);
  const kind = words(own?.type ?? foe.type ?? "")[0];
  const like = SRD_CREATURES.filter((creature) => creature.cr <= most && creature.cr < foe.cr && kind && words(creature.type)[0] === kind && isShifter(creature) === isShifter(own) && !containsPhrase(creature.name, "Swarm"));
  const top = Math.max(...like.map((creature) => xpForCr(creature.cr)));
  const apart = (creature: SrdCreature) =>
    12 * Math.log2(top / xpForCr(creature.cr)) +
    (own
      ? (Object.keys(own.abilities) as Array<keyof SrdCreature["abilities"]>).reduce((sum, ability) => sum + Math.abs(own.abilities[ability] - creature.abilities[ability]), 0) +
        (own.size === creature.size ? 0 : 10) +
        (Boolean(own.resist) === Boolean(creature.resist) ? 0 : 20) +
        Math.abs(own.speeds.walk - creature.speeds.walk)
      : 0);
  return like.sort((a, b) => apart(a) - apart(b))[0] ?? null;
}

// A kind with nobody weaker in the book (an ogre is the least of the giants)
// is made up at the challenge that fits.
function standIn(foe: FitFoe, cr: number, count: number | undefined): string {
  const like = weakerLike(foe, cr);
  return call(like ? { monster: like.slug, name: foe.name, count } : { monster: `Lesser ${foe.name}`, name: foe.name, cr, count });
}

// The words after a "too deadly" refusal, or "" when no single change is sure
// to pass (people of the Cast alone past the party, mounts in the roster).
// `beside`: who already stands in the fight.
export function smallerRoster(partyLevels: number[], ceiling: number, roster: readonly FitFoe[], beside: { own: number[]; led: number[] } = { own: [], led: [] }): string {
  const foes = roster.filter((entry) => !entry.fixed);
  if (!foes.length || roster.some((entry) => entry.paired)) {
    return "";
  }
  const strongest = foes.reduce((top, entry) => (entry.cr > top.cr ? entry : top));
  const same = foes.filter((entry) => entry.slug === strongest.slug && entry.name === strongest.name);
  const others = roster.filter((entry) => !same.includes(entry)).map((entry) => entry.cr);
  const standing = [...beside.own, ...others];
  const fits = (count: number) => evaluateEncounter(partyLevels, [...standing, ...new Array<number>(count).fill(strongest.cr)], beside.led).adjustedXp <= ceiling;
  let most = same.length - 1;
  while (most > 0 && !fits(most)) {
    most -= 1;
  }
  const count = (number: number) => (number > 1 ? number : undefined);
  const fewer = most > 0 ? `${most} of these ${same.length} fit${most === 1 ? "s" : ""}, ${call({ monster: strongest.slug === "custom" ? strongest.name : strongest.slug, ...(strongest.slug === "custom" ? { cr: strongest.cr } : { name: strongest.name }), count: count(most) })}, and the rest can come with add_enemies once some have fallen` : "";
  const cr = highestCrThatFits(partyLevels, ceiling, { count: same.length, beside: standing, led: beside.led });
  const weaker = cr === null || cr >= strongest.cr ? null : strongest.slug === "custom" ? call({ monster: strongest.name, cr, count: count(same.length) }) : standIn(strongest, cr, count(same.length));
  const all = same.length > 1 ? `all ${same.length}` : strongest.name;
  const ways = [fewer, weaker ? `${all} ${strongest.slug === "custom" ? "at a lower challenge" : "on a weaker creature's block, under the same name"}, ${weaker}` : ""].filter(Boolean);
  return ways.length ? ` To keep the story's foe: ${ways.join("; or ")}.${others.length && roster.length > same.length ? " Send the others beside it as they were." : ""}` : "";
}

// The creatures a name nobody knows is nearest to: one whose whole name it
// holds or that holds its last word ("cave troll", "goblin shaman"), or one
// misspelt ("gobln").
const NEAR = 0.75;
export function nearestCreatures(asked: string, known: ReadonlyArray<{ slug: string; name: string }>, limit = 4): string[] {
  const last = words(asked.replace(/[-_]/g, " ")).at(-1) ?? "";
  const plain = last.length > 3 && /s$/i.test(last) ? last.slice(0, -1) : last;
  const spelt = asked.replace(/[-_]/g, " ");
  const near = known.flatMap((entry) => {
    const alike = nameSimilarity(textKey(entry.name), textKey(spelt));
    const score = alike >= NEAR ? 3 + alike : containsPhrase(spelt, entry.name) ? 2 : plain.length > 2 && containsPhrase(entry.name, plain) ? 1 : 0;
    return score ? [{ slug: entry.slug, score }] : [];
  });
  return [...new Set(near.sort((a, b) => b.score - a.score).map((entry) => entry.slug))].slice(0, limit);
}

// The words after an unknown monster's refusal: the name can fight, on its own
// rating or on a real creature's block. `cr`: what fits this party for that
// many (cast-foes-logic.ts standInCr).
export function underItsOwnName(asked: { monster: string; name?: string; count?: number }, cr: number, known: ReadonlyArray<{ slug: string; name: string; cr: number }>): string {
  const count = (asked.count ?? 1) > 1 ? asked.count : undefined;
  const title = (asked.name ?? asked.monster).replace(/[-_]/g, " ").trim().replace(/(^|\s)\p{Ll}/gu, (letter) => letter.toUpperCase());
  // One past the party would only be refused again.
  const near = nearestCreatures(asked.monster, known.filter((entry) => entry.cr <= cr));
  const made = `${call({ monster: asked.monster, name: asked.name, cr, count })} makes it up at a challenge that fits this party`;
  const real = `${call({ monster: near[0] ?? "<nearest real creature>", name: title, count })} gives it a real creature's block${near.length > 1 ? ` (near it: ${near.join(", ")})` : ""}`;
  return ` It can still fight under that name: ${(near.length ? [real, made] : [made, real]).join(", or ")}.`;
}
