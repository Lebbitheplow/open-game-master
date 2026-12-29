# Build an appearance theme

Use this guide to add a visual theme with its own palette, materials and artwork.
Everything needed to register and validate it lives in this repository. The
painted themes have materials, borders and scenery: Woodland uses oak and ivy,
Arcane uses indigo stone and celestial brass, Gothic uses cathedral stone, silver
tracery and garnet glass, and Hearth & Haven uses crafted oak and amber lamplight.

The [implementation validation record](appearance-validation.md) lists the checks
completed for all three themes and the shared infrastructure.
The [theme progress and ideas list](appearance-theme-ideas.md) tracks proposed
themes, reported work in progress, delivery status and open design decisions.

## How the pieces fit

An appearance is separate from brightness, interface size and the campaign's
written story theme. A player can use Woodland in either day or night mode.

| Piece | Location | Responsibility |
| --- | --- | --- |
| Catalog | `src/lib/appearance-themes.ts` | IDs, names, symbols, genre associations, base style, corner crop and artwork slots, with optional day artwork |
| Preferences | `src/lib/theme-mode.ts` | Campaign choice, personal override, brightness, text size, reading font and root artwork variables |
| Display options | `src/components/DisplayOptions.tsx`, `src/lib/effects-mode.ts`, `src/lib/motion-still.ts`, `src/lib/dialogue-style.ts` | Text size, Motion, Reading font and Dialogue in the story under the picker in Settings, the theme panel and the apps' Settings. Pixel font sizes become rem at build (`scripts/postcss-font-rem.mjs`), so Text size reaches them; Still opens the sheets' reduced-motion blocks as the device's own setting would |
| Picker | `src/components/AppearancePicker.tsx` | One picker for both choices: the reader's own screen and, for whoever steers the story, the whole table (saved through the existing settings schema). Catalog-driven cards with independent day/night previews, and a shortlist of the themes that suit the table's genre (`genreShortlist()`, from each entry's `suits` and `genres`) |
| Theme panel | `src/components/ThemePanel.tsx`, `ThemePanelHost.tsx` | The picker as a panel beside the page (a sheet on a phone), not a dialog over it: a pick restyles the page in view. Not modal; Escape or its close button dismisses it. Opened by the account menu's Appearance, the lobby's Theme button and the Atmosphere row in table settings; loaded on first open |
| Base palettes | `src/app/styles/themes/<id>.css` | Complete light and dark color sets |
| Shared surfaces | `src/app/styles/appearance.css` | Controls, dialogs, preview layout and common color rules |
| Painted ornaments | `src/components/ThemeOrnaments.tsx`, `src/app/styles/theme-ornaments.css` | Four corners (a crop of the frame shows its own corner, upright; a separate piece is mirrored into the other three), table, overlay and lobby rails, content clearance, phone sizing and forced-colors behavior |
| Shared materials | `src/app/styles/theme-materials.css`, `theme-session.css` | Textured controls, metal fittings, lobby arrangement, active table and enlarged-map treatment |
| Symbols | `src/components/ThemeIcon.tsx`, `ThemeEmblem.tsx` | One checked icon map serves the picker and lobby fitting |
| Arrival | `src/lib/theme-arrival/` | How each theme spreads over the one before it when it is picked: `THEME_ARRIVALS` names one for every theme, `run.ts` plays it. See "How a theme arrives" |
| Artwork | `public/assets/themes/<id>/` | Versioned images and their provenance record |
| Automated checks | `scripts/test-appearance.mjs`, `scripts/appearance/` | Catalog checks and a disposable browser preview |

The catalog is safe to import on the server. It defines the ID union and the
settings schema's allowed IDs, so there is no second ID list to update. A theme's
stylesheet is `src/app/styles/themes/<id>.css` and its artwork record is
`public/assets/themes/<id>/art-provenance.json`, by its ID (`themeStylesheet()`
and `themeProvenance()`); the catalog every page ships does not repeat them. The
checks hold the stylesheet against `globals.css`; nothing loads CSS dynamically.
Next must see each CSS import when building the app.

## Themes players make

A workshop's **Themes** tool lets a player copy a built-in theme and change its
two colours, its pictures, or both. [custom-themes.md](custom-themes.md) is the
guide players read. The rules a change here has to keep:

- **A copy wears its original underneath.** `data-appearance` stays the base
  theme's ID, so every rule written for that theme still applies. Three more
  attributes say what is the player's: `data-theme-custom` (which one),
  `data-theme-recolored`, and `data-theme-own` (which pictures). A new rule that
  paints with a fixed colour belongs in a variable, or a recoloured copy keeps
  the old colour there.
- **The server works out the look** (`src/lib/custom-themes/look.ts`) and sends
  variables for night and day. Only two six-digit hex colours and this server's
  own uploads are ever accepted (`definition.ts`); no CSS is.
- **Every shade comes from the two colours** (`palette.ts`), and
  `scripts/test-custom-themes.mjs` holds text to a readable contrast on every
  ground, by night and by day.
- **A table takes a copy** (`campaign_themes`, `src/lib/db/custom-themes.ts`), so
  every seat may see its pictures and nothing in the workshop can take it away.
  The setting is `custom:<id>` and is only ever looked up in its own campaign.
- **Pictures are cut out in the browser** (`picture.ts`): the flat green or
  magenta is removed, the edges trimmed and the frame's cut measured.
- The prompts in `src/app/workshop/themes/prompts.ts` and in the guide are the
  same text, and the test compares them.

`node scripts/browser/run.mjs --only custom-themes` walks the whole path.

## Add a theme

1. Choose a permanent lowercase ID such as `moonlit`. IDs are saved in campaigns
   and browser preferences. Avoid renaming a shipped ID without a migration.

2. Copy `src/app/styles/themes/arcane.css` to
   `src/app/styles/themes/moonlit.css`. Replace every `data-appearance="arcane"`
   selector with `data-appearance="moonlit"`. Set all 24 color variables for each
   brightness mode. Keep six-digit hex colors in these base blocks so the contrast
   check can read them. `stone-*` supplies surfaces and text; `amber-*` supplies
   the theme accent even if that accent is green or silver.

3. Add an entry to `APPEARANCE_THEMES` in `src/lib/appearance-themes.ts`:

   ```ts
   {
     id: "moonlit",
     name: "Moonlit",
     description: "Cool stone, pale silver, and a quiet night sky.",
     icon: "sparkles",
   },
   ```

   The pickers and schema now include it. Existing symbols are `sparkles`, `leaf`,
   `church`, `flame`, `shield`, `waves`, `anvil`, `eye`, `snowflake`, `chain`,
   `flower`, `cog`, `circuit`, `wrench`, `lamp`, `zap`, `blinds`, `ghost`, `bone`, `bot` and `radiation`. To introduce another symbol, add its key to `APPEARANCE_ICONS`
   and its component to the single map in `ThemeIcon.tsx`. Type checking catches
   a missing mapping.

   Name how the theme arrives in `THEME_ARRIVALS`
   (`src/lib/theme-arrival/arrivals.ts`): one of the arrivals listed under
   "How a theme arrives". Type checking stops on a theme with none.

4. Import the new stylesheet in `src/app/globals.css`, alongside the other
   `./styles/themes/` imports. Those load before the shared surface styles,
   so set a material variable where one exists; a rule that must replace a
   shared one needs a more specific selector. Scope rules to `[data-appearance="moonlit"]`, adding
   `[data-theme="light"]` or `[data-theme="dark"]` where needed. Keep selectors
   rooted on `html` for dialogs rendered outside the campaign's main element.

   Keep every theme-specific rule, including material overrides, in that one
   registered stylesheet. Start each selector with `[data-appearance="moonlit"]`
   or `html[data-appearance="moonlit"]`. Comma-separated selectors each need
   their own prefix. Media, support and container queries can contain these
   rules. The checker rejects sibling selectors, nested CSS rules and global
   declarations such as `@font-face`, `@keyframes` and `@import` in theme files.
   Put genuinely shared behavior in shared styles, using variables or declared
   options rather than naming a theme.

5. Add artwork if the design needs it, following the next section. A palette-only
   theme can omit `art` and its provenance record. Test both brightness modes before
   describing the theme as complete.

6. Run the checks below and inspect the captured views. Include the guide link,
   theme ID, commands run and remaining limitations in the PR description.

Changing genre defaults is a separate choice. Add an optional `genres` list to
the catalog entry to claim supported genre keys, such as `genres: ["steampunk"]`.
The checks reject unknown keys and duplicate claims. Gothic claims dark
fantasy and Haunted Manor claims horror; unclaimed genres and unknown saved genres fall back to Arcane. An
explicit campaign selection takes precedence, and a personal selection takes
precedence over the campaign. Leaving a campaign restores Arcane when following
the campaign. Brightness and size remain the player's choices.

The optional `baseStyle` defaults to `"plain"`, which replaces the original
celestial controls and backgrounds with the theme palette. Arcane declares
`"celestial"` to retain that existing furniture. This choice is separate from
painted artwork: either base can use the shared materials and ornament renderer.

## Add painted materials and borders

Put production images under `public/assets/themes/<id>/` and register their
public paths in the catalog. Use versioned filenames such as `corner-v1.webp`.
Do not put text or functional controls into the artwork.

```ts
art: {
  texture: "/assets/themes/moonlit/stone-v1.webp",
  frame: "/assets/themes/moonlit/frame-v1.webp",
  corner: "/assets/themes/moonlit/corner-v1.webp",
  backdrop: "/assets/themes/moonlit/courtyard-v1.webp",
},
```

Record every image's source in `public/assets/themes/moonlit/art-provenance.json`.

These are example paths. Supply real files before registering them. Each slot is
optional. `themeArtStyle(id, mode)` writes all four CSS variables, using `none` for an
absent slot. It runs for the root appearance and for each picker preview. That
explicit reset prevents one theme from inheriting another theme's artwork.

### Different artwork by day

One set of artwork serves both brightness modes unless the theme also
registers `artDay`. A slot given there replaces the same slot of `art` while
the brightness is light; a slot left out keeps the `art` image in both modes
(share the texture this way before sharing anything else).

```ts
art: { texture: "…/stone-v1.webp", frame: "…/stone-frame-v1.webp", corner: "…/stone-boss-v1.webp", backdrop: "…/vault-v1.webp" },
artDay: { frame: "…/paper-frame-v1.webp", corner: "…/wax-seal-v1.webp", backdrop: "…/desk-v1.webp" },
```

- `art` is the night set and the default. `themeArt(id, mode)` returns the
  set for a mode and `themeArtStyle(id, mode)` its CSS variables; both treat
  a missing mode as night.
- `applyTheme()` passes the resolved brightness, so changing brightness
  (the picker, the system setting, another tab) rewrites all four variables
  and the ornament flag in the same pass as `data-theme`. Nothing of the
  other mode's set stays on the root.
- Each picker preview passes the brightness it previews.
- The server renders no artwork and no brightness: both land on `<html>`
  together when `ThemeApplier` runs, so there is no moment with one mode's
  palette under the other mode's paintings.
- `cornerScale` and `frameSlice` are declared once and serve both sets, so
  paint the day frame and corner to the same geometry as the night ones.
- Day images live in the same folder, are listed in the same
  `art-provenance.json`, and meet the same contracts. The checks walk both
  sets through `themeArtAssets()` and `assertThemeArt()` in
  `scripts/appearance/contracts.mjs`; a failure names the set, as
  `depths/artDay.frame`.
- Set mode-specific material variables under
  `[data-appearance="<id>"][data-theme="light"]` as usual. Look at both sets
  in the lobby, the table, the enlarged map and the picker.

Use it when the two modes are different places (Unquiet Depths: a paper case
file by day, drowned stone by night). A theme whose materials only need
lighter washes by day does not need a second set.

| Slot | CSS variable | Asset contract |
| --- | --- | --- |
| `texture` | `--theme-art-texture` | Repeating, evenly lit material with restrained contrast; no baked-in borders |
| `frame` | `--theme-art-frame` | Square border with a transparent center, suitable for nine-slice rendering; default slice is 22% |
| `corner` | `--theme-art-corner` | Transparent top-left L-shaped fitting; lower-right interior empty; mirrored for the other three corners, so the two lower corners show it upside down: keep its joint the same across the diagonal |
| `cornerLower` | `--theme-art-corner-lower` | Optional. Transparent bottom-left L-shaped fitting, along the bottom and left; upper-right interior empty. Shown the right way up in the two lower corners, mirrored left to right, in place of the flipped `corner` |
| `cornerLowerLobby` | `--theme-art-corner-lower-lobby` | Optional, beside a `cornerLower`. Another lower piece for the lobby, same contract. The theme's stylesheet shows it by setting `--theme-corner-lower-image` to this variable on the lobby's ornaments. Register it here, never as a `url()` in the stylesheet: the apps only find pictures the catalog names |
| `backdrop` | `--theme-art-backdrop` | Wide opaque scene that remains readable when cropped for a shallow banner |

The shared renderer automatically uses the frame and corner slots. Registering
either also enables the shared painted layout and material styles. These put a
controlled color wash over the texture and use the backdrop only when no campaign
cover or scene painting exists. Keep those placeholder conditions when adapting it.

Set material variables in the theme's stylesheet; do not copy the shared styling.
Defaults use the theme's palette, and overrides also apply inside picker previews:

| Variables | What they change |
| --- | --- |
| `--material-inset`, `--material-paper` | Opaque backgrounds beneath readable text |
| `--material-panel-wash`, `--material-control-wash` | Gradients layered over the texture |
| `--material-metal`, `--material-edge` | Fitting text and border colors |
| `--material-metal-finish`, `--material-metal-ink` | Painted metal gradient and its emblem color |
| `--material-primary-wash` | Primary-button gradient; keep light button text legible in both modes |
| `--material-send-wash`, `--material-send-edge`, `--material-chosen-wash` | The table's send key and its border, and the chosen say/do key; opaque, under light text |
| `--material-vital-fill` | Party health bar above the low-health mark |
| `--material-fitting-radius`, `--material-control-radius`, `--material-panel-radius` | Circular Arcane, pointed Gothic or asymmetric Woodland shapes |
| `--material-fitting-wide-radius` | The fitting shape for a header control that carries its name (Voice): the same corners in lengths, since percentages make a wide button an oval. A pill unless set |
| `--material-body-wash`, `--material-rail-wash`, `--material-scrim` | Page, rail and scenery shading |
| `--material-crest-tilt` | Rotation of the decorative lobby emblem |
| `--material-bubble-radius`, `--material-tab-radius`, `--material-chip-radius`, `--material-sigil-radius` | Chat bubbles, the current rail tab, lobby seat and hero chips, and the join-code tiles; leaf cuts unless a theme sets them |

The send and chosen-action defaults preserve Woodland's green controls. Arcane
and Gothic override them with opaque brass/indigo and garnet gradients. Keep
light labels legible in both brightness modes. Healthy party bars remain green
in these three themes; low-health styling is semantic and is not overridden by
`--material-vital-fill`. The moving selection highlight copies the chosen
button's fill, so inspect that visible highlight when testing the chosen color.

A theme may reuse its frame image for the `corner` slot. Its catalog
entry then sets `cornerScale: 4`, which displays the top-left 25% of each image axis
(one sixteenth of its area) at each corner, that corner of the frame as
painted. The registry writes the matching
background size and position for both the page and picker; do not override those
geometry variables in CSS. The optional `frameSlice` sets the nine-slice inset as
a percentage (default 22). The art checker reads the same scale and inset. Keep that
crop's lower-right interior transparent. For a separate complete corner image,
omit `cornerScale` to use the defaults `contain` and `center`.
This avoids generating a second fitting that does not match its frame.
A separate corner image is the top-left corner; the other three are it
mirrored, never turned, so a gem or leaf on a rail never lies on its side.
The lower two are it flipped top to bottom, so anything with an up in it
(a spire, a window, a shield) hangs upside down there. Keep the joint the
same across the diagonal, as High Kingdoms' round medallion and Hearth's
rosette are, and look at the lower corners before shipping.

A piece that cannot read upside down can register a second painting as
`cornerLower`: the bottom-left corner as painted, with its arms along the
bottom and left. The two lower corners then show that piece the right way up,
the right-hand one mirrored left to right, and `corner` serves the top two
only. Gaslight does this: its street lantern hangs from the top rail and
stands on the bottom one. `artDay` may replace it like any other slot. It
needs a `corner` beside it and cannot be combined with `cornerScale`; the
contract check holds it to the same size, emptiness and transparency rules
as a corner, with the clear interior at the upper right. Paint both pieces
to the same scale, with the arms' outer edges the same distance from the
image's edges, so the two pairs sit on the rail alike.

A flat panel's corner brackets are `.ornate::before` (top left) and
`::after` (bottom right). A theme that thickens them gives each its own two
sides, as `border-width: 2px 0 0 2px` and `0 2px 2px 0`: one width for both
draws a closed box, and the contract check refuses it. A `double` style
needs at least 3px to show two lines. The check works out each bracket's final
widths and style from the theme's rules, so a box written for one bracket
alone, or a double line under 3px, is refused too.

The neutral hooks already exist in the components:

| Hook | Use |
| --- | --- |
| `.theme-table` | Full-screen active session |
| `.theme-overlay` | Full-screen portalled surfaces, including the enlarged battle map |
| `.theme-lobby-shell` | Lobby enclosure |
| `.theme-framed` | Padded content explicitly opted into a decorative panel border |
| `.theme-key`, `.theme-key-primary` | Shared neutral and primary controls |
| `.theme-key-danger` | Exclusion for destructive controls; preserve their meaning |
| `.theme-default-cover` | Lobby cover only when the campaign has no cover |
| `.cine-backdrop[data-placeholder]` | Active-play backdrop only without a cover or painted scene |
| `.theme-heading-icon`, `.theme-crest` | Optional lobby fittings; the crest uses the catalog's symbol |

New themes can style these hooks without editing `Lobby.tsx` or `SessionView.tsx`.
Keep theme-specific material variables in that theme's CSS. For a substantially
different layout, add scoped treatment rules after the shared material imports.

The ornament is an absolute overlay with `aria-hidden` and no pointer events. Its
empty container uses `visibility: hidden`, while the corner spans and frame
pseudo-element explicitly use `visibility: visible`. Keep that distinction:
otherwise accessibility tools treat the transparent center as overlapping the
reading surface and cannot measure text contrast. The overlay does not reserve
space for itself. Reserve a quiet rail in your theme's container
styles and keep the asset's transparent interior clear of text and controls.
The enlarged battle map renders its own `ThemeOrnaments surface="overlay"`
inside the dialog. A portal is outside the session's element tree, so it cannot
reuse the session's ornament element. It inherits the registered artwork from
the document root and uses the same frame and corner geometry as the table.
Keep overlay containers positioned (the battle map uses `fixed`) and place the
ornaments inside them; do not change their positioning to `relative`.

The shared painted layout uses a 10px table and overlay border on desktop and
4px on phones. On desktop the table also pads its sides to the painted rail's
inner edge, starts the header's first row below the rail and ends the side
panel above it; the board's column takes no padding, so a laptop's board and
Hand keep their height. Phones take no padding: the 12px rail clears the bottom
bar, header and story as they are. The enlarged map also reserves inner padding
from the declared frame width, so its heading, controls and initiative rows stay
inside the painted rail.
Its lobby rail is 26px on desktop and 12px on phones, with additional inner padding.
Session headers give the back link and title separate phone grid cells; larger
headers wrap controls and initiative instead of shrinking the title to a letter.
Use the named `session-back`, `session-heading` and `session-controls` hooks when
changing that layout, rather than assuming a particular child position.

Shared ornament measurements can be overridden in the theme selector:

| Variable | Default |
| --- | --- |
| `--theme-table-ornament-inset` / `-small` | `-10px` / `-4px` |
| `--theme-table-frame-width` / `-small` | `24px` / `12px` |
| `--theme-table-corner-size` / `-small` | `80px` / `36px` |
| `--theme-lobby-ornament-inset` / `-small` | `-34px` / `-16px` |
| `--theme-lobby-corner-size` / `-small` | `196px` / `112px` |

The table's small measurements apply below 1024px; the lobby's apply at 540px and
below. Themes with no frame or corner hide the overlay entirely. Forced-colors
mode hides it for every theme. Decorative overlays must never receive focus.
No shipped theme crops its corner from its frame now: Arcane, Gothic, Hearth and
High Kingdoms each paint a separate corner piece, as Woodland, Tide and Forge do, and
set their own phone lobby corner size so the piece keeps its proportion to the rail.
A corner piece is mirrored into the other three corners, so it must read the same
upside down: Gothic's first piece had pinnacles and lancet windows that hung from
the lower corners, and its rose window and bare briars replaced it.
For a theme that does crop its corner, `themeArtStyle()` sizes it from the rail (frame width x 1/`cornerScale` / slice)
and it keeps the frame's rail width. The phone sizes keep the art off the bottom bar's end
labels and the session title, which sit 8 to 17px from the screen's edge; the
browser scenario `phone-frame` reads every painted theme at 360 to 430px wide. Inspect
the actual artwork over headings and close buttons; geometry checks alone cannot
detect a painted corner covering text.

Keep each shipped image below 2 MiB. Prefer WebP for painted material and alpha
art, and SVG for suitable vector designs. Inspect alpha edges, repetition and
phone crops. Record each shipped filename, its creator/source or generation
prompt, date, encoding, and applicable rights in `art-provenance.json`. Woodland's
record is an example. Original working PNGs are optional source material; the
production files and provenance must be present in the PR itself.

## How a theme arrives

A theme does not cut over. When a reader picks one, or changes brightness, or
the GM gives the table a new one while they sit at it, the new look spreads
over the old in that theme's own way. There is no setting for it.

| Arrival | Themes | What it is |
| --- | --- | --- |
| `spell` | Arcane | A rune circle opens where the reader pressed and widens |
| `wash` | Ancient Woodland, Twilight Court | Soft blooms of the accent that run together |
| `pour` | Gothic, Noir, Haunted Manor | Ink runs down from the top edge in drips |
| `burn` | Hearth & Haven, Deep Forge, Inferno, Ossuary | The old page burns away from the press, with an ember edge |
| `page` | High Kingdoms | The old page turns over from the bottom corner |
| `tide` | Sunken Tide | A wave rolls up the screen |
| `ink` | Unquiet Depths, Meltdown | Drops of ink land, spread and run together |
| `drop` | Gaslight | One drop of ink from the press |
| `frost` | Frostbound | Ice grows in from the edges |
| `hex` | Brassworks, Mecha | Hex tiles fill in as a wave from the press |
| `glitch` | Neon District, Galvanic | Bands of the screen cut over with a flicker |
| `brush` | Wasteland | A broad brush in overlapping passes |

Ink, embers and outlines take the new theme's accent from its palette
(`--color-amber-300`, `-600` and `-700`), so an arrival needs no colours of
its own.

What plays and what does not:

- It plays for a change made while the reader watches: their own pick in the
  panel or in Settings, day and night, and the table's theme changed under
  them.
- It does not play when a page loads, when a table is opened or left, when
  the system turns to night on "Match device", or for a change made in
  another tab. Those lay the look at once, as before.
- A reader who asks their device for less motion, or picks Motion: Still
  or Lighter in Settings (`src/lib/effects-mode.ts`), gets a plain 280 ms
  fade.
- A browser without View Transitions gets the plain swap.
- A press during an arrival ends it at once and reaches what was under it, so
  trying one theme after another never waits on the last one.

How it works, for whoever changes it:

- `settle()` in `src/lib/theme-mode.ts` decides between laying the look and
  playing its arrival. `applyTheme()` always lays it at once. The arrival
  code is its own chunk, fetched when the picker opens or a theme first
  changes; no page carries it at first load.
- `run.ts` starts a view transition. The browser keeps a picture of the old
  page under the live new one; each frame the new one is cut to the
  arrival's shape (`clip-path` held by one animation, or a mask for `wash`),
  and a canvas above both paints the edge.
- Its rules are a stylesheet made in script and its canvas is styled inline,
  beside `<body>`. Nothing about it is in `globals.css`: the apps confine
  that sheet to their page column, and take the document's transition name
  away for their own page changes. `run.ts` names the document for the
  length of the arrival.
- An arrival is a pure shape in `effects-*.ts`: `shape(p)` for progress 0 to
  1 gives closed outlines, nothing at 0 and the whole screen at 1.
  `scripts/test-theme-arrival.mjs` holds every one to that on six screen
  sizes, from a press anywhere, and that half way it is in between. A new
  arrival is added to `ARRIVALS` and passes the same checks.
- `scripts/browser/scenarios/153-theme-arrival.mjs` plays it for real, on
  the website and in the apps (`--app`): it stops an arrival half way by its
  animation and reads the cut, the canvas and the look under it.

## Validate in a disposable campaign

From the repository root, after installing the normal app dependencies:

```sh
npm run test:appearance
npx tsc --noEmit
```

The appearance command runs both preference/palette checks and theme contracts.
It checks registration, imports, genre claims, stylesheet ownership, complete
palettes, selected contrast pairs, asset paths and size, provenance, preference
precedence, and artwork reset behavior across themes and brightness modes. It
also decodes the production images, day artwork included:

- Frames and corners must be square and contain visible artwork.
- A frame's centre inside its declared inset must be transparent (central 56%
  along both axes with the default 22% inset). A corner's lower-right 40% along both axes must be transparent
  within the displayed crop. At most 0.5% of those pixels may have alpha above
  16 out of 255, allowing faint edge antialiasing.
