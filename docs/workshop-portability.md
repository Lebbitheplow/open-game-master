# Workshop prep across bundles, workshops and campaigns

What survives each step between writing prep in a workshop and using it at a
table, and what the storyteller can actually reach once it is there. Written
for #158, alongside the fixes for #153 to #159. The checks behind every row
are `scripts/test-workshop-dependencies.mjs` (the whole path, end to end) and
`scripts/test-prep-authority-routes.mjs` (who may hold and use the prep).

## The stages

1. **Workshop.** Where prep is written: lore, places, NPCs, factions, prepared
   fights, roll tables, battle maps, the region map, the storyboard.
2. **Bundle.** `Share this workshop` writes one `odm.workshop` file. Every
   reference between rows is written as an index into the bundle's own
   arrays, never as a database id.
3. **Imported workshop.** `Import from a file` always creates a new workshop. The
   indexes become the ids of the rows that were just written.
4. **Campaign import.** `Bring it in` copies the ticked kinds into a campaign
   (src/lib/db/content-import.ts). It copies every column of a row except the
   ones listed with a reason in `COPY_OVERRIDES` (src/lib/db/content-copy.ts).
   Every reference is remapped to the copy, and each copy records where it
   came from (src/lib/db/content-origins.ts).
5. **At the table.** The human GM uses the GM console. At an AI-narrated
   table the party lead uses the lead's desk, and the storyteller uses its
   game state and tools.

In the tables below, **link** means a resolved reference to a row: the
server follows it, it survives renames, and it drives behaviour. **Prose**
means the words only. **No** means not carried, with the reason.

## Records

| Record | Bundle | Campaign import | Human GM | AI storyteller |
| --- | --- | --- | --- | --- |
| Lore (title, body, tags, pinned, secret, style, picture) | Yes. An attached PDF stays behind. | Yes, every column. Re-embedded. | Binder | Retrieved by relevance. Pinned entries always included. Secrets marked SECRET. |
| Places (layout, connections, map, sound) | Yes | Yes. Visited and current reset. | Places panel. One-tap deploy of its map. | Current location, and as waypoints |
| NPCs (traits, agency, relations, face, voice, faction) | Yes, except archived NPCs | Yes. Bonds and arc cast reset. Archived stays archived. | Cast | Tracked NPCs (up to 20) |
| Factions | Yes, with members by name | Yes, with every member's link | Factions panel | Factions block |
| Prepared fights (roster, battlefield, notes, map settings, extras) | Yes. Extras are placements, entry, hidden enemies, overrides, the named leader, rewards and phases. | Yes. A cue resets. | Deploy | Listed (up to 8, cued first). Started by name with `run_prepared_encounter`, with map and plan. |
| Roll tables (entries, without replacement) | Yes | Yes. What was drawn resets. | Tables panel | Through its roll tools |
| Market shops (kind, size, place, keeper, shelf, prices, notes, markup, buying, restock days) | Yes. New since #171. Who haggled and when it last restocked stay behind. | Yes, as the `Market` tick. It starts from the shelf its author wrote, nobody has haggled, and its restock cycle starts on arrival. | Market tab: open, edit the shelf line by line, restock now | SHOPS HERE at the party's place. `open_shop` reopens a shop that stands there as it is. |
| Battle maps (terrain, lights, backdrop, skin, doors, labels, props, zones, drawings, overlay, sound) | Yes | Yes, every layer | Map library | Through a prepared fight's or a place's map |
| Region map (terrain, kingdoms, pins, roads, labels, notes, backdrop, anchors) | Yes. New since #158. The home realm's map is still the bundle's one `overworld`. | Yes. A campaign with no map takes it as its own; one that has a map keeps it and gets this one as a new realm (see Lands below). | Region panel | Travel tools, and whose kingdom the party stands in, the nearest borders and the named roads and rivers close by |
| Realms (name, kind, part of, climate, danger, look, discovered, own region map and backdrop) | Yes, as `realms`, each under its own id as its ref. The home realm's entry carries only its name and nature. | Yes, with the region maps, or as soon as a place, lore entry or faction names one. Ids kept where free, names numbered on a clash. | Map tab | Realm line and crossings |
| Crossings (sea route, pass, portal, circle, both ends, miles, requirement, known) | Yes, as `crossings`. One whose end is missing, or that the SRD has no such way for, is dropped and counted. | Yes, between the realms its ends became | Map tab | `travel` |
| Storyboard cards | Yes, with picks, arrows and routes | Compiled, see below | | |
| House rules and variant flags | Yes, as one tick | Yes, as one tick | | Rules retrieval |
| Hand-built monsters and homebrew | Yes: the whole shelf, or only what the workshop uses. Your own entry of the same name wins; a different one arrives beside it under the bundle's name. | Not a kind of its own. A monster an NPC, a fight or a World entry names, and an item a World entry links to, is copied into the table owner's Bestiary or Homebrew, or the owner's identical one reused (`src/lib/db/import-monsters.ts`). The import's result names each. | | Resolved by slug or name for the table's authors |
| World pack draft | Yes. It was dropped by every UI import before #158. | No. It is a workshop tool. | | |

