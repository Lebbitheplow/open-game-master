# Extension points

An addon changes the app only through these. Each has a contract: the
arguments the server sends the addon's MCP tool, and the result it accepts
back. The server checks every result against the same rules its own features
use and writes it through its own code. An addon never writes the database,
never reaches a player's session, and never acts on the rules engine directly.

Contract version 1 (`"apiVersion": 1`). The source of truth is
[`src/lib/addons/contracts.ts`](../../src/lib/addons/contracts.ts) and
[`src/lib/addons/board-bridge.ts`](../../src/lib/addons/board-bridge.ts).

- [Every call](#every-call)
- [Workshop importers](#workshop-importers)
- [Map generators](#map-generators)
- [Board views](#board-views)
- [Asking for a new extension point](#asking-for-a-new-extension-point)

## Every call

Every tool call carries:

```json
{
  "outputDir": "/srv/odm/data/addons/work/5b0e.../output",
  "options": { "detail": "full" },
  "host": { "serverVersion": "0.28.0", "apiVersion": 1, "platform": "linux" }
}
```

- `outputDir` is an empty folder for this run. Anything the result names on
  disk is a plain file name in it (`"bundle.json"`, not a path). The folder is
  removed when the run is collected.
- `options` are the contribution's option fields, normalized (see
  [authoring.md](authoring.md#settings-and-options)).
- Results: `structuredContent`, or a text block holding JSON. `isError: true`
  with a text block is a failure shown to the GM in your words.
- Report progress (`notifications/progress`) at least every few minutes.

## Workshop importers

**Where:** Import with an addon, on the workshop shelf and in a workshop's
hub. **Who:** anyone who may create a workshop.
**Result:** a workshop bundle, previewed, then imported as a new workshop.

```json
"workshopImporters": [{
  "id": "rulebook",
  "title": "Rulebook PDF",
  "description": "Reads a rulebook PDF you own and builds a workshop of its monsters, spells and items.",
  "tool": "import_rulebook",
  "accepts": [".pdf", "application/pdf"],
  "maxInputMB": 400,
  "options": [{ "key": "pages", "label": "Pages to read", "type": "text", "default": "" }]
}]
```

The file is uploaded in pieces (so a 300 MB book is fine) up to `maxInputMB`
(at most 2048) and handed over on disk:

```json
{
  "input": { "path": "/srv/odm/data/addons/work/5b0e.../input/Monster Book.pdf", "name": "Monster Book.pdf", "mime": "application/pdf", "bytes": 48210443 },
  "outputDir": "...", "options": { "pages": "" }, "host": { ... }
}
```

Return one of:

```json
{ "bundleFile": "bundle.json", "notes": ["Pages 1 to 6 are art and were skipped.", "3 stat blocks had no attack bonus; check them."] }
{ "bundle": { "kind": "odm.workshop", "version": 1, "manifest": { ... }, "monsters": [ ... ] }, "notes": [] }
```

`bundle` inline is for small results (up to 8 MB); write anything larger to a
file (up to 256 MB). **Pictures go in files**: anywhere the bundle takes a
picture (`portrait`, `image`, `backdrop`) or a map's board view file (`data`
under `addonView.files`), write `"file:<name>"` for a file you wrote to
`outputDir` (`"file:art/bog-hag.png"`) instead of a data URL. The server reads
each one in (a picture is PNG, JPEG or WebP up to 8 MB; a view file a binary
glTF `.glb` or a picture; each is checked by its bytes, and one that is not
what it says fails the run with its name), so a whole adventure's art comes
through without an enormous JSON file. A map's `addonView.data` is held to the same 256 KB as a map
generator's: a bundle with more is refused with the map it is on, not
imported with the view's data left out. The bundle is a workshop bundle exactly as the app exports one: the format is [`src/lib/workshop/bundle-schema.ts`](../../src/lib/workshop/bundle-schema.ts),
and the quickest way to learn it is to export a workshop from the app and read
the file. What a rulebook importer typically fills:

| Key | Holds |
|---|---|
| `monsters` | `{ name, desc, stats: { ac, maxHp, cr, size, type, speed, attacks: [{ name, toHit, damage: "2d6+3", type: "slashing" }], traits: [...] } }`. Damage must be a dice expression the table can roll |
| `homebrew` | Items, spells, feats, species, backgrounds and subclasses: `{ kind: "spell" \| "item" \| "feat" \| "race" \| "background" \| "archetype" \| "hazard", name, data }`, normalized per kind on import |
| `lore` | `{ category, title, body, visibility: "party" \| "dm" }`: setting text, the book's chapters as reference |
| `npcs`, `locations`, `encounters`, `tables`, `maps` | When the book has them. An adventure's battle maps go in `maps`, with the picture as `backdrop` and the walls, doors and water as `terrain` (the [map generator](#map-generators) table explains the alphabet) |
| `manifest` | `name`, `blurb`, `inspiredBy`, `rightsHolder`. Missing ones are filled from the file name, but set them: `inspiredBy` is the book's title and `rightsHolder` its publisher, which the preview shows in its notice |
| `overworld`, `realms`, `crossings` | A setting of several lands: the home region map as `overworld`, every other continent, island or plane as a `realms` entry with its own `map`, and the ways between them as `crossings`. A place or lore entry names its land with `realm`, a faction with `realms`. There is no extension point of its own for lands: an importer gets them through the bundle ([docs/workshop-portability.md](../workshop-portability.md#lands-realms-crossings-and-one-workshop-per-land-issue-1352)) |

The server fills in `kind` and `version`, then reads the bundle with the same
reader a bundle file goes through (every field, length and array size), and
shows the GM the preview: counts, warnings, your `notes`, and ticks for each
kind. Nothing is created until they press Import.

**Building a rulebook importer.** Read text and layout locally (pdf.js,
PyMuPDF, pdfplumber; OCR for scans), report a page at a time, find stat blocks
and spell entries by their layout, and use [sampling](authoring.md#asking-the-storyteller-sampling)
to turn the prose of each into fields. Published names matter: a spell called
*Fireball* is always the published Fireball at a table, whatever a homebrew
entry under that name says. Leave out entries the app already has (the SRD's)
and give genuinely new entries names of their own. The importer reads a book its user owns, on their
own server, for their own table: it must never send the book anywhere, and an
addon must never ship any book's content itself ([guidelines](guidelines.md#content-and-rights)).

## Map generators

**Where:** Build a map with an addon, in the map library (a workshop's Maps,
and the GM's map drawer at the table). **Who:** whoever has prep authority
over the campaign or workshop. **Result:** a new prepared map in that library.

```json
"mapGenerators": [{
  "id": "blender",
  "title": "3D dungeon",
  "description": "Builds the room in Blender: a painted top-down picture for the board and a 3D model for the 3D view.",
  "tool": "generate_map",
  "options": [{ "key": "style", "label": "Stone", "type": "select", "default": "granite", "choices": [ ... ] }]
}]
```

Arguments:

```json
{
  "request": { "name": "Echo Cave", "width": 24, "height": 18, "theme": "cave", "ambient": "dim", "summary": "a flooded crypt with two ways in", "seed": 2934810 },
  "outputDir": "...", "options": { "style": "granite" }, "host": { ... }
}
```

`theme` is one of `cave`, `forest`, `swamp`, `riverside`, `interior`, `field`;
`ambient` is `bright`, `dim` or `dark`; `width` and `height` are squares (5 feet
each), 4 to 200; `summary` is the GM's own words and may be empty.

Result:

```json
{
  "map": {
    "name": "Echo Cave",
    "width": 24, "height": 18,
    "terrain": "########....~~..##...",
    "theme": "cave", "ambient": "dim", "outdoors": false,
    "lights": [{ "x": 5, "y": 7, "brightRadius": 2, "dimRadius": 4 }],
    "notes": "Two ways in: the stair at the north, the drain at the east.",
    "tags": ["cave", "water"]
  },
  "backdrop": { "file": "render.png", "transform": { "offsetX": 0, "offsetY": 0, "scale": 1, "opacity": 1 } },
  "view": { "data": { "camera": { "pitch": 55 } }, "files": ["scene.glb", "floor.webp"] },
  "notes": ["Rendered in 41 s."]
}
```

- **terrain is the rules.** One character per square, row by row,
  `width * height` of them, from the terrain alphabet:

  | Char | Square | Rules |
  |---|---|---|
  | `.` | floor | open |
  | `#` | wall | blocks movement and sight |
  | `~` | water | swimming (doubled cost without a swim speed) |
  | `,` | difficult | doubled cost |
  | `+` | door | a door the GM can open, lock or hide |
  | `\|` | low wall | blocks movement, not sight; half cover behind it |
  | `^` | climb | climbing (doubled cost without a climb speed) |
  | `_` | chasm | a drop: flyers cross it, anyone else who ends up there falls the map's drop depth and leaves the board |
  | `&` | pit | a hole 10 feet deep: flyers cross it, anyone else who ends up there falls in and stands on its floor |
  | `=` | unseen platform | open ground over the drop; players see the drop until the party finds it |
  | `*` | unseen wall | blocks movement, flying and attacks, not sight; players see the ground around it until found |
  | `%` | mirror wall | a wall that shows players every unseen square in its line of sight |
  | `:` | mirror pool | water that shows players every unseen square in its line of sight |

  Movement, sight, cover and fog read nothing else. A wall in your model that
  is not a `#` in the terrain is decoration a creature walks through; make
  them agree.
- **backdrop** is the picture under the grid: PNG, JPEG or WebP, up to 8 MB,
  top-down and covering the whole map edge to edge (render orthographic, with
  the camera square over the grid; a whole number of pixels per square keeps
  it in register). The board draws it only inside explored squares. Every
  browser and app shows it, so it is also what a server without your board
  view sees.
- **view** is for your own board view: `data` up to 256 KB as JSON, and up to
  8 `files`, each `.glb` (binary glTF, up to 64 MB) or a picture. They are
  stored with the map, carried onto the table when the GM deploys it, copied
  with the library into a campaign, carried inside workshop bundles, and
  handed only to your addon's board view.

The server checks the terrain (alphabet and length), the lights (on the map),
the size of the view's data, each picture by its bytes and each model by its
glTF header, then adds the map to the library, where the GM can edit it,
deploy it to the table, or open it as a scene. A result that fails any check
fails the run with the reason, and nothing is added.

**Building a 3D map generator.** Blender runs headless: declare it in
`requires` (with a `path` setting for the admin), run
`blender --background --factory-startup --python build.py -- <args>` from your
program, and keep its output off your stdout. Build the scene from your own
layout and derive the terrain from it, or start from a terrain you generate and
model to it; either way the terrain string and the model must describe the same
room. Render the backdrop with an orthographic camera looking straight down,
export the scene with `bpy.ops.export_scene.gltf(export_format="GLB")`, and
report progress per stage. Put the units in `view.data` (one Blender unit per
square is the natural choice) so your board view can line the model up with the
grid.

## Board views

A view may declare `"combatOnly": true` (default `false`). The host offers and
activates it only while the viewer's encounter status is `active`, including
any declared session layout and theme. Ending combat, removing the encounter,
or loading a session without an active encounter restores the native view.
The saved device choice remains available for the next active encounter.
This is based on authoritative encounter state, not narration or a token's HP;
a downed character does not end an encounter that is still active.

### Optional session stage layout

A board view may declare `"sessionLayout": "stage"`. On a docked desktop
session, selecting that view uses a host-owned layout: Party above Chronicle
at left, board in the center, native side controls at right, the native hand
under the board, and the composer under Chronicle. The existing live GM status
occupies a fixed row above Chronicle while the GM is busy (or stays beside
the composer on browsers without CSS anchor positioning). The same form,
hand, status and input components stay mounted; only CSS placement changes.
Addon code, stylesheets and assets remain in its sandbox. A stage view can
optionally declare `sessionTheme: { "surface": "#17212b", "accent": "#7dd3fc" }`:
two opaque `#RRGGBB` colors interpreted by the host, never injected CSS.
Each surface channel is limited to 0–63 to keep the native light text readable.
The accent colors decorative borders; text, health, errors and keyboard focus
retain native colors. Unknown theme keys and non-hex values are refused. A theme
requires `sessionLayout: "stage"`. It affects the native panel/card surfaces and
board frame only in night mode on a docked desktop. Day mode, mobile and the
native view keep their existing styles. This is a first appearance slice,
not a complete component skin or arbitrary layout API. Older views omit the field and
retain the original session layout. No arbitrary layout names or CSS are accepted.

Session views must leave `needsViewData` false: they work even without a
tactical map. The same View control is available above the table when there
is no map, or while the full transcript covers the board. Selection stays
per device. The native saved arrangement and stage/story preference are not
overwritten. Previously detached tabs keep their component owners; Battle
occupies the center and the remaining detached controls share the right side.
Narrow screens retain the native responsive layout.

Activation from native Story keeps an already-open board under its existing
side-panel owner. CSS places it in the center, with native side controls
alongside it; changing side tabs does not remove that board. Its native
camera uses the existing resize behavior, and token selection/local controls
survive activation and return to Story. A quest glance, when present, sits
below the center controls in this composition.

Session renderers fill the visible board viewport independently of the flat
grid camera. The host keeps the native grid/camera mounted for fallback,
and places token anchors in this visible viewport. Inline and enlarged boards
have separate anchors. Ordinary board-only addons retain the flat camera.
The snapshot message includes `sessionLayout: "stage"` only for session views;
pages shared with a board-only contribution must leave its camera to the host.
Handle `camera-control` for the host's zoom, fit and arrow keys, and report
`camera-state` after rendering/camera changes so GM steering uses your current
view. State coordinates are fractional tile coordinates at the view center;
zoom is relative to your fitted view (1). The host validates finite values,
in-map centers and zoom 0.25–8, and normalizes to the existing GM route's
integer coordinates (clamped within the map)/zoom 0.5–3 when the GM explicitly pulls/locks the view.
Reporting camera state never moves tokens or grants GM authority.

The native transcript, Chronicle, composer and mapped renderer remain mounted
while switching story/board within this presentation. Removing a map or
changing the renderer can recreate the renderer frame; addons reconstruct
their view from the next bridge message. Native component lifetimes outside
this opted-in layout retain their original behavior.

After `ready`, a session view without a tactical map receives:

```js
{ odm: 1, type: "scene", genre, appearance, options, assetsUrl, parts }
```

`appearance`, `options` and `parts` have the same meaning as in a board snapshot.
This message supplies no map, tokens, story text, campaign state, or permissions.
Tile/token/hover/anchor input is ignored without a map; map-file and portrait
requests fail. A later mapped frame receives the normal projected snapshot.
Do not invent mechanical terrain from this message.

An opted-in renderer that reports `error` or fails to send `ready` within
30 seconds returns this device to the native presentation. Send `ready` once
the message listener is installed, before loading large assets. A renderer
that hangs after readiness can be disabled through the native View control;
there is no post-readiness watchdog. Server-side removal/disable is reflected
after reload, matching the existing offered-addon cache.

Map models and arbitrary `view.data` are not automatically redacted per viewer.
Build hidden-map geometry from projected terrain; never ship secret rooms or
scene descriptions to a restricted viewer and rely on visual fog to hide them.

### Board rendering contract

**Where:** the board's View switch, at the table and in the enlarged
tabletop, for everyone who opens the board in a browser or the desktop app.
**Result:** your page draws the board, with every layer the flat board draws
and its moments as they happen; taps come back to the table. A view changes
how the board looks, never what the rules do: an isometric pixel-art table, a
3D one with models and animation.

```json
"boardViews": [{
  "id": "table3d",
  "title": "3D",
  "description": "The board as a 3D table.",
  "entry": "ui/index.html",
  "needsViewData": true
}]
```

`needsViewData: true` offers the view only on maps your own generator made;
`false` offers it on every board (a view that builds its scene from the
terrain alone). The page and everything under `ui/` are served at
`/api/addons/<id>/ui/...`.

`options` are fields each viewer sets for their own device, drawn by the
table behind an **Options** button beside the View switch and kept on that
device (your frame cannot keep anything itself: its storage is sandboxed
away). They arrive in the snapshot as `options`, held to the fields with
defaults filled in:

```json
"options": [
  { "key": "pixelScale", "label": "Pixel size", "type": "select", "default": "2", "choices": [{ "value": "1", "label": "Fine" }, { "value": "2", "label": "Chunky" }] },
  { "key": "quality", "label": "Quality", "type": "select", "default": "high", "choices": [{ "value": "low", "label": "Low, for a slower computer" }, { "value": "high", "label": "High" }] }
]
```

### The frame

Your page runs in `<iframe sandbox="allow-scripts" credentialless>`: an
opaque origin, no cookies, no access to the page around it, no popups or
navigation. Its response headers add a policy of its own: scripts, styles,
pictures and fonts from your `ui/` folder (and inline, and `blob:`), workers
from `blob:` (below), WebAssembly allowed, connections to this server only
(which, without a cookie, means its public files). Bundle your libraries
(three.js and its GLTFLoader, say) into `ui/`; nothing can load from a CDN.
Keep the page self-contained: it must work with no network beyond your own
files.

Godot Web views may ship their `.pck` resource pack beside
`.wasm`/JavaScript in `ui/`. Packs use `application/octet-stream`; `.wav` UI
audio uses `audio/wav`. Existing size limits and sandbox policy apply.

### Workers and threads

The frame's opaque origin owns no address, so `new Worker("worker.js")`
throws a SecurityError there. Fetch the script and start the worker from a
Blob instead; it runs the same:

```js
const source = await (await fetch("worker.js")).text();
const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
```

Start it as a classic worker: a module worker from a Blob does not start, so
bundle what it imports. A worker can draw: hand it an `OffscreenCanvas`
(`canvas.transferControlToOffscreen()`) and it renders there with WebGL,
leaving your page's own thread to input. `audioWorklet.addModule("worklet.js")`
loads from your folder as it is.

Shared memory between threads needs the `threads` permission. Once the admin
accepts it, the table lets your frame be cross-origin isolated: where the
browser can isolate the table page, `self.crossOriginIsolated` is true in
your page and `SharedArrayBuffer` is there, for your workers too. Where it
cannot, the flag is false: check it and fall back to one thread. An engine
that starts its threads from its own script's address, such as Emscripten's
pthreads, needs that script handed to it as a Blob: Emscripten reads it from
`Module.mainScriptUrlOrBlob`. Set `minServerVersion` when you ask for
`threads`: an older server does not know the permission and refuses the
manifest.

Your view may be open twice: in the board panel and on the enlarged tabletop,
each its own page. While the tabletop is open, the panel's page is hidden
(`display: none`): the browser all but stops its `requestAnimationFrame`, and
messages keep arriving, so carry on from the latest snapshot when it shows
again. The table draws nothing of its own board under your frame.

### Messages

Every message carries `odm: 1`. The page posts to `window.parent` with target
`"*"` (its own origin is opaque), and listens for messages whose `source` is
`window.parent`.

From the table to your page:

```js
{ odm: 1, type: "snapshot", snapshot }                              // on load and on every change
{ odm: 1, type: "pc-style-result", revision, ok }                   // answer to a PC style choice
{ odm: 1, type: "rendering", active: false }                        // optional: suspend drawing while a device-native view is ready; true resumes
{ odm: 1, type: "file", requestId, ok: true, name, mime, bytes }    // bytes is an ArrayBuffer
{ odm: 1, type: "file", requestId, ok: false, name, error }
{ odm: 1, type: "fx", events }                                      // effects as they land, each once
{ odm: 1, type: "ping", x, y, focus, at }                           // somebody pointed at a square
{ odm: 1, type: "camera", mode: "pull" | "lock" | "free", x, y, zoom } // the GM steering everyone's view
{ odm: 1, type: "camera-control", action }                          // session view: zoom-in, zoom-out, fit, left, right, up, down
```

An effect is `{ id, kind, from, to, fromTokenId, toTokenId, outcome,
outcomes, damageType, ranged, amount, shape, label, state, at }`: `kind` is
`attack`, `spell`, `heal`, `condition`, `death`, `door` and the like; `to` is a
square or, for an area, a list with `outcomes` beside it; `shape` is a spell's
area (`{ kind: "sphere" | "cone" | "line" | "cube", sizeFeet, tiles }`);
`amount` is there only when this viewer may see the number. The table plays
the sound. Draw the swing, the bolt, the burst; the snapshot that follows has
the result.

A resolved direct spell can also carry `spell` (its public catalog name)
and `mapId` on the existing `spell` or `attack` event. A spell attack stays
an attack, including on a miss. The name is optional. The server checks the
caster and target against this viewer's board at resolution and can withhold
the event. Keep the ordinary effect when the name is absent. Do not infer a
spell from damage, a weapon, or an earlier action. A heal can still arrive
without a spell name. These effects are live-only, like area events.

Resolved area spell events may include optional `mapId`, `spell`, `amounts`
and `landings`. When present, `from` is the impact origin and `fromTokenId`
identifies the visible caster separately. The `to`, `toTokenId`, `outcomes`,
`amounts` and `landings` arrays are aligned after viewer visibility filtering.
`amounts` is omitted for viewers without permission to see damage numbers;
a null entry means no known number. A false landing indicates no resolved
damage or applied effect. The host may omit the origin, caster or spell
identity and clip shape tiles to the visible region. Do not reconstruct hidden
positions or invent damage. This notification is live-only; reconnecting
does not replay past casts. Named casts without a definite placement and
special-case or repeating spell handlers may not emit this notification.

From your page to the table:

```js
{ odm: 1, type: "ready" }                          // send once your listener is attached; native-only views add nativeOnly: true
{ odm: 1, type: "tile", x, y }                     // a tap on a square
{ odm: 1, type: "pc-style", mapId, tokenId, revision, styleId } // one offered key, or null to clear
{ odm: 1, type: "token", tokenId, menu: false }    // select/target only; omit menu (or true) to open its actions
{ odm: 1, type: "hover", x, y }                    // or { x: null, y: null } when the pointer leaves
{ odm: 1, type: "cancel" }                        // Escape: drop the native board's pending aim/target; no game action
{ odm: 1, type: "file", requestId, name }          // "backdrop", or one of snapshot.view.files[].name
{ odm: 1, type: "face", requestId, tokenId }       // the picture the figure wears on the flat board
{ odm: 1, type: "anchors", tokens }                // where you drew each figure (below)
{ odm: 1, type: "camera-state", x, y, zoom }         // session view's current camera; never an action
{ odm: 1, type: "error", message }                 // shown to the viewer under the board
```

Files in your asset library load straight from `snapshot.assetsUrl`
(`fetch(snapshot.assetsUrl + "tiles.png")`, or a loader given that address);
the `file` message is for the map's own files, which are private to the
table.

A tap is exactly a tap on the flat board: the table decides what it means
from what the viewer is doing (moving, aiming a spell, targeting, pointing,
the GM placing or teleporting) and the server decides whether it is allowed.
Your view cannot do anything a click on the grid could not. What a tap opens
(a figure's ring of actions, its plate) is the table's own and appears over
your frame. Tell the table where you drew each figure, as fractions of your
frame (`[centre across, top, bottom]`, so `[0.5, 0.4, 0.5]` is a figure in the
middle), and the ring and plate open on it:

```js
{ odm: 1, type: "anchors", tokens: { "tok-1": [0.42, 0.31, 0.38], "tok-2": [0.61, 0.52, 0.6] } }
```

Send it after you draw, and again when the camera or a figure moves (not
every frame when nothing changed). The table reads the newest report once a
frame and redraws only an open ring or plate, so sending one each frame while
the camera moves is fine. Without anchors they open where the figure
stands on the flat grid. The enemies' intent arrows are yours to draw: the
table hides its own over a board view.

### Shared PC styles

A view can let an owner choose how a PC looks to the table. For example,
add this field to a `boardViews` entry in `addon.json`.

```json
"pcStyles": [
  { "id": "oak" },
  { "id": "ash", "classes": ["druid"], "races": ["tiefling"] }
]
```

Use 1 to 64 distinct keys of up to 48 lowercase letters, digits or hyphens,
starting with a letter. Keep the meaning of a key stable between versions.
The optional `races`, `classes` and `genders` filters all have to match.
Each lists allowed stored values, including the primary class ID and `""`
for unspecified gender. Omit a filter to accept any value for that field.
Use one key for a look you can fit to several characters. The view maps a
key to its own art and supplies its own translated labels.

In combat, show a picker only when the current snapshot has `pcStyleOffer`.
It belongs to the owner's current PC. Playing another person's turn or
commanding a companion gives no offer for that figure. Send a choice only
after the player picks it, one at a time.

```js
const offer = snapshot.pcStyleOffer;
if (offer && (styleId === null || offer.ids.includes(styleId))) {
  window.parent.postMessage({
    odm: 1, type: "pc-style", mapId: snapshot.mapId,
    tokenId: offer.tokenId, revision: offer.revision, styleId
  }, "*");
}
```

The parent supplies the view identity. The server checks the signed-in
member, owner, character, map, token, enabled view, version, current fit
and revision again. Only the active renderer can ask. A suspended frame
must drop pending input. Match the result by revision. On refusal, allow a
new choice from the latest offer. Drop any outstanding choice on a change
of map, renderer or offer. A snapshot can arrive before the reply.

Draw each visible PC from its own `token.pcStyle` in the latest snapshot.
Use the ordinary look when the key is absent, unknown or cannot be drawn.
A marker in fog carries no style. The shared event is only the usual map
refresh. Each player receives a fresh projection. Files, paths and character
records are never part of a style message.

The choice belongs to the campaign sheet and this addon and view. It
follows the character across maps, reconnects and chapter restores. Clearing
with `null` restores the ordinary look. A removed or ineligible key is
ignored. Equipment, rules and the library character are unchanged. The
fields are optional in bridge version 1. Older hosts give no offer.

### Native action menus

A native renderer can additionally advertise `battlefieldUi: true` in its ready
message. The host sends `{ type: "battlefield-ui", mapId, revision, hud }` over
the native transport. `hud` contains the selected visible figure's display
lines, turn/status, notices, errors, pending state, optional bounded input
prompt, and offered controls. It carries no callbacks or additional game
authority. The matching HTML HUD is suspended only while that native
capability is active; the ordinary Board and older views keep their UI.

Named board controls reply with `{ odm: 1, type: "board-control", mapId,
revision, actionId }`. The finite `BOARD_VALUE_CONTROLS` may include a `value`
string, capped at 200 characters. IDs are the finite `BOARD_CONTROL_IDS` in
`board-bridge.ts`. A control may offer exact enabled `options` or a bounded
text `input`; the host validates the value against that current offer.
Several pickers may share an action ID. For example, Cast offers playable
spells by level with a `hand-card` picker for each level. Send the chosen
option's value with that ID.
The host checks the current map, turn/viewer and HUD contents, revision,
offered/enabled control and pending state, and consumes each offer once before
calling the existing handler. Repeated equivalent renders keep the same
offer; a changed selection, turn, availability or pending state invalidates it.
These messages are not accepted from sandboxed iframe views.

`battlefieldTools: true` additionally replaces the battlefield's tools,
movement/view selectors, initiative and action-choice dialogs. The HUD may
contain one native `panel` with a title, display lines and offered controls.
Only that panel's controls are actionable while it is open. Its `boardInput`
flag permits the existing target/area picks; otherwise map input is blocked.
Weapon/spell choices and concentration confirmation reuse the Hand's current
state and submission. A summoning card's creature is its `hand-choice`; how
many of it is `hand-count` (one of the numbers offered), and a spell whose
targets each take their own form (Animate Dead) offers `hand-mix`, one more
or one fewer of a form (`"Skeleton:+"`), within the slot's budget. Chat, ordinary cards, sheets and campaign panels remain
HTML. Capability ownership follows the active native view, including enlarged
view transitions; detach/failure restores the existing HTML battlefield.

While the host offers drawing mode, the native view may send
`{ odm: 1, type: "board-draw", mapId, revision, points: [{ x, y }] }`.
There must be 2–64 finite points inside the current map. The same current-offer,
pending and one-use checks apply before the host calls its existing draw route.
Confirmed marks arrive in the snapshot; measurement/area cells arrive as HUD
`tiles`. Neither drawing nor any native control bypasses server permissions,
turn budgets or validation.

Native portrait requests reuse `face` and the same visible-token checks.
The host requests its existing 256px variants, caps each response at 1 MiB,
and sends `bytesBase64` through the native JSON pipe. A native `file`
request (the backdrop or the view's own files) is fetched at full size, and
a picture over the cap is retried as its 1024px variant. Iframes keep their
normal `ArrayBuffer` file replies. The native HUD matches request ID and
selected token, dropping late replies after selection changes. Missing or
unsupported art uses the figure's initial.

A trusted desktop-native renderer may opt in with `{ odm: 1, type: "ready", actions: true }`. The host then sends only the current viewer’s existing figure-menu choices over the native transport:

```js
{ odm: 1, type: "action-menu", revision, menu: { tokenId, hint, actions: [{ id, label, disabled }] } }
{ odm: 1, type: "action-menu", revision, menu: null } // clear the menu
```

Draw these labels as native controls; a nonempty disabled reason disables the button and explains why. Return `{ odm: 1, type: "action", revision, tokenId, actionId }` when an enabled choice is pressed. The host accepts only a current offered choice for the still-visible figure and current map, once per revision, then calls its existing menu handler. It never accepts arbitrary commands or gameplay mutations from this message. Menus contain at most 16 actions; labels, disabled reasons and hints are bounded to 80, 300 and 200 characters.

The HTML figure menu remains available without this native capability, including after native detach/failure. These messages do not grant iframe pages action access or add manifest fields. Existing targeting, prompts, permissions and server validation remain in ODM.

### The snapshot

An optional desktop-native board transport can reuse these messages when the
device has explicitly registered a trusted local addon. It does not change the
iframe sandbox, snapshot filtering or action validation. Older apps and ordinary
browsers use the existing iframe. A view may send `ready` with `nativeOnly: true`
when it has no browser renderer. Missing native support, a missing registration,
or native startup/runtime failure then follows the host's normal view-failure
path back to its built-in Board. The flag does not authorize executable paths or
remote native launches. A native-only entry can be a static loading page and must
not load a browser renderer. Other views keep their iframe mounted and resume it
on native failure. The additive `rendering` message is a resource hint: keep
the latest snapshot while suspended, stop the browser draw loop, and draw the
latest state when `active` becomes true. Older views may ignore the hint.

```js
{
  bridge: 1,
  mapId, width, height,
  terrain,          // row-major, one char per square; unexplored squares are spaces
  legend,           // { ".": "floor", "#": "wall", ..., " ": "unexplored" }
  theme, ambient, outdoors,
  skin, genre,      // optional public skin binding and campaign setting
  visible,          // square indexes this viewer sees now
  explored,         // square indexes this viewer has seen
  fullVision,       // true for the GM's view (no fog)
  tokens: [{
    id, kind: "pc" | "enemy" | "npc" | "prop", name, x, y, size, mine, down, hidden, elevation, health, conditions, stamp,
    creature,       // a monster's { type: "undead", slug: "ghoul", cr: 1 }, or null
    pcStyle,        // optional style key for this view on a visible PC
    character,      // a character's { race: "elf", class: "wizard", gender?: "Female" | "Male" | "Nonbinary" | "" }, or null
    auras,          // [{ radiusFeet, tone: "ward" | "harm" | "bless" | "neutral" }]
  }],
  lights: [{ x, y, radius }],
  turn,             // { tokenId, round } or null
  round, turnName,
  board,            // "fight" or "scene"
  myTokenId,
  pcStyleOffer,     // optional { tokenId, revision, ids } for the owner
  reachable,        // squares this viewer's figure can reach this turn
  moveAim,          // { x, y } a first tap aimed this viewer's walk at, or null
  zones,            // spell areas: [{ id, spell, caster, tone, look, cells, hot, label, untilRound }]
  labels,           // [{ x, y, text, dmOnly }] pinned to squares, the known levers, plates and hidden ways among them
  marks,            // what people drew: [{ id, kind: "stroke" | "arrow" | "rect" | "ellipse", tone, points: [{ x, y }] }]
  intents,          // what each enemy means to do: [{ tokenId, verb, targetTokenId, expected, stale }]
  targets,          // who attacked whom this round: { tokenId: [tokenId, ...] }
  doors,            // the GM's view only: { "x,y": "locked" | "secret" }, else null
  hasBackdrop,
  view,             // { data, files: [{ name, type, bytes }] } from your own generator, or null
  assetsUrl,        // where your asset library is served, ending in "/"
  parts,            // your addon's parts set up on this server, e.g. ["highFantasy"] (authoring.md, "Parts"); [] from older hosts
  options,          // this viewer's choices for your view's options, e.g. { pixelScale: "2" }
  viewer: { canDirect },
  appearance: { theme: "night" | "day", reducedMotion, audio: { muted, volume } /* optional */ }
}
```

Optional API-v1 board presentation fields: `snapshot.skin` forwards the existing
player-safe skin ID/material bindings; `genre` identifies the campaign setting.
`appearance.audio` contains only `{ muted, volume }` from global user controls.
Older addons may ignore these additions; missing audio preferences should mean
silence. These fields grant no session, file or gameplay authority.

`creature` and `character` are for a view that draws figures by kind: a
skeleton model for `undead`, a sprite by `slug`, a robe for a `wizard`.
`creature` is what this viewer's table has been shown, not always the stat
block: the GM's view has every creature's `slug`, and a player's has it only
for a creature whose name or picture already says what it is, or one the
table has seen revealed. Otherwise `slug` is `""` and `type` is what the
figure looks like (`humanoid` for a werewolf still passing as the doctor),
so draw by `type` when there is no `slug`, and expect both to change when
the creature is revealed.
`character.gender` is optional: `Female`, `Male`, `Nonbinary`, or `""` when
unspecified. Older hosts omit it. It comes from the character sheet already
available to this viewer; ordinary encounter monsters have no gender field.
Use a default model when it is missing or unspecified; do not infer it from a
name or portrait. No hidden figures or additional character-sheet fields are
included. A
zone's `look` says how the flat board draws it (`wall` a band, `cloud` a soft
fill, `ground`, `light`, `dark`, `ward` a tint with an edge) and `hot` is a
wall of fire's burning side.

A player's walk takes two taps. The first `tile` on a reachable square only
aims it, and `moveAim` names that square until the walk is made, aimed
elsewhere or dropped with Esc; the second `tile` on the same square makes the
walk. Mark the aimed square, as the flat board holds its ruler there. Older
hosts omit `moveAim`, and their first tap walks.

Square `i` is at `x = i % width`, `y = floor(i / width)`. The snapshot is the
projection the server made for this viewer: a hidden enemy is absent from a
player's snapshot, and unexplored squares are blank. **Draw nothing outside
`explored`**, and dim what is explored but not `visible`. The model file is
the whole map, so the same rule applies to it: show only the parts over
explored squares, as the flat board does with its picture.

Respect `appearance.reducedMotion` (no camera swoops, no idle animation), keep
the frame light (it shares the device with the rest of the table), and stop
rendering when nothing changes.

The [example's board view](../../examples/addons/hello-dungeon/ui/board.js)
is a working isometric renderer in plain canvas: a floor texture from its
asset library, spell areas, labels, intents, effects and pings, and anchors.
It shows each message in use.

## Asking for a new extension point

Addons cannot reach anything that is not on this page, by design. If an addon
needs to change something else (the AI GM's tools, the character builder,
encounters, narration), open an issue on the server repository describing what
the addon would do, what it would read, and what it would hand back. A new
extension point is added to the server with its own contract, checks and tests,
in a release, and documented here; the contract version goes up only when an
existing contract has to change.

### Painted scenery

The optional `scenery` snapshot list contains the flat painter's seeded
decorations on explored terrain. Each entry has `section` (`props` or
`decals`), a catalog `id`, `x`, `y`, and `size` measured in squares,
and `rotation` in radians. Views can use a 3D model at the same spot.
Placed props already come as board tokens. Automatic scenery is cosmetic.
Hosts omit the list if the map has a backdrop or the painted catalog is
unavailable. Bridge version 1 remains compatible with views that ignore it.

### Remaining movement and the native ruler

A board snapshot's optional budgetLeft is remaining movement in squares. The authoritative reachable list is already filtered by the native movement mode; use it for movement shading instead of calculating another range. A zero budget hides movement shading. Older hosts omit budgetLeft.

A separate host message { odm: 1, type: "ruler", mapId, ruler } carries the normal board's current hover or first-tap preview. ruler is null to clear it, otherwise { path: [{ x, y }, ...], label, overBudget }. Paths contain only in-bounds known terrain from this viewer's projection. Draw over-budget previews distinctly. The path is an existing native estimate from the same ruler the normal board uses; it is not movement authority. Continue forwarding tile taps to the host for normal aim/confirmation and server validation.

Ruler updates are separate from snapshots so hovering does not require rebuilding terrain, figures or other expensive scene resources. Ignore messages for other map IDs. This additive message retains bridge version 1; older views may ignore it and older hosts do not send it.

### Miniature movement and sides

A projected token may carry `walkPath`, a recent, confirmed ground walk from
its origin through its current position. Each square must be visible to that
viewer. Views can use it for animation when the position changes, starting
from the token's previous position. The host omits it for reduced motion and
when there is no matching recent visible walk, such as a teleport or undo.

The optional `side` is `"party"` or `"foe"` when the game overrides a
figure's usual allegiance. Without it, use the normal side for the token's
kind. Both fields are additive and can be absent on older hosts.

### Enemy and NPC sex

Visible enemy and NPC tokens may include `sex: "Female" | "Male"`, supplied by the server's viewer projection after its normal visibility filtering. It is the same gender the flat board's face for that figure reads (`src/lib/actor-sex-logic.ts`), so a view's model and the plate on the tracker never disagree.

- A Cast NPC, as an enemy or as a figure the GM placed by hand (linked by NPC id, else by whole name or alias, as `start_encounter` links one), has the gender the Cast records, read live: a gender the story records later changes the model at once. A Cast NPC recorded as Nonbinary, or not yet recorded, has no `sex`.
- A nameless enemy has the `gender` its `start_encounter`/`add_enemies` entry was told (Female, Male or Nonbinary), else a stable Female or Male picked once from its own saved row id when it arrived. Renaming, damage, a new form and a return in a later fight never change it, and two enemies with one name are picked separately. One told Nonbinary has no `sex`.
- A figure the GM placed by hand that the Cast does not know has a stable pick from its token's ref.

No `sex` means a view keeps its ordinary model. PCs keep `character.gender`; props have none. Older hosts omit `sex`, so views should keep their ordinary model fallback: for example, select `monsters.bandit:Female` when a visible bandit's `sex` is `"Female"`, falling back to `monsters.bandit` when that variant or the field is absent. Hidden and fogged figures never enter a player's snapshot. The host sends no model paths or NPC records with this field. This optional addition keeps bridge version 1.