- Textures and scenery must be opaque (alpha at least 250 out of 255).

Failure messages identify the theme and slot. Correct the asset or its declared
crop rather than loosening the test for a single image. Deliberately invalid
CSS and image fixtures verify that the guards reject defects.
This is not a full accessibility audit of every rendered control.

The campaign picker checks the `appearanceThemes` server capability. Older
hosts hide it because they cannot save the new field. Personal appearance and
brightness remain local preferences.

Stop any other Next development server for this checkout first, because Next
uses a development lock. Then run:

```sh
npm run theme:preview -- --theme woodland
```

This creates a new disposable SQLite fixture under `.theme-preview/woodland/` and
starts a local-only server at `http://127.0.0.1:3016`. It overrides the database
path and key for this process. It creates a lobby, a long story and an active
combat with fictional players. It uses human-DM mode and does not call an AI
service. The printed fixture login is `theme_preview` / `ThemePreview2026!`.
The key is temporary and not printed; these fixtures are not persistent campaigns.

In another terminal:

```sh
npm run theme:check -- --theme woodland
```

Replace `woodland` in both commands with the registered theme ID. Use matching
`--port 3017` arguments if 3016 is occupied. The browser check discovers common
Chrome/Chromium/Edge installations. For another location, pass
`--browser "/absolute/path/to/browser"` or set `THEME_BROWSER`. It uses a fresh
browser profile and never attaches to your signed-in browser.

