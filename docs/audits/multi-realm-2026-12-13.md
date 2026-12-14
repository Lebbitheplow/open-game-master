# Many lands in one campaign: research, design and audit (2026-12-13)

Prompted by issue 1352 ("Multiple Regions/Worlds"): a player whose campaign
crosses into a second world found no way to give it a second region map. They
read the app right. A campaign holds exactly one region map, and nothing in
the engine knows that one place can be an ocean or a plane away from another.

This document has four parts: what other tools and the rules do (research),
the design we recommend, what the app does today (audit, every area), and the
work in phases with the tests each phase needs.

**As built (same day, branch `realms`).** Every phase below shipped, with
these differences from the plan:

- `travel` gained `to` and `realm` only. How a crossing goes is not a model
  field: a known crossing keeps its own kind, a new one is a sea route, and
  a pass or a portal is charted from the realm settings. The 48K trimmed
  tool set still keeps its 1,500 spare (the fields were paid for by tighter
  wording in `travel` itself).
- The finished crossing lands the party itself, through the same gated
  `move_party` path (`invoke-dispatch.ts`), so a model that forgets the move
  never leaves the party at sea.
- Travel spells add no fields either: a cast through the slot path leaves a
  passage on the clock, and the next `move_party` is resolved by it (the
  Teleport table, Plane Shift's "in or near", a known circle).
- The realm line in the GM's state costs 17 tokens on a multi-realm table
  and none on a single-realm one.
- Sequels are one switch, "Continue the story", in the picker that already
  existed; character events are copied into the sequel (seq -1) rather than
  the table rebuilt, so deleting the old campaign keeps them.

Line numbers come from two trees: `origin/main` at 0.46.0 (f3d6e765e) where
marked `main:`, otherwise the 0.43.0 checkout the audit ran in. They drift by
a few lines between the two; the function names are stable.

---

## 1. Research

### 1.1 How other tools hold several maps

| Tool | Model | Where the party is |
|---|---|---|
| Foundry VTT | One "scene" per map; a navigation bar; journal notes on a scene. Pins that jump to another scene come from modules | The active scene; the GM pulls players to it |
| Roll20 | One "page" per map | A "player ribbon" the GM drags; players can be split onto other pages |
| World Anvil, LegendKeeper | Maps nest: a pin or a drawn area opens a child map, galaxy down to a room | Not modelled |
| Kanka | Every location has one parent ("a tavern, a city, a planet"); maps hang off locations | Not modelled |
| Azgaar FMG | One file is one world: states, provinces, burgs | Not modelled |

The shared shape: world or plane, then continent or realm, then region, then
settlement, then site, linked by pins. None of them charges for travel: the
GM moves a pointer. That part is ours to build.

### 1.2 How tables keep travel honest

- **SRD 5.1** gives the numbers: travel pace (30/24/18 miles a day), Forced
  March, vessel speeds (galley 4 mph, sailing ship 2, longship 3, keelboat 1,
  rowboat 1.5) with ships able to sail up to 24 hours a day, ship's passage at
  1 sp a mile and coach at 3 cp a mile, food and water per day.
- **The spells carry their own limits.** Teleport: same plane, a d100 on the
  familiarity table, mishaps for 3d10 force. Teleportation Circle: only to a
  permanent circle whose sigil sequence the caster knows, 50 gp consumed.
  Plane Shift: a rod attuned to the plane, lands "in or near" the target
  unless a circle is known. Gate: a 5,000 gp diamond. Word of Recall: a
  prepared sanctuary. Transport via Plants: a plant seen or touched, same
  plane. Find the Path: same plane. Forbiddance blocks planar arrival.
- **The SRD's own planes text** says planar travel is by spell or by portal,
  a fixed link between two specific places.
- **Hexcrawl practice** (The Alexandrian): time in 4-hour watches, an
  encounter check per watch, navigation by terrain. **Journey roles** (The
  One Ring): each traveller has a job on the road.
- **Montage or play it out:** the common advice is a montage when the road
  holds no decision, and a played scene only where a choice matters.

### 1.3 How games stop fast travel trivializing the world

Skyrim: fast travel only to places already discovered, and game time passes
by distance. Baldur's Gate 3: waypoints unlock by walking near them; blocked
in fights. Sunless Sea and FTL: every crossing burns a resource. Fallout 4
survival: off entirely. The pattern: **unlock by reaching, always pay time,
spend something, keep some risk.**

### 1.4 Names we may use

Inside SRD 5.1 text, structural: Material Plane, Ethereal Plane (Border and
Deep), Astral Plane, Transitive, Inner, Outer, Upper and Lower Planes, the
four Elemental Planes, Elemental Chaos, Demiplanes. Also present in passing:
Feywild, Shadowfell, Nine Hells, City of Brass, Elysium, Mechanus, Arborea,
Beastlands, Pandemonium. **Not in SRD 5.1, never use:** Sigil, Outlands,
Mount Celestia, Ysgard, Limbo, Acheron, Arcadia, Bytopia, Gehenna, Astral
Sea, Wildspace, Underdark, Avernus, any published world. Arcane Gate is not
an SRD 5.1 spell. Cue texts and examples use only the structural names or
invented ones (house rule: no example names in cues).

---

## 2. Recommended design

### 2.1 One new idea: the realm

A **realm** is any land with its own region map: a continent, an island, a
plane, a demiplane, another world. Realms form a tree (a world holds its
continents; a plane stands on its own), and every place belongs to exactly
one realm through its top-level ancestor.

- **A campaign starts with one realm and shows nothing new.** Its single
  region map is that realm's map. A single-realm table sees today's app,
  pays no prompt tokens, and meets no new control (AGENTS.md settings rules:
  no creator field, no toggle).
- **A second realm appears when the story needs one:** the GM's `travel` to
  a land that does not exist yet, the DM's "New realm" on the map, or an
  import that brings a workshop's land in.
- **"Realm" in the code, "realm" on screen.** "Region" stays the name of the
  map, as it is today. The WorldForge Atlas's drawn "regions" (polygons) stay
  as they are.

### 2.2 Crossings: the only way between realms

A **crossing** is a known way from one realm to another, modelled on the
SRD's portal: two fixed ends. Kinds:

| Kind | Ends | Cost charged by the server | Time |
|---|---|---|---|
| Sea route | A port in each realm | Fare 1 sp a mile per traveller, or an owned ship and crew | miles / vessel mph, up to 24 h a day aboard |
| Overland pass | A place in each realm (same world) | None beyond the march | SRD pace, forced march |
| Portal | A place in each realm | What the portal asks (a key item, a condition, a time) | None, or what the author set |
| Teleportation circle | A permanent circle with a sigil sequence | Spell slot, 50 gp consumed, the sigil known | 1 minute |

Spells that need no crossing are paid where they are cast (2.4). **Rules by
realm kind**, held by the server and not by the model: no walking or sailing
between planes; Teleport, Transport via Plants and Find the Path stay on
their plane; Plane Shift and Gate reach other planes; another world of the
Material Plane is reached only by portal, Gate or a crossing the author
made.

The first crossing between two realms **fixes its distance**: the model may
say "three weeks at sea" once, the server stores the miles, and every later
voyage on that route costs the same. A crossing the model invents has a
floor by kind (a sea route between continents is at least a few hundred
miles) so it cannot price an ocean as an afternoon.

### 2.3 Moving the party

- **`move_party` stays the tool for arriving inside a realm.** It is refused
  (`refused: "rules"`, "Nothing moved") when the target place is in another
  realm and no crossing or spell was settled this turn. This is the pattern
  `payForTeleport` already uses on the battle map (`token-rules.ts:87-130`).
- **`travel` gains `to`** (a place, new or known) and optional `by` (a
  crossing, a vessel, a spell). With `to` in another realm it resolves or
  creates the crossing, charges it, runs the days through the existing
  `travelDays` (camps, night sailing, disturbances), and makes the arrival
  itself when the last day ends. A disturbance stops it partway: the journey
  stays open on the clock with its miles left, and the next `travel` resumes
  it.
- **An open journey blocks shortcuts:** `move_party` to the destination is
  refused until the miles are gone, and a multi-day `pass_time` on the road is
  refused with "the party is mid-journey: travel".
- **Fast travel unlocks by reaching.** A crossing the party completed once is
  known; later trips on it still cost the full time and fare but may roll
  fewer disturbances (a known route).

### 2.4 Magic travel, paid on the server

One record per long-range spell, written when the spell is cast through the
real slot path:

- **Teleport:** the server rolls the d100 against familiarity, derived from
  play: a place the party lived in or visited often is "very familiar", one
  visited once is "seen casually", one only described is "viewed once" or
  "description". Mishap deals 3d10 force and rerolls, as written.
- **Teleportation Circle:** sigil sequences known per character (two at the
  start for a caster who learns the spell; more as loot or by studying a
  circle for a minute).
- **Plane Shift:** the rod is a real item attuned to one plane; arrival is a
  place "in or near" the target unless a circle is known. Components stop
  being purchasable out of thin air in realms with no market.
- **Word of Recall:** a sanctuary set by casting it there; **Transport via
  Plants:** plants the caster has seen or touched; **Gate:** the diamond,
  rulers may bar it; **Forbiddance:** blocks arrival.

Each gives a single-use crossing credit that `move_party` (or `travel`)
spends. No credit, no arrival.

### 2.5 Each realm has its own setting

A realm can carry its own climate (an Elemental Plane is not temperate), its
own danger (the encounter odds per stretch), its own art and narrator
addendum, and optionally its own world pack. One clock and one timeline stay
for the whole campaign; a realm may show its own calendar names. No time
dilation: SRD 5.1 has none.

### 2.6 Memory stays in its realm

Facts, lore, quests, calendar events and NPCs gain a realm, empty meaning
"world-wide". Prompt selection prefers the party's realm and drops foreign
detail first. This saves tokens on multi-realm tables instead of costing
them.

### 2.7 What players see

- The Map tab gains a breadcrumb (World, realm, region) only when there is
  more than one realm, and the WorldForge party atlas becomes the "big
  picture" view: a pin can open a realm's region map.
- **Undiscovered realms are hidden from players** until the party reaches or
  hears of them (the party atlas already hides maps until shown).
- A crossing draws as an edge marker on the region map ("Ship to the
  Ashlands"), not as a road across the sea.
- A short "You arrive in X" card when the party enters another realm.

### 2.8 Sequels

The issue's fallback ("start a new campaign in the other world with the same
cast and facts") should work too: "Continue in a new campaign" copies the
cast as met, party-known facts, the story so far as a prologue, and reads the
library characters' events into the new GM's prompt.

### 2.9 Token budget

- Single-realm table: **0** new prompt tokens.
- Multi-realm table: one state line in the location block ("Realm: X. Ways
  onward: ship from Y, circle at Z"), about 20 to 40 tokens, plus one rules
  line under a new `passage` tool group (about 60 tokens) that opens on words
  like sail, voyage, portal, plane, teleport.
- `travel` grows about 60 to 90 tokens for `to`/`by`. It sits in the `world`
  group, outside the 16K compact core. The 48K lean guard charges the larger
  of the fight and explore sets; today that is the fight set, so explore-only
  growth costs nothing there until explore overtakes it. Measure with
  `scripts/test-prompt-window.mjs` either way.

---

## 3. Audit: what the app does today

### 3.1 Travel and time (the engine)

- **`move_party` is free teleportation.** It writes the current place, links
  the old place as a connection and anchors the new one on the region map,
  but never moves the clock, checks distance or a means, or checks an open
  fight (`turn.ts:4365-4605`; offered in the fight set, `turn.ts:1783`).
  "We walk to the other continent" is one call.
- **Distance is a number the model types.** The region map has no scale
  (`overworld/places.ts:186-198`); `move_party`'s `distance` only places a
  new dot (`overworld-arrival.ts:19-63`). Connections are bare names.
- **`travel` moves time, not people** (`world-tools.ts:177-226, 531-543,
  656-981`): pace, forced march, weather, exposure, vessels sailing through
  the night, disturbances. It has no destination.
- **`pass_time` is a cheaper voyage than `travel`.** 30 days of waiting roll
  at most 12 disturbance stretches (`main:world-tick-logic.ts:283, 319`) and
  grant a long rest each day plus lifestyle meals (`rest-benefits.ts:196-257`,
  `world-tools.ts:582-645`); 30 days of `travel` roll about five a day and
  stop at the first.
- **`travel hours:0` passes as time spent.** The schema allows 0
  (`main:world-tools.ts:533`); `advanceClock` refuses a zero move
  (`main:calendar.ts:351`), but `travelStretch` swallows that and returns
  `ok: true` after rolling a disturbance (`main:world-tools.ts:808, 910`).
- **`aboard` is never checked** against a ship anyone owns, a fare paid or
  water underneath (`world-tools.ts:209-213, 774-785`).
- **The 0.45.1 claim guards** (`main:engine-boundary.ts:1045-1086`) catch an
  arrival with no `move_party` and time with no clock tool, but any
  `move_party` or about an hour of clock satisfies them.
- **Waypoints tick on a name match** (`waypoint-logic.ts:51-53`) and the
  judge ticks arrivals the GM narrated without moving (`waypoint-tick.ts:28`):
  a story beat "reach the Isle" can be skipped by naming it.
- **One clock, one climate, one danger level.** Weather lives on the
  campaign clock and climate comes from the genre (`sky.ts:16-18`);
  disturbances are generic text with no terrain or realm
  (`world-tick-logic.ts:124-125, 289-321`).
- **Supplies are off by default** (`game-settings.ts:264`), and with them on,
  water refills are assumed on the way (`supplies.ts:13-15`).
- **Reusable as is:** `CONVEYANCES`, `vesselMph`, `sailsThroughTheNight`
  (`srd/travel.ts:73-100`), `travelDays`' day, camp and night chain,
  `travelLeg`'s miles-to-hours, forced march, exposure, upkeep, clock revert,
  and the claim kinds `arrived`, `rested`, `elapsed`.

### 3.2 Map data and map screens

- **One map per campaign.** `overworld_maps.campaign_id` is the primary key
  (`core.ts:1074-1087`, columns added at 2367-2384). Every function in
  `db/overworld.ts` takes only a campaign id (table at 114-486).
- **`reconcileAnchors` drops every top-level place on the one map**
  (`overworld.ts:216-266`), near its first connected anchor. A place in
  another realm would land a few tiles away with a road to it.
- **Places already nest** (`locations.parent_name`, `overworld/places.ts`
  `placeTree`, `fileUnderPlace`, `PlacePartOfDialog`), but "top of the tree"
  means "a dot on the region map". A realm must be a cut above the tree, not
  a higher place, or every town folds into one dot.
- **Place names are unique campaign-wide** (`core.ts:368`), and connections
  and parents are by name. Keep it: a second "Harbour" gets a qualified name.
- **The WorldForge Atlas already nests maps** (`AtlasMap.parentPinId`,
  `pin.linkedMapId`, `worldforge/tree.ts:87-140`) and has a player view that
  hides unshown maps (`worldforge/party-atlas.ts:114-156`). But at most one
  Atlas map stands over the Region (`main:model.ts:202, 596`;
  `atlas-frame.ts:65-106`), and every `atlas-region.ts` function reads the one
  overworld.
- **Map edits are not broadcast.** Paint, reroll, pins, labels, backdrop and
  the party marker publish nothing; players refetch only when places change
  (`SidePanelRouter.tsx:607-609`). A multi-realm map needs a `region_updated`
  event and a "party changed realm" signal.
- **Undo** is a client ring keyed `${campaignId}:overworld`
  (`OverworldPanel.tsx:133`); it must include the realm. Per-turn revert
  journals any table by key (`turn-journal.ts`) but needs a label
  (`turn-rows-logic.ts:203`); rollback and snapshots list tables by name
  (`rollback-logic.ts:33`, `snapshots.ts:194`).
- **Routes:** `overworld`, `overworld/{describe,import,preview}`,
  `world/region`, `world/region/{backdrop,places}`, `world/atlas/*` take no
  realm. Keep each one working without a realm (the party's current realm)
  so older app builds and older servers still talk.
- **Screens:** `OverworldPanel` ("The region", fetch and patch with no
  realm), `OverworldAuthoring`, `OverworldTools` (Azgaar replaces the one
  map), `MapPanel` ("Charted areas" lists every place in one tree),
  `PlacePartOfDialog`, workshop `SystemView` and `world/*` (AtlasView's single
  globe marker, `AtlasRegion`, `useWorld.ts:232-248`).
- **Client apps:** no native map screens. They compile the server's pages
  (`client:src/renderer/game/index.tsx:72-104`), so they need a rebuild and
  version-skew care, not new code.

### 3.3 Content, packs, import and sequels

- **No content table has a realm:** lore, facts, quests, calendar events,
  factions (no territory at all), NPCs (free-text location), shops (by
  place). Pinned lore and every active fact reach every turn wherever the
  party is (`world-lore-logic.ts:283-292`, `fact-logic.ts:148-185`).
- **The setting is one per campaign:** `worldPack` and `genre`
  (`game-settings.ts:53-62`), `presetFor` and `packWorldHints`
  (`worlds/preset.ts:21-70`), the pack primer "This campaign runs in X"
  (`primer-logic.ts:43-52`).
- **World packs are flat:** one genre, one calendar, flat places and
  factions, no regions, planes or climate (`worlds/types.ts:58-171`).
- **WorldForge has four shelves** (npc, location, faction, lore,
  `model.ts:20-28`); a "Plane" type an author makes is filed as lore.
- **Importing a second land replaces the first.** "overworld" is a singular
  import kind (`import-kinds.ts:47-59`), the planner warns "Importing
  replaces it" (`workshop/import.ts:211`), `copyOverworld` deletes the
  target's map (`content-copy.ts:404`). A campaign can already link several
  workshops (`campaign-workshops.ts`), the natural "one workshop per land".
- **Bundles carry one `overworld`** (`bundle-schema.ts:320-335, 441`),
  version 1. New fields must be additive.
- **Sequels:** the library character carries gear, gold and persona
  (`characters.ts:417-630`). Facts, relationships, NPC "met" state, the story
  so far and the clock do not (`campaign-clone.ts:17-24`,
  `content-copy.ts:38-57, 272-306`). Character events are keyed to the
  library character but only read by campaign (`turn.ts:1117`), and deleting
  the old campaign deletes them (`core.ts:377`, ON DELETE CASCADE).
- **Addons:** no extension point for places, regions or travel; importers
  return the bundle, so they gain realms through it.

### 3.4 The GM's prompt and memory

- The location block (`prompt.ts:1182-1206`, 150 to 300 tokens) prints the
  place, exits and up to 15 visited places from everywhere
  (`turn.ts:1112-1115`).
- NPC ranking puts NPCs at the current place first, then fills the 20 slots
  from everywhere (`npc-rank-logic.ts:14-36`).
- Lore retrieval, `search_lore`, `recall_story`, WorldForge secrets and
  truths, director sparks and world arcs: none are scoped to a land.

### 3.5 SRD travel rules: enforcement today

| Means | Rule to enforce | Today |
|---|---|---|
| On foot | Pace, 8 h a day, difficult ground | Enforced |
| Forced march | CON save each hour past 8 | Enforced |
| Wagon, carriage | Pace as normal | Enforced |
| Ship | Speeds, 24 h sailing, fare 1 sp/mile, crew | Speeds and night sailing only |
| Mount | Gallop an hour at double fast distance | Combat only |
| Phantom Steed | 10 or 13 mph for an hour | Summon only |
| Fly, Wind Walk | Flying speeds | Conditions only |
| Dimension Door | 500 ft | Enforced on the board |
| Teleport | Familiarity d100, mishap | Slot only |
| Teleportation Circle | Known sigil, same plane, 50 gp | Slot and gold; no sigils |
| Plane Shift (travel) | Attuned rod, "in or near" | Not modelled (banish mode only); rod buyable anywhere |
| Gate | 5,000 gp diamond | Cost only |
| Word of Recall | Prepared sanctuary | Not enforced |
| Transport via Plants, Tree Stride | Plant seen or touched, same plane | Not enforced |
| Etherealness | Border Ethereal for 8 h | Condition only |
| Find the Path | Same plane, known destination | Cost only |
| Portals | Fixed two-ended link | Not modelled |
| Food and water | Per day, exhaustion | With the supplies variant only |

The rules ledger shows none of these as gaps because they were never written
as gap rows (`rules-enforcement-ledger.md:9`).

---

## 4. Work plan

Each phase ships on its own, keeps single-realm tables exactly as today,
and gets a `SERVER_FEATURES` flag where it adds a route or field
(`capabilities.ts:64`).

### Phase 0: close today's loopholes (no realms needed)

1. `travel` refuses `hours` under 1 and returns the clock's refusal instead
   of `ok: true` (`world-tools.ts:533, 808-920`).
2. Multi-day `pass_time` away from a settlement rolls a disturbance for every
   stretch (lift the 12 cap for long waits on the road) and charges supplies
   instead of lifestyle meals there (`world-tools.ts:582-645`,
   `world-tick-logic.ts:283, 319`).
3. `aboard` needs a ship the party owns, hired or boarded with a paid fare;
   sea legs refuse a walking pace (`world-tools.ts:774-785`).
4. The waypoint judge ticks an arrival only after a successful move
   (`waypoint-tick.ts:28`).
Tests: `test-enforce-untold-time.mjs`, `test-enforce-arrival-move.mjs`,
`test-world-tick.mjs`, `test-waypoints.mjs`, new cases for each refusal.

### Phase 1: realms in the data

1. `realms` table: id, campaign, name, kind (world, continent, island, realm,
   plane, demiplane), parent realm, every map column from `overworld_maps`,
   climate, danger, style addendum, pack id, discovered. Migrate each
   `overworld_maps` row into the campaign's first realm.
2. `locations.realm_id` on top-level places (parts inherit); backfill.
3. `db/overworld.ts` takes a realm; `reconcileAnchors` and
   `overworld-arrival` place only same-realm places; `resolveParents` refuses
   a parent in another realm.
4. Routes take an optional realm, defaulting to the party's realm; `GET/POST
   /realms`, `PATCH/DELETE /realms/[id]`.
5. Events: `region_updated {realmId}`, `party_realm_changed`, `realmId` on
   `location_updated`.
6. Rollback, snapshots, turn-revert labels, place-parents backfill and the
   browser seed know the new table.
Tests: migration, region-scoped reconcile and arrival, cross-realm parent
refused, route auth (notes and undiscovered realms never in a player's
view), turn revert of a realm write, `test-overworld-*`,
`test-region-map-places.mjs`, `test-rollback-logic.mjs`.

### Phase 2: crossings and honest travel

1. `crossings` table (kind, two ends, miles, vessel, fare, requirement,
   known) and `realm-crossing-logic.ts` (pure: kind rules by realm kind,
   distance floors, cost and days).
2. `travel` `to`/`by`; open journey with miles left on the clock's march
   state; arrival made by the server at the end.
3. `move_party` refused across realms without a credit or a finished
   crossing; refused to an open journey's destination.
4. New claim kind: an arrival in another realm with no crossing, rewritten
   once like `unpaidCast`.
5. Prompt: the realm state line and the `passage` group rule, only on
   multi-realm tables.
Tests: new `scripts/test-realm-travel.mjs` (walk to another continent
refused, voyage charges fare, days and supplies, a disturbance leaves the
journey open, resume finishes it, the second trip costs the same,
planes refuse ships), `test-enforce-explore-rules.mjs`,
`test-prompt-window.mjs` (1,500 spare), `test-tool-profiles.mjs` (16K
untouched).

### Phase 3: magic travel

Teleport familiarity and mishap, circles and sigils, Plane Shift travel mode
with an attuned rod, Word of Recall sanctuaries, Transport via Plants and
Tree Stride sightings, Gate, Forbiddance; component purchase only where
there is a market. New `gap()` rows for whatever stays with the GM, so the
ledger shows it.
Tests: `test-teleport.mjs` (the table, by familiarity), per-spell enforce
cases, `test-enforce-supplies.mjs` (no water refills at sea).

### Phase 4: each realm its own world

Climate, danger and style per realm (`sky.ts`, `world-tick.ts`,
`worlds/preset.ts`); facts, lore, quests, calendar events, NPC ranking,
WorldForge secrets and the visited list scoped by realm.
Tests: `test-weather.mjs`, `test-npc-rank.mjs`, `test-facts.mjs`,
`test-lore-selection.mjs`, `test-context-budget.mjs`.

### Phase 5: screens

Map tab breadcrumb and realm switcher, crossing edge markers, per-realm undo,
"You arrive in X" card, `MapPanel` grouped by realm, `PlacePartOfDialog`
same-realm parents, "New realm" in map authoring, the party atlas opening a
realm, workshop Region system listing realms, AtlasView binding one map per
realm. Day and night themes, phone width, keyboard and screen readers, axe;
checked on the website and in the apps (`--app`), and the apps rebuilt and
run against an older server.

### Phase 6: portability and sequels

Bundles gain `realms[]` and per-record realm (old `overworld` still read);
importing a workshop adds a realm instead of replacing the map; packs gain
optional `realms[]`, `climate` and a realm on places and factions;
"Continue in a new campaign" carries the cast as met, facts, story so far
and character events; `character_events` survive the old campaign's
deletion. Docs: `docs/worlds.md`, `docs/workshop-portability.md`,
`docs/addons/extension-points.md`, `docs/worldforge-large-worlds.md`.
Tests: bundle round trip with several realms and an old single-map bundle,
`test-workshop-import.mjs` (a second land does not replace the first),
`test-world-packs.mjs`, a new sequel test.

### Live check

After Phase 2 and again after Phase 4: a scripted table on the default local
model (gpt-oss-20b) that sails to another continent, tries to walk back,
casts Teleport home and plane-shifts, scored on refusals honoured and time
spent. Started on the maintainer's go.

---

## 5. Answer for issue 1352

Today a campaign has one region map. Until realms land, a sequel works by
starting a new campaign, choosing "Bring in prep" from the old one, and
bringing the same characters. Facts and the story so far do not carry yet;
Phase 6 adds that. The issue stays open as the tracking request for this
plan.
