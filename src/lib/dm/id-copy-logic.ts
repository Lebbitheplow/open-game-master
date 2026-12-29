import { levenshtein } from "./entity-logic.ts";

// A record's id as a model copies it back. Pure, for the resolvers that
// take a ref (enemy-damage.ts resolveEnemyRef, combatant.ts resolveCombatant,
// rolls.ts resolveSheetRef) and for the calls themselves, mended once as they
// are read (known-ids.ts), so that every tool sees the id that was meant.
//
// An id copied with one of its dash-separated blocks left out:
// Qwen3.6-35B sent "5fe5fb1f-c121-4dbb-84a1f6645639" for Goblin 2's
// "5fe5fb1f-c121-4dbb-8db4-84a1f6645639", and after the refusal told the
// attack as never made, so the player's declared blow was lost (play test
// 2026-12-20, L#10). Every other block, in order and whole, is the id's own,
// so this is that id and no nearest guess; a ref that two ids could have
// lost a block from names neither.
function idWithBlockDropped(ref: string, id: string): boolean {
  const blocks = id.split("-");
  const sent = ref.toLowerCase().split("-");
  if (blocks.length < 4 || sent.length !== blocks.length - 1) {
    return false;
  }
  return blocks.some((_, skipped) => blocks.filter((__, index) => index !== skipped).every((block, index) => block.toLowerCase() === sent[index]));
}

// How many characters an id may be off by and still be that id. The run's
// miscopied ids were one or two off ("fedcdf24-12bd-..." for "fecedf24-12bd-
// ...", arc run 2026-12-28, five forms of one hero's id, one of them sent
// three times over); two ids drawn at random differ in some thirty places.
const MISCOPIED = 3;
// Every other id must be at least this much farther off, so that a table
// whose ids were numbered by hand never has one taken for its neighbour.
const CLEAR_BY = 6;
// Long enough to be a record's id, never a word or a name.
const ID_CHARS = 28;

// The one id of these that `ref` is a miscopy of, or null: the id itself, an
// id with a block left out, or one a few characters off where no other comes
// near it.
export function idMeant(ref: string, ids: readonly string[]): string | null {
  const sent = ref.trim().toLowerCase();
  const known = [...new Set(ids)].map((id) => ({ id, off: levenshtein(sent, id.toLowerCase()) })).sort((a, b) => a.off - b.off);
  if (known[0]?.off === 0) {
    return known[0].id;
  }
  const dropped = known.filter(({ id }) => idWithBlockDropped(sent, id));
  if (dropped.length) {
    return dropped.length === 1 ? dropped[0].id : null;
  }
  const [best, next] = known;
  return best && sent.length >= ID_CHARS && best.off <= MISCOPIED && (!next || next.off >= best.off + CLEAR_BY) ? best.id : null;
}

// A call's arguments with every miscopied id in them put right, wherever it
// stands: a field, a list, an entry of a list of attacks. Read as text, so no
// tool's shape has to be known here.
export function mendIds(text: string, ids: readonly string[]): string {
  return text.replace(/(?<![0-9a-z-])[0-9a-z]+(?:-[0-9a-z]+){3,}(?![0-9a-z-])/gi, (ref) => (ref.length < ID_CHARS ? ref : (idMeant(ref, ids) ?? ref)));
}
