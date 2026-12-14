# Licenses for Russian catalog translations

These independent Russian translations retain each source's license; they are not all MIT application text. No Russian third-party descriptions were copied. Source identity, selected licenses and exact English text hashes are recorded in `open5e-spell-additions-review.json`, `open5e-prose-review.json`, `open5e-spell-names-review.json`, `open5e-metadata-review.json`, `open5e-engine-prose-review.json` and `open5e-incomplete-source-translations.json`.

The translated display variants produced by the existing engine conversion retain the selected underlying source license. Translations of surviving text in incomplete source fields also retain that source's license, including the Open Game Content designation for entries marked OGL-1.0a. Their Russian editorial notices identify missing or contradictory source material; no absent table, statistic, unit or corrected rule is supplied. These qualified translations do not constitute complete-mechanics approvals. The application code and original editorial notices retain the project's license.

## Deep Magic — Open Game Content

The initial nine description translations listed below and their exact English source excerpts in the review ledger are designated Open Game Content under OGL 1.0a. This designation applies to those entries in `src/lib/i18n/ru-display.json` and the corresponding review rows, not the application code or any other material. No Product Identity is included.

Agonizing Mark, Alter Arrow’s Fortune, Analyze Device, Anticipate Weakness, Auspicious Warning, Avoid Grievous Injury, Black Ribbons, Bloodhound, Bloody Hands.

