# Russian publication readings

The content routes use the language selected by the existing book reader.
Each language registers its own lazy loaders in `publication-catalogs.ts`.
An unregistered language or kind keeps the source entry. The UI only requests
a separate publication when an editor needs the original fields of a copy.
The bundled catalog and Open5e data remain the authority for gameplay.

Edit published creature descriptions in [the official catalog](../creature-descriptions-ru.json).
The server combines those entries with the additional metadata in this folder
by book and slug. A regular description needs only the official entry. For a
damaged export, the original source fields in `witness` must match as well.
The supplementary file holds no duplicate translations of those descriptions.

Each record is keyed by `documentSlug:slug` and pins the English source name.
Every field additionally pins its path and complete source value, stored as
that value's print (`src/lib/content/source-print.ts`), not a second copy of
the pack's English: the live entry supplies the English, so the reading ships
only its translation. Write a new record with its English (`english` on a
field, `witness`, `printed.english`) and run `node scripts/reading-prints.mjs`
to turn that English into prints; `--check` fails while any is left.
`formFields` and `traits` keep their English, which the Workshop compares in
the browser. Reading
metadata is separate from canonical `data` used by builder registries, parsers,
API commands and saves. `mechanics=1` remains canonical; `reading=1` can attach
read witnesses without changing mechanical values. Homebrew is never projected.
Published API source matching tolerates export whitespace as the official
creature reader already did. The returned witnesses pin the actual canonical
field, so an editable draft still requires an exact match; word, punctuation,
source and author changes do not activate a translation.

`formFields` covers the current Workshop draft paths. A published field reads in
Russian at rest, exposes its canonical text on focus and saves that text unless
the author edits it. Focus/blur and locale switches do not emit edits. Printed
creature abilities similarly require the publication and exact source ability;
an edited ability retains its author's words. Some source paragraphs were
exported as multiple actions. The translated reading rejoins these only when
the complete original block matches, including each execution flag. Once an
author edits a block, only unique, unchanged, one-to-one pairs are eligible.
An edited section never receives a flag or an action from a different row.
The saved block and the combat engine continue to use the original data.

The Russian text includes machine-assisted translations and native edits.
The source snapshot was matched against the v0.46.2 content functions and
the published pack. The reference content database's
SHA-256 was `f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c`.
The pinned Open5e revision used by the source glossary is
`1253adb7e58dde6cae556c6bd3515dcb521b723e`. Book names and source identifiers
remain those supplied by the catalog. In particular, third-party and expanded
options are not presented as SRD 5.1. The upstream bundled class catalog files
Artificer under `wotc-srd`; this work does not relabel or change that mechanical
record.

See the existing [source licenses](../../../../docs/LICENSES.md), source fields
and book attribution in the application. This migration restores the project's
own translations; third-party Russian reference prose was not copied. The
English [Wizards SRD 5.1](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf)
defines the 2014 rules; Russian references are terminology checks only.

Run `npx vitest run scripts/test-shared-localization.mjs` to check catalog
selection, publication matching and preservation of edited and mechanical values.
