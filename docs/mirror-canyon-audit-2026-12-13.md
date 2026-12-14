# Mirror canyon: chasms, unseen platforms and walls, mirrors

The encounter idea: a colossal canyon crossed only by hopping across invisible
platforms. The platforms show only in reflections, on mirror walls or still
liquid. Unseen obstacles hang in the air too, so a flyer can bump into one.

This audit lists everything the board needs to run that encounter. It covers
each place in the code that reads terrain, so a new kind of ground cannot be
half supported. Each item was checked against the code on `main`
(v0.46.0, f3d6e765e).

## The five new kinds of ground

| Char | Brush | The engine runs it as | Players see it as |
|---|---|---|---|
| `_` | Chasm | its own kind: a drop | a chasm |
| `=` | Unseen platform | clear ground (`.`) | a chasm, until found |
| `*` | Unseen wall | a wall (`#`) to movement, attacks and spells; see-through for sight | the ground around it, until found |
| `%` | Mirror wall | a wall (`#`) | a mirror |
| `:` | Mirror pool | water (`~`) | a mirror pool |

The engine part follows the locked and secret doors pattern.
`effectiveTerrain` hands the engine terrain with `= * % :` already turned
into ground it understands. Movement, sight, cover, spawning and the
underwater checks learn nothing new. An unseen wall is taken back out of
sight terrain, the way a wall of force already is (`zoneSightTerrain`).

Only the chasm is new to the engine:

- **Walkers:** cannot walk through it or stop on it.
- **Flyers:** cross it and may hover over it.
- **Sight and cover:** it blocks no sight and gives no cover.
- **Placement:** nothing is placed on it (spawns, deploys, teleports and summons).

None of the five characters is a letter or a digit, so none collides with a
token glyph in the model's map (`serialize.ts tokenGlyphs`).

## Falling into the chasm

A creature that is not flying (and not levitating) falls when it ends up over
the drop. That happens when it:

- steps off the edge on purpose,
- is shoved, pushed, pulled or dragged there,
- lands a jump on it,
- loses its flight over it, or
- has the ground opened beneath it.

What happens:

- **Damage.** It takes falling damage for the map's **drop depth**: 1d6 per
  10 feet, at most 20d6 (SRD 5.1). The fall goes through the same engines a
  pit trap uses, so Feather Fall and Slow Fall answer it (`openFall`) and
  the roll lands in the log.
- **Where it ends up.** It lands prone at the bottom, out of the fight: its
  token leaves the board. An enemy counts as having left the fight
  (`fled`). The GM can place a character back on the board once they climb
  out.

### Why a new control (AGENTS.md, settings)

- **What goes wrong without it:** falling damage scales with depth, from a
  4d6 ravine to a 20d6 canyon. One fixed number is wrong for most maps.
- **Why an existing control doesn't cover it:** the GM's `apply_hazard`
  fall needs someone to notice the fall. A player's walk never wakes the
  GM, so an engine fall would go unresolved.
- **Who uses it:** any GM who paints a chasm.
- **How it's shown:** one number in feet, default 100. It appears only on a
  map that has a chasm.

## Finding the unseen

What the party has found is kept per board (`battle_maps.found_json`) and
shared by the whole party. A square is found when:

1. **A mirror shows it.** A mirror wall or mirror pool that any character
   can see shows every unseen square in its own line of sight, if that
   square is lit or close enough for the looker's darkvision.
2. **A truer eye sees it.** Truesight within its range, or See Invisibility,
   shows unseen squares the character can see.
3. **It is felt.**
   - A character stands on an unseen platform.
   - Anyone the party can see stands on one.
   - A walk, flight or jump bumps into an unseen wall.
4. **It is searched.** The Search action feels out every unseen square
   within 5 feet, or within 10 feet with a 10-foot pole.

A character plans a walk on the ground they know. The server takes it on
the ground that is really there:

- An unseen wall stops the walk on the square before it.
- A step onto what looks like the drop either finds an unseen platform or
  falls.

The lit squares and their costs come from the ground they know, so neither
gives an unseen square away.

## Every surface, checked

### Engine

- [x] `battlemap/types.ts`: the new characters. `blocksMove` and
  `blocksMoveFor` learn the chasm (walkers only). New `isDrop`, `standsOn`,
  `KNOWN`, and the apparent ground of an unseen wall.
- [x] `battlemap/scene.ts effectiveTerrain`: maps `= * % :` onto engine
  ground. `knownTerrain` and the player's projection hide what has not been
  found.
- [x] `battlemap/movement.ts`: walkers stop short of the drop. A player's
  walk may end on a drop square (one step off the edge), never pass through
  one.
- [x] `dm/zone-rules.ts sightTerrainFor`: an unseen wall does not block
  sight.
