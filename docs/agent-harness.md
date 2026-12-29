# Agent programs: Claude Code, Codex, opencode, Grok Build, Pi

Open Game Master can use an agent program you already have, signed in
on the server's computer, in two ways:

1. **As the storyteller.** The server starts the program for each GM turn
   and it narrates the table on its own sign-in and plan.
2. **As your own assistant.** Your Claude Code, Codex or other MCP client
   connects to the server and acts as you: reads your campaigns, plays your
   character, or runs a table where you hold the GM seat.

Neither way ever asks for, reads or stores the program's password or key.

## The storyteller

The guided setup (**Admin > Guided setup**, and the first thing a fresh server
shows its admin) walks this as its first question, with the same cards and the
install and sign-in commands to copy. By hand: open **Admin > Agent program**. Each program has a card saying whether it
is installed on this computer, signed in, and how well it is locked down.
Pick one, choose a story model and a cheaper bookkeeping model, save, then
press **Test the table**: one tiny real turn that checks the program starts,
connects to the rules engine, calls a rule, uses its answer and streams its
reply. Switch on **Narrate new campaigns with it**, or pick "The server's
agent" in a campaign's Setup tab.

### What it can and cannot do

The program is started with **none of its own tools**. No shell, no files,
no web, none of your own MCP servers, settings, hooks or CLAUDE.md. Its only
tools are the GM's tools for the turn it is narrating, served by the
server's own MCP endpoint on a token that works from this computer only and
dies with the turn. Every call goes through the same GM loop as the built-in
storyteller, so the server rolls the dice, the per-turn caps apply, a
physical-dice roll parks the turn, and the narration guard checks its prose.
The program never sees the server's database key or any provider key.

| Program | How it is started | Its own tools |
| --- | --- | --- |
| Claude Code | `claude -p`, stream JSON | removed (`--tools ""`), checked every turn |
| opencode 2.x | `opencode serve`, HTTP | removed (deny-all agent, checked before every run); its own config folder, with only your providers and default model carried over; each run's session deleted from opencode's session list (below); checked on 2.0.27 |
| Codex | `codex app-server`, JSON-RPC | boxed in: shell, web search, image viewer, sub-agents, goals, clock, plugins and skills off, read-only, approvals refused; ODM's tools offered directly rather than through its code runner; its patch tool, an ask-the-user tool (answered empty) and three readers of ODM's own MCP resources have no switch. Each run gets its own Codex home linking only your sign-in and config, so your `AGENTS.md` and skills stay out, and Codex's stores go with the run; checked on 0.162.1. A setting the installed Codex no longer recognises is named on the admin card |
| Grok Build | `grok agent stdio`, ACP | boxed in: dontAsk, only ODM tools allowed |
| Pi | `pi --mode rpc`, JSON lines | removed: an allowlist of ODM's tools only (`--tools mcp__odm__*`), extensions but its MCP support, skills, prompt templates, themes, context files and your own MCP servers off; a run whose tool list holds anything else is stopped; the token reaches it by environment variable only; checked on 1.5.2 |

Codex, Grok Build and Pi show **(untested)** until a Test the table run
passes on your machine.

### The Antigravity CLI: not supported

The Antigravity CLI (`agy`) can be run, but Open Game Master does not support,
test or recommend it. It loads at most 20,000 tokens of tool definitions and
drops the largest first, so it cannot hold the table's full tool set (about
28K): pc_attack, request_roll and start_encounter are among the first to go.
It is played on the compact tool set instead, served only the tools each call
offers and started again when those change mid-turn, and fights and other
rules may not run properly. The admin page and the guided setup leave it off
their lists; **Add it anyway** shows it, with a warning.

Its lockdown: each run brings its own custom agent with Antigravity's default
prompt and built-in tools excluded (`excludeDefaultComponents`), none of your
skills, rules, plugins, subagents or MCP servers (`inheritCustomizations:
false`), and ODM's server as its only one; settings for that run alone deny
commands, files and web reads, and deny by name every built-in tool that could
reach past the table, and allow only ODM's tools. Signed in, agy lists its 60
built-in tools at startup even with its defaults excluded, so a run that
reports any tool beyond those 60 is stopped before its turn, and a tool step
for anything but ODM's tools stops the run. Built against 1.5.12 and
run signed in by a contributor, not by the maintainers.