Source: [pinned Open5e Deep Magic data](https://github.com/open5e/open5e-api/tree/1253adb7e58dde6cae556c6bd3515dcb521b723e/data/v1/dmag), with its Document.json attribution. The full license and Section 15 notices follow below.

## A5ESRD translations — CC BY 4.0

This work includes material taken from the A5E System Reference Document (A5ESRD) by EN Publishing and available at A5ESRD.com, based on Level Up: Advanced 5th Edition, available at www.levelup5e.com. The A5ESRD is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

These changes are independent Russian translations of the exact A5ESRD definitions identified in the review registries, including Arcane Riposte. They do not replace A5E mechanics with those of similarly named 5e spells. The original definitions, numeric values and machine identifiers remain unchanged.

## Arctic Breath — CC BY 4.0

Includes an independent Russian translation of Arctic Breath from Spells That Don't Suck by Omega Ankh and Ben Somers / somanyrobots, licensed CC BY 4.0. [Source document](https://www.somanyrobots.com/s/Spells-That-Dont-Suck-compressed.pdf), [Open5e source and attribution](https://github.com/open5e/open5e-api/tree/main/data/v2/somanyrobots/spells-that-dont-suck), [license](https://creativecommons.org/licenses/by/4.0/legalcode).

The [pinned Open5e attribution](https://github.com/open5e/open5e-api/blob/1253adb7e58dde6cae556c6bd3515dcb521b723e/data/v2/somanyrobots/spells-that-dont-suck/Document.json) also credits material from **Kibbles' Casting Compendium 2.0** by **KibblesTasty**, released through the [Kibbles Reference Document](https://www.kthomebrew.com/krd) under CC BY. That contributor notice is retained for material included in this source collection. The selected Open5e document designates CC BY 4.0 and `5e-2014`. A newer KRD publication is not substituted for the pinned spell definitions. Russian translations are independent modifications of those exact definitions; no third-party Russian prose is copied.

SRD display bindings retain the existing CC BY 4.0 attribution in `docs/LICENSES.md`. Original engine-effect summaries and their translations retain the project's MIT license.

## Additional spell metadata translations

`open5e-metadata-review.json` records the exact English metadata value, independent Russian translation, contributing source definitions and selected licensed source for each entry. An identical value found in an explicitly CC BY 4.0 source uses that source; other entries marked `OGL-1.0a` are designated Open Game Content. This designation applies to the corresponding `spell.metadata.*` contexts in `src/lib/i18n/ru.json`, not application code or unrelated translations.

The source documents are SRD 5.1 (Wizards of the Coast LLC), the A5ESRD (EN Publishing, attribution above), Spells That Don't Suck (attribution above), Deep Magic, Deep Magic Extended, Tome of Heroes, Warlock Archives / Warlock Zine, Kobold Press Compilation (Open Design LLC), and Open5e Original Content (Ean Moody and contributors). The official Open5e `Document.json` records identify their licenses; their original numeric data and machine identifiers are not changed. Source records: [Open5e data](https://github.com/open5e/open5e-api/tree/main/data).

Additional copyright notices for the OGL metadata sources:

- Tome of Heroes. Copyright 2022, Open Design; Authors Kelly Pawlik, Ben Mcfarland, and Briand Suskind.
- Deep Magic Extended, Kobold Press Compilation, Warlock Archives: © Open Design LLC (as supplied by the source Document records).
- Open5e.com Copyright 2019; Ean Moody and Open Source Contributors from github.com/open5e-api.
- Open Game Master independent Russian metadata translations, Copyright 2026 Open Game Master contributors.

These notices are included in Section 15 below. The OGL text is reproduced in full; the existing Deep Magic and SRD notices continue to apply.

## Continued catalog translation

`open5e-prose-review.json`, `open5e-spell-names-review.json` and `open5e-linked-creature-names-review.json` retain each exact source definition and its selected license. Entries marked `OGL-1.0a`, including their independent Russian translations and exact English review excerpts, are designated Open Game Content. This designation includes their corresponding entries in `src/lib/i18n/ru-display.json` and `src/lib/content/names-ru.json`; it does not change the application's MIT license. Entries marked `CC-BY-4.0` retain that license and the SRD 5.1, A5ESRD or Spells That Don't Suck attribution above.

Translations and reviewed source-specific adaptations are modifications. Review rows explain differences from the local SRD book, upstream text corruption and deliberately preserved canonical literals. They do not alter the English source files or machine identifiers. The reproducible Open5e source commit and file hashes are in `open5e-source-snapshot.json`.

The short Creature Codex and Tome of Beasts (2016) references in the linked-creature ledger retain their notices in Section 15; no creature statblocks or protected Russian monster descriptions are reproduced. Known damaged source fields are recorded separately in `open5e-source-issues-review.json` and do not receive a complete-translation approval.

Short names in Russian community references are used only to compare terminology. No protected Russian descriptions are copied; the full descriptions are independently translated from the selected licensed English source, or adapted from this project's independent CC BY 4.0 SRD translation after reviewing the complete source definition.

## Additional item-name translations

`item-names-566-review.json` designates the independent Russian display-name translations for 566 item entries and records the original document, edition, row identifier and definition hash. Only names are translated in this follow-up; original descriptions, rules, numeric data and canonical identifiers are not imported or changed. The source snapshot is Open5e commit `1253adb7e58dde6cae556c6bd3515dcb521b723e`.

The 335 Vault of Magic and 45 Tome of Heroes entries are designated Open Game Content under OGL 1.0a; the notices in Section 15 apply. The 140 A5ESRD entries retain CC BY 4.0 and the EN Publishing attribution above. The 46 SRD-derived names retain the SRD 5.1 attribution and CC BY 4.0 terms. Russian reference works are consulted only for terminology, not copied descriptions. These designations apply to the lookup keys recorded in this review, not application code or unrelated translations.

## Workshop QA13 additions

`qa13-source-snapshot.json` pins 19 read-only source files to Open5e commit
`1253adb7e58dde6cae556c6bd3515dcb521b723e`, with Git blob and SHA-256 checks.
`qa13-catalog-name-review.json` records 232 additional display-name decisions;
publication names and original identifiers remain unchanged. The source
editions are recorded separately; A5E and third-party 2014 extensions are
not designated SRD 5.1.

`qa13-feat-prerequisites-review.json` records independent translations of
34 nonempty prerequisite fields (30 distinct texts). A5ESRD fields retain
CC BY 4.0 and the EN Publishing notice above. Tome of Heroes fields and
their corresponding exact source excerpts and Russian display bindings
are designated Open Game Content under OGL 1.0a, with its Section 15 notice
below. SRD 5.1 retains CC BY 4.0 and its existing attribution. Source fields
that mistakenly contain benefit prose are identified, not repaired by
inventing a requirement.

The independent Tome of Heroes trait translations identified in
`qa13-species-trait-review.json`, their corresponding display bindings, and
the exact source trait excerpts in `scripts/fixtures/qa13-species-traits.json`
are designated Open Game Content under OGL 1.0a. The Tome of Heroes and Open5e
notices in Section 15 below apply. This designation covers those entries
only, not application code. The existing independent Russian catalog
translation copyright notice applies to these additions as well.

The SRD 5.1 class/subclass fixtures and translations in
`qa13-class-prose-review.json`, `qa13-srd-subclass-prose-review.json`, and
their corresponding display bindings retain CC BY 4.0 and the Wizards of
the Coast SRD 5.1 attribution in `docs/LICENSES.md`. They are independent
translations or reviewed adaptations of this project's SRD translation;
no third-party Russian prose was copied. Publication-specific short names
from A5ESRD retain the EN Publishing attribution above.

## Russian upgrade to v0.43.1

The source hashes, document identities and individual licenses for 1,439
additional paragraphs are in
`upgrades/v0.43.1/published-paragraph-review.json`. The 1,281 entries marked
OGL-1.0a, their exact English lookup keys and their corresponding Russian
display bindings are designated Open Game Content. The 158 entries marked
CC-BY-4.0 retain their recorded source's attribution above. Whole-field
bindings are indexed in `published-field-review.json`; joining reviewed
paragraphs does not change their licenses. These are independent
translations, with no third-party Russian prose copied.

`upgrades/v0.43.1/printed-ability-review.json` records 1,288 complete creature
abilities and 30 legendary-action descriptions adapted from this project's
independent CC-BY-4.0 SRD 5.1 translation after checking the exact published
source. They retain the SRD attribution in `docs/LICENSES.md`.
`printed-source-remainder-review.json` separately identifies 184 public-pack
fields with different wording, including additional variants. These exact
lookup keys and independent Russian translations in
`src/lib/i18n/printed-abilities-ru.json` are designated Open Game Content
under OGL 1.0a, retaining the public pack's SRD 5.1 and Open5e notices in
Section 15 below. This does not assert that every additional pack variant
appears in the CC-licensed SRD, and does not relicense those variants as CC.

The Marshal feature translations in
`upgrades/v0.43.1/v2-class-prose-review.json` retain the A5ESRD CC-BY-4.0
attribution above. The source-specific names and descriptions preserve
A5E mechanics, including expertise dice, exertion and separate fatigue and
strife tracks. They are not designated D&D SRD features. The ledger records
the public pack's incomplete paragraph without inventing its missing rule.

### Black Flag feature translations — ORC notice

Only the Mechanist feature translations and their exact source lookup
keys identified as ORC in `upgrades/v0.43.1/v2-class-prose-review.json`, and
the corresponding Russian display bindings and names, use this notice.
They are separate licensed game-content data; this notice does not change
the application's original MIT software license or unrelated data licenses.

This product is licensed under the ORC License, located at the Library of
Congress at TX 9-307-067, and available online at
https://paizo.com/orclicense. All warranties are disclaimed as set forth
therein.

Attribution: Black Flag Roleplaying Reference Document v0.2, © Open Design
LLC d/b/a Kobold Press, as identified by the public pack's Black Flag
document. This work includes material taken from the System Reference
Document 5.1 (SRD 5.1) by Wizards of the Coast LLC, licensed under CC-BY-4.0;
its attribution in `docs/LICENSES.md` is retained. The independent Russian
translations are modifications by Open Game Master contributors, 2026.

Reserved Material: elements designated Reserved Material by the original
ORC source remain reserved. No additional Reserved Material is included
in these source-specific translations. Expressly Designated Licensed
Material: the independently contributed Russian rendering of the identified
Mechanist feature text and corresponding short display names.

Source and notice checks:
[Mechanist](https://bfrd.net/classes/mechanist),
[Black Flag notice](https://bfrd.net/), and the pinned public content-pack
SHA-256 recorded beside each review. Column placeholders are translated
as source placeholders; no absent progression is supplied.

## Complete equipment display projections

The complete equipment display fields identified in
`upgrades/v0.44.1/srd-equipment-description-review.json` retain their
individual source licenses. The `srd-2014` fields are independent Russian
translations under CC BY 4.0, with the SRD 5.1 attribution in
`docs/LICENSES.md`. The `wotc-srd` exact English lookup keys and their
corresponding Russian display fields are designated Open Game Content
under OGL 1.0a and retain the SRD 5.1 Section 15 notice below. Reused
translations come from this project's independently translated SRD;
third-party Russian reference prose was not copied. This notice does not
change the MIT license of the application code.

The 29 exact English descriptions and their independent Russian display
translations in `upgrades/v0.44.1/toh-equipment-description-review.json`
are also designated Open Game Content under OGL 1.0a, retaining the
Tome of Heroes and SRD copyright notices in Section 15 below. They are
expansion content, not WotC SRD material. Five export characters that
substitute `1` for an apostrophe are individually recorded in that ledger;
stored source fields and all game quantities remain unchanged.

## Open Game License 1.0a

The exact additional equipment fields identified in
`upgrades/v0.44.1/additional-equipment-description-review.json` retain
their individual source licenses. A5ESRD fields and their independent
Russian translations retain the EN Publishing CC BY 4.0 attribution above.
Vault of Magic English lookup keys and their independent Russian display
translations are designated Open Game Content under OGL 1.0a, retaining
the Vault of Magic copyright notice in Section 15. Source omissions are
recorded without inventing unpublished properties. Publication titles
remain original, and third-party Russian prose was not copied.

The Open5e `a5e` document label covers a wider catalog than the publisher's
linked A5E SRD PDFs. The new review records primary-source checks separately
from the pack's CC BY 4.0 label; a title match alone does not establish that
the entire imported field matches the licensed document. Fields marked
`publication-source-verification-pending` are local working translations,
not a claim of public-distribution clearance. The CC designation above
applies to verified SRD material; unresolved provenance must be settled
before publishing those additional fields. The A5E tools website itself
states that it is not the licensed SRD.

`upgrades/v0.44.1/reused-published-ability-bindings.json` records 112
additional publication bindings for complete definitions already translated
in the shared registry. The original SRD attribution remains in force for
reused wording. Each new binding retains its own publication and license;
the OGL bindings are included in the designated Open Game Content, and
Black Flag bindings in the ORC display material designated above. Identical
wording does not relabel an extension as Wizards' SRD rules. No third-party
Russian descriptions were copied.

`upgrades/v0.44.1/additional-creature-traits-review.json` records independent
complete Russian definitions for 162 further source-qualified intrinsic
breathing traits. The OGL fields are designated Open Game Content, retaining
the corresponding publication notices above; Black Flag fields are included
in the ORC display material designated above. Four special clauses are
translated in full rather than reduced to the common breathing formula.

`upgrades/v0.44.1/multiattack-projection-review.json` records independent
complete Russian definitions for 243 further Multiattack fields. Every
named attack refers to the same creature's already translated complete
published action. Publication-specific OGL fields are designated Open Game
Content; Black Flag fields retain the ORC display designation above. Unknown
clauses and spell-use sequences are not silently removed or translated by
substituting another publication's rules.

The following text is the property of Wizards of the Coast, Inc. and is Copyright 2000 Wizards of the Coast, Inc ("Wizards"). All Rights Reserved.
1. Definitions: (a)"Contributors" means the copyright and/or trademark owners who have contributed Open Game Content; (b)"Derivative Material" means copyrighted material including derivative works and translations (including into other computer languages), potation, modification, correction, addition, extension, upgrade, improvement, compilation, abridgment or other form in which an existing work may be recast, transformed or adapted; (c) "Distribute" means to reproduce, license, rent, lease, sell, broadcast, publicly display, transmit or otherwise distribute; (d)"Open Game Content" means the game mechanic and includes the methods, procedures, processes and routines to the extent such content does not embody the Product Identity and is an enhancement over the prior art and any additional content clearly identified as Open Game Content by the Contributor, and means any work covered by this License, including translations and derivative works under copyright law, but specifically excludes Product Identity. (e) "Product Identity" means product and product line names, logos and identifying marks including trade dress; artifacts; creatures characters; stories, storylines, plots, thematic elements, dialogue, incidents, language, artwork, symbols, designs, depictions, likenesses, formats, poses, concepts, themes and graphic, photographic and other visual or audio representations; names and descriptions of characters, spells, enchantments, personalities, teams, personas, likenesses and special abilities; places, locations, environments, creatures, equipment, magical or supernatural abilities or effects, logos, symbols, or graphic designs; and any other trademark or registered trademark clearly identified as Product identity by the owner of the Product Identity, and which specifically excludes the Open Game Content; (f) "Trademark" means the logos, names, mark, sign, motto, designs that are used by a Contributor to identify itself or its products or the associated products contributed to the Open Game License by the Contributor (g) "Use", "Used" or "Using" means to use, Distribute, copy, edit, format, modify, translate and otherwise create Derivative Material of Open Game Content. (h) "You" or "Your" means the licensee in terms of this agreement.
2. The License: This License applies to any Open Game Content that contains a notice indicating that the Open Game Content may only be Used under and in terms of this License. You must affix such a notice to any Open Game Content that you Use. No terms may be added to or subtracted from this License except as described by the License itself. No other terms or conditions may be applied to any Open Game Content distributed using this License.
3. Offer and Acceptance: By Using the Open Game Content You indicate Your acceptance of the terms of this License.
4. Grant and Consideration: In consideration for agreeing to use this License, the Contributors grant You a perpetual, worldwide, royalty-free, non-exclusive license with the exact terms of this License to Use, the Open Game Content.
5.Representation of Authority to Contribute: If You are contributing original material as Open Game Content, You represent that Your Contributions are Your original creation and/or You have sufficient rights to grant the rights conveyed by this License.
6.Notice of License Copyright: You must update the COPYRIGHT NOTICE portion of this License to include the exact text of the COPYRIGHT NOTICE of any Open Game Content You are copying, modifying or distributing, and You must add the title, the copyright date, and the copyright holder's name to the COPYRIGHT NOTICE of any original Open Game Content you Distribute.
7. Use of Product Identity: You agree not to Use any Product Identity, including as an indication as to compatibility, except as expressly licensed in another, independent Agreement with the owner of each element of that Product Identity. You agree not to indicate compatibility or co-adaptability with any Trademark or Registered Trademark in conjunction with a work containing Open Game Content except as expressly licensed in another, independent Agreement with the owner of such Trademark or Registered Trademark. The use of any Product Identity in Open Game Content does not constitute a challenge to the ownership of that Product Identity. The owner of any Product Identity used in Open Game Content shall retain all rights, title and interest in and to that Product Identity.
8. Identification: If you distribute Open Game Content You must clearly indicate which portions of the work that you are distributing are Open Game Content.
9. Updating the License: Wizards or its designated Agents may publish updated versions of this License. You may use any authorized version of this License to copy, modify and distribute any Open Game Content originally distributed under any version of this License.
10. Copy of this License: You MUST include a copy of this License with every copy of the Open Game Content You Distribute.
11. Use of Contributor Credits: You may not market or advertise the Open Game Content using the name of any Contributor unless You have written permission from the Contributor to do so.
12. Inability to Comply: If it is impossible for You to comply with any of the terms of this License with respect to some or all of the Open Game Content due to statute, judicial order, or governmental regulation then You may not Use any Open Game Material so affected.
13. Termination: This License will terminate automatically if You fail to comply with all terms herein and fail to cure such breach within 30 days of becoming aware of the breach. All sublicenses shall survive the termination of this License.
14. Reformation: If any provision of this License is held to be unenforceable, such provision shall be reformed only to the extent necessary to make it enforceable.
15. COPYRIGHT NOTICE Open Game License v 1.0a Copyright 2000, Wizards of the Coast, Inc.
System Reference Document Copyright 2000-2003, Wizards of the Coast, Inc.; Authors Jonathan Tweet, Monte Cook, Skip Williams, Rich Baker, Andy Collins, David Noonan, Rich Redman, Bruce R. Cordell, John D. Rateliff, Thomas Reid, James Wyatt, based on original material by E. Gary Gygax and Dave Arneson.

System Reference Document 5.1 Copyright 2016, Wizards of the Coast, Inc.; Authors Mike Mearls, Jeremy Crawford, Chris Perkins, Rodney Thompson, Peter Lee, James Wyatt, Robert J. Schwalb, Bruce R. Cordell, Chris Sims, and Steve Townshend, based on original material by E. Gary Gygax and Dave Arneson.
Deep Magic for 5th Edition © 2020 Open Design LLC; Authors: Dan Dillon, Chris Harris, and Jeff Lee.
Open Game Master Russian translations of the nine Deep Magic definitions listed above, Copyright 2026 Open Game Master contributors.
Tome of Heroes. Copyright 2022, Open Design; Authors Kelly Pawlik, Ben Mcfarland, and Briand Suskind.
Deep Magic Extended, Kobold Press Compilation, Warlock Archives: © Open Design LLC (as supplied by the source Document records).
Open5e.com Copyright 2019; Ean Moody and Open Source Contributors from github.com/open5e-api.
Open Game Master independent Russian catalog translations, Copyright 2026 Open Game Master contributors.
Creature Codex. © 2018 Open Design LLC; Authors Wolfgang Baur, Dan Dillon, Richard Green, James Haeck, Chris Harris, Jeremy Hochhalter, James Introcaso, Chris Lockey, Shawn Merwin, and Jon Sawatsky.
Tome of Beasts. Copyright 2016, Open Design; Authors Chris Harris, Dan Dillon, Rodrigo Garcia Carmona, and Wolfgang Baur.
Vault of Magic. Copyright 2021 Open Design LLC; Authors Phillip Larwood, Jeff Lee, and Christopher Lockey.
Tome of Beasts 2. Copyright 2020 Open Design LLC; Authors Wolfgang Baur, Celeste Conowitch, Darrin Drader, James Introcaso, Philip Larwood, Jeff Lee, Kelly Pawlik, Brian Suskind, Mike Welham.
Tome of Beasts 3. ©2022 Open Design LLC. All rights reserved.
Level Up: Advanced 5th Edition Monstrous Menagerie. Copyright 2021, EN Publishing.
Tome of Beasts. 2023 Open Design LLC. All rights reserved.
Critical Role: Tal’Dorei Campaign Setting is ©2017 Green Ronin Publishing, LLC. All rights reserved.
Open Game Master independent Russian creature display names, Copyright 2026 Open Game Master contributors.

### Additional OGL source copyright notices, verbatim

The following notices are retained from the pinned public Open5e Document records
for OGL sources and supplement Section 15.

**Creature Codex**

Creature Codex. © 2018 Open Design LLC; Authors Wolfgang Baur, Dan Dillon, Richard Green, James Haeck, Chris Harris, Jeremy Hochhalter, James Introcaso, Chris Lockey, Shawn Merwin, and Jon Sawatsky.

**Deep Magic 5e**

Deep Magic for 5th Edition © 2020 Open Design LLC; Authors: Dan Dillon, Chris Harris, and Jeff Lee.

**Deep Magic Extended**

© Open Design LLC

**Kobold Press Compilation**

© Open Design LLC

**Level Up Advanced 5e Monstrous Menagerie**

Level Up: Advanced 5th Edition Monstrous Menagerie. Copyright 2021, EN Publishing.

**Open5e Original Content**

Open5e.com Copyright 2019.

**Critical Role: Tal’Dorei Campaign Setting**

Critical Role: Tal’Dorei Campaign Setting is ©2017 Green Ronin Publishing, LLC. All rights reserved.

**Tome of Beasts**

Tome of Beasts. Copyright 2016, Open Design; Authors Chris Harris, Dan Dillon, Rodrigo Garcia Carmona, and Wolfgang Baur.

**Tome of Beasts 2023**

Tome of Beasts. 2023 Open Design LLC. All rights reserved.

**Tome of Beasts 2**

Tome of Beasts 2. Copyright 2020 Open Design LLC; Authors Wolfgang Baur, Celeste Conowitch, Darrin Drader, James Introcaso, Philip Larwood, Jeff Lee, Kelly Pawlik, Brian Suskind, Mike Welham.

**Tome of Beasts 3**

Tome of Beasts 3. ©2022 Open Design LLC. All rights reserved.

**Tome of Heroes**

Tome of Heroes. Copyright 2022, Open Design; Authors Kelly Pawlik, Ben Mcfarland, and Briand Suskind.

**Vault of Magic**

Vault of Magic. Copyright 2021 Open Design LLC; Authors Phillip Larwood, Jeff Lee, and Christopher Lockey.

**Warlock Archives**

© Open Design LLC

**5e Core Rules**

System Reference Document 5.1 Copyright 2016, Wizards of the Coast, Inc.; Authors Mike Mearls, Jeremy Crawford, Chris Perkins, Rodney Thompson, Peter Lee, James Wyatt, Robert J. Schwalb, Bruce R. Cordell, Chris Sims, and Steve Townshend, based on original material by E. Gary Gygax and Dave Arneson.

END OF LICENSE

## Additional source-bound Russian projections in v0.43.2

`upgrades/v0.43.2/monster-name-review.json` records 1,972 independent short
Russian creature names for 2,295 exact published rows. Its document records
retain the original publication identities, copyright notices and licenses.
Its separately recorded late review adds Mi-Go and Púca for three exact
source rows, including short hyphenated and accented name spellings.
Only the source-qualified Russian names associated with OGL publications are
designated Open Game Content under OGL 1.0a. Black Flag names retain their
ORC provenance and are included in the expressly designated licensed Russian
display material covered by the ORC notice above. Artwork and unrelated
reserved material are not part of this translation contribution.

`upgrades/v0.43.2/v2-additional-prose-review.json` records the independent
translation of 111 exact background, feat and subclass fields. A5E fields
retain their A5E attribution and license; Black Flag Metallurgist fields
are included with the Mechanist ORC material above. Open5e original subclass
fields retain their own source metadata, including a documented conflicting
2024 parent-class key. These fields are not relabeled as SRD 5.1 rules.
No third-party Russian prose was copied.

`upgrades/v0.43.2/complete-attack-projection-review.json` records independent
Russian translations of 1,468 complete published attack fields, with the
exact original and translated hashes, source identity and publication
license. The corresponding source-bound translations in
`src/lib/i18n/printed-abilities-ru.json` from Creature Codex, Tome of Beasts
(2016 and 2023), Tome of Beasts 2 and Monstrous Menagerie are designated
Open Game Content under OGL 1.0a, with the Section 15 notices above retained.
Black Flag attack translations are expressly included in the licensed ORC
display material designated above. These translations preserve each
publication's own attack numbers and clauses; they are not described as SRD
5.1 material. The offline preparation accepts complete recognized attack
clauses only; it is not an automatic translator of user-authored text.

`upgrades/v0.44.1/supplemental-published-traits-review.json` records independent
Russian translations of complete intrinsic creature traits, including
publication-specific needs, movement and tactical benefits. Original full
English fields, source names, publication identities and translation hashes
are retained. The source-qualified translations from Creature Codex, Tome of
Beasts (2016 and 2023), Tome of Beasts 2 and 3, and Monstrous Menagerie are
designated Open Game Content under OGL 1.0a, retaining the Section 15 notices
above. The Black Flag translations are included in the expressly designated
ORC display material above. These are separate publication definitions,
not relabeled WotC SRD rules. No third-party Russian descriptive prose was
copied. The finite preparation rules run offline; the application only reads
the reviewed, complete, source-qualified literal bindings.

`upgrades/v0.44.1/innate-spellcasting-review.json` records independent complete
Russian translations of published Innate Spellcasting fields. Spell names
resolve to the existing canonical Russian name catalog; component restrictions,
usage frequencies, ability scores, attack bonuses and saving throw difficulties
remain those of each source. These translations from Creature Codex, Tome of
Beasts (2016 and 2023) and Monstrous Menagerie are designated Open Game Content
under OGL 1.0a, retaining the Section 15 notices above. They are separate source
definitions, not WotC SRD versions of those creatures. Unsupported source
qualifications are retained for separate complete review, never dropped from
a partly translated field. No third-party Russian descriptive prose is copied.

### Structured feat and background display fields (v0.44.1)

`upgrades/v0.44.1/feat-benefits-review.json` records 67 independently
translated complete `effects_desc` fields. `structured-background-features-review.json`
records 39 source-qualified feature names; `feat-prerequisites-review.json`
records 33 complete prerequisites omitted by the canonical assembler when the
benefit list is empty. They retain their English fields, hashes, source identity
and original mechanical quantities. The renderer projects each complete field
before assembling localized metadata; it never replaces arbitrary author prose.

Tome of Heroes and Tal’Dorei field translations are designated Open Game
Content under OGL 1.0a, retaining their separate Section 15 notices above.
The A5E records retain the public-pack CC BY 4.0 attribution and the distinct
publisher-source review restrictions already documented above: a website
match verifies meaning, not permission for all website text. No unverified
web prose is copied. Open Game Master authored definitions retain their
existing project license. These independent Russian translations do not copy
third-party Russian descriptive prose. Publication labels remain citations.

The pack labels its Grappler row as WotC SRD but supplies a definition matching
A5E. That discrepancy is recorded explicitly; the canonical row and genuine
SRD 5.1 rulebook page remain unchanged. Other documented differences between
served Physician/Shield Focus fields and the current publisher pages are
translated faithfully from the served definitions, not silently updated.
This notice does not claim source clearance for an incorrectly attributed
upstream field.

### Senses, movement and swarm definitions (v0.44.1)

`upgrades/v0.44.1/senses-movement-swarm-review.json` records independent
complete translations of 272 source-qualified ability fields for 251 creatures.
The table includes all source sentences, action references and usage suffixes,
retaining separate 2016/2023, A5E and Black Flag definitions. It is not a
generic replacement of authored prose, and canonical English fields remain
unchanged. No third-party Russian descriptive prose is copied.

Creature Codex, Tome of Beasts (2016 and 2023), Tome of Beasts 2 and 3, and
Monstrous Menagerie translations are designated Open Game Content under
OGL 1.0a, retaining the separate Section 15 notices above. Black Flag fields
are included in the expressly designated ORC display material above. These
source definitions are not relabeled as Wizards of the Coast SRD rules.

### Qualified innate spellcasting (v0.44.1)

`upgrades/v0.44.1/qualified-innate-spellcasting-review.json` records independent
complete Russian projections of 97 additional Innate Spellcasting fields and
the source-defined Spawn Falseman feature referenced by a spell restriction.
Their four publications (Creature Codex, Tome of Beasts, Tome of Beasts 2 and
Monstrous Menagerie) retain their separate OGL 1.0a and Section 15 notices above;
these translations are designated Open Game Content. No third-party Russian
descriptive prose is copied.

Eight spell names occur in these sources without corresponding served spell
definitions. Their provenance is recorded explicitly; translating a reference
does not introduce another publication's spell definition or license. Four
variants are explained by their own source qualifiers, while four underlying
definitions remain unavailable in the pack. The missing Einherjar spell list
is identified rather than supplied from a different source. Canonical source
data and English spell identifiers remain unchanged.

### Complete published spellcasting fields (v0.44.1)

`upgrades/v0.44.1/published-spellcasting-review.json` records independent
complete Russian projections of 192 Spellcasting fields and two source-defined
spell actions. Creature Codex, Monstrous Menagerie, Tal’Dorei Campaign Setting,
and Tome of Beasts (2016/2023, 2 and 3) retain their separate OGL 1.0a and
Section 15 notices above; these translations are designated Open Game Content.
Black Flag fields remain part of the expressly designated ORC display material
above, with separate provenance. No third-party Russian descriptive prose is
copied and no outside source is presented as Wizards of the Coast SRD 5.1.

Five Black Flag spell names absent from the served spell catalog were verified
against the publisher's Black Flag Reference Document. Their short translated
references do not add another spell's ID or copy a spell description. The
imperator's two variants retain their own complete source-defined actions,
including their distinct fire and poison damage. Upstream data, source names,
protocols and user-authored text are not rewritten.

### Legendary resistance and referenced abilities (v0.44.1)

`upgrades/v0.44.1/legendary-resistance-review.json` records independent complete
Russian projections of 63 Legendary Resistance fields and 11 related abilities.
The definitions retain the separate source publications and their existing
OGL 1.0a/Section 15 notices; these translations are designated Open Game Content.
One already translated Incorporeal Movement field is reused without edits.
No third-party Russian descriptive prose is copied.

A5E-specific consequences, costs, forecasting probabilities and Doomed are
identified as that publication's rules. They do not replace SRD 5.1 rules or
import Pathfinder conditions. Source references to unavailable or differently
named abilities remain documented discrepancies and do not grant new abilities.

### Regeneration and related definitions (v0.44.1)

`upgrades/v0.44.1/regeneration-review.json` records independent complete Russian
projections of 79 Regeneration fields and four referenced abilities. OGL source
publications retain their existing Section 15 notices; these translations are
designated Open Game Content. Black Flag definitions remain separately
designated ORC display material. No third-party Russian descriptive prose is
copied and no outside source is relabeled as Wizards of the Coast SRD 5.1.

Source versions remain distinct, including the 2016/2023 healing amounts,
water/radiant triggers, tree links and severed-head rules. The Mallqui Water
Sensitivity list restores its original four items from the unmodified raw
source field; normalization whitespace is the only repaired English structure.
No damage type, ability score, regeneration condition or source command changes.

### Remaining Pack Tactics variants (v0.44.1)

`upgrades/v0.44.1/pack-tactics-variants-review.json` records 41 additional complete
source-qualified projections using the already approved shared Russian wording.
The definitions retain each publication's existing OGL 1.0a/Section 15 or
separate Black Flag ORC notice. OGL translations are designated Open Game
Content; Black Flag translations remain ORC display material. No third-party
Russian descriptive prose is copied.

The source-specific requirements for a capable attacker, a same-species
neighbor and adjacency remain distinct from the ordinary not-incapacitated
ally within five feet. No authored prose, source ID or engine rule changes.

### Detection, movement, illumination and amorphous bodies (v0.44.1)

`upgrades/v0.44.1/senses-motion-light-review.json` records 156 complete
source-qualified display fields, represented by 150 distinct ability bindings.
Each source retains its existing OGL 1.0a/Section 15 notice or separate Black
Flag ORC notice. OGL translations are designated Open Game Content; Black Flag
translations remain separately designated ORC display material. No descriptive
prose from third-party Russian translations is copied.

Automatic detection, fixed Perception scores, visibility requirements, movement
types, light radii and equipment clauses retain each source's own conditions.
The Cave Sovereign's referenced Deathlights definition is translated in full.
The Giant Husk's literal reference to the Husk remains a reference: the parent
definition is absent from the served pack, and no unrelated creature's rules
are substituted. Canonical data, identifiers and authored text remain unchanged.

### Evasion, turning, parrying and return from death (v0.44.1)

`upgrades/v0.44.1/evasion-escape-review.json` records independent complete
Russian projections of 175 published fields. Each source retains its existing
OGL 1.0a/Section 15 or separate Black Flag ORC notice. OGL translations are
designated Open Game Content; Black Flag translations remain ORC display
material. No prose from third-party Russian translations is copied.

The projections preserve which undead receive an aura, attack and weapon
restrictions, movement and detection conditions, and each creature's own
rebirth requirements. Source-defined embedded abilities and their full
conditions are retained, including the green hag's Speak with Beasts. An
existing approved Russian ability name is reused; the spell Rejuvenation
remains distinct. Nothing alters canonical rules or user-authored text.

### Remaining senses, concealment and intrinsic traits (v0.44.1)

`upgrades/v0.44.1/senses-intrinsic-review.json` records independent complete
Russian projections of 300 previously English fields and two fully translated
referenced abilities. Each publication retains its existing OGL 1.0a/Section 15
or separate Black Flag ORC notice. OGL translations are designated Open Game
Content; Black Flag translations remain ORC display material. No descriptive
prose from third-party Russian translations is copied.

The definitions distinguish Black Flag fixed skills and condition resistance
from A5E expertise dice and SRD advantage. Keensense is identified as its own
Black Flag term. Source-specific recipients, action costs, immunity exceptions,
illusions, light, water, terrain and physical-form requirements are preserved.
No source definition, canonical identifier or authored prose is rewritten.

### Additional complete published attacks (v0.44.1)

`upgrades/v0.44.1/complete-attack-additions-review.json` records independent
complete Russian projections of 508 attack fields and 391 source-qualified
action titles. Each source retains its existing OGL 1.0a/Section 15 or separate
Black Flag ORC notice. OGL translations are designated Open Game Content;
Black Flag translations remain ORC display material. No descriptive prose
from third-party Russian translations is copied.

The offline preparation accepts the entire field or refuses it. Attack kind,
attack bonus, reach/range, target, dice and every damage type remain exact.
Names and form/component/recharge qualifiers change only the display.
Different source definitions and user-authored text are not substituted.

### Complete conditional published attacks (v0.44.1)

`upgrades/v0.44.1/conditional-attack-review.json` records independent complete
Russian projections of 127 published attack fields, including every accepted
condition after damage. Each source retains its existing OGL 1.0a/Section 15
or separate Black Flag ORC notice. OGL translations are designated Open Game
Content; Black Flag translations remain ORC display material. No descriptive
prose from third-party Russian translations is copied.

The source-qualified fields preserve target size and blood requirements,
two-hand/melee restrictions, saves, grapple/restraint distinctions, poison
timing, pushes, swarm thresholds and maximum-hit-point loss. Source-omitted
speed units remain explicitly documented omissions. Neither canonical source
data nor game mechanics, commands or authored prose are changed.

### Additional complete Multiattack definitions (v0.44.1)

`upgrades/v0.44.1/multiattack-additions-review.json` records 86 independent
complete Russian projections, with 119 references to already translated full
attacks of the same creature and publication. Each source retains its existing
OGL 1.0a/Section 15 or separate Black Flag ORC notice. OGL translations are
designated Open Game Content; Black Flag translations remain ORC display
material. No prose from third-party Russian translations is copied.

Counts and attack kinds remain exact. A short action reference resolves only
when it identifies one local published action; its approved form qualifier is
retained in the displayed name. Ambiguous references and unknown additional
clauses are refused rather than silently removed or borrowed from another book.

### Frightful Presence and Wing Attack source variants (v0.44.1)

`upgrades/v0.44.1/frightful-wings-review.json` records independent complete
Russian projections of 87 actual UI paths, representing 85 distinct bindings.
The two completed families cover 146 served paths / 144 distinct bindings.
Each publication retains its existing OGL 1.0a/Section 15 or separate Black Flag
ORC notice. OGL translations are designated Open Game Content; Black Flag
translations remain ORC display material. No prose from third-party Russian
translations is copied. Source-specific saves, awareness, immunity triggers,
damage, action cost and flight/swimming fractions are retained individually.

### Additional item descriptions through 1020 (v0.44.1)

`upgrades/v0.44.1/additional-equipment-description-review.json` now records
1020 independent complete Russian descriptions / 1023 source bindings. Original
publication notices and the per-definition licence records continue to apply.
The served A5E licence declaration is tracked separately from primary-source
body verification; unresolved body-level redistribution clearance is not
represented as established. These local translations do not copy published
Russian prose. Creature Codex and Tome of Beasts 2 remain publication titles.

Missing source text is recorded explicitly. Marvelous Clockwork Mallard's
served definition promises additional properties but supplies none, including
in its other JSON fields. Its complete available field is translated without
inventing the absent list or changing the English definition. The source's
missing rounding instruction for Murderous Straight Razor is also preserved.
The A5E property Parrying Immunity is checked against the publisher's weapon
properties, not interpreted as general immunity or a rule of SRD 5.1.

The subsequent complete fields retain source omissions rather than supplying
missing cards, memory variants, save DCs, durations, rounding or charge costs.
Only explicit separating whitespace is repaired for the Dragonstooth Blade
table and the documented lists; every source word, number and rule remains
represented. Unparalleled Pianoforte's malformed non-mechanical sentence is
rendered from its intelligible commission and family facts, without inventing
an absent feature. The original source and the caveat remain recorded.

Zlick's Message Cushion explicitly tests three words in an original spell
name. The literal words laughter, mockery and whisper remain visible with
Russian meanings and are independently validated against that source. This
is not an exemption for untranslated descriptive prose. No published English
or user-authored value is rewritten.

The publisher-listed Gate Pass Gazette Issue 2 SRD, page 7, was checked for
Defensive Umbrella. It explicitly gives a +1 light shield and +1 rapier; the
served export and HTML lost the plus signs. The exact complete Russian display
restores only those confirmed signs. Its review records the PDF SHA-256,
page and publisher SRD index; canonical English remains unchanged. This source
verification does not imply clearance of other Gate Pass Gazette definitions.

The A5E Mental Stress Effects reference is used only to identify the short-term
Terrorized and long-term Distorted Perceptions labels. Their mechanics are not
substituted with SRD Frightened, another game's madness table or a guessed
condition. Fateholder remains a source-only prose reference without a new ID.

The later complete fields retain publication-specific traditions, named-item
references and source omissions. Radiant Libram provides turning consequences
but no activation or save; Accursed Idol provides no separate Otherworldly
Whispers rules; Voidwalker promises properties missing from its full JSON.
These omissions are recorded and no new rules are supplied. Manual of
Guardians retains all four table rows, independently checked against the
publisher-listed enchanted-items SRD, page 66. The original source definitions
and all mechanical identifiers remain unchanged.

The Ring of Battered Courage export contains a CMS Freelinking failure. The
publisher-listed Gate Pass Gazette Issue 3 SRD page 12 was visually checked
(SHA-256 bbd26c1fbab90a78ac71e7de45f7a9d00f1fd817b85e891e0aafb7967722071e):
Coward’s Bane grants poison-damage resistance. Only the exact Russian display
restores that meaning; neither healing nor immunity is supplied. Canonical
English remains unchanged. This source confirmation is separate from other
Gate Pass Gazette definitions still awaiting primary-body provenance checks.


### Additional item descriptions through 1080

The current review records 1080 complete available descriptions / 1083 source bindings, with 146 source caveats. Source-qualified independent Russian translations retain artifact lore, tables, spell references and source omissions. No published Russian descriptive prose is copied. A5E primary-body provenance remains separately tracked and is not inferred from the served pack licence label. Nine newly translated fields had redundant explanatory asterisk parentheses removed from Russian display only to preserve Markdown headings; actual spell footnote markers and English originals remain unchanged.


### Additional item descriptions through 1107

The review now records1107 complete available descriptions/1110 source bindings,158 source caveats. Source-only fictional book titles are independently translated rather than misclassified as real publication names. Direct publisherSRD pages24and57 confirm the already explicit2ACproperty of Celestial Aegis/Infernal Carapace; the latter newer fear-use limit is not substituted for the served version. Bow of the Viper original-issue typographic sign proof remains open; its explicit existing weapon bonus is retained without added signs or mechanical values. All canonical English and user-authored values remain unchanged. No general assertion of primary-body clearance is made for outstanding A5E definitions.


### Completed additional-item description group

All1122source bindings now have1119independent complete available Russian descriptions; no English description gaps remain in this additional-item group.167source caveats and separate primary-source provenance statuses remain explicit. This does not claim that missing original rules have been supplied, that the whole application is complete, or that unverified additional A5E definitions are automatically cleared for redistribution. Technical source definitions, numbers, commands, user content and other-language catalogs remain unchanged.


## Complete visibility definitions, v0.44.1

`upgrades/v0.44.1/visibility-abilities-review.json` records66source-qualified independent full translations:46Invisibility variants and20directly referenced definitions across46creatures/sevenpublications. Each binding retains the publication, source digest, localized digest and printed-field position. Document notices are retained in the review manifest; the seven source publications retain their own licences and are not represented as SRD5.1.

Only short established Russian terminology was consulted in community references, including the2014name Euphoria Breath/«Благодушное дыхание» ([Faerie Dragon](https://mail.dnd.su/bestiary/152-faerie-dragon/)). Russian descriptive text is independently translated from the pinned English public-pack field. The different A5E breath mechanics and source-truncated Beast Form are retained explicitly; no missing restriction or different-edition description is imported.


## Movement, grappling and poison definitions, v0.44.1

The full independent translations in `movement-assault-review.json`(156fields),`grappling-attacks-review.json`(97fields),and`poison-attacks-review.json`(53fields),under `upgrades/v0.44.1/`, retain exact publication-qualified source hashes and document notices. Their six/seven/seven source-publication groups are not relabelled as SRD5.1. No Russian reference descriptions are copied; established short terminology and the projects approved glossary are reused. The counterpart definitions retain actual Black Flag/A5E/older and2023Tome mechanics separately.

`multiattack-followup-review.json` records29additional complete fields and53references to already translated full actions of the same creature and publication. It adds no new terminology. Source-specific numerical and semantic exceptions remain visible rather than being replaced with another books rules. The old Night Scorpion poison-state ambiguity is recorded in its individual source caveat.


## Continued v0.45.0 source-qualified display translations

The complete field translations identified by the following review manifests,
their exact English lookup keys, and their Russian bindings in
`src/lib/i18n/printed-abilities-ru.json` retain each recorded publication's
license:

- `upgrades/v0.44.1/structured-multiattacks-review.json`
- `upgrades/v0.44.1/stat-attack-source-variants-review.json`
- `upgrades/v0.44.1/exact-definition-reuse-review.json`
- `upgrades/v0.44.1/basic-movement-actions-review.json`
- `upgrades/v0.44.1/short-intrinsic-traits-review.json`
- `upgrades/v0.44.1/short-linked-actions-review.json`
- `upgrades/v0.44.1/psionic-elemental-traits-review.json`
- `upgrades/v0.44.1/title-bound-multiattacks-review.json`
- `upgrades/v0.44.1/linked-action-dependencies-review.json`
- `upgrades/v0.44.1/conditional-boundary-traits-review.json`
- `upgrades/v0.44.1/compound-multiattacks-review.json`
- `upgrades/v0.44.1/save-boundary-traits-review.json`
- `upgrades/v0.44.1/source-context-followups-review.json`
- `upgrades/v0.44.1/shape-definitions-review.json`
- `upgrades/v0.44.1/short-source-definitions-review.json`
- `upgrades/v0.44.1/approved-attack-multiattacks-review.json`
- `upgrades/v0.44.1/published-actor-multiattacks-review.json`
- `upgrades/v0.44.1/compact-trait-followups-review.json`
- `upgrades/v0.44.1/compact-trait-second-review.json`
- `upgrades/v0.44.1/compact-trait-third-review.json`
- `upgrades/v0.44.1/compact-trait-fourth-review.json`
- `upgrades/v0.44.1/compact-trait-last-review.json`
- `upgrades/v0.44.1/source-marker-followups-review.json`
- `upgrades/v0.44.1/bfrd-status-breaths-review.json`
- `upgrades/v0.44.1/bfrd-metallic-multiattacks-review.json`
- `upgrades/v0.44.1/a5e-vampire-linked-review.json`
- `upgrades/v0.44.1/medium-intrinsic-traits-review.json`
- `upgrades/v0.44.1/medium-intrinsic-second-review.json`
- `upgrades/v0.44.1/medium-intrinsic-third-review.json`
- `upgrades/v0.44.1/medium-intrinsic-fourth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-fifth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-sixth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-seventh-review.json`
- `upgrades/v0.44.1/medium-intrinsic-eighth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-ninth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-tenth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-eleventh-review.json`
- `upgrades/v0.44.1/medium-intrinsic-twelfth-review.json`
- `upgrades/v0.44.1/medium-intrinsic-thirteenth-review.json`
- `upgrades/v0.44.1/long-intrinsic-first-review.json`
- `upgrades/v0.44.1/long-intrinsic-second-review.json`
- `upgrades/v0.44.1/source-wording-followups-review.json`
- `upgrades/v0.44.1/single-save-attacks-review.json`
- `upgrades/v0.44.1/long-intrinsic-third-review.json`
- `upgrades/v0.44.1/linked-multiattack-followups-review.json`
- `upgrades/v0.44.1/long-intrinsic-fourth-review.json`
- `upgrades/v0.44.1/long-intrinsic-fifth-review.json`
- `upgrades/v0.44.1/long-intrinsic-sixth-review.json`
- `upgrades/v0.44.1/long-intrinsic-seventh-review.json`
- `upgrades/v0.44.1/long-intrinsic-eighth-review.json`
- `upgrades/v0.44.1/long-intrinsic-ninth-review.json`
- `upgrades/v0.44.1/linked-multiattack-second-review.json`
- `upgrades/v0.44.1/conditional-attack-grammar-review.json`
- `upgrades/v0.44.1/extended-source-traits-first-review.json`
- `upgrades/v0.44.1/extended-source-traits-second-review.json`
- `upgrades/v0.44.1/extended-source-traits-third-review.json`
- `upgrades/v0.44.1/extended-source-traits-fourth-review.json`
- `upgrades/v0.44.1/extended-source-traits-fifth-review.json`
- `upgrades/v0.44.1/extended-source-traits-sixth-review.json`
- `upgrades/v0.44.1/extended-source-traits-seventh-review.json`
- `upgrades/v0.44.1/extended-source-traits-eighth-review.json`
- `upgrades/v0.44.1/extended-source-traits-ninth-review.json`
- `upgrades/v0.44.1/extended-source-traits-tenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-eleventh-review.json`
- `upgrades/v0.44.1/extended-source-traits-twelfth-review.json`
- `upgrades/v0.44.1/source-bound-short-multiattacks-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirteenth-review.json`
- `upgrades/v0.44.1/source-bound-conjunctive-multiattacks-review.json`
- `upgrades/v0.44.1/extended-source-traits-fourteenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-fifteenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-sixteenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-seventeenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-eighteenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-nineteenth-review.json`
- `upgrades/v0.44.1/extended-source-traits-twentieth-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-first-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-second-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-third-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-fourth-review.json`
- `upgrades/v0.44.1/source-bound-adverb-multiattacks-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-fifth-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-sixth-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-traits-twenty-ninth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirtieth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-first-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-second-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-third-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-fourth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-fifth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-sixth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-traits-thirty-ninth-review.json`
- `upgrades/v0.44.1/extended-source-traits-fortieth-review.json`
- `upgrades/v0.44.1/extended-source-traits-forty-first-review.json`
- `upgrades/v0.44.1/source-bound-exact-action-reuse-review.json`
- `upgrades/v0.44.1/extended-source-actions-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-second-review.json`
- `upgrades/v0.44.1/akkorokamui-missing-actions-review.json`
- `upgrades/v0.44.1/extended-source-actions-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-fourth-review.json`
- `upgrades/v0.44.1/short-bonus-actions-first-review.json`
- `upgrades/v0.44.1/short-bonus-actions-second-review.json`
- `upgrades/v0.44.1/source-bound-exact-action-reuse-second-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninth-review.json`
- `upgrades/v0.44.1/extended-source-actions-tenth-review.json`
- `upgrades/v0.44.1/recovered-published-quartet-review.json`
- `upgrades/v0.44.1/extended-source-actions-eleventh-review.json`
- `upgrades/v0.44.1/published-option-joins-review.json`
- `upgrades/v0.44.1/published-option-fragments-review.json`
- `upgrades/v0.44.1/extended-source-actions-twelfth-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fourteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixteenth-review.json`
- `upgrades/v0.44.1/blood-hag-options-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventeenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-nineteenth-review.json`
- `upgrades/v0.44.1/broodmother-published-recovery-review.json`
- `upgrades/v0.44.1/extended-source-actions-twentieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-first-review.json`
- `upgrades/v0.44.1/cambium-humors-recovery-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-second-review.json`
- `upgrades/v0.44.1/leadership-source-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-fourth-review.json`
- `upgrades/v0.44.1/city-watch-orders-recovery-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-fifth-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-eighth-review.json`
- `upgrades/v0.44.1/wall-ice-zombie-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-twenty-ninth-review.json`
- `upgrades/v0.44.1/darakhul-conscription-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirtieth-review.json`
- `upgrades/v0.44.1/myconid-spores-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-second-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-third-review.json`
- `upgrades/v0.44.1/source-bound-exact-action-reuse-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-fourth-review.json`
- `upgrades/v0.44.1/djinni-whirlwind-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-fifth-review.json`
- `upgrades/v0.44.1/engine-corrected-source-actions-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-sixth-review.json`
- `upgrades/v0.44.1/missing-published-owner-actions-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-eighth-review.json`
- `upgrades/v0.44.1/ringmage-source-integrity-review.json`
- `upgrades/v0.44.1/source-bound-multiattack-followups-review.json`
- `upgrades/v0.44.1/extended-source-actions-thirty-ninth-review.json`
- `upgrades/v0.44.1/einherjar-blessing-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-fortieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-first-review.json`
- `upgrades/v0.44.1/faerie-eye-options-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-second-review.json`
- `upgrades/v0.44.1/solar-command-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-fourth-review.json`
- `upgrades/v0.44.1/fate-eater-table-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-fifth-review.json`
- `upgrades/v0.44.1/savant-soul-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-sixth-review.json`
- `upgrades/v0.44.1/clipped-shield-headings-review.json`
- `upgrades/v0.44.1/firetamer-boundary-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-forty-ninth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fiftieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-second-review.json`
- `upgrades/v0.44.1/source-bound-exact-action-reuse-fourth-review.json`
- `upgrades/v0.44.1/remaining-legendary-definitions-review.json`
- `upgrades/v0.44.1/legendary-route-source-actions-review.json`
- `upgrades/v0.44.1/lord-zombie-source-actions-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-third-review.json`
- `upgrades/v0.44.1/greater-sphinx-rule-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-fourth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-fifth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-sixth-review.json`
- `upgrades/v0.44.1/gug-swallow-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-fifty-ninth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixtieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-second-review.json`
- `upgrades/v0.44.1/hundun-babble-integrity-review.json`
- `upgrades/v0.44.1/source-bound-exact-action-reuse-fifth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-third-review.json`
- `upgrades/v0.44.1/ijiraq-boundary-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-fourth-review.json`
- `upgrades/v0.44.1/body-thief-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-fifth-review.json`
- `upgrades/v0.44.1/hraesvelgr-swallow-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-sixth-review.json`
- `upgrades/v0.44.1/iaaffrat-inhabit-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-seventh-review.json`
- `upgrades/v0.44.1/kitsune-boundary-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-sixty-ninth-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-second-review.json`
- `upgrades/v0.44.1/falling-fortunes-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-fourth-review.json`
- `upgrades/v0.44.1/library-familiar-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-fifth-review.json`
- `upgrades/v0.44.1/mastiff-pagination-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-seventy-ninth-review.json`
- `upgrades/v0.44.1/morko-curse-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-eightieth-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-second-review.json`
- `upgrades/v0.44.1/night-hag-sorrow-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-fourth-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-fifth-review.json`
- `upgrades/v0.44.1/artisan-curses-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-seventh-review.json`
- `upgrades/v0.44.1/ostinato-symbiosis-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-eighty-ninth-review.json`
- `upgrades/v0.44.1/phoenixborn-multiattack-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninetieth-review.json`
- `upgrades/v0.44.1/pixie-choices-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-second-review.json`
- `upgrades/v0.44.1/qorgeth-bite-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-fourth-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-fifth-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-seventh-review.json`
- `upgrades/v0.44.1/sap-possession-integrity-review.json`
- `upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-eighth-review.json`
- `upgrades/v0.44.1/sathaq-swallow-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-ninety-ninth-review.json`
- `upgrades/v0.44.1/selang-piping-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundredth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-second-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-third-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-fourth-review.json`
- `upgrades/v0.44.1/fenris-swallow-integrity-review.json`
- `upgrades/v0.44.1/spark-inhabit-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-fifth-review.json`
- `upgrades/v0.44.1/sphinx-choices-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-sixth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-seventh-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-eighth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-ninth-review.json`
- `upgrades/v0.44.1/stryx-familiar-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-tenth-review.json`
- `upgrades/v0.44.1/titanic-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-eleventh-review.json`
- `upgrades/v0.44.1/trapsmith-choices-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twelfth-review.json`
- `upgrades/v0.44.1/troglodyte-disease-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-thirteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-fourteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-fifteenth-review.json`
- `upgrades/v0.44.1/vellso-disease-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-sixteenth-review.json`
- `upgrades/v0.44.1/vila-choices-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-seventeenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-eighteenth-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-nineteenth-review.json`
- `upgrades/v0.44.1/water-leaper-swallow-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twentieth-review.json`
- `upgrades/v0.44.1/witchlight-familiar-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-first-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-second-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-third-review.json`
- `upgrades/v0.44.1/young-void-gravity-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-fourth-review.json`
- `upgrades/v0.44.1/zimwi-swallow-integrity-review.json`
- `upgrades/v0.44.1/misplaced-creature-lore-integrity-review.json`
- `upgrades/v0.44.1/dokkaebi-bangmangi-integrity-review.json`
- `upgrades/v0.44.1/extended-source-actions-one-hundred-twenty-fifth-review.json`
- `upgrades/v0.44.1/a5e-source-boundaries-integrity-review.json`
- `upgrades/v0.45.0/legendary-introductions-review.json`

Entries identified as Open Gaming License are designated Open Game Content
under OGL 1.0a. The corresponding Section 15 notices above apply. Black Flag
Reference Document entries retain ORC and its existing attribution and
reservation notices; they are not represented as SRD 5.1. SRD and A5ESRD
material retain their recorded CC BY attribution where applicable. These
independent translations change presentation only. Exact source document
records, authors, copyright notices and field hashes are in each manifest.
No external Russian descriptive prose was copied.

`upgrades/v0.45.0/creature-lore-review.json` records 23 independent translations
of complete surviving creature descriptions and their display-only bindings
in `src/lib/i18n/published-creature-descriptions-ru.json`. The Tome of Beasts,
Tome of Beasts 2 and Tal’Dorei entries and their corresponding English review
excerpts are designated Open Game Content under OGL 1.0a, with the original
Section 15 notices above. The Blink Dog entry retains the SRD 5.1 attribution.
Publication-specific names remain attributed to their original owners;
no additional Product Identity is claimed. Documented repairs remove only
unmatched Markdown punctuation or preserve explicit printed line breaks;
the original English fields are unchanged. Truncated source descriptions
are excluded from complete-description approvals rather than supplemented
with invented text or another publication's prose.

The exact Shadow Giant Umbral Glimmer source reconstruction in
`upgrades/v0.45.0/printed-source-repairs-review.json` and its independent Russian
display translation in `src/lib/i18n/printed-source-repairs-ru.json` retain the
Tome of Beasts 2 Open Game Content designation and Section 15 notices above.
The reconstruction joins only the surviving words of the pinned public source;
no third-party Russian prose or unprinted game rule is supplied. Canonical and
saved source fields remain unchanged.

The three further raw-heading reconstructions in the same source-repair ledger
retain their selected publication licenses: Flesh Guardian and Dead Man’s Fingers
are independent A5ESRD Russian translations under CC BY 4.0 with EN Publishing
attribution above; the Sluagh Swarm translation and exact English witness retain
the Tome of Beasts Open Game Content designation and Section 15 notices above.
The concise Russian display labels are editorial additions. No saved fields,
canonical rules or third-party Russian prose are rewritten or copied.

The full Snow Burrower, Giant Husk Amorphous and Giant Husk Damage Transfer
English witnesses and independent Russian display translations in the source-repair
ledger are designated Open Game Content under OGL 1.0a, retaining the Tome of
Beasts 2 and 3 Section 15 notices above. Exact same-publication witnesses are
linked to KPOGL, an independent open-content transcription, not a publisher site;
its [license notice](https://kpogl.wikidot.com/legal:ogl) is retained. The published
stat identity is checked before accepting these source repairs. No third-party
Russian prose is copied, and canonical data is never rewritten.

The reconstructed Khalkos and Revilock psionic spell-list displays in the
source-repair ledger are independent A5ESRD translations under CC BY 4.0,
with EN Publishing attribution above and linked primary A5ESRD sources.
The canonical introductory fields and empty mechanical spell lists are retained;
these published abilities remain manual rules and no new engine spell is enabled.


### Missing Creature Codex disease sidebar

`upgrades/v0.45.0/printed-source-sidebars-review.json` records the independent Russian translation of the Iumenta Pox sidebar, Open Game Content from Creature Codex (Open Design LLC / Kobold Press), under OGL 1.0a. The same-publication public transcriptions are https://tavernbag.com/library/rules/iumenta-pox and https://kpogl.wikidot.com/monster%3Amold-zombie; they are independent references, not publisher sites or Wizards SRD. Existing Creature Codex attribution and OGL Section 15 notices above continue to apply. No third-party Russian prose was copied. The exact-source display restoration does not change canonical stored rules or add executable actions.


### Missing Tome of Beasts 2023 mutation table

`upgrades/v0.45.0/printed-source-tables-review.json` records an independent Russian rendering of the six Chaos Mutations outcomes for the2023 Rift Swine. Source: https://kpogl.wikidot.com/monster:rift-swine, independent OGL1.0a transcription, not a publisher site. The page labels Tome of Beasts without a separate edition year;HP127,page307,all six ability scores,Dozens of Eyes and all four attack definitions match the2023payload,while the separate2016payload hasHP110,page326 and different traits. Existing Tome of Beasts2023/Open Design LLC attribution and OGLSection15notices apply. No third-party Russian prose was copied;the ordered public list becomes a two-column Markdown table with all six outcomes intact.

- `upgrades/v0.45.1/cave-troll-source-table-review.json`: display reconstruction of the A5E Monstrous Menagerie OGL1.0a table exported as three adjacent traits. Reuses all approved independent Russian paragraphs exactly once; checked against https://a5e.tools/node/1807. Original export and executable mechanics are unchanged.
- `upgrades/v0.45.1/additional-troll-source-tables-review.json`: three matching A5E OGL-source exports (Dread Troll, Faerie Eater Troll, Scrag). All nine complete canonical fragments retained and joined for display; existing independent Russian paragraphs reused. Publisher toolset verifies identity/structure only and is not treated as an open-content license grant. No Russian third-party prose is copied.

- `upgrades/v0.44.1/lord-zombie-boundary-integrity-review.json`: one exact raw source boundary reconstructed into the same three rules already separated by upstream; existing Russian definitions reused verbatim. No new machine actions or published text imports.


### Dokkaebi Bangmangi sidebar recovery

The display-only recovery in `docs/localization/upgrades/v0.44.1/dokkaebi-bangmangi-integrity-review.json` records independently worded mechanical facts for the missing sidebar referenced by the installed creature. Source: Tome of Beasts 3, page 137, ©2022 Open Design LLC, under the Open Gaming License identified by the public pack document. Authors: Wolfgang Baur, Celeste Conowitch, Darrin Drader, James Introcaso, Philip Larwood, Jeff Lee, Kelly Pawlik, Brian Suskind, and Mike Welham. The applicable OGL text and retained source notices above continue to apply; this content is not relicensed as SRD or MIT. No illustration or third-party Russian prose was copied. The exact publication witnesses, original creature identity and independent reconstruction are recorded in the review.


### Additional complete creature descriptions

`upgrades/v0.45.0/creature-lore-expansion-review.json` records the continued independent full translations in `src/lib/i18n/published-creature-descriptions-ru.json`. These exact source-qualified Tome of Beasts, Tome of Beasts 2 and Tal’Dorei entries and their English review excerpts retain the Open Game Content designation under OGL 1.0a and the original Section 15 notices above. Exact document records are in the review. The established glossary supplies display names. No illustration or third-party Russian prose was copied; no additional Product Identity is claimed. Source hard breaks become equivalent paragraph boundaries, without changing canonical source fields. Truncated source descriptions are excluded from this complete-description review.

### Truncated creature-description recoveries

`upgrades/v0.45.0/truncated-creature-lore-review.json` records 138 independently
translated display recoveries from Tome of Beasts (2016) and Tome of Beasts 2.
The monster-description excerpts and their independent Russian translations
are designated Open Game Content under OGL 1.0a; the corresponding Section 15
notices above remain applicable. Each recovery records the exact source owner,
original truncated field, complete English witness, source-response hash and
all nine matching stat fields. The original source fields are unchanged.

The Tome of Beasts 2 witnesses are independent KPOGL transcriptions, retaining
their OGL link. The three Lunarchidna records restore the same complete
two-column moon-phase table, with all cells preserved. Two exact broken
sentence boundaries are joined only for Russian display.

The six Tome of Beasts (2016) witnesses use the separate 2016 structured
transcription in TheGiddyLimit/homebrew, with its publication metadata and
original author attribution retained in the review. It matches the pinned
2016 text and statistics; the current wiki versions do not. This transcription
is an identity witness, not a new license grant: the original publication's
OGL designation and [Open5e source attribution](https://open5e.com/sources/tob)
apply. Artwork and separate setting or GM sidebars are not imported.
Excluded sections are identified by heading and hash without reproducing
their contents. In particular, the Midgard setting sidebars and the separate
Running Doppelrats sidebar are outside the recovered canonical description.
No additional Product Identity, illustrations or third-party Russian prose
are included.

### Native option labels

`upgrades/v0.45.0/native-option-labels-review.json` records labels reused from
51 already translated complete parent definitions. The 124 labels retain
their parent publications and licenses, including OGL and Black Flag ORC
attribution above. Only lost list boundaries are restored for comparison;
no new prose or rules are imported. The labels live beside their original
source-qualified definitions, with exact parent hashes and heading anchors.

### Native card parser inputs and saved headings

The native attack/ability input reviews under `upgrades/v0.45.0/` retain
34 original structured attack inputs and three original ability spellings
only as display verification witnesses. They reuse the existing licensed
same-source translations; they do not replace executable data or add rules.
The 59 manual heading and 13 legendary route reviews likewise reuse those
approved bindings. Their original SRD, OGL or ORC attributions above apply.
System refusal explanations are original interface translations. The term
«гниль мумии» was checked against SRD 5.1 and Russian 2014 terminology;
no prose from the Russian reference was copied.


### Native lair and source recovery verification

The 72 lair-card pointers reuse complete Russian text already attributed to
those exact creatures and publications. The 300 resolver aliases identify
the actual SRD source selected by the engine; an A5E-looking alias does not
turn that source into an A5E rule. No source rule is copied between editions.
The Carrion Beetle introduction is recovered from the explicit foreign-owner
heading in the same Tome of Beasts 2023 export. The Cambium mechanic retains
its existing translation. All original OGL notices and Section 15 entries
above continue to apply.

The class source repair review under `upgrades/v0.45.0/` records the official
[A5E Classes SRD](https://static1.squarespace.com/static/5f30140933f50e61c794e1a3/t/621235f5842d6a1004cb2c64/1645360633428/a5e_srd_6_classes.pdf),
p. 72, for the two omitted Famous paragraphs (CC BY 4.0), and the publisher's
[Mechanist progression table](https://bfrd.net/classes/mechanist) for its
20 rows (Black Flag ORC attribution above). These are independent Russian
translations of the licensed English sources. The original source fields,
feature IDs, levels and executable progression data are not replaced.


## Copyright notices for separately licensed sources

These retain their CC-BY or ORC terms and are not designated OGL content by this
notice. The corresponding terms and attribution appear above.

**Level Up Advanced 5e — Creative Commons Attribution 4.0 International License**

This work includes material taken from the A5E System Reference Document (A5ESRD) by EN Publishing and available at A5ESRD.com, based on Level Up: Advanced 5th Edition, available at www.levelup5e.com. The A5ESRD is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

**Black Flag SRD — ORC License**

ORC NOTICE: This product is licensed under the ORC License, located at the Library of Congress at TX 9-307-067, and available online at various locations including koboldpress.com/orclicense and others. All warranties are disclaimed as set forth therein.