## Relationships

| Relationship | Bundle | Imported workshop | Campaign import | At the table |
| --- | --- | --- | --- | --- |
| Fight drawn on a map | Index | Link | Link to the map's copy. Unbound, with a warning, when the map is not coming. | Deploy and the storyteller lay it down |
| Place stands on a map | Index | Link | Same as a fight | One-tap deploy |
| Region map anchors a place | Index | Link | Link to the place's copy, or the place re-placed | Markers |
| Place, lore entry or faction belongs to a realm | Realm ref (`realm`, `realms`) | Link to the realm, which keeps its id | Link to the realm's copy. A place of the source's home lands in whatever the source's home became; world-wide lore stays world-wide. | Realm-scoped play |
| Shop stands at a place | Index, plus the place's name | Link | Link to the place's copy. Unplaced, with a warning, when the place is not coming; it still opens at a place of that name. | SHOPS HERE |
| Shop kept by an NPC | Index | Link | Link to the NPC's copy. No keeper, with a warning, when the NPC is not coming. | Named in SHOPS HERE |
| NPC belongs to a faction | Members by name | Link | Link | Faction standing |
| NPC relations | By name | By name | By name | Agency model |
| Card picks Who | Index | Link | Waypoint (npc) on its beat or moment | Ticked when the storyteller meets them |
| Card picks Where | Index | Link | Waypoint (place). On a place card, binds the place's map. | Ticked on arrival |
| Card picks a fight | Index | Link | The fight's copy, roster and all. No empty duplicate. Waypoint (fight). | Ticked when that fight ends. Run by name. |
| Card picks a map | Index | Link | On a fight card, binds an unbound fight. On a place card, binds the place. | Through the fight or place |
| Arrow "then" | Index | Link | Order of the arc's beats | Beats in order |
| Arrow "one route of several" | Index plus route | Link plus route | The route becomes a planned moment with its condition. Routes rejoin where they meet. | Moments the storyteller fires or drops |
| Arrow "only if" | Index plus route | Link plus route | The scene becomes a planned moment with its condition | Same |
| Roster names a hand-built monster | Monster rides along | | Copied into the table owner's Bestiary, or their identical one reused, and the roster pointed at it | The same monster fights |

### What a card becomes in a campaign

- **Place, What happened before:** a lore entry.
- **Something happens, Somebody's moment:** a beat when the plain arrows
  reach it from the start of the board. Otherwise it is a planned moment.
- **A fight:** the fight it picks, or an empty fight named for the card. It is
  also a beat or a moment when arrows run through it. A fight card with no
  arrows stays prep only.
- **A reason to go:** a quest in the Quests panel. The storyteller reads that
  log; before #158 these quests went to an older log it ignored whenever an
  arc existed.
- **Something hidden:** a GM-only note. The storyteller now reads these
  notes as GM prep notes. Before, a secret was invisible at an AI-narrated
  table.
