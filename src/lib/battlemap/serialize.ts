import { isPetToken, petRefParts } from "@/lib/battlemap/pet-ref";
import { PIT_FEET, TERRAIN, tileIndex, type AmbientLight, type BattleToken, type MapLight, type TokenKind } from "@/lib/battlemap/types";
import { dropFeetOf } from "@/lib/battlemap/drop-logic";
import { fallingDamageDice } from "@/lib/srd/hazards";
import { footprintDistance, footprintTiles, type Footprint } from "@/lib/battlemap/footprint";
import { describeScene, type DoorStates, type MapLabel } from "@/lib/battlemap/scene";
import { withAnchors, type SpellZone } from "@/lib/battlemap/zones";
import { describeZones } from "@/lib/battlemap/zones-describe";
import { describeParts } from "@/lib/battlemap/parts-describe";
import type { MovingPart } from "@/lib/battlemap/moving-parts";

// Model-facing map text: an ASCII grid with token overlay letters plus a
// token list carrying exact ids and coordinates. Target is under ~1.5k
// chars for a 20x15 grid so combat prompts stay lean.

export type SerializableMap = {
  width: number;
  height: number;
  // The DRAWN terrain, so the model can see where the doors are; which of
  // them are shut is said below (src/lib/battlemap/scene.ts).
  terrain: string;
  ambient: AmbientLight;
  lights: MapLight[];
  doors?: DoorStates;
  labels?: MapLabel[];
  // Spell areas on the board (src/lib/battlemap/zones.ts), one line each.
  spellZones?: SpellZone[];
  // The chasm's depth and the unseen squares the party has found
  // (src/lib/dm/drops.ts, src/lib/battlemap/unseen.ts).
  dropFeet?: number | null;
  found?: number[];
  movingParts?: MovingPart[];
};

// The legend for the mirror canyon's ground, said only on a map that has it:
// an ordinary board's prompt costs nothing more (a 16 GB model's table
// keeps its room).
export function describeDrop(map: Pick<SerializableMap, "terrain" | "width" | "dropFeet" | "found">): string[] {
  const has = (ch: string) => map.terrain.includes(ch);
  const lines: string[] = [];
  if (has(TERRAIN.chasm) || has(TERRAIN.platform)) {
    const feet = dropFeetOf(map);
    lines.push(`_ chasm: a drop ${feet} ft deep (${fallingDamageDice(feet)}). Flyers cross it; anyone else who steps, is pushed or lands there falls and leaves the fight. The server drops them; do not roll the fall.`);
  }
  if (has(TERRAIN.pit)) {
    lines.push(`& pit: ${PIT_FEET} ft deep. Whoever is pushed in falls (1d6) and stays there; climbing down or out costs double. The server does the fall.`);
  }
  if (has(TERRAIN.platform)) {
    lines.push("= unseen platform: footing over the chasm the party sees as the drop until a mirror shows it or someone stands on or searches it.");
  }
  if (has(TERRAIN.unseenwall)) {
    lines.push("* unseen wall: blocks movement, flying and attacks, not sight; the party walks into it until found.");
  }
  if (has(TERRAIN.mirrorwall) || has(TERRAIN.mirrorpool)) {
    lines.push("% mirror wall (a wall), : mirror pool (water): a mirror shows whoever sees it every unseen square it faces.");
  }
  if (has(TERRAIN.platform) || has(TERRAIN.unseenwall)) {
    const found = (map.found ?? []).slice(0, 40).map((index) => `(${index % map.width},${Math.floor(index / map.width)})`);
    lines.push(`${found.length ? `Unseen squares the party has found: ${found.join(", ")}. ` : ""}Never describe an unseen square the party has not found.`);
  }
  return lines;
}

