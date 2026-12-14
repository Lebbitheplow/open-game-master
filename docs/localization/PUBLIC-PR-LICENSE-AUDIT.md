# Russian localization: sources and licensing review

Reviewed for Open Game Master 0.46.1 against upstream commit
`fe90c2c49e160ef526ebe71b1b4d4254f9416559` on 14 December 2026.
This inventory covers the runtime translations, terminology glossary, source
repair data and regression fixtures shipped by this contribution.

## License boundaries

| Material | Distribution terms and attribution |
| --- | --- |
| Application interface, original explanations and engine-authored options | Project MIT license; original application notices remain in `LICENSE` and `docs/LICENSES.md`. |
| Russian SRD reader and SRD-derived fields | Independent translation of the English SRD **5.1**, under CC-BY-4.0. The source and required attribution are retained in `docs/LICENSES.md`, the legal page and the reader. This is an unofficial translation, not a Wizards translation. |
| Source-qualified Open5e definitions, names and excerpt fixtures | Each underlying document keeps its own license. OGL entries are designated Open Game Content, with OGL 1.0a and Section 15 notices in `OPEN5E-TRANSLATION-LICENSES.md`. CC-BY content keeps its source-specific attribution. |
| A5ESRD material | EN Publishing attribution and CC-BY-4.0 where supported by the selected source; OGL-only document records retain OGL. It is not relabeled as SRD 5.1. |
| Black Flag material | Separate ORC notice, source attribution and Licensed/Reserved Material distinction in `OPEN5E-TRANSLATION-LICENSES.md`. It is not relabeled as SRD 5.1 or MIT application text. |
| OGM authored extensions | Independent project wording under the project's terms; translations do not convert these options into SRD material. |
| Migration source fixture | 189 unchanged files from public upstream v0.38.2, pinned by SHA-256 manifest. The fixture includes the upstream MIT license and its original data attribution; SRD-derived data retains CC-BY-4.0. It contains source code, not a game database. |

## Provenance and checks

The existing content pack is pinned by SHA-256
`f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c`.
The English Open5e source snapshot is commit
`1253adb7e58dde6cae556c6bd3515dcb521b723e`.

`source-licenses.json` records the public v1 Document metadata, original
copyright notices, source paths and hashes. V2 and source-specific provenance
remain in the corresponding executable review fixtures and glossary records.
The original copyright strings have also been retained verbatim in the
catalog license notice. Source-qualified review fixtures bind a translation
to a document, identifier and exact English definition; equal names alone do
not authorize reuse of a different definition.

The runtime catalogs include 25,226 display bindings, 19,030 printed-ability
bindings and 734 source-qualified creature descriptions. Their source licenses
apply to the corresponding translated fields and source excerpts as well as
the runtime rendering. Software licensing does not replace these data terms.
The glossary records 16,307 sourced terminology decisions and distinguishes
2014/SRD mechanics, other published systems and original OGM mechanics.

Russian community references, including 5e14.dnd.su and other Russian SRD
references, were used to check short terminology. Their protected long-form
Russian descriptions are not incorporated. In particular, a noncommercial or
share-alike community translation does not substitute for the selected English
source's license. The contributed descriptions are independently translated
from that source or reviewed adaptations of this project's SRD translation.

Open5e's software license explicitly excludes third-party game content and
artwork; its MIT label is not used as permission to relicense the dataset.
No Open5e artwork is added by this translation contribution. Published document
titles are preserved as attribution, rather than presented as translated game
entities. Missing or contradictory English source text is disclosed, not filled
with an unrelated copyrighted description or an invented rule.

## Primary references

- [Official SRD 5.1 and required attribution](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf)
- [CC-BY-4.0 legal code](https://creativecommons.org/licenses/by/4.0/legalcode)
- [Pinned Open5e licensing boundaries](https://github.com/open5e/open5e-api/blob/1253adb7e58dde6cae556c6bd3515dcb521b723e/LICENSE.md)
- [Pinned Open5e source documents](https://github.com/open5e/open5e-api/tree/1253adb7e58dde6cae556c6bd3515dcb521b723e/data)
- [A5ESRD legal information](https://a5esrd.com/a5esrd)
- [ORC license](https://paizo.com/orclicense)

Full attribution and applicable notices remain available from the application's
licenses page. This inventory documents the included materials and license
boundaries; it does not claim ownership of publisher Reserved Material or
permission to redistribute unrelated Russian translations.