- **Every card, whole:** a prep card (issues #301 and #302). The arc's beat
  is one line (the card's title and first line, cut at 220 characters) and a
  planned moment is a name, a trigger and a short detail; the card behind
  each is kept in full, line breaks and links included, under the id it had
  on the board. The storyteller opens it with `read_card` (an event's
  `[evN]` id, a beat's number, or the title) and `search_lore` finds it by
  any passage. A second import of the same board updates the cards in place.

### What fits, and what the preview says

- An arc holds 160 beats and 160 planned events, more than a 120-card board
  can send, so a fresh import never clips. A board joining a long campaign
  as its next act can still run past the room left: the preview names the
  cards that cannot join ("the last 3 of the board's cannot join it: ...")
  before the button. Those cards still land as prep cards, marked unplaced,
  and nothing pending in the arc is ever evicted to make room.
- Each GM turn shows the main beats in a window around the `[NOW]` beat and
  the planned events the scene is about first (the place, the people in it,
  the fight, the party's newest line), inside a character budget. What was
  held back is listed by id in the prompt and, with the reason, in the
  table's Context panel.
- A card's text holds 4,000 characters in the editor, in a bundle and on the
  prep card alike; a lore entry holds 20,000 in all three. The editor shows
  the count, says exactly what a save over the cap would lose, and refuses
  the save; the routes refuse the same way. A bundle with an entry over its
  cap is refused by item and field, with both lengths.
- Prose that reads as compressed (missing spaces after sentences, long runs
  of letters) gets a dismissible note in the editor, in the bundle preview
  and in the import plan. It is a heuristic about the text as written,
  not a finding about the import; the words are never changed.

### Not carried

- **A pick on a reason-to-go or something-hidden card.** A quest and a note
  carry words only. The preview counts these picks.
- **A map picked on a scene that is not a fight or a place.** Nothing at the
  campaign end binds a map to a scene.
- **The faction of a shared NPC in a chapter bundle.** The faction belongs to
  the shared workshop.

## Lands: realms, crossings and one workshop per land (issue 1352)

A campaign may span several realms, each with its own region map, joined by
crossings (`src/lib/realms/realm-logic.ts`). Prep carries them everywhere a
region map goes:

- **Bundles** stay version 1. The home realm's map is still `overworld`, so
  a server from before realms reads the home map of a bundle with several and
  ignores the rest. `realms[]` carries every other land with its own map and
  backdrop inline, and the home realm's name; `crossings[]` the ways between
  them; places and lore carry `realm`, factions `realms`. A bundle from before
  realms has none of these and imports as it always did, every place at home.
- **A second land never replaces the first.** The first region map a
  campaign gets is its own home map. A source whose region map arrives where
  a map already is lands beside it as a new realm, named after the source's
  home realm or, unnamed, after the workshop, undiscovered until the party
  reaches or hears of it. That source's places, lore and factions are filed
  in it, and its other realms, their maps and its crossings come too. The
  import preview says so in a note before the button ("already has a region
  map, and it stays"). Which land a source's home became is remembered, so
  importing the same workshop again redraws its own land rather than making a
  second one, and a land the GM has drawn on since is kept.
- So **one workshop per land** works: build the mainland in one workshop and
  the isles in another, start the campaign from the first and bring the
  second in from the lobby or the Setup tab. The party reaches it by a
  crossing the GM opens: a voyage, a road or a portal.
- **World packs** may name realms too (`docs/worlds.md`, Fields).

## Sequels: continuing a campaign in a new one

Choosing a played campaign under **Start from** offers one more switch,
**Continue the story** (`src/lib/db/sequel.ts`). It is never ticked for you,
because copying last year's prep is often wanted without last year's party.
Ticked, it brings the cast, places and region maps it stands on, and:

- the NPCs as the party met them (who was met, whose name was heard);
- every active fact the party holds, and none the GM kept secret;
- the story so far, as a pinned, party-visible prologue lore entry, built
  from the chapters and act recaps the Story tab already shows;
- each hero's standing with the cast, held for its library character and
  moved onto its sheet when the player brings the same character;
- each hero's earlier deeds (its character events), which the new GM reads
  on that hero's line while the hero has few of its own yet.

The deeds are copied into the new campaign, marked as before this story,
rather than read from the old one: a campaign's rows go when it is deleted,
and the sequel should not lose its heroes' past when the first campaign is
cleaned up. The copy never counts as the new table's own events: its
rollback, compaction and session log skip it. A plain copy of a campaign
(Duplicate) is its world and never its play, so it continues no story.

## Shared workshops (#159)

A chapter workshop can draw on one shared workshop (the storyboard's
`Shared workshop` card). Its storyboard pickers then list the shared
workshop's cast, places, maps and fights after the chapter's own, marked
`(shared)`.

- **Live, not pinned.** A card's pick is the shared row itself, so a rename
  shows on every chapter. A deleted shared row, or a detached shared
  workshop, shows as **missing** on the card. A save drops the missing pick.
- **One level.** A shared workshop cannot draw on another. A workshop that
  chapters draw on cannot start drawing on one.
- **Yours only.** Both workshops belong to the same owner.
- **Campaign imports.** Whatever a chapter's cards pick from the shared
  workshop is copied into the campaign the first time, then reused by every
  later chapter. The shared workshop can still be imported directly. Rows
  already brought in are kept as the campaign has them. Lore, tables, rules
  and factions travel through that direct import, not through a chapter.
- **Bundles.** A chapter bundle carries the shared rows its cards pick,
  marked `shared`, plus the shared workshop's name, so it stands on its own.
  Every linkable row carries a `ref`, a key that stays the same across
  exports. If the importer already has a workshop holding those refs (they
  opened the shared workshop's bundle first), the preview offers to link to
  it. The chapter then draws on it and nothing is duplicated. Otherwise the
  shared rows land as the chapter's own.

## Adventure PDFs

"Import an adventure PDF" (the Workshop page, a workshop's header, and
WorldForge's "Add an adventure PDF to this world") turns a GM's own copy of
an adventure book into a workshop. Code: `src/lib/pdf-import/`, routes
`/api/pdf-imports/*`, screens `src/app/workshop/pdf-import/`, checks
`scripts/test-pdf-import.mjs` and the browser scenario `130-pdf-import`.

1. **The page reads the book** with pdf.js (`read-pdf.ts`), on the website
   and in the apps alike: the text with its fonts and positions, tinted
   boxes, bookmarks, and the pictures worth keeping (ornaments repeated on
   every page are left behind). A scanned book's art and maps are cut out
   of its page pictures where no words are; a page its bookmarks call a map
   keeps the map whole. The PDF never leaves the device.
2. **The server reads the layout** without a model (`draft-logic.ts`):
   chapters, the book's words as the GM's lore (read-aloud boxes quoted),
   stat blocks, roll tables, keyed rooms as places under their site, maps
   with their grid and room numbers, art, and a storyboard card a chapter.
3. **With a story model**, the job reads the book a piece at a time
   (`ai-logic.ts`, `job.ts`; pieces sized to the model's window) for its
   people, places, factions, treasure, spells, fights, scenes, secrets and
   ties. Each answer is kept as it arrives, so a restarted server carries on
   where it was. Without a model the import stops at step 2 and says what a
   model would add.
4. **Everything is set beside SRD 5.1** (`equivalents.ts`, `matches.ts`),
   whatever system the book was written for (5e, the 2024 printing,
   Old-School Essentials or B/X, Pathfinder). A creature the SRD has by name
   (or by another printing's name) plays as it, under the book's name where
   that differs. Items and spells the SRD has by name are the SRD's, a
   book's "+1 Longsword" its +1 weapon and "Scroll of Fireball" its Spell
   Scroll. Every other creature (another system's with no SRD name, a name
   that only ends in an SRD one, a name in a fight with no stat block) is
   put to the GM in the review's **Match to SRD 5.1** step.
5. **The GM reviews** every record with its pages and the words it came
   from, and takes or leaves each one. In Match to SRD 5.1 each creature
   starts on its closest SRD 5.1 creature: the model's pick when one read
   the book, else the closest guess from its name, type, size, challenge
   and the book's own words (`match-logic.ts`). The GM confirms it, picks
   another from the nearest few or a search of the whole SRD, or keeps the
   book's own numbers; "Accept the rest" confirms what is left. Nothing
   lands until every match is confirmed, and each choice is saved as it is
   made. Imported, it is a new workshop through the bundle import's own
   checks, or, from WorldForge, the world's people, places, factions, lore,
   ties and scenes, its creatures and items on the GM's shelf.

A workshop made from a book is the GM's private copy
(`src/lib/db/private-sources.ts`): it is never compiled into a world pack or
installed for others. The mark follows it through Duplicate, a bundle file,
a WorldForge file (`odmPrivateSource`) and a content import, and the book's
creatures, items and spells on the GM's shelf carry it too, so a bundle of
any other workshop that takes one along is marked. In a file the mark is a
field like any other: it keeps an honest copy honest, and is not a lock on
the file.

**Limits.** An account's unfinished imports hold at most 512 MB of pages and
pictures between them, and nothing is kept below the server's free-disk
floor (`UPLOAD_MIN_FREE_BYTES`); what lands is charged to the upload budget
like any other import. One book at a time is read per account. The PDF is
read by pdf.js in the page, with no scripts run and no password tried; the
server receives only text, positions and pictures it checks (PNG, JPEG or
WebP by their bytes), never the PDF.

### Word documents, Markdown, text and notes archives

The same button takes a Word document (`.docx`), Markdown (`.md`), plain
text (`.txt`) or a `.zip` of notes (an exported notes vault) where the host
offers `documentImport`. The page reads the file (`src/lib/doc-import/`):
a Word body is read from its XML as Markdown (headings by paragraph style,
bold runs, shaded paragraphs as read-aloud text, lists, tables); a notes
archive's folders become chapters and its notes sections named by their
files, with front matter and links cleaned. The parts go to
`/api/pdf-imports/[id]/text`, and the text reader (`src/lib/text-import/`)
turns them into the blocks a PDF's layout makes, so from step 2 on it is the
same job, review and Match to SRD 5.1. Pictures inside a document are not
read yet. The review asks whose words they are: left unknown, the workshop
is the GM's private copy as a book's is; the GM's own work or an open
licence lands free to share, with that licence on each creature and entry.

## Paste a stat block

The Bestiary and Homebrew (and Create's creature, item and spell) offer
"Paste a stat block": one creature, spell or magic item as text from a PDF,
a forum post, a Homebrewery block or a web page, read with no model
(`src/lib/paste-import/`, `/api/homebrew/paste`) by the PDF import's own
stat block readers fed through the text reader. What was read shows beside
the text, the lines it could not read listed to pick and fix, the kind
guessed and correctable, a creature set beside its closest SRD 5.1
creatures (keep the pasted numbers or take one's). "Make the draft" opens
an ordinary unsaved draft in the editor for its kind. Fixtures and checks:
`scripts/fixtures/paste-statblocks/`, `scripts/test-paste-statblock.mjs`.

## Files other tools write

`Import from a file` on the workshop shelf (the same button that opens a
bundle) also takes 5etools homebrew JSON, Improved Initiative JSON (one
stat block, a list, or its library export), Fight Club 5e XML compendiums
and Fantasy Statblocks YAML (a .yaml file, a note's statblock fence, or the
plugin's bestiary as JSON). The format is found from the file
(`src/lib/format-import/`, read in the page a chunk at a time, no library
and no model), and each reader turns its entries into the shapes the PDF
import and the paste read: creatures as printed blocks for the bestiary's
own parser, spells and items in the paste's fields, and a 5etools feat,
background, species (with its subspecies), class (its features by level),
subclass and roll table in the Homebrew editor's fields. A Fight Club 5e
`<class>` reads its features by `<autolevel>`, an ASI at each
`scoreImprovement` level, a `<counter>` as its feature's uses and how it
casts from its `<slots>` (full, half or pact; the file's spells that name
it become its own list); its optional "Martial Archetype: Champion"
features become subclasses of their own, and a pick's options ("Fighting
Style: Archery") become an option pool the class teaches, one pick at the
level the file offers it. A `<race>`,
`<background>` and `<feat>` read their grants from the paragraphs the
format names (`fight-club-options-logic.ts`). 5etools inline tags become
the words a book prints, `_copy`/`_mod` copies are resolved inside the
file, a creature's lair group comes into its lore under "Lair Actions" and
"Regional Effects" (where the bestiary reads a lair's options), and
optional features become an option pool for each list (`featureType`) they
name, taught by each class or subclass whose `optionalfeatureProgression`
names that list, with the new picks at each level
(`fivetools-pools-logic.ts`); an optional feature that names no list comes
as a feat. A species' flying, swimming and climbing (5etools `speed`, a
Fight Club speed line or its traits' words) are its own speeds.
`/api/workshops/import-file` checks each entry as the paste does, a batch
at a time, and sets each beside SRD 5.1: creatures by Match to SRD 5.1,
and a spell, item, class, subclass, species, background or feat the SRD
5.1 (or the engines, for a feat) already has under its name starts
unticked; a kept feat runs as the published one.

A checklist follows, grouped by kind with counts: every entry ticked
except what the SRD 5.1 already has under its name, what each
could not read said under it, a creature's Match to SRD 5.1 beside it, and
one licence for the file (unknown unless the GM knows it). Entries written
for the 2024 rules (the 2024 core books' sources, `edition: "one"`, that
printing's attack words) are marked and read as SRD 5.1 entries, never as
the newer rules. The ticks become an ordinary workshop bundle that goes
through the same preview and checks as a bundle file. Each creature and
entry says it was converted from its format, with the source's authors,
converter, version, address and release date from 5etools `_meta`; with an
unknown licence it stays its owner's. Fixtures and checks:
`scripts/fixtures/format-import/`, `scripts/test-format-import.mjs`, and the
`file-import` browser scenario.

## Where an entry came from

Every homebrew and bestiary entry records its origin in its data under
`provenance` (`src/lib/provenance/provenance-logic.ts`): made here, copied
from SRD 5.1 or a pack document, imported (format and file, or pasted
text), converted from another tool's format, or drafted by a model, with a
mark kept for good once a model wrote any part of it. The code that makes
an entry sets it; the author may add a credit (authors, source, address,
version) and a licence from a fixed list under "Credit and licence". A save
keeps the origin whatever it sends. It travels in bundles (a monster's
beside its stats, an entry's in its data), versions and duplicates, and an
entry brought in with a licence of "unknown" makes a bundle that carries it
its owner's own (`privateSource`), as a book's creatures do. An importer
builds one with `importedProvenance` or `convertedProvenance` and
`withProvenance`; an exporter reads one with `provenanceOf`.

## Importing again

- **Kept by default.** Rows an earlier import brought from the same source
  are kept as the campaign has them, edits included. `Bring second copies`
  numbers them instead. The preview counts both.
- **World entries.** An entry brought in again takes each value nobody
  changed here, and keeps each value the campaign changed. Where the source
  changed the same value too, the campaign's version stays, and the entry's
  page says so and shows the import's version, with "Use the import's
  version" and "Keep mine". Using it keeps the campaign's version, which
  "Restore mine" puts back. Once used, the import's version counts as the
  source's own, so the source's next change to it applies. Where the entry
  cannot hold the import's version whole (a folder or an option no longer
  here), the page says so. A later import that agrees with the campaign
  clears the notice. Only the GM sees it. A WorldForge file brought in
  again works the same way (`src/lib/worldforge/import-kept.ts`).
- **Boards.** A second import of the same board does not repeat its lore,
  fights, notes or quests.
- **Shops.** A shop an earlier import brought keeps its played shelf, its
  prices and its haggles. A later chapter's own shops arrive beside it.
- **Restocks.** A shop with a written shelf refills that shelf on its restock
  day, and keeps what the party sold the keeper. A shop stocked from the pack
  rerolls from the pack, and keeps its shelf on a server without one.
- **An arc already exists.** The board's beats are left alone by default.
  `Add them as act N` appends them after the beats already played, and skips
  beats the arc already has. Played and skipped beats, their details and the
  recapped acts are never touched. A sketched saga act becomes this act.

## Who may use the prep

- **Human GM table.** The GM seat holds the prepared fights and the map
  library. The lead is a player there.
- **AI-narrated table.** The party lead holds them, from the lead's desk
  (`Prepared fights and maps`), and the Market's shops and shelves from the
  Market tab (#171). This uses the same rule that lets the lead
  import prep (`requirePrepAuthority`, src/lib/campaign-api.ts).
  - The lead **cues** a fight rather than deploying it. A cue is a private
    flag, not a transcript line, so the players never read the fight's name.
  - The storyteller sees cued fights first and starts them with
    `run_prepared_encounter`.
- **Everyone else** is refused, at both kinds of table.

## Release checklist for authors

1. Open the board of every chapter. No card should show a **missing** pick,
   and the "What this becomes" card should read the way you expect.
2. Every fight a card picks has a roster, and its map if it should have one.
3. Export the shared workshop, then each chapter. Read each export's warnings:
   images left behind, and links that point nowhere.
4. On a clean account, open the shared workshop's bundle first, then each
   chapter's. Choose `Link to my "<shared>"` and confirm it found every
   record.
5. Make a throwaway campaign. Bring in the shared workshop, then chapter one
   with its board, then chapter two with `Add them as act 2`. Read every
   warning and note in each preview before pressing the button.
6. In the campaign, check:
   - the Quests panel has the board's quests;
   - the arc has its acts;
   - prepared fights have their rosters, maps and rewards;
   - the cast has no numbered duplicates.
