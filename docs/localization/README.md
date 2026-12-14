# Maintaining the Russian localization

Russian (`ru`, displayed as Русский) uses the existing locale provider and
catalog infrastructure. The browser locale and saved preference use the same
path as the other languages. The rules baseline is SRD 5.1 / fifth edition 2014.

## Where changes belong

- `src/lib/i18n/ru.json`: interface messages, context-qualified variants and
  Russian plural forms. Use complete templates rather than translated fragments.
- `src/lib/i18n/ru-display.json`, `src/lib/content/names-ru.json` and source-bound
  catalog projections: published data display. Keep canonical names, API values
  and parser inputs unchanged.
- `printed-abilities-ru.json`, `published-creature-descriptions-ru.json` and
  `printed-source-repairs-ru.json`: exact source-qualified prose and reviewed
  source boundary repairs. These are display data, not replacements for the
  engine's source definitions.
- `src/lib/rulebook/srd-5.1-ru.json`: independent Russian SRD reader. Preserve
  page IDs, anchors, tables, numeric cells and the original legal notice.
- `rpg-glossary-ru.json`: English/Russian terms, source, edition, alternatives
  and reasons for disputed choices. Reuse an approved term across components.
- `OPEN5E-TRANSLATION-LICENSES.md`, `source-licenses.json` and
  `PUBLIC-PR-LICENSE-AUDIT.md`: source-specific data terms and attribution.

The pure display helpers in `src/lib/i18n/` recognize known system templates or
canonical source IDs. Unknown or authored text stays literal. A locale switch
must not rewrite persisted records, machine commands, character choices, rules
or numeric data. A display repair must not become a broad English-word replace.

## Regression data

The JSON reviews below `upgrades/` and in this directory are independent source
and translation fixtures consumed by the tests and audit scripts. Although they
record source revisions, they are not disposable progress reports. Keep a file
when a test, audit, provenance record or license designation depends on it.
Historical reports, local validation logs and machine-specific paths are not
part of this contribution.

`upgrades/v0.45.0/validation-progress.json` is retained as a compatibility locator
for the active source pin, not as a development diary. The active source's
`upstream-fingerprints.json` checks unchanged English definitions and other
languages without requiring tags in a shallow checkout. Updating a pin requires
reviewing changed upstream data and regenerating the independent fingerprints;
do not bypass a failing integrity assertion.

`scripts/fixtures/localization/catalog-baseline-v0460.json` contains fingerprints
of all 16,393 previously approved message, plural and context tuples. Adding a
translation is allowed; changing or losing an old value fails the guard.
The migration fixture contains only immutable public upstream source dependencies
and their hashes, so old encrypted-world migration and rollback checks also run
offline without fetching history. It contains no database or saved campaign.

The monster projection baseline uses synthetic actor names. Its original 3,207
rows were independently reproduced with unchanged upstream code before replacing
fixture identities: 40 hashes change solely because reply text names an actor;
all 5,566 attacks and their mechanical parameters remain identical. Keep that
distinction when reviewing a future baseline update.

## Running checks

Use the Node version required by `package.json`, install with `npm ci`, and
fetch the public content pack using `node scripts/fetch-content-pack.mjs` for
checks that verify actual published fields. Use a disposable test directory,
not an existing game database. Provider tests use local protocol fixtures.

```sh
npm run lint
npx tsc --noEmit
npm test
node scripts/audit-russian-localization.mjs
node scripts/audit-russian-terminology.mjs
npm run build
node scripts/browser/run.mjs --only russian-localization,russian-builder-gameplay,russian-workshop-persistence,russian-character-persistence,russian-v0461
```

The browser harness seeds its own encrypted world. It accepts `--app` with a
client shell built from these server sources; see `scripts/browser/run.mjs`.
Check phone and desktop layouts in both palettes, language switching, authored
text boundaries, saved/reopened entities, battle actions and rulebook tables.
The audit JSON files are generated results; they are not substitutes for a new
run after changing data.

Standalone component checks can also be run by path, for example
`node scripts/browser/localization-surfaces.mjs` and
`node scripts/browser/localization-roll-matrix.mjs`. They build the corresponding
`scripts/fixtures/localization-*.tsx` entry modules with the application styles
in a disposable directory. Knip lists these computed browser entries and the
migration child process explicitly, rather than excluding them from analysis.

Source omissions and conflicting rules remain explicitly recorded in the source
fixtures. For example, the original BFRD sidebars that are absent from the source
are not filled from a different edition. Arbitrary generated or user-authored
prose is outside automatic interface translation.

## First-load size

The large Russian catalogs and SRD are lazy chunks. Shared presentation code
for source-qualified content and saved system messages still increases the
first load of the campaign, table and reader pages. The reviewed production
measurements are 329.5, 979.1 and 330.4 KiB of JavaScript gzip respectively.
`scripts/bundle-budget.json` records that feature cost and keeps about 2.5–3 KiB
of headroom; the checker and the other JavaScript/CSS limits are unchanged.

## Review screenshots

These are synthetic characters saved through the builder, checked in the
website and the compiled app shell. The phone checks also cover 320 and 768 px.

| Surface | Phone, day | Phone, night | Desktop, day | Desktop, night |
| --- | --- | --- | --- | --- |
| Website | [View](screenshots/web-character-phone-light.png) | [View](screenshots/web-character-phone-dark.png) | [View](screenshots/web-character-desktop-light.png) | [View](screenshots/web-character-desktop-dark.png) |
| App shell | [View](screenshots/app-character-phone-light.png) | [View](screenshots/app-character-phone-dark.png) | [View](screenshots/app-character-desktop-light.png) | [View](screenshots/app-character-desktop-dark.png) |

The existing language control with Русский selected is shown on the
[website](screenshots/web-language-phone.png) and in the
[app shell](screenshots/app-language-phone.png).
