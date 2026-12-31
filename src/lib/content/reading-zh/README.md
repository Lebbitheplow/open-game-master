# Simplified Chinese publication readings

These files provide display text for nine kinds of published content.
The Chinese readings were prepared from the bundled catalog and the Open5e
pack used with server 0.51.1. They include third-party publications as well
as SRD 5.1. The application keeps the original document identifiers, book
credits and [source licenses](../../../../docs/LICENSES.md).

The translations are AI-assisted drafts, including offline machine
translation. Please check spell conditions, monster actions and expanded
class options against the source when editing. Where a source description
is the literal value `False`, the translation indicates that a description
is unavailable.

Entries are keyed by document and slug. The reader checks the source print
before showing translated fields. Keep the original paths and fingerprints
when correcting wording. If the English changes, compare the new text
before updating the print. The rules engine, saved copies and player edits
keep their original data.

Run `npx vitest run scripts/test-zh-publications.mjs scripts/test-shared-localization.mjs`
to check source matching, language selection, edited fields and mechanics.