It signs in with a Google account: run `agy` once as the user the server runs
as (on a machine with no browser it prints a link and takes the code back). A
Gemini API key works too, with `"modelProvider": "gemini"` in
`~/.gemini/antigravity-cli/settings.json` and `GEMINI_API_KEY` set for the
server. It is not on npm, so the Docker image's `AGENT_PROGRAMS` cannot install
it.

opencode keeps every session, transcript included, in its own store
(`opencode.db` in its data folder, `~/.local/share/opencode` on Linux, or
wherever `OPENCODE_DB` points). Each run deletes its session when it ends,
and the next run deletes any that a stopped opencode or a stopped server
left behind, which takes them off opencode's session list. Some traces
stay: opencode lists each run's temp folder among its projects (and keeps
an empty folder for it under `shell/` in its data folder), with no way to
remove one, and the database file can keep the text of deleted sessions in
pages SQLite has freed but not yet reused. The admin card's check leaves a
project entry the same way.

### Pictures

A program's own image tool (Codex, Grok Build) is offered to the tables
only after **Paint a test picture** makes one real image here. The test
paints the way a table does: a landscape location map, through the same
picture door and queue a campaign uses, then checks the saved file. It
also reports the campaigns: which already paint with the program, which
keep a working backend of their own, and which are stuck on one that
cannot paint (a ComfyUI that is not running, usually because the campaign
was made before pictures were set up). **Paint the tables' pictures with
it** then switches the program on, makes it the default for new
campaigns, and moves the stuck ones onto it, with their area maps back
on. A campaign on a backend that works is never moved. The same rescue
runs whenever the admin panel saves a change to pictures.

Without the program's pictures, pictures come from your image backend
(ComfyUI, an OpenAI key) as before, and with none the tables use their
painted placeholders. A picture that fails says why under its
placeholder, in the program's own words when it answered without one.
Claude Code and opencode cannot paint.

### Where it runs

- **A server started with npm or systemd:** yes. The program is found even
  when the server does not have your shell's `PATH`; set **Path to the
  program** if it lives somewhere unusual.
- **The Docker image:** only with the program installed inside the
  container; a container cannot start programs on its host. Build the image
  with `AGENT_PROGRAMS=@openai/codex` in `.env` (`docker compose up -d
  --build`; `@anthropic-ai/claude-code` and `@opencode/cli` work the same way;
  npm's `opencode-ai` is opencode 1.x, which is not supported),
  then sign in once with `docker compose exec open-dungeon-master codex login
  --device-auth`. The sign-in lives in the `odm-home` volume and survives
  updates. The image carries the system CA store for this: Codex is a native
  binary and cannot use Node's bundled roots.
- **The desktop app:** yes, from **Story AI > An agent you already have**,
  except the Flatpak build, whose sandbox cannot start other programs.
- **The Android app:** no.

### Who pays

The turns use the admin's own plan (or API key, if the program is signed in
with one). **Who may use it** decides whether every campaign on the server
may, or only campaigns an administrator leads. The admin page shows the
plan's usage when the program reports it.

Claude Code writes the email address of the account it is signed in with
into the first message of every turn it sends. To keep it out, sign the
program in with a token instead: run `claude setup-token` once, then start
the server with `CLAUDE_CODE_OAUTH_TOKEN` set to that token and
`CLAUDE_CONFIG_DIR` pointing at an empty folder of its own (the address
comes from the account details Claude Code keeps in its usual config
folder). Both are passed to the program.

Environment knobs: `HARNESS_MCP_URL` (when the server listens somewhere
other than `127.0.0.1:$PORT`), `HARNESS_CONTEXT` (the context window turns
are packed against; default 128K).

## Your own agent