- [x] `srd/jump.ts`: a jump may land on what looks like the drop. An unseen
  wall stops the jump in the air, and the jumper falls if that square is
  over the drop.
- [x] Placement (`tactics.ts openSpace`, `paint.ts nearestOpenTile`,
  `generate.ts`, `board-logic.ts`, `footprint.ts spaceRefusal`, teleport,
  feature moves, legendary moves, summons, `swallow.ts besideSquare`):
  nothing is placed on the drop. These all read `blocksMove`, which now
  covers it.
- [x] Forced movement (shove, push, pull, Thunderwave, zone pushes, a
  forced `move_token`, drag set-down): a creature that ends over the drop
  falls (`settleDrops`).
- [x] Flight lost over the drop (prone, speed 0, an Eagle barbarian's burst
  ending, `set_movement` to walk): the creature falls.
- [x] Ground opened by a fight event (`fight-ground`, the "chasm" ground
  kind): standers fall instead of being shuffled aside.
- [x] Enemy pathing: walkers keep off the drop (`blocksMoveFor`). Enemies
  know their own ground, so they walk the true terrain.
- [x] Paint connectivity (`paint.ts`, `template.ts`, `rulesets/validate.ts`):
  a chasm does not count as walling a combatant off, since it can be jumped
  or flown.

### What the party knows

- [x] `battlemap/view.ts`: terrain projection, found set, reachable squares
  and costs from known ground, and the steps off the edge offered to a
  walker.
- [x] `battle-map/move/route.ts`: plans on known ground and walks the true
  ground, with bumps, finds and falls.
- [x] `dm/map-tools.ts move_token` (the GM moving a character): true
  ground, finds along the path, falls.
- [x] `dm/object-actions.ts` Search: feels out unseen squares nearby.
- [x] `battlemap/move-undo.ts`: a walk that found something or fell cannot
  be taken back.

### GM and model

- [x] `battlemap/serialize.ts`: a legend line for each new kind, only on
  maps that have it, so ordinary maps cost no prompt tokens. Also the drop
  depth, the squares already found, and "do not describe unfound squares".
- [x] `dm/fight-ground-logic.ts GROUND_KINDS`, which must equal `BRUSHES`,
  with their plain-word lines.
- [x] An AI GM runs the encounter the way it runs any authored fight. The
  GM paints the canyon in the workshop, links it to a prepared fight, and
  the AI GM starts that fight (`prepared-encounter-tool.ts`). Deploying the
  map carries the drop depth. The random map generator is left alone on
  purpose:
  - Its only input is the place's ambience bed (a cave, a mountain), not
    words.
  - A field on `start_encounter` would cost every table's prompt room.
  - A drop it invented from a place name ("Redrock Canyon") would surprise
    a table with a lethal fall it never chose.
- [x] Drop depth: `battle_maps` and `prepared_maps.drop_feet`, deploy
  copies it, workshop bundles carry it, and the studio and workshop
  inspectors show it on maps with a chasm.

### Screens

- [x] `paint.ts BRUSHES`, labels and effects; `mapToolState.ts BRUSH_KEYS`
  (8, 9, 0, -, =).
- [x] Play board (`battleMapCanyon.tsx`): the chasm drawn as a gorge seen
  from above (cliff faces under the rims, the floor far below), a platform
  as a floating stone slab, an unseen wall as a pane of force, a mirror as
  framed polished glass, a mirror pool as dark still water. The GM sees the
  unseen squares faded, with a "hidden from players" badge. A found square
  shimmers in when it appears. A step off the edge is marked only under the
  pointer (or an aimed tap), and asks before it is taken.
- [x] A map key on the board (`BoardMapKey.tsx`): one row per kind the
  viewer's terrain holds, folded to a button and remembered per device.
- [x] Editor canvas (`canyonDraw.ts`), the palette swatches (`mapUi.tsx`)
  and the painted renderer (`render/renderer.js`): the same gorge, slabs,
  panes and mirrors.
- [x] `capabilities.ts` flag `chasmTerrain`: the new brushes show only on a
  host that has them.
- [x] Addons: `board-bridge.ts` names, `contracts.ts` (reads `TERRAIN`), and
  `docs/addons/extension-points.md`.
- [x] Client apps: they compile the server's screens (`@/app/*`) and hold
  no terrain tables of their own, so a rebuild carries this. Checked file by
  file in the PR.

### Left alone, on purpose

- Heights on the board. A chasm is one drop, and the board still keeps no
  altitude. A creature at the bottom is off the board, not at a second
  level.
- A climb back out mid-fight. The chasm is defined as too deep for that.
  For a drop a creature can climb in a fight, paint climb ground.
- Imported maps (Universal VTT, Watabou) have no drop, platform or mirror
  to import.
