# Licenses

## Application

Open Game Master is its own application, MIT licensed; see
[LICENSE](../LICENSE). The parts of it that came from other projects are
listed below, each under its own terms.

## Optional local narration

Built-in Kokoro is not part of Open Game Master's code, its Docker image or
its apps. When an admin selects **Download Kokoro**, the host fetches these
itself, each at a pinned version and checked against its SHA-256 digest:

- the English voices and quantized weights of
  [hexgrad's Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) from
  [ONNX Community](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)
  (Apache-2.0);
- [phonemizer](https://github.com/xenova/phonemizer.js) 1.2.1 from npm. Its
  package lists Apache-2.0, but its build embeds
  [eSpeak NG](https://github.com/espeak-ng/espeak-ng) compiled to
  WebAssembly, which is GPL-3.0-or-later;
- [LAME](https://lame.sourceforge.net/), the MP3 encoder, as the unmodified
  [@breezystack/lamejs](https://github.com/shijinyu/lamejs) 1.2.7 from npm
  (LGPL-3.0).

Narration from an OpenAI Realtime model arrives as raw audio and is encoded
to MP3 with the same pinned lamejs file. A host that never downloaded Kokoro
fetches that one file, with the same digest check, before its first Realtime
clip.

Because these copyleft parts are downloaded by the host rather than shipped,
nothing Open Game Master distributes includes them. The speech worker runs them
with [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT), which the
server already ships for its memory search.

## Game rules data (SRD 5.1)

The rules data in `src/lib/srd/` (skills, classes, races, backgrounds, and
spell slot tables) derives from the System Reference Document 5.1 ("SRD 5.1")
by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document

The SRD 5.1 is licensed under the Creative Commons Attribution 4.0
International License (CC-BY-4.0):
https://creativecommons.org/licenses/by/4.0/legalcode

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC. The SRD 5.1 is licensed under the
Creative Commons Attribution 4.0 International License.

### The creature table

`src/lib/srd/srd-creatures.json` holds the SRD 5.1 stat blocks the shape and
summoning spells read: every creature of the SRD but the swarms, as True
Polymorph and Shapechange may give any of them, with the beasts Wild Shape
and Polymorph take, Find Familiar's and Pact of the Chain's forms, and the
creatures the conjuring and necromancy spells call. It is
written by `scripts/generate-srd-creatures.mjs` from the content pack's copy
of the SRD 5.1 monsters (document `wotc-srd`) and checked against the SRD's
own text in the rulebook below; where the two differ the SRD's text is kept.
The data is the SRD's, under the same CC-BY-4.0 terms and attribution as
above.

### The rulebook

`src/lib/rulebook/srd-5.1.json` is the full text of the SRD 5.1 (every rules
chapter, spell, magic item and monster), served by the in-app rulebook at
`/rulebook`. It is built by `scripts/import-srd-rulebook.mjs` from Old Man
Umby's reForged markdown conversion of the SRD 5.1
(https://github.com/oldmanumby/dnd.srd.5.1, pinned to one commit), which
contains no product identity. The text is the SRD's own, under the same
CC-BY-4.0 terms and attribution as above; the import only reorders it into
chapters, drops each page's repeated title, and corrects the few conversion
slips listed in the script's `ERRATA`. The rulebook shows the attribution on
its contents page and ends with the SRD's legal notice as its last page.

`src/lib/rulebook/srd-5.1-fr.json` is the same book in Wizards of the Coast's
official French translation, the Document de Référence du Système 5.1
(`SRD_CC_v5.1_FR.pdf`, https://dnd.wizards.com/fr/resources/systems-reference-document),
which a reader whose browser asks for French reads instead. It is built by
`scripts/import-srd-rulebook-fr.mjs`, which binds the print's pages under the
English book's page ids and quotes its text as printed. It is licensed under
CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/legalcode.fr) and
carries the French attribution statement Wizards asks for:

> Ce travail comprend la documentation tirée du Document de Référence du
> Système 5.1 (« SRD 5.1 ») par Wizards of the Coast LLC et disponible à
> l'adresse https://dnd.wizards.com/fr/resources/systems-reference-document.
> Le SRD 5.1 est distribué en vertu de la licence Creative Commons
> Attribution 4.0 International disponible à l'adresse
> https://creativecommons.org/licenses/by/4.0/legalcode.fr.

The French rulebook shows the attribution on its contents page and ends with
the print's own legal notice (« Informations juridiques ») as its last page.

`src/lib/rulebook/srd-5.1-es.json` is the same book again in Wizards of the
Coast's official Spanish translation, the Documento de referencia del sistema
5.1 (`SRD_CC_v5.1_ES.pdf`, https://dnd.wizards.com/es/resources/systems-reference-document),
which a reader whose interface is in Spanish reads instead. It is built by
`scripts/import-srd-rulebook-es.mjs`, which reads the PDF itself, binds the
print's pages under the English book's page ids and quotes its text as
printed. It is licensed under CC-BY-4.0
(https://creativecommons.org/licenses/by/4.0/legalcode.es) and carries the
Spanish attribution statement Wizards asks for:

> Esta obra incluye materiales extraídos del Documento de referencia del
> sistema 5.1 (“SRD 5.1”) de Wizards of the Coast LLC, que está disponible en
> https://dnd.wizards.com/es/resources/systems-reference-document. El SRD 5.1
> tiene la licencia Creative Commons Atribución/Reconocimiento 4.0 Licencia
> Pública Internacional, que está disponible en
> https://creativecommons.org/licenses/by/4.0/legalcode.es.

The Spanish rulebook shows the attribution on its contents page and ends with
the print's own legal notice («Información legal») as its last page. The
interface's own Spanish (`src/lib/i18n/es.json`) is a machine translation of
this project's English strings, under the project's own license.

`src/lib/rulebook/srd-5.1-de.json` is the same book again in Wizards of the
Coast's official German translation, the Systemreferenzdokument 5.1
(`SRD_CC_v5.1_DE.pdf`, https://dnd.wizards.com/de/resources/systems-reference-document),
which a reader whose interface is in German reads instead. It is built by
`scripts/import-srd-rulebook-de.mjs`, which reads the PDF itself, binds the
print's pages under the English book's page ids and quotes its text as
printed. It is licensed under CC-BY-4.0
(https://creativecommons.org/licenses/by/4.0/legalcode.de) and carries the
German attribution statement Wizards asks for:

> Dieses Werk enthält Material aus dem Systemreferenzdokument 5.1 („SRD 5.1”)
> von Wizards of the Coast LLC, das unter
> https://dnd.wizards.com/de/resources/systems-reference-document verfügbar
> ist. Das SRD 5.1 ist lizenziert gemäß der Lizenz Creative Commons
> Namensnennung 4.0 International, die unter
> https://creativecommons.org/licenses/by/4.0/legalcode.de verfügbar ist.

The German rulebook shows the attribution on its contents page and ends with
the print's own legal notice («Rechtliche Informationen») as its last page. The
interface's own German (`src/lib/i18n/de.json`) is a machine translation of
this project's English strings, under the project's own license.

`src/lib/rulebook/srd-5.1-zh.json` is the same book in Simplified Chinese.
Wizards of the Coast publishes no Chinese SRD 5.1: this is an unofficial
translation of the English book above, contributed by dgluz948-dotcom
(discussion #1307), mostly machine-made, with its titles, subtitle lines and
chapter names corrected by a second machine pass. A reader whose interface is
in Chinese reads it instead. As a translation of the SRD 5.1 it is shared
under the same CC-BY-4.0 license
(https://creativecommons.org/licenses/by/4.0/legalcode), and its last page
carries Wizards' attribution statement in English after the Chinese:

> This work includes material taken from the System Reference Document 5.1
> ("SRD 5.1") by Wizards of the Coast LLC and available at
> https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is
> licensed under the Creative Commons Attribution 4.0 International License
> available at https://creativecommons.org/licenses/by/4.0/legalcode.

The interface's own Chinese (`src/lib/i18n/zh.json`) began as the same
contributor's translation and was corrected by a machine pass; it is under
the project's own license.

The Turkish edition (`src/lib/rulebook/srd-5.1-tr.json`) translates the
bundled English SRD 5.1 (Wizards of the Coast publishes no Turkish SRD 5.1).
A Turkish-speaking contributor translated the core rules, the conditions and
the most common spells by hand; the rest was machine-translated from the
English book in their terms, and corrections come from Turkish speakers. The
translated rules and SRD names are distributed under the same CC-BY-4.0
license. The rulebook's Turkish legal page credits the original publisher and
links to the source and license. The Turkish interface catalog
(`src/lib/i18n/tr.json`) began as the same contributor's translation, was
completed by a machine pass, and follows this project's license.

The Russian edition (`src/lib/rulebook/srd-5.1-ru.json`) translates the
bundled English SRD 5.1 (Wizards of the Coast publishes no Russian SRD 5.1).
A Russian-speaking contributor supplied the whole book, and corrections come
from Russian speakers. The translated rules and SRD names
(`src/lib/content/names-ru.json`) are distributed under the same CC-BY-4.0
license, and the book's legal page keeps Wizards' attribution statement. The
Russian interface catalog (`src/lib/i18n/ru.json`) began as the same
contributor's translation, was completed by a machine pass, and follows this
project's license. The Russian readings of the content pack
(`src/lib/content/reading-ru/`, with the creature descriptions in
`src/lib/content/creature-descriptions-ru.json`) translate the pack's own
entries, the SRD 5.1's and the third-party books' alike, and each is shown
beside the book its English names. They are machine-assisted translations
with a Russian speaker's edits; not every line has had a second native
review.

### The SRD 5.1 goods in the content pack

The seven equipment packs, ammunition bundles, mounts and tack the Open5e v1
import lacks are added to the content pack by `scripts/import-open5e.mjs`
under document `srd-2014`: their names, prices and weights from the bundled
tables in `src/lib/srd/adventuring-gear.ts`, their descriptions from the
rulebook above. They are SRD 5.1 material under the same CC-BY-4.0 terms and
attribution. No SRD 5.2 (2024) material is in the pack.

## Ambience and music

`src/lib/ambience/catalog.ts` names the cues the app can play. The files in
`public/ambience/` ship with the project and are **not under the project's
licence**: each is a public-domain or open-licensed recording from
OpenGameArt, Kevin MacLeod's incompetech catalogue, Wikimedia Commons,
Freesound or the Internet Archive, under the licence recorded beside it in
`src/lib/ambience/sources.json` and `public/ambience/manifest.json` and shown
on the `/licenses` page. Where a recording was re-encoded or cut to length
its title says "excerpt"; those are adaptations made under the same licence,
with the same credit. The release's sound pack (`ambience-pack.zip`) carries
the same files and credits.

The script reads the licence each source records for a file and refuses
anything it cannot positively identify, including a blank licence field. It
accepts public-domain dedications (CC0 and the Public Domain Mark), which
impose no obligation on a downstream user, and the attribution licences
(CC BY, CC BY-SA and OGA-BY), which oblige you to keep the credit visible,
which the app does for you: every file's title, author, source URL and
licence are written into `data/ambience-lock.json` and
`public/ambience/manifest.json`, listed on the in-app `/licenses` page under
"Sound library", and travel inside the sound pack as `credits.json`.
`--public-domain-only` narrows the script to CC0 and the Public Domain Mark.
NonCommercial and NoDerivatives licences are refused under every setting,
because whether a given install is a commercial or a derivative use is a
question about the operator, not about this project, and the script must not
answer it on their behalf. The shipped pins (`src/lib/ambience/sources.json`)
list each track's licence beside its URL.

Takes made with a music model (`scripts/generate-ambience.mjs`, ACE-Step 1.5,
MIT) are credited as generated and stay out of the pack unless an operator
asks for them.

Files an operator supplies by hand (dropped into `public/ambience/`, or pinned
in `data/ambience-sources.json`) are credited as locally supplied. The licence
for those is the operator's to establish and to stand behind; this project
makes no claim about them.

**The rule for contributors:** do not add audio files to this repository, and
do not add a source to the fetch script that cannot report a machine-readable
licence per file. A cue with no file is silent, which is a visible and
harmless failure. A cue playing something nobody can account for is not.

## Expanded options (original content)

Many class options, spells, feats and lineages that players expect at a 5e
table appear in no openly licensed dataset: no SRD release, and no OGL or
Creative Commons third-party document, carries Circle of the Moon, Battle
Master, Assassin, Sharpshooter and the rest. We implement them ourselves.

These live in:

- `src/lib/srd/subclasses.json` (subclass feature tables and rules text)
- `src/lib/srd/authored-resources.json` (their limited-use counters)
- `src/lib/srd/authored-spells.json`, `src/lib/srd/authored-feats.json`
- the lineages added below the SRD nine in `src/lib/srd/races.json`

They ship as the `odm-expanded` document in the content pack and are listed
on the in-app `/licenses` page as original content.

**The rule for contributors: game mechanics are not copyrightable, but the
words describing them are.** Every line in those files is written from
scratch to state what a feature does. Do not paste text from any published
book, SRD or otherwise, into them. If you are adding an option, describe its
mechanics in your own words or do not add it.

Restating is not the same as reordering. A short feature is the easy one to
get wrong: when a spell does one simple thing there is little room to compress,
and a "paraphrase" collapses back onto the printed sentence. Lead with the
trigger and the number, drop the flavor clause, and do not preserve the book's
sentence order.

**The second rule: no personal names in canonical titles.** Wizards stripped
every wizard-named spell when it released the SRD ("Melf's Acid Arrow" is
published there as "Acid Arrow"), which marks those names as the part it
treats as protected identity. We follow suit: entries are stored under the
generic title, and the printed name is kept as a search alias so players can
still find it. Spell aliases live in `src/lib/srd/manifest/spells.json` as
`{ n: "<canonical>", a: ["<printed name>"] }` and are applied to the pack by
`scripts/import-open5e.mjs`; `searchSpells` matches on them.

## WorldForge (MIT, like the rest of the application)

The workshop's WorldForge tool is ported from WorldForge, the world-building
app by Albert Ng (Smoebo on GitHub), and WorldForge now continues inside Open
Game Master. Albert Ng gave the code to this project on 2026-10-08, and on
2026-11-29 licensed everything of it that is in this repository under the MIT
license, the same terms as the rest of the application
([LICENSE](../LICENSE)). The approval is on record at
[pull request #1153](https://github.com/Lebbitheplow/open-game-master/pull/1153#issuecomment-7281387767).
A fork, a package or a copy of Open Game Master therefore carries the
WorldForge code on those terms too, with no separate permission to ask for.

The notice for that code is:

> Copyright (c) 2026 Albert Ng

The commits that brought the code in credit Albert Ng, as Smoebo, as a
co-author. The grant covers what is listed here; WorldForge's own repository
stays Albert Ng's, licensed apart from this one.

The permission text is the root `LICENSE`, which every build carries. This
folder is in no build, so the in-app `/licenses` page shows the copyright
line too (`src/app/licenses/page.tsx`, held there by
`scripts/test-build-trace.mjs`).

- `src/lib/worldforge/model.ts`: the world document (types and fields,
  entries, links, folders, calendars, events, secrets, stubs, maps, pins and
  regions).
- `src/lib/worldforge/time.ts`: WorldForge's years and fields modules.
- `src/lib/worldforge/tree.ts`: its categories and maps modules.
- `src/lib/worldforge/text.ts`: its mentions and stubs modules.
- `src/lib/worldforge/web.ts`: its veracity, kinship and hierarchy modules.
- `src/lib/worldforge/format.ts`: its v4 export format, read and written.
- `src/lib/worldforge/forge.ts`: its forge, ask and draft prompts.
- `src/app/workshop/world/`: the wiki, web, timeline, atlas, secrets, stubs,
  types, forge and ask views follow WorldForge's own.

An export's `settings` (where WorldForge keeps API keys) is never read or
stored.

## Decoders for uploaded session recordings

A session recording uploaded as WAV, or recorded in the page, is read by
Open Game Master's own code. For the compressed formats the host fetches a
decoder from npm's published files the first time a recording needs it,
each pinned by version and checked against its SHA-256 digest
(`src/lib/session-upload/decoder-assets.ts`), and keeps it under
`models/speech/decoders`:

- MP3: [mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders) 1.0.3
  (MIT), which embeds [mpg123](https://www.mpg123.de/) compiled to
  WebAssembly (LGPL-2.1);
- FLAC and Ogg Vorbis: `@wasm-audio-decoders/flac` 0.2.12 and
  `@wasm-audio-decoders/ogg-vorbis` 0.1.20 (MIT), which embed libFLAC and
  libvorbis (BSD-3-Clause) and codec-parser (LGPL-3.0-or-later);
- Opus (Ogg and WebM) and AAC (M4A, MP4): [@moq/libav](https://www.npmjs.com/package/@moq/libav)
  0.22.0, a [libav.js](https://github.com/Yahweasel/libav.js) build of
  ffmpeg's decoders with Opus (LGPL-2.1-or-later).

They are copyleft, so they are fetched by the host rather than shipped:
nothing Open Game Master distributes includes them. The repository lists
them as development dependencies only, so its tests can run offline.

## Telling voices apart in session recordings

A session recorded with one microphone has its voices told apart by Open
Game Master's own code (`src/lib/speaker-separation`), which runs two
small models on the ONNX runtime the server already ships. Neither ships
with the application: an admin downloads them from Admin > Speech, from
Hugging Face at pinned commits, each checked against its SHA-256 digest
(`src/lib/speaker-separation/models.ts`), into `models/speech/voices-1`:

- [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0)
  (MIT, CNRS), in the ONNX export published by the
  [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) project;
- [3D-Speaker](https://github.com/modelscope/3D-Speaker) CAM++ trained on
  VoxCeleb (Apache-2.0, Alibaba DAMO Academy), in the same project's ONNX
  export.

The test excerpt `scripts/fixtures/audio/table-voices.flac` (30 seconds of
meeting ES2004a, headset mix) and the measurements in the pull request come
from the [AMI Meeting Corpus](https://groups.inf.ed.ac.uk/ami/corpus/)
(CC BY 4.0), with speaker references from
[pyannote/AMI-diarization-setup](https://github.com/pyannote/AMI-diarization-setup)
(MIT).

## pdf.js (the adventure PDF reader)

The adventure PDF import reads books in the page with Mozilla's
[pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`), Apache License
2.0. `public/pdfjs/` carries its worker, character maps, standard fonts and
image decoders, copied there at install by `scripts/copy-dice-assets.mjs`,
each with its licence file beside it: OpenJPEG (BSD 2-clause), JBIG2 from
PDFium (BSD 3-clause) and qcms (MIT). Its script sandbox is not shipped.

What an import reads (a book's words and pictures) is the GM's own copy of
the book's publisher's work, kept for the GM's own table. It is never
shipped with this project, compiled into a world pack or installed for
others (`src/lib/db/private-sources.ts`).

## Ideas borrowed from other MIT projects

No code from these is in this repository. Each is named because its SHAPE
informed a module here, and saying so is cheaper than leaving a reader to
wonder.

- **foundryvtt/dnd5e** (MIT). Its `data/calendar/` shape (a generic calendar
  model plus optional setting presets rather than a hard-coded year) informed
  `src/lib/dm/calendar.ts`. Its `data/actor/group.mjs` (a party as a container
  with its own currency and inventory, not a sixth character) informed
  `src/lib/dm/party-logic.ts`. Its ActiveEffect model informed the shape of
  `src/lib/dm/effects-logic.ts`.
- **Simple Worldbuilding** (MIT). Its idea of typed key/value attributes with
  groups, including rollable formula attributes, is reimplemented in
  `src/lib/dm/attributes-logic.ts`.
- **NE-P** (MIT). Its swipe generation informed the reroll temperature offset
  in `src/lib/dm/renarrate-logic.ts`, which carries the reference in place.

## Campaign plugins (world packs)

**The application is MIT licensed. Third-party and unofficial campaign content
is not included with this repository and is not covered by the MIT license.**

World packs are the plugin format described in [worlds.md](worlds.md). They come
from two places, and the split is a licensing boundary:

- `src/lib/worlds/bundled/` ships with the app and is therefore MIT. **Bundled
  packs must be original works.** A pack built on somebody else's setting cannot
  go here. `scripts/test-world-packs.mjs` fails the build if a bundled pack
  names a `rightsHolder`.
- `data/worlds/` is gitignored and populated at runtime by an admin, from a
  registry or an uploaded file. Those packs are not part of this repository, are
  not distributed by this project, and belong to their authors.

No registry is configured by default. Pointing a server at one is an explicit
act by its operator, and installing a pack is a decision that operator makes.

A pack carries no rules text. It maps canonical SRD ids and names to display
names and adds original flavor prose, so the surface where copying could happen
is small. Two rules for pack authors:

1. **Write every blurb yourself.** Researching an existing fan conversion to
   decide which canonical class a concept maps onto is fine. Copying its prose,
   or a publisher's, is not.
2. **Name the rights holder.** A pack that references an existing universe must
   set `rightsHolder`. That is what turns every surface showing the pack into an
   explicit notice that it is a fan work carrying no affiliation or endorsement.
   The exposure worth avoiding is a player believing the rights holder made it.

Dungeons & Dragons and D&D are trademarks of Wizards of the Coast LLC. This
project is not affiliated with, endorsed, or sponsored by Wizards of the
Coast.