The check writes `results.json`, screenshots and a self-contained `review.html`
under `.theme-preview/<id>/`. Failures produce a nonzero exit code and a failure
screenshot. Open `review.html` to inspect the actual rendered artwork.

The current browser matrix covers:

- Lobby at desktop and phone widths, in day and night mode.
- Long conversations and combat at widths 1360, 390 and 320, at 100% and 125% text.
- Dice dialog sizing, a roll, and Escape dismissal.
- Map keyboard zoom, enlarged-map opening and closing, and combat-card selection.
- Artwork replacement across all registered themes in day and night, and hiding in forced-colors mode.
- The actual theme panel, opened from the account menu, at desktop/phone widths,
  day/night and enlarged text: keyboard theme selection, Follow campaign, isolated
  preview colors/artwork, that it neither dims nor traps the page (the right half
  of a desktop, one sideways row in a phone's sheet), and layout-only fixtures
  one, three and five choices ahead of the catalog.
- Visible title characters, back-link collisions and header control bounds at
  enlarged text sizes, including 320/390px phones and 1024/1360/1920px desktops.
- Enlarged-map content clearance from the painted frame, including initiative
  rows, after finite entrance animations settle.
- Live overrides of the four table material variables, including the moving
  selection highlight and preservation of the low-health treatment.

Use `npm run theme:check -- --theme woodland --picker-only` for the six picker
checks alone. Its results are saved to `results-picker.json`; extra cards are
temporary browser fixtures and are never registered or saved as real themes.

Use `npm run theme:check -- --theme woodland --layout-only` for the 16 painted-theme header,
frame-clearance and material checks. Results go to `results-layout.json`.
These also run in the full matrix. The layout checks were verified to fail on
the title collisions and frame overlap reported during Tide's development.

These checks validate interface behavior and geometry, not full combat rules,
multiplayer synchronization, mobile Safari, or screen-reader usability. Also
inspect labels, keyboard focus, selected/disabled/danger states, modal content,
and real campaign art. Use a real phone before release when possible. A screenshot
with pleasant colors is not proof that all controls remain usable.

Stop the preview with Ctrl+C when finished. `.theme-preview/` is ignored; do not
commit databases or browser profiles. Preserve only the screenshots and summary
needed for the PR. Publish review screenshots on a separate evidence branch and
link them from the PR; keep production artwork and provenance with the code.
The [PR 962 gallery](https://github.com/Smoebo/open-dungeon-master/tree/826cd595e90b0693b5c788819a86fcb44e83c9dc)
is an example. Use a commit link so later captures cannot silently change the
review evidence. If styles appear stale, restart the preview and rerun the
check. This occurred with imported CSS during Woodland development. A missing
stylesheet import or a stale compiled stylesheet can otherwise hide new art.

After stopping the preview, run `npm run build` to check production compilation.
If production appearance differs from development, inspect the stylesheet import
order in `globals.css` before increasing selector specificity.

## Review and maintenance

A theme PR should identify its asset sources, show day/night and desktop/phone
views, list completed checks, and distinguish automated results from manual
inspection. Keep imported styles scoped to the appearance. Do not change story
content, action rules, player artwork, or semantic colors to support a theme.

When adding a new shared surface, add a neutral hook once, document it here, and
exercise it in the preview fixtures. When fixing a reusable renderer, check a
theme with artwork and a theme without it. Keep this guide linked from README
and AGENTS so another session can find the extension points without chat history.
