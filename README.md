<div align="center">

<img src="docs/banner.png" alt="Open Game Master" width="100%">

<br>

[![Docker pulls](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/docker-pulls.svg)](https://hub.docker.com/r/lebbi/open-game-master)
[![App downloads](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/app-downloads.svg)](https://github.com/Lebbitheplow/open-game-master-client/releases)
[![Server downloads](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/server-downloads.svg)](https://github.com/Lebbitheplow/open-game-master/releases)
[![Latest release](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/release.svg)](https://github.com/Lebbitheplow/open-game-master/releases/latest)
[![GitHub stars](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/stars.svg)](https://github.com/Lebbitheplow/open-game-master/stargazers)
[![Discord](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/discord.svg)](https://discord.gg/B2tQFr3TYD)

[![License: MIT](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/license.svg)](LICENSE)
[![Node 22+](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/node.svg)](package.json)
[![Ruleset: 5e SRD 5.1](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/ruleset.svg)](docs/rules-coverage.md)
[![Runs: fully on-device](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/runs.svg)](docs/install.md#requirements)
[![AI: local, API or CLI agent](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/ai.svg)](docs/install.md#requirements)
[![PRs welcome](https://raw.githubusercontent.com/Lebbitheplow/open-game-master/badges/prs.svg)](#)

</div>

**Open Game Master** runs multiplayer (and solo) 5e
campaigns with an AI Game Master, on your own machine. The narrator is whichever
AI you already have: **a local model** (llama.cpp, Ollama, LM Studio, vLLM), **an
API key** (OpenAI, OpenRouter, or any OpenAI-compatible endpoint), or **a CLI agent
you already pay for** (Codex, Grok Build, Claude Code, opencode, Pi), which narrates on
its own subscription with no API key handed over; Codex and Grok Build paint the
pictures too. The model is the creative mind
and narrator; a stack of server-side engines enforces the 5e rules for both the
players and the GM. **The narrator never owns the numbers**: dice, hit points, spell slots, conditions, and the death track are computed and
clamped by the backend, and the model changes game state only through tools the
server validates.

The AI drives the session, requesting rolls, starting encounters, and playing NPCs
and companions, following a secret story arc it regenerates as the campaign moves.

> [!TIP]
> **New here? Start with the [knowledge base](https://opengamemaster.com/guide/)
> on the website.** It covers choosing a setup, the
> [system requirements](https://opengamemaster.com/guide/start/system-requirements/),
> installing the desktop and Android apps or this server, playing, leading a table,
> running one as a human Game Master and every setting, and it is checked against
> each release. Most players never need a server: the
> [apps](https://opengamemaster.com/download/) host a world themselves. This README
> and [docs/](docs) are the reference for people running and changing the server.

<div align="center">

### Your turn, in cards

<img src="docs/screenshot-table.webp" alt="A fight in progress: the hand of action cards fanned out over the battle map's lower edge, from Longsword, Longbow, Unarmed and Cure Wounds to Hunter's Mark, Actions, Items and End turn, with the initiative portraits across the top, the chronicle on the left and the quest, combat tracker and party on the right" width="960">

<sub><i>A live session of <b>Embers of the Saltglass Coast</b>. Your hand holds every action the sheet allows, each card says what it rolls and what it costs, and the server does the rolling. The battle map, the turn order and the party sit around it.</i></sub>

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshot-battle-map.png" alt="The battle map enlarged: painted terrain, portrait tokens, the initiative strip and the fog shroud, with the chronicle beside it" width="460"><br><sub>The battle map, fogged and in initiative</sub></td>
<td width="50%" align="center"><img src="docs/screenshot-builder.png" alt="The character builder on the Abilities step: the six step names under their diamonds, the standard array placed across the six abilities with each final score, and Place them for a Cleric" width="460"><br><sub>The character builder, placing ability scores</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/screenshot-workshop.png" alt="The workshop hub: an XP budget for the party it is built for, and tiles for WorldForge, storyboard, party, battle maps, region, encounters, cast, factions, bestiary, homebrew, lore, tables, rules, plugin and share" width="460"><br><sub>The workshop, where prep lives</sub></td>
<td width="50%" align="center"><img src="docs/screenshot-map-studio.png" alt="The map studio: the tool rail, a painted stone chapel with its lights placed, and the layers, tileset and skin panels" width="460"><br><sub>The map studio: paint it, light it, put it on the table</sub></td>
</tr>
</table>

<img src="docs/screenshot-phone.png" alt="The same table on a phone: GM narration above the hand of cards, the turn order and the table's tab bar" width="240">

<sub><i>The same table on a phone. The apps compile these pages into native screens.</i></sub>

</div>

## What's in the box

<table>
<tr>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/tab-party.webp" width="56"><br>
<b>The multiplayer table</b><br>
<sub>Create a campaign, share an invite code, ready up in the lobby, and play in real time (SSE live updates) with a party lead who steers settings, rolls and turn order. Solo play runs the same engines.</sub>
</td>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/ui-ai.webp" width="56"><br>
<b>Your AI Game Master, your choice</b><br>
<sub>A local model (llama.cpp, Ollama, LM Studio, vLLM; Qwen4-35B-A3B on a 16 GB gaming card), an API key (OpenAI, OpenRouter, any OpenAI-compatible endpoint with tool calling), or a CLI agent subscription you already have: Codex or Grok Build, which also paint the pictures, Claude Code, opencode or Pi. Whichever narrates, it makes the creative calls and never states a roll or edits its own numbers.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/system-rules.webp" width="56"><br>
<b>Server-enforced 5e rules</b><br>
<sub>Initiative and action economy, server-resolved attacks and crits, spell slots and upcasting, the full condition table, short/long rests, AC and progression — all clamped and audit-logged.</sub>
</td>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/tab-story.webp" width="56"><br>
<b>Secret story arc &amp; maps</b><br>
<sub>A hidden spine (premise, stakes, antagonist, ordered beats) refreshed as chapters close and editable a beat at a time, a live quest log, rolling-summary memory, and procedural fog-of-war battle maps.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/tab-characters.webp" width="56"><br>
<b>Characters &amp; companions</b><br>
<sub>Structured SRD 5.1 sheets, 48 classes and 49 backgrounds, a guided creation wizard and level-up flow, and full AI companions with real sheets that auto-level with the party.</sub>
</td>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/ui-paint.webp" width="56"><br>
<b>Battle maps &amp; scene art</b><br>
<sub>Optional ComfyUI, an OpenAI key, or the Codex or Grok Build agent that narrates paints character portraits, inline scene art and location maps; battle maps draw themselves with per-character line of sight. Missing? It fails soft to a placeholder.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/ui-lock.webp" width="56"><br>
<b>On-device &amp; encrypted</b><br>
<sub>All state lives in a local SQLite database, encrypted at rest. No accounts in the cloud, no telemetry — username/password auth (optional Discord), with an admin panel and undoable audit log.</sub>
</td>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/tab-session.webp" width="56"><br>
<b>Session tools</b><br>
<sub>Live voice chat with proximity rules and side rooms, dynamic ambience and music, private whispers and side chats, a 3D dice tray plus physical and Pixels Bluetooth dice, TTS narration, push-to-talk, and an installable PWA layout.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/tab-dm.webp" width="56"><br>
<b>Run the table yourself</b><br>
<sub>A human-GM mode where a person narrates (usually over the voice chat) and the app keeps sheets, dice, maps and the record straight, with a GM console, story-beat capture, and an assisted mode that delegates monsters, read-alouds or a covered absence to the AI.</sub>
</td>
<td width="50%" valign="top" align="center">
<img src="public/assets/icons/glyph/system-world.webp" width="56"><br>
<b>Workshop prep space</b><br>
<sub>Author maps in a graphical terrain editor, bosses with derived CR, NPCs, encounters, classes and subclasses of your own, roll tables, lore and storyboards outside any campaign, then import them into new campaigns; workshops, campaigns, characters and individual assets all clone.</sub>
</td>
</tr>
</table>

## How it works

- **The engines own the rules.** The model narrates and makes creative calls, but
  it can only touch game state through server tools that are clamped, audit-logged,
  and published live to every player. It treats player messages as intent, not
  outcome.
- **The AI drives the table.** It asks the server for rolls, starts and runs combat,
  plays NPCs and AI companions, moves the party, and decides when to spotlight
  specific players for input.
- **It follows a secret story arc.** Every campaign gets a hidden spine that
  advances as chapters close; player-safe pieces surface as the quest log.

The fifty-odd engines behind this: [docs/engines.md](docs/engines.md). What is
enforced and what is guidance: [docs/rules-coverage.md](docs/rules-coverage.md).

## Quick start

You need **Node 22.18+, 24 or 26+** (or Docker) and **a storyteller**: a local
model server (llama.cpp recommended; Ollama, LM Studio and vLLM also work), an
API key (OpenAI, OpenRouter or any OpenAI-compatible provider), or a CLI agent you
already pay for (Codex, Grok Build, Claude Code, opencode, Pi). Pictures and voice are
optional.

The two simplest storytellers: a **ChatGPT Plus** or **SuperGrok** plan, whose Codex
or Grok Build agent narrates and paints the pictures on one subscription, signed in
on the server's computer; or a **gaming PC with a 16 GB graphics card** running
Qwen4-35B-A3B, free and private.

A local model needs **at least 16 GB of graphics memory**. A 16 GB card (a GeForce
RTX 4060 Ti 16 GB, 4070 Ti Super, 4080, 5060 Ti 16 GB, 5070 Ti or 5080, or a Radeon
RX 7600 XT, 7800 XT, 9060 XT 16 GB or 9070) runs **Qwen4-35B-A3B** at UD-IQ2_XXS
whole on the card, the pick for that card (gpt-oss-20b also works there), and about
28 GB runs the recommended Qwen3.6-35B-A3B
([what each size of card runs](docs/text-backends.md#hardware-for-a-local-model),
and the [system requirements](https://opengamemaster.com/guide/start/system-requirements/)).
On a Mac, the 16 GB tier wants 24 GB or more of unified memory, since macOS shares it.
Use the latest llama.cpp release: the CUDA build for NVIDIA, the Vulkan build for
AMD (ROCm also works on supported cards) and Intel Arc, the macOS build on Apple
silicon ([the 16 GB command](docs/text-backends.md#the-16-gb-tier-qwen4-35b-a3b)).
Below 16 GB a local model is not supported; use an API key, an agent program or
a human Game Master. Run it on llama.cpp. **The storyteller needs a context
window of at least 64K tokens to play the full rules; smaller windows are not
supported** (`llama-server -c 65536`, the window the default storyteller runs
at). The guided setup's **Test backend** reads the window a server runs
([what each size plays](docs/text-backends.md#context-window)). Hosted models
and agent programs have far more.

```bash
git clone --depth 1 -b stable https://github.com/Lebbitheplow/open-game-master.git
cd open-game-master
npm install
npm run setup        # database key, content pack, memory model, production build
npm run start:lan    # 0.0.0.0:3005 so your party can reach it on the LAN
```

The server prints a link with a one-time setup code. Open it on the same
computer, create the admin account, and the **guided setup** finds what is
running on the machine and walks through the storyteller, pictures, voice,
players and your own agent, one question at a time.

With Docker instead, in a folder of its own:

```bash
mkdir open-game-master && cd open-game-master
curl -O https://raw.githubusercontent.com/Lebbitheplow/open-game-master/stable/docker-compose.yml
docker compose up -d
docker compose logs         # open the setup link it prints
```

The link creates the admin account and starts the same guided setup
([Run with Docker](docs/docker.md): Windows, your model server, backing up the key).

Both follow the stable releases. To run the newest beta instead (a GitHub
pre-release, promoted to stable unchanged once it holds up), switch Docker to the
`beta` image in the same folder:

```bash
echo "ODM_IMAGE=lebbi/open-game-master" >> .env
echo "ODM_IMAGE_TAG=beta" >> .env
docker compose pull && docker compose up -d   # run again to update
```

From a clone, check out the beta's tag instead. The
[beta channel](https://opengamemaster.com/download/#beta) on opengamemaster.com
links the current beta's release archive and content pack, and says when there is
none because the newest release is stable. How the channels work and how a beta
becomes stable: [docs/releases.md](docs/releases.md).

## Documentation

Playing, hosting from the apps, leading a table and every setting are in the
**[knowledge base](https://opengamemaster.com/guide/)** on opengamemaster.com,
with a [FAQ](https://opengamemaster.com/guide/reference/faq/) and
[what changed in each release](https://opengamemaster.com/guide/reference/whats-new/).
The documents below are the server's own reference.

- **Getting started**
  - [Install and first run](docs/install.md): requirements, the guided setup, setup by hand, the first admin account, the content pack, tests
  - [Run with Docker](docs/docker.md): the image, reaching AI services on the host, volumes and maintenance, publishing
  - [Backups and moving to another server](docs/backup-restore.md)
  - [Releases and update channels](docs/releases.md): stable, the nightly betas, and how a beta is promoted
- **The storyteller**
  - [Text backends](docs/text-backends.md): the recommended GM model and its settings, the hardware each model needs (16 GB and Qwen4-35B-A3B or gpt-oss-20b at the least, the BC-250), Ollama, choosing a model (the models.dev catalog, no model named in code), OpenAI and other APIs, long-story memory
  - [Agent programs as the GM](docs/agent-harness.md): Claude Code, Codex, opencode, Grok Build and Pi on their own sign-in
- **Pictures, voice and sound**
  - [Setting up pictures, narration and dictation](docs/media-setup.md): ComfyUI, an OpenAI key, Kokoro, Whisper
  - [Image generation](docs/image-generation.md): the image models, measured hardware, AMD GPUs
  - [Voice chat and dice](docs/voice-and-dice.md): live voice with turn-taking and proximity; server, digital and physical dice, Pixels Bluetooth dice
- **Running a server**
  - [Settings, admin panel and sign-in](docs/server-admin.md): which setting wins, the admin panel, Discord sign-in
  - [Configuration reference](docs/configuration.md): every environment variable, phones, sharing a server, ambience
  - [Storage and the single-writer rule](docs/storage.md): the encrypted database, one process per database, changing the embedding model
  - [Player agents and webhooks](docs/player-webhooks.md): a player's own agent, woken on its turn
  - [Multiple characters per player](docs/multi-character-players.md)
- **Content and worlds**
  - [Campaign plugins (world packs)](docs/worlds.md): renaming the rules into a setting, the registry, building a pack in the workshop
  - [Workshop portability](docs/workshop-portability.md): bundles, imports and shared workshops
  - [The content pack](docs/content.md) and [licenses](docs/LICENSES.md)
- **Addons**
  - [Addons](docs/addons.md): installing from the audited list, permissions, where addons run
  - [Writing an addon](docs/addons/authoring.md), [the extension points](docs/addons/extension-points.md) and [the catalog guidelines](docs/addons/guidelines.md)
  - [Working on the addon framework](docs/addons/framework.md): the code map, the rules it keeps, how to add a field, a message or an extension point
- **How it works**
  - [The engines](docs/engines.md): combat, sheets, world simulation, narrative, memory, AI integration, the human GM and the workshop
  - [Rules coverage](docs/rules-coverage.md): what is enforced, what is guidance, what is out of scope
  - [Roadmap](docs/ROADMAP.md)
- **Contributing**
  - [Contributing guide](.github/CONTRIBUTING.md): the conventions, the checks, a new DM tool, route or test suite, and what a pull request carries
  - [Translating](docs/translation.md): the machine translation and the English fallback, correcting a line, the SRD rulebook in your language, adding a new language

## Building appearance themes

For palettes, painted borders, materials, registration and disposable preview
checks, see [Build an appearance theme](docs/appearance-themes.md). The guide
uses Ancient Woodland as a worked example and includes the commands needed to
validate a new theme without live campaign data.

## Community credits

The people below translated the game into their language or built an addon
for it. Thank you.

### Translators

Each language began as a machine translation of the English and was
corrected or completed by the people listed here. Anyone can
[translate or correct a language](docs/translation.md); add your row to this
table with your first translation.

| Language | Translator | What they translated |
|---|---|---|
| Français (French) | Björn Kruggel ([@bkruggel](https://github.com/bkruggel)) | The interface, the official French SRD 5.1 rulebook, names and item descriptions, the starter one-shot |
| Deutsch (German) | [@Bjark1997](https://github.com/Bjark1997) | The interface: the character builder, the calendar, skill checks and equipment, the GM walkthrough |
| 简体中文 (Simplified Chinese) | [@dgluz948-dotcom](https://github.com/dgluz948-dotcom) | The interface and the SRD 5.1 rulebook |
| Türkçe (Turkish) | [@ugurozturk](https://github.com/ugurozturk) | The interface, and the rulebook's core rules, conditions and most common spells |
| Русский (Russian) | [@pukelis](https://github.com/pukelis) | The interface, the whole SRD 5.1 rulebook, names, creature descriptions, the legal pages |

Spanish has no translator yet: its interface is a machine translation and
its rulebook is Wizards of the Coast's official Spanish SRD 5.1.

### Addon creators

Addons are their creators' own projects, each kept in its creator's GitHub
repository and audited before it joins the downloader list under
**Admin > Addons**. Their repositories are the place to follow, star and
support their work; the app credits each one wherever what it adds appears,
and on the licenses page. Anyone can [write an addon](docs/addons/authoring.md)
and [submit it to the list](docs/addons/guidelines.md#submitting-an-addon).

<!-- addon-creators:start -->
| Addon | Creator | Repository | What it adds |
|---|---|---|---|
| Isometric Tabletop | Laurent Sparks ([@laurentsparks-art](https://github.com/laurentsparks-art)) | [laurentsparks-art/isometric-tabletop](https://github.com/laurentsparks-art/isometric-tabletop) | Board view: Isometric |
<!-- addon-creators:end -->

## Credits and licenses

**The application is [MIT licensed](LICENSE). Third-party and unofficial campaign
content is not included with this repository and is not covered by the MIT license.**
Community world packs are installed at runtime into the gitignored `data/worlds/`
directory. They are the work of their own authors, distributed by whoever
publishes them, and are neither shipped nor vetted by this project. A pack that
references an existing setting is an unofficial fan work with no affiliation with
or endorsement from that setting's rights holders, and the app labels it as such
wherever it appears. Only original works are bundled in this repository.

**The license covers the code, not the project's hosted services.** The apps'
named share addresses, room codes, voice relay and assistant links go through a
small broker on the project's own Cloudflare account. That account is kept for
the project's own releases, which sign their requests with a key the source does
not hold. A fork is welcome to all of the code and runs those services itself:
deploy [workers/tunnel-broker](workers/tunnel-broker) and
[workers/j-redirector](workers/j-redirector) on your own Cloudflare account, and
point your build at them (`ODM_ICE_BROKER_URL` for the server, the broker
address in the apps' `src/shared/broker.ts`, and the invite link domain in
`src/lib/share-link.ts`).

- The workshop's WorldForge tool is ported from WorldForge, the world-building
  app by Albert Ng (Smoebo), who licenses that code under MIT with the rest of
  the application. What came from it is listed in
  [docs/LICENSES.md](docs/LICENSES.md).
- Game rules data derives from the System Reference Document 5.1 by Wizards of the
  Coast LLC, licensed under CC-BY-4.0. See [docs/LICENSES.md](docs/LICENSES.md).
- Expanded options (the widely played subclasses, spells, feats and lineages that no
  open dataset carries) are original content: the mechanics are stated in our own
  wording, and no publisher's descriptive text is reproduced.

<sub>This project is not affiliated with, endorsed, or sponsored by Wizards of the Coast.</sub>
