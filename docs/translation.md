# Translating Open Game Master

Open Game Master is written in English. Every other language is a
translation laid over the English: a machine translation first, so the whole
screen reads in the language from day one, then corrected by people who
speak it. This guide says how that works, what you can translate, and what a
translation pull request carries.

The interface reads English, French, Spanish, German, Simplified Chinese,
Turkish and Russian today. Thank you to everyone who has translated so far:
they are listed in the README's [translators](../README.md#translators)
table, and your name joins it with your first translation.

## The rules every translation keeps

1. **English is the source and the fallback.** Code is written in English,
   and the English sentence is the key every translation is stored under. A
   line your language does not carry yet shows in English. Nothing breaks,
   nothing waits, and no line is ever blank.
2. **Machine translation first, people second.** A new language starts as a
   machine translation of the whole English catalog, made with a capable
   language model and a glossary of the game's terms (below). Native
   speakers then correct it a line at a time. A correction is always
   welcome and always wins over the machine's line.
3. **Releases never wait on a translation.** A release ships when the app is
   stable. A line added in English since your last pass reads English until
   someone translates it; no release is held for it.
4. **The rules are SRD 5.1.** The game's terms follow the System Reference
   Document 5.1 in your language: the official translation where Wizards of
   the Coast publishes one, else the words already chosen in this
   repository's own translation of it. Never SRD 5.2 or the 2024 rules.
5. **No Wizards of the Coast trademarks.** The role is the GM (Game Master)
   in every language, never your language's word for "Dungeon Master", and
   no product names a player would read. The SRD's own terms (spells,
   creatures, conditions) are fine.
6. **A translation changes words, not code.** Correcting or completing a
   language touches only its data files. If a line cannot be translated
   because the code glues English fragments together, open an issue or a
   separate pull request that turns it into one sentence with `{slots}`;
   do not add special cases for one language.
