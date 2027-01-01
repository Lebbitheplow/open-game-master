import type { Campaign } from "@/lib/db/campaigns";
import type { Npc } from "@/lib/db/npcs";
import { bestiaryFor, resolveMonster } from "@/lib/bestiary";
import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { listHomebrewMonsters } from "@/lib/bestiary/homebrew-monsters";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { getActiveEncounter, listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import { writeEnemyBlock } from "@/lib/db/enemy-form";
import { lastAppearanceOfNpc } from "@/lib/db/foe-history";
import { tableAuthors } from "@/lib/db/homebrew";
import { storedSide } from "@/lib/dm/combat-sides-logic";
import { creatureSaidOf, type NamedCreature } from "@/lib/dm/npc-kind-logic";
import { SRD_CREATURES } from "@/lib/srd/srd-creatures";

type TableOf = Pick<Campaign, "id" | "gameSettings">;
type Person = Pick<Npc, "statBlock" | "race"> & Partial<Pick<Npc, "id" | "name" | "aliases" | "role" | "trait">>;
export type NpcBlock = { slug: string; name: string; stats: EnemyStats };

const noHumanoid = (type: unknown) => {
  const kind = normalizeCreatureType(type);
  return kind !== null && kind !== "humanoid";
};

// Every creature this table knows by name that is no humanoid: the SRD's,
// its world's own names for them, and the ones its authors made.
function knownCreatures(campaign: TableOf): NamedCreature[] {
  return [
    ...SRD_CREATURES,
    ...bestiaryFor(campaign.gameSettings),
    ...tableAuthors(campaign.id).flatMap((author) => listHomebrewMonsters(author).map((monster) => ({ name: monster.draft.name, type: monster.draft.stats.type ?? "" }))),
  ]
    .filter((creature) => noHumanoid(creature.type))
    .map((creature) => ({ name: creature.name, type: normalizeCreatureType(creature.type) ?? "" }));
}

function blockNamed(campaign: TableOf, ref: string): NpcBlock | null {
  const block = ref.trim() ? resolveMonster(ref, campaign.gameSettings, { userIds: tableAuthors(campaign.id) }) : null;
  return block && noHumanoid(block.stats.type) ? { slug: block.slug, name: block.reskinName ?? block.baseName, stats: block.stats } : null;
}

// The creature a word or two names ("manticore", "a griffon"), when it is no
// humanoid: what set_npc's race and add_companion's are read by.
export function creatureCalled(campaign: TableOf, words: string): NpcBlock | null {
  const said = creatureSaidOf({ name: "", role: words }, knownCreatures(campaign));
  return said ? blockNamed(campaign, said.name) : null;
}

// The creature somebody described is, for one who has no record yet.
export function creatureDescribed(campaign: TableOf, person: { name: string; role?: string; trait?: string }): NpcBlock | null {
  const said = creatureSaidOf(person, knownCreatures(campaign));
  return said ? blockNamed(campaign, said.name) : null;
}

// The block of the creature an NPC is, or null for a person: their own stat
// block, the one they fought with before, or what the record says of them. A
// people on the record (an elf called Basilisk) settles that they are one.
export function creatureBlockOf(campaign: TableOf, npc: Person): NpcBlock | null {
  if (npc.statBlock) {
    return blockNamed(campaign, npc.statBlock);
  }
  const before = npc.id ? lastAppearanceOfNpc(campaign.id, npc.id) : null;
  if (before && noHumanoid(before.stats.type)) {
    return blockNamed(campaign, before.slug) ?? { slug: before.slug, name: before.displayName, stats: before.stats };
  }
  return npc.race || !npc.name ? null : creatureDescribed(campaign, { name: npc.name, role: npc.role, trait: npc.trait });
}

// Nothing on record says what they are, so a fight can only take them for a
// person under arms: asked about where the storyteller can still say so.
export function kindUntold(npc: Pick<Npc, "statBlock" | "race" | "role">): boolean {
  return !npc.statBlock && !npc.race && !npc.role;
}

// The free allies on the board who were taken for people that way.
export function guessedPeople(rows: readonly EncounterEnemy[], cast: readonly Npc[]): string[] {
  return rows
    .filter((row) => !noHumanoid(row.stats.type) && cast.some((npc) => npc.id === row.npcId && npc.state.custody !== "captive" && kindUntold(npc)))
    .map((row) => row.displayName);
}

// Someone of the party's side already fielded as a person, named a creature
// while the fight is on: their row takes that block, with the wounds they
// have. A foe keeps the one the fight was weighed with. Whether it did.
export function blockNow(campaign: TableOf, npcId: string, creature: NpcBlock): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const row = encounter ? listEnemies(encounter.id).find((enemy) => enemy.npcId === npcId && enemy.status === "alive") : undefined;
  if (!encounter || !row || row.stats.polymorphedFrom || noHumanoid(row.stats.type) || storedSide(encounter.sides, "enemy", row.id) !== "party") {
    return false;
  }
  writeEnemyBlock(row.id, creature.slug, creature.stats, row.currentHp <= 0 ? 0 : Math.max(1, creature.stats.maxHp - (row.maxHp - row.currentHp)));
  return true;
}

// The creature an NPC is, by the name a creature-keyed rule reads
// (src/lib/srd/roll-keys.ts creatureFits), for the checks the server rolls
// against them itself: a haggle with a shop's keeper, a social check, a
// relationship beat's charm. Those calls name no `creature`, so a Glazed
// Blade's "advantage on Charisma (Persuasion) checks made to interact with
// humanoids and fey" never rode a haggle with a human shopkeeper (issue
// #1416), nor a Belt of Dwarvenkind a dwarf's.
//
// The type of the creature they are ("dragon"), else the people the table
// recorded ("hill_dwarf", which is a humanoid and a dwarf), else a humanoid:
// the people a table talks and trades with are humanoids unless the story
// says otherwise. No NPC (a shop with no keeper named) is someone behind the
// counter all the same.
export function npcCreature(campaign: Campaign, npc: Person | null | undefined): string {
  const type = npc ? normalizeCreatureType(creatureBlockOf(campaign, npc)?.stats.type) : null;
  return type ?? (npc?.race || "humanoid");
}
