// A record's id as a model copies it back. Pure, for the resolvers that
// take a ref (enemy-damage.ts resolveEnemyRef, combatant.ts resolveCombatant).
//
// An id copied with one of its dash-separated blocks left out:
// Qwen3.6-35B sent "5fe5fb1f-c121-4dbb-84a1f6645639" for Goblin 2's
// "5fe5fb1f-c121-4dbb-8db4-84a1f6645639", and after the refusal told the
// attack as never made, so the player's declared blow was lost (play test
// 2026-12-20, L#10). Every other block, in order and whole, is the id's own,
// so this is that id and no nearest guess; a ref that two ids could have
// lost a block from names neither.
export function idWithBlockDropped(ref: string, id: string): boolean {
  const blocks = id.split("-");
  const sent = ref.toLowerCase().split("-");
  if (blocks.length < 4 || sent.length !== blocks.length - 1) {
    return false;
  }
  return blocks.some((_, skipped) => blocks.filter((__, index) => index !== skipped).every((block, index) => block.toLowerCase() === sent[index]));
}