Open **Settings > Connected agents** (or the guided setup's last question),
name the connection, tick what it may do (read, play, characters, campaigns,
Game Master), optionally limit it to one campaign, pick your program and
copy its one line. The token is shown once. The panel then watches for the
agent's first call and says when it arrives, so you know the line worked.

Every tool is a web route called as you, so the agent can do exactly what
you can do in the browser and nothing more. It can never change backend
URLs or keys, accounts, passwords, the admin panel, backups or raw sheets.
Revoke it any time; changing your password disconnects every agent.

A player agent levels its character the way the level-up dialog does.
`odm_level_up_options` (read) says whether the next level is earned, what
hit points it adds, and every pick it opens, by the names to send back:
improvements, subclass, expertise, fighting styles and invocations, spells.
`odm_level_up` (play) sends those picks, and the server builds the level
from them, refusing an unearned level or an illegal pick with the reason.
A pick left out stays owed, and the next read lists it.

A Game Master agent (the Game Master scope, at a table where you hold the
GM seat) runs the same rules engine the AI storyteller does, on its rails.
`odm_dm_catalog` lists every engine action in one short index, or one
category's; asked for an action by `name` (or up to five by `names`), it
returns that action's fields whole: kind, required, options and what the
server does with each. Checks, saves, attacks and damage a character rolls
are all `request_roll`. `odm_get_table_sheets` reads the table's sheets
whole, as the party panel shows them: scores, saves, skills, gear,
features, spells and slots, resources and effects, with the numbers the
sheet works out (modifiers, save and skill bonuses, proficiency bonus,
passives, spell DC). `odm_dm_invoke` and `odm_dm_narrate` take a
`requestId`: sent again after a lost reply, the same call under the same
`requestId` returns the first answer instead of running twice. A refusal
frees the `requestId`; a new call takes a new one.

### Drafting into your workshop

With the campaigns scope, your agent can draft into a workshop you own,
through the same routes and checks as the workshop's editors
(`src/lib/agents/authoring-tools.ts`):

| Tool | What it saves | Through |
|---|---|---|
| `odm_draft_monster` | A creature in your bestiary (new, or `monsterId` to replace its block) | the bestiary editor's route and its stat-block check |
| `odm_draft_homebrew` | A spell, an item or a feat on your homebrew shelf (new, or `id`) | the homebrew route and its per-kind normalizers |
| `odm_draft_roll_table` | A roll table, in the tables editor's shorthand | the tables route and its loop and count checks |
| `odm_draft_lore` | A lore entry | the lore route |
| `odm_draft_world_entry` | A WorldForge entry of any of the world's types | the WorldForge route |
| `odm_draft_world_link` | A link between two WorldForge entries (new, or `id`) | the world's route, as a row operation |
| `odm_draft_world_event` | An event on the world's Timeline (new, or `id`) | the world's route, as a row operation |

`odm_workshop_drafts` (read) lists what a workshop holds of each kind, in
the shape those tools send, and the world's types for a new WorldForge
entry. `what: links` lists the world's links, each end by ref and name, and
`what: events` its Timeline with the calendars a year may count in; `about`
(an entry's ref) narrows either to the rows that touch that entry. Each row
carries a `base`, which an update sends back.

The rules every call keeps:

- **Only your workshops.** Every call names a `workshopId`, and it is
  refused before any route runs unless that workshop is yours. A table is
  play, not prep, and is refused too, as is a connection limited to one
  campaign.
- **The editors' refusals.** Nothing is checked a second way: a weapon or
  an attack whose dice the engine cannot roll, a name a published entry
  already holds, a list past its cap, a roll table that would roll back onto
  itself, a lore body past its limit are refused exactly as the editor
  refuses them.
- **Names a picker would offer.** The editors offer some fields only as
  picks, so their routes take what they are sent; an agent has no picker,
  so those names are checked against the same catalogs before the route
  runs (`src/lib/agents/authoring-catalog-logic.ts`): an attack's damage
  type, a spell's school and the classes that learn it, a WorldForge
  entry's type, a lore entry's category, and what a roll table row names
  (`@monster:`, `@item:`, `@table:`, `@npc:`, `@lore:`), which must be in
  your bestiary, shelf, workshop or the books. A miss is refused with
  `retry: true`, the `field`, and the names that would do. Free text the
  editors keep free (a condition immunity, a resistance note) stays free.
- **A link or an event the world would drop.** The world's route reads
  each row through a floor that leaves out what it cannot read and says
  nothing: a link whose end is no entry of the world, a row past the
  world's cap. The editor never sends one, because it picks from the
  world's entries. An agent's call is checked first
  (`src/lib/agents/authoring-world-logic.ts`): both ends of a link and
  every entry an event names must be entries of this world, an event's
  calendar one of its calendars, and a link the world already holds (said
  from either end, for the labels that read back) is refused with its id.
  An update keeps the fields it does not send. A row another author changed
  since it was read is refused by its `base`, which a shared workshop
  requires.
- **A draft, marked, never published.** A spell, item, feat or creature
  carries an AI-draft mark in its data (`provenance: {origin: "drafted",
  ai: true}`, the per-entry provenance shape), a roll table its own flag,
  a lore or WorldForge entry the `ai-draft` tag. Each shows as **AI draft**
  where it is listed, and a later save from the editor keeps the mark. A
  new lore entry is the GM's alone, and a WorldForge entry is saved as a
  draft rather than canon, so the storyteller does not treat it as
  established until you make it so. A Timeline event is saved as a draft
  the same way, and one you had made canon is a draft again after a tool
  changes it. A link has no draft state: it is part of the workshop's world
  once saved, and its answer says so instead of `aiDrafted`. No tool
  shares, exports or publishes.
- **Answers an agent acts on.** A save answers `{saved: {kind, id, name},
  aiDrafted: true, published: false}`. A refusal answers `{error, retry:
  true}` (fix the call: the field, when the editor named one, is in
  `field`), `{error, refused: "rules"}` (not yours, not found) or `{error,
  refused: "limit"}`, with `saved: null`.

### Signing in with OAuth (Claude custom connectors and other apps)

An app that adds an MCP server by its address alone, such as a custom
connector in Claude (claude.ai and the Claude apps), signs in with OAuth
instead of a pasted token. Give it `<public-url>/api/mcp`. It finds where to
sign in from that endpoint's 401 and sends you to this server's **Connect an
app** page. There you sign in if you are not already, see the app's name and
the site it returns to, tick what it may do and pick a campaign, as in
Settings > Connected agents, and approve. The page starts with only reading
and playing ticked, even when the app asked for everything, so Game Master
powers are never handed over by one click. Settings > Connected agents
shows the address to give such an app. The app then holds a connection
like any other: it is listed in Settings > Connected agents under the app's
name, and Revoke, the connection's 90 days, a password change or deleting
the account end it there and then. Connecting the same app again replaces
its old connection. The app never sees a fixed token, and none passes
through a chat.

The server needs an https address the app can reach (its public URL, or
`APP_PUBLIC_URL`); a device world's assistant link carries a fixed token
and does not take part. Set the public URL behind a tunnel or a reverse
proxy: the metadata's addresses and the issuer come from it, and without it
they come from the request's host headers, which an app checks against the
address it was given. What the server offers, for anyone writing a client
or checking one:

- Resource metadata (RFC 9728) at
  `/.well-known/oauth-protected-resource/api/mcp`, named in the endpoint's
  `WWW-Authenticate` header, and at `/.well-known/oauth-protected-resource`.
- Authorization server metadata (RFC 8414) at
  `/.well-known/oauth-authorization-server`. The issuer is the server's
  public origin.
- Dynamic client registration (RFC 7591) at `/api/oauth/register`, open as
  the MCP spec expects. Redirect addresses are https, or http to
  127.0.0.1, localhost or [::1]. A client that asks for
  `client_secret_basic` or `client_secret_post` gets a secret; one that asks
  for `none` is public and relies on PKCE.
- Authorization code with PKCE (S256 only) at `/api/oauth/authorize`, with
  the `resource` parameter (RFC 8707) checked against `/api/mcp`. Scopes
  are the connection's own: `read`, `play`, `characters`, `campaigns` and
  `dm`, with `read play` when none are asked for. The player can approve
  fewer than the app asked for, never more.
- Tokens at `/api/oauth/token`: access tokens (`odmo_`) last an hour,
  refresh tokens (`odmr_`) last as long as the connection and are spent on
  use. A code traded twice ends the connection it made, and so does a
  refresh token traded twice: one of the two holding it is a thief.
- Revocation (RFC 7009) at `/api/oauth/revoke` ends the whole connection.

Tokens are kept only as hashes. Registered apps, waiting sign-ins and codes
are capped so open registration cannot fill the database or memory, one
address may register 60 apps an hour, and a server restart forgets
sign-ins still waiting, which costs one more click.

For a connected player agent that should wake when its character has a
decision, see [Player webhooks](player-webhooks.md). This opt-in server
feature includes a Codex receiver on the player's computer. Other clients
need their own wake adapter; an MCP connection alone does not start turns.

Live check (spends a little of the plan):
`HARNESS=claude HARNESS_MODEL=haiku node scripts/smoke-harness.mjs`.