7. **The maintainer does not read your language.** Write the pull request
   description in English: what you changed and why ("the condition was
   called X; the official SRD calls it Y"). Reviews check that the files
   are well formed and the tests pass; the wording is yours and your
   fellow speakers'.

## What there is to translate

| What | Where | Notes |
|---|---|---|
| The interface | `src/lib/i18n/<code>.json` | Every button, label, hint and message. The biggest part. |
| The rulebook | `src/lib/rulebook/srd-5.1-<code>.json` | The whole SRD 5.1, page by page, read at `/rulebook`. |
| Names of game things | `src/lib/content/names-<code>.json` (Russian, Turkish, Chinese) or `names-<code>.ts` (French, German) | Spells, classes, species, backgrounds, items, monsters and class resources, by their English id. Shown on sheets, pickers and cards. |
| Creature descriptions | `src/lib/content/creature-descriptions-<code>.json` | Optional. Russian has one today. |
| Content pack readings | `src/lib/content/reading-<code>/` | Optional: the pack's spells, items, classes and the rest, each pinned to a print of its English source (`node scripts/reading-prints.mjs` makes the prints). Russian has one today; its README says how a record matches. |
| The apps' own screens | `src/renderer/shell-language.ts` in [open-game-master-client](https://github.com/Lebbitheplow/open-game-master-client) | The few lines the desktop and phone apps draw before a server answers. |

The story itself has no catalog: the AI GM writes it in the table's language,
and the table's model translates it for players who read another (see
[Playing in your language](#playing-in-your-language)).

## How the interface catalog works

A catalog is one JSON file with three parts, each keyed by the exact English
text the code shows:

```json
{
  "messages": {
    "Cancel": "Annuler",
    "Level {level}": "Niveau {level}"
  },
  "contexts": {
    "Save": { "workshop.bestiary.attack.save": "Jet de sauvegarde" }
  },
  "plurals": {
    "{count} day\u0000{count} days": ["{count} jour", "{count} jours"]
  }
}
```

- **`messages`**: the English line and your line. Keep the key exactly as it
  is, spaces and punctuation included; a key that differs by one character
  is a different line, and the screen shows the English.
- **`{placeholders}`** such as `{level}`, `{name}` or `{count}` are filled in
  by the code. Keep every one the English has, spelled the same; you may
  move them anywhere in your sentence. `{article}` is the one you may leave
  out when your language has no indefinite article. In legal pages a
  `{slot}` stands for a link or a bold lead; keep it too.
- **`contexts`**: one English word the game uses with two meanings. "Save"
  is a button that saves and a saving throw; "Cover" is a campaign's cover
  picture and cover from an arrow. A context entry gives the second meaning
  its own translation. Translate each sense for what it means where it is
  used (the context name says where).
- **`plurals`**: keyed by the English singular and plural joined by a null
  character (`\u0000`). Most languages give a pair, `[one, other]`. A
  language with more forms names them by their
  [CLDR plural categories](https://cldr.unicode.org/index/cldr-spec/plural-rules)
  instead, as Russian does: `{ "one": ..., "few": ..., "many": ..., "other": ... }`.
  Every form keeps `{count}`.
- **No em dash** where the English has none, the house style in every
  language.
- **Each key once.** JSON quietly keeps the last of two equal keys, so a
  repeated key loses a translation; the tests catch it.

The catalogs carry the same keys: `fr.json` is the reference set, and the
tests fail when Spanish, German, Chinese, Turkish or Russian lacks a line French has.
That keeps a screen from reading half in English.

### Distances

The rules count in feet, and the game shows each reader the unit their
rulebook uses: metres in French, German and Spanish, feet everywhere else
(`src/lib/i18n/distance.ts`). The convention is the translated SRDs': 1.5 m
to each 5 ft, so 30 ft is 9 m.

- **A placeholder before `ft`, `feet` or `-foot` in the English** is a
  distance. In a French, German or Spanish line, write `m` after it
  (`"{feet} ft"` is `"{feet} m"`): the game converts the number itself, with
  the reader's decimal comma.
- **A number written in the English** (`"push them 15 ft"`) is yours to
  convert in those three languages (`"4,5 m"`).
- **Every other language keeps feet**, in its own word for them.
- A field that asks for a distance shows metres to those readers and stores
  feet; its label says metres (`"Range (ft)"` is `"Portée (m)"`).

`scripts/test-reader-distances.mjs` fails on a French, German or Spanish
line that still counts in feet.

### Correcting a line

1. Find the English text you see on screen in your language's catalog (or
   the translated line, if you are fixing it), with your editor's search.
2. Change the value, never the key.
3. Run `npx vitest run scripts/test-i18n-gettext.mjs`.
4. Open a pull request with the before and after, and why, in English.

A line you cannot find is one the catalog does not carry yet: add it under
`messages` with the exact English as its key.

## Using a model to translate

This is how every language here began, and how a gap is filled after it. Any
capable language model will do; none is required, and no model or key ships
with the project for it.

1. **Build a glossary first.** List the game's terms in your language: the
   conditions, abilities, skills, damage types, classes, "saving throw",
   "spell slot", "hit points", "Game Master", "campaign", "table", "workshop".
   Take them from the official SRD in your language where one exists, else
   from the words already in your catalog and rulebook. Give the glossary to
   the model with every request, so it says "saving throw" the same way on
   every screen.
2. **Send the lines in chunks** of a few hundred, as JSON, and ask for the
   same JSON back with only the values translated. Tell the model the rules
   above: keys unchanged, every `{placeholder}` kept, the plural forms your
   language needs, no em dashes, short labels kept short (a button has the
   room of its English word, give or take).
3. **Keep the people's lines.** When your language already has a
   translator's lines, translate only the keys that are missing and leave
   theirs untouched. A machine line never replaces a person's.
4. **Check before you merge the chunks.** Parse each chunk, compare its keys
   with the English you sent, and check the placeholders; then run the test
   above. A chunk that fails is sent again, not patched by hand.
5. **Read what you can.** Open the screens you use most and read them in
   your language. Labels that read wrong out of context (a verb taken for a
   noun, "Save" as a saving throw on a save button) are the usual mistakes.
6. **Say it was machine-made** in the pull request, and which parts a person
   read. The language's notes in [LICENSES.md](LICENSES.md) record it too.

The same steps work for the rulebook and the name tables.

## The rulebook

The rulebook at `/rulebook` is the SRD 5.1, released by Wizards of the Coast
under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/legalcode),
which allows translation as long as the attribution travels with it.

- **Where an official translation exists**, the book is that print, not a
  new translation. French, Spanish and German are Wizards' own PDFs, read by
  `scripts/import-srd-rulebook-fr.mjs`, `-es.mjs` and `-de.mjs`. Check
  [Wizards' SRD page](https://dnd.wizards.com/resources/systems-reference-document)
  for your language before translating; an official print also decides the
  game's terms in your catalog and name tables.
- **Where none exists** (Chinese, Turkish, Russian), the book translates the
  bundled English one, `src/lib/rulebook/srd-5.1.json`, page by page.
- **Same pages, same ids, same order.** Every translated book binds its pages
  under the English book's page ids, so links, bookmarks and the quick links
  hold in every language. A page your book lacks shows the English page in
  its place.
- **Keep the English anchors.** A translated heading that something links to
  carries its English anchor in braces: `## Couverture {#cover}`. A sidebar's
  bold title does the same: `**Скрытность {#hiding}**`. Without it the
  heading's anchor comes from your words, and the links to it break.
- **Search** stems the book in its own language with the
  [Snowball](https://snowballstem.org/) stemmer where Snowball has one;
  Chinese is matched by substring instead.
- **Attribution.** The book's last page keeps the SRD's legal notice: the
  official print's own, or for your translation Wizards' attribution
  statement (in English, or in your language after the English). Add your
  book to [LICENSES.md](LICENSES.md) and the attribution to the licenses
  page (`src/app/licenses/page.tsx`), as the other languages are.

Run `npx vitest run scripts/test-rulebook.mjs` after any change to a book.

## Names of game things

`src/lib/content/names-<code>.json` (`names-<code>.ts` for French and German) maps the English id of a spell, class,
species, background, item or monster to its name in your language:

```json
{ "spells": { "acid-arrow": "...", "aid": "..." }, "classes": { "wizard": "..." } }
```

The engine always keeps the English id; only what a reader sees changes. A
thing your table does not name reads English. Use the official SRD's names
where there is one; the rulebook's page titles and the catalog should say
the same name for the same spell.

## Playing in your language

The interface language and the table language are two settings:

- **The interface language** is each reader's own, under
  **Settings > Language**. "Automatic" follows the browser, after the
  server's own language if its admin set one.
- **The table language** is the campaign's: the AI GM narrates and writes
  every line of the story in it. A table can play in any language the
  server's word stemmer reads (`TABLE_LANGUAGES` in
  `src/lib/schemas/game-settings-options.ts`), including some the menus do
  not have yet. A non-English table also needs a multilingual embedding
  model for its long-story memory; see [the engines](engines.md) and
  [storage](storage.md).

Players at one table can read different languages. A player whose menus are
in another language than the table's reads what the GM narrates and what the
other players say in their own, with the original one tap away, and may write
in it: their line is put into the table's language for the GM and the engine.

- The table's language stays the only one the story is kept in. A translation
  is a view, made once per language and message by the table's utility model
  (or its storyteller), and never read by the GM, the memory or the rules.
- Names of characters, people and places stay as the table writes them, so
  they match the sheets and the map. Spells take their name in the reader's
  menus.
- It happens by itself on a model that costs the host nothing. On a paid
  model the host turns it on under **Table settings > World**, where the
  switch appears once someone at the table reads another language.
- Read-aloud, whispers, side chat, recaps, quests, handouts and the journal
  stay in the table's language.
- Chinese works for reading and writing this way, although no table can have
  it as its own language yet.

The GM's own instructions to the model stay in English, whatever the table
plays in: models follow English instructions best, and are told which
language to write. Nothing about a translation changes them.

## Adding a new language

Open an issue or a discussion first if you want help; a maintainer can wire
the language in and run the first machine pass, and you correct it after.
To do it yourself, follow the last language added (Russian, commit
`a7013bb2e`); searching the code for `"ru"`, `ru-catalog` and `russian`
finds every place. In short:

1. **The catalog.** `src/lib/i18n/<code>.json` with every key `fr.json` has,
   machine-translated as above, and `src/lib/i18n/<code>-catalog.ts` beside
   it, which installs it on the server.
2. **The wiring.** The language code in `LOCALES` (`translate.ts`), its
   loader in `catalog-loader.ts`, its catalog imported where the others are
   (`src/lib/request-locale.ts`, `src/app/layout.tsx`, `src/instrumentation.ts`),
   its date and number tag in `LOCALE_TAGS` (`src/lib/messages-logic.ts`),
   its button with its own name in `src/app/settings/LanguageSection.tsx`
   and its flag in `src/components/ui/LanguageFlag.tsx`. If it is a table
   language, map it in `LOCALE_OF_LANGUAGE` (`src/lib/i18n/locale.ts`).
   Once the catalog carries the character builder's lines, add it to
   `builderSpeaks` (`translate.ts`) so the builder reads it too.
3. **The rulebook and the names**, as above, added to `books` and
   `INDEX_LANGUAGE` in `src/lib/rulebook/book.ts`.
4. **The licenses.** Your book's attribution on the licenses page and an
   entry in [LICENSES.md](LICENSES.md) saying what is official, what was
   translated by a person, and what by a machine.
5. **The tests.** Add the language to `scripts/test-i18n-gettext.mjs` and
   `scripts/test-rulebook.mjs` where the others are, and to the browser
   scenarios `141-rulebook-language` and `142-interface-language`. Run the
   [checks](../.github/CONTRIBUTING.md#the-checks).
6. **The apps.** A matching pull request in
   [open-game-master-client](https://github.com/Lebbitheplow/open-game-master-client)
   adds the language to `src/renderer/shell-language.ts` (its lines must
   match your catalog's where the keys are the same), its flag, and a font
   subset if your script is not Latin.
7. **The credits.** Add your row to the README's
   [translators](../README.md#translators) table.

## When you write new English

Every contributor writes English; nobody has to translate their own feature.

- Put every line a reader sees through `t()` (`const t = useT()` in a
  component, `requestT(request)` in a route), with the whole sentence as
  the key and `{placeholders}` for what changes. Never build a sentence
  from fragments, and never hand a dotted id such as `builder.title` to
  `t()`: the key is what an untranslated screen shows.
- Plurals go through `useTp()`: `tp("{count} item", "{count} items", { count })`.
- A word with two meanings gets a `context`.
- Add your new lines to every catalog (a machine translation is fine, and
  is what most pull requests here do), or to none, and they read English
  until a translation pass fills them. A line in `fr.json` that another
  catalog lacks fails the tests.
- `scripts/test-untranslated-text.mjs` fails when a screen or a route's
  error shows English outside `t()`. What was already untranslated is
  listed in `scripts/untranslated-text.json`, which only shrinks: when you
  translate one of those lines, run
  `node scripts/shrink-untranslated-text.mjs` and commit the shorter list.