// PCs get A-Z in party order; enemies get digits then lowercase letters.
// A mount and the rider on it are one piece on the board (the two entries
// of db/battle-maps.ts listStandings share a token), so they share a letter.
export function tokenGlyphs(tokens: BattleToken[]): Map<string, string> {
  const glyphs = new Map<string, string>();
  const pcLetters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const enemyLetters = "123456789abcdefghijklmnopqrstuvwxyz";
  let pcAt = 0;
  let enemyAt = 0;
  for (const token of tokens) {
    if (glyphs.has(token.id)) {
      continue;
    }
    if (token.kind === "pc") {
      glyphs.set(token.id, pcLetters[pcAt % pcLetters.length]);
      pcAt += 1;
    } else {
      glyphs.set(token.id, enemyLetters[enemyAt % enemyLetters.length]);
      enemyAt += 1;
    }
  }
  return glyphs;
}

// The ranges from one square to other tokens, grouped by the names the
// Combatants legend gives them, so a list reads the same whoever moved:
// "Enemies: Goblin 30 ft; Goblin 2 ADJACENT (melee range, 5 ft). PCs: Brom 20 ft."
// "Allies" are the enemy rows that stand with the party of their own will
// (src/lib/dm/combatant.ts allyRowIds): listed under "Enemies", a friend at a
// hero's elbow read as a foe in melee range (arc run 2026-12-26, F79).
const DISTANCE_GROUPS: Array<[string, TokenKind[], "ally"?]> = [
  ["Enemies", ["enemy"]],
  ["Allies", ["enemy"], "ally"],
  ["PCs", ["pc"]],
  ["Pets", ["npc"]],
  ["Others", ["npc", "prop"]],
];

// How many squares a token fills (a Large enemy two by two), for a caller
// that can read its size; absent, one.
export type FootprintOf = (token: Pick<BattleToken, "kind" | "refId">) => Footprint;

// Measured nearest square to nearest square, as every rule measures it
// (src/lib/dm/board-reach.ts tilesApart). Anchor to anchor called a hero
// toe to toe with an ogre's far side "10 ft", in the lines the prompt calls
// authoritative, while the attack it then refused or allowed read 5.
export function describeDistances(
  from: { x: number; y: number; footprint?: Footprint },
  others: BattleToken[],
  footprintOf: FootprintOf = () => 1,
  allies: ReadonlySet<string> = new Set(),
): string {
  return DISTANCE_GROUPS.flatMap(([label, kinds, only]) => {
    const entries = others
      .filter((other) => kinds.includes(other.kind) && (other.kind !== "enemy" || allies.has(other.refId) === (only === "ally")) && isPetToken(other) === (label === "Pets"))
      .map((other) => {
        const tilesApart = footprintDistance(from, from.footprint ?? 1, other, footprintOf(other));
        return `${other.name} ${tilesApart <= 1 ? "ADJACENT (melee range, 5 ft)" : `${tilesApart * 5} ft`}`;
      });
    return entries.length ? [`${label}: ${entries.join("; ")}.`] : [];
  }).join(" ");
}

// What a figure is to the party. A person or a thing the GM set down fights
// nobody: called an enemy here, the innkeeper was one to a model that reads
// this list to pick its targets.
function roleWord(token: BattleToken, tokens: BattleToken[], allies: ReadonlySet<string>): string {
  const ownerId = petRefParts(token.refId)?.ownerId;
  if (ownerId) {
    return `${tokens.find((other) => other.refId === ownerId)?.name ?? "the party"}'s pet`;
  }
  return token.kind === "pc" ? "PC" : token.kind === "enemy" ? (allies.has(token.refId) ? "ally" : "enemy") : token.kind === "npc" ? "bystander" : "object";
}

