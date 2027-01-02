# Character badges

The class emblem sits on the rim of a portrait. Workshop subclasses share their parent class’s emblem. School badges identify the school in reference results. Equipment categories supply generic badges and missing-item fallbacks. Ability scores and skills have their own symbols on the sheet and in Workshop.

The [prompt list](prompts.json) identifies all 86 files by catalogue ID. The original illustrations use the shared spell and special ability glyphs as a style reference. The baseline used individual transparent images from OpenAI. A second round compared OpenAI and Grok candidates on anonymous sheets in both column orders, including the actual portrait and small badge sizes. The revisions table in the prompt list records the source and SHA-256 of each replacement WebP. Each alpha silhouette was centered in a circle with a small safety margin and exported as a 128 × 128 WebP. The high-resolution originals and previous files are in the separate art library.

The 51 class emblems, eight schools and three item families live under `public/assets/icons/family`. The six scores and 18 skills live under `public/assets/icons/glyph`. In particular, `family/item-gear.webp` and `glyph/item-gear.webp` serve different purposes. The armor family still uses the existing breastplate painting.

`GameIcon` keeps these badges at native scale and tones down their colors beside portraits. An action or item may fall back to a family badge, so the displayed path determines the treatment. The eight school badges retain more color and contrast at 16 px, especially the facets of the enchanted heart and the red edge of the evocation burst. Spell and special ability effect glyphs keep their original color, including those with the same `ability-` prefix as the six scores.

Run `node scripts/test-icons.mjs` after changing the catalogue. Check the sheet at 20 px for skills, 28 px for portrait badges and 36 px for ability scores. Check the small school badge on a reference result and verify that the class artwork still fits a circular crop at 40 and 96 px.

## Skill previews

The [day](sheet-light.webp) and [night](sheet-dark.webp) sheets show the proficiency key beside Skills. On a phone the whole row opens a larger explanation, as in [Acrobatics](sheet-light-acrobatics.webp) and [Intimidation](sheet-dark-intimidation.webp). On a computer, [hover or keyboard focus](sheet-hover.webp) shows the same description and breakdown. Both views enlarge the badge already loaded for that skill. These browser captures use a sample character and the shared sheet components.
