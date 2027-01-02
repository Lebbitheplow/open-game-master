# Shared effect glyphs

Spells and special abilities use a single effect glyph on the card, in groups and lists, and on the sheet. An ability that heals uses the same heart as Cure Wounds. The target words use the reader's units. A maneuver or a reaction can describe what happens to a target already chosen.

## Card previews

These browser captures use the game's card faces in a fixed preview layout. The phone view shows four Battle Master maneuvers. The desktop view adds five cleric cards.

| Viewport | Day | Night |
| --- | --- | --- |
| 390 px | [Phone](cards-390-light.webp) | [Phone](cards-390-dark.webp) |
| 1440 px | [Desktop](cards-1440-light.webp) | [Desktop](cards-1440-dark.webp) |

## Physical damage

The hammer means bludgeoning, the arrow means piercing and the curved blade means slashing. The straight sword covers physical damage when the type depends on a weapon or spans multiple types. Use the concrete type when the card supplies it. A tactical effect such as Trip Attack keeps its own glyph.

Ordinary weapon cards keep the weapon painting and name the type beside the dice. For example, a longbow can show `1d8+2 piercing`. A Polearm Master butt-end strike uses the hammer even when the weapon head deals slashing damage.

[Day](damage-390-light.webp) and [night](damage-390-dark.webp) previews show the same seven card faces at a 390 px viewport in the browser.

## Choosing a glyph

- The spell resolver reads a spell’s own mechanics and the published spell table. Fear, Fly and Polymorph use the same fear, movement and transformation symbols as abilities. Update the exceptions in `spell-glyph-names.ts` and run `node scripts/build-spell-glyph-table.mjs` when changing a published spell.
- `src/lib/battlemap/hand-glyph-table.json` contains the names needed when dealing cards. `ability-glyph-table.json` holds all other feature, feat, option and trait names. The first named icon loads this second index on demand. Put each slug in just one file. Use the canonical catalog slug. Include both the full option name and its short form when both appear in the game. The two tables were seeded from the class, option, resource and authored effect catalogs, then adjusted for the effect each ability is known for. They are maintained independently of the artwork generator.
- An ability's defining effect takes priority over incidental damage. For example, Trip Attack uses knockdown. The roll and damage fields retain the rules.
- A Workshop action uses its own steps. A feature with several actions shows their common glyph or utility if the actions differ. Each individual card shows its own effect.
- Monster spells, save abilities and lair actions read the damage or condition supplied by the encounter. A save with no damage and no condition is a hindrance, and a legendary action such as Detect is read by its own name. A feature nobody listed (a story gift, homebrew, a plugin) keeps its class emblem, an unlisted feat gets the feat glyph, and only a name with neither gets the unknown glyph. Ordinary actions, weapon attacks, class emblems, school badges and equipment retain their own art.

## Assets

The existing spell files use `public/assets/icons/glyph/spell-*.webp`. Fifteen more effects use `ability-*.webp` in that directory. The six ability scores also use the latter prefix. The effect list is defined in `spell-glyph-logic.ts`. The generator for individual painted icons does not own these effect files.

The built-in OpenAI image generator produced each symbol separately with transparent backgrounds. The first seven were developed for the hand comparison using the game's spell glyphs as the style reference. The remaining eight used the comparison sheet. See [the prompts](prompts.json). The originals were cropped to their alpha bounds, padded and encoded as 256 px WebP. The master images and retired illustrations remain in the separate art library.

Run `node scripts/test-icons.mjs`, `node scripts/test-card-art.mjs`, `node scripts/test-hand-look.mjs`, `node scripts/test-spell-glyphs.mjs` and `node scripts/test-monster-hand.mjs` after changing glyphs. Check small sizes on dark and light surfaces as well as the full card.