// `statuses` maps a token's refId to a short status note appended to its
// combatant line (DOWN, DYING, conditions), so the model sees drift-free
// state next to each position.
export function serializeMapForPrompt(
  map: SerializableMap,
  tokens: BattleToken[],
  statuses?: Map<string, string>,
  footprintOf: FootprintOf = () => 1,
  // The enemy rows on the party's side of their own will: named allies.
  allies: ReadonlySet<string> = new Set(),
): string {
  const glyphs = tokenGlyphs(tokens);
  const grid = map.terrain.split("");
  // Every square a creature fills carries its letter, so a Large ogre reads
  // as the two by two it is.
  for (const token of tokens) {
    for (const tile of footprintTiles(token, footprintOf(token))) {
      if (tile.x < map.width && tile.y < map.height) {
        grid[tileIndex(map.width, tile.x, tile.y)] = glyphs.get(token.id) ?? "?";
      }
    }
  }

  const lines: string[] = [];
  lines.push(
    `Battle map ${map.width}x${map.height} tiles (1 tile = 5 ft). Coordinates are (col,row); (0,0) is top-left.`,
  );
  lines.push(
    "Legend: . floor | # wall (blocks movement and sight) | ~ water (difficult) | , difficult ground | + door | | low wall or fence (blocks walking, not sight or flying; half cover behind it). Letters and digits are combatants.",
  );
  lines.push(...describeDrop(map));
  lines.push(...describeScene({ doors: map.doors ?? {}, labels: map.labels ?? [] }));
  lines.push(...describeParts(map.movingParts ?? []));
  lines.push(...describeZones(withAnchors(map.spellZones ?? [], tokens, map), map.width));
  // Column header uses last-digit ruler so wide maps stay aligned.
  const header = Array.from({ length: map.width }, (_, x) => String(x % 10)).join("");
  lines.push(`   ${header}`);
  for (let y = 0; y < map.height; y += 1) {
    const row = grid.slice(y * map.width, (y + 1) * map.width).join("");
    lines.push(`${String(y).padStart(2, " ")} ${row}`);
  }

  const tokenLines = tokens.map((token) => {
    const glyph = glyphs.get(token.id) ?? "?";
    const ref = token.kind === "enemy" ? ` [enemyId=${token.refId}]` : "";
    const status = statuses?.get(token.refId);
    return `${glyph}=${token.name} (${roleWord(token, tokens, allies)})${ref} at (${token.x},${token.y})${status ? ` [${status}]` : ""}`;
  });
  lines.push(`Combatants: ${tokenLines.join("; ")}`);

  // Precomputed ranges from each PC to every enemy and every other PC: tile
  // counting on the ASCII grid is exactly the arithmetic small models get
  // wrong, so these lines are the authoritative distances the prompt points at.
  const pcTokens = tokens.filter((token) => token.kind === "pc");
  const enemyTokens = tokens.filter((token) => token.kind === "enemy");
  // A pet sent away from its owner has ranges of its own; at their heel it
  // shares theirs, and a second row would say the same again.
  const sentOut = tokens.filter((token) => {
    const owner = isPetToken(token) ? pcTokens.find((pc) => pc.refId === petRefParts(token.refId)?.ownerId) : undefined;
    return owner && footprintDistance(token, footprintOf(token), owner, footprintOf(owner)) > 1;
  });
  if (pcTokens.length && (enemyTokens.length || pcTokens.length > 1)) {
    const rows = pcTokens.map(
      (pc) => `- ${pc.name}: ${describeDistances(pc, [...enemyTokens, ...pcTokens.filter((other) => other.id !== pc.id)], footprintOf, allies)}`,
    );
    rows.push(...sentOut.map((pet) => `- ${pet.name}: ${describeDistances(pet, [...enemyTokens, ...pcTokens], footprintOf, allies)}`));
    lines.push(`Distances (authoritative; do not re-count tiles):\n${rows.join("\n")}`);
  }

  const lightParts: string[] = [`Ambient light: ${map.ambient}.`];
  if (map.lights.length) {
    lightParts.push(
      `Fixed lights at ${map.lights.map((light) => `(${light.x},${light.y})`).join(", ")} (bright ${map.lights[0].brightRadius} tiles).`,
    );
  }
  const carriers = tokens.filter((token, at) => token.lightRadius > 0 && tokens.findIndex((other) => other.id === token.id) === at);
  if (carriers.length) {
    lightParts.push(`Carrying light: ${carriers.map((token) => token.name).join(", ")}.`);
  }
  lines.push(lightParts.join(" "));

  return lines.join("\n");
}
