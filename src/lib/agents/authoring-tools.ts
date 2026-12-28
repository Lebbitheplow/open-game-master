// Workshop authoring over MCP: a GM's own AI client (Claude Code, Codex, any
// MCP client connected under Settings > Connected agents) drafts a monster,
// a spell, an item, a feat, a roll table, a lore entry, a WorldForge entry,
// or a link or a timeline event of its world, into a workshop the GM owns.
//
// Each tool is the editor's own route, called as the GM
// (src/lib/agents/workbench.ts), so it runs the same zod schemas and the
// same refusals the editors run: a weapon whose dice the engine cannot roll,
// a name a published entry holds, a list past its cap, a roll table that
// loops. Nothing here checks a field a second time; the route is the
// contract. What the tools add is three things the routes leave to a form:
//   - scope: only a workshop the caller owns or co-authors (workshopRefusal),
//     checked on every call, before any route runs; a co-author drafts onto
//     the owner's shelf, as in the workshop's editors;
//   - in a shared workshop, the editors' turn-taking and save clash: an
//     entry another author has open is refused until they close it, and an
//     update names what it was written over (base), so the route refuses a
//     save over another author's newer one with the same 409 an editor gets;
//   - for a link or a timeline event, which the world's route reads through
//     a floor that drops what it cannot read without a word, the refusals
//     that floor leaves unsaid (authoring-world-logic.ts);
//   - the drafted-by-a-model provenance on whatever is saved
//     (src/lib/provenance/provenance-logic.ts; the ai-draft tag on a lore or
//     WorldForge entry, which keeps no data of its own), and the
//     draft state the record has (a WorldForge entry is saved as a draft, a
//     lore entry as the GM's alone), so nothing is published by a tool;
//   - answers in the retry-or-refused words an agent acts on
//     (authoring-logic.ts).

import { getCampaignById } from "@/lib/db/campaigns";
import { getLoreEntry, listLoreEntries } from "@/lib/db/lore";
import { worldView } from "@/lib/db/world-forge";
import { getHomebrew, isPublishedGearName, listHomebrew } from "@/lib/db/homebrew";
import { getNpcByName } from "@/lib/db/npcs";
import { listRollTables } from "@/lib/db/roll-tables";
import { resolveMonster } from "@/lib/bestiary";
import { DAMAGE_TYPES } from "@/lib/bestiary/kit";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { textKey } from "@/lib/language/text-logic";
import { parseRollTable } from "@/lib/dm/roll-table-logic";
import { CLASS_IDS, SPELL_SCHOOLS } from "@/app/workshop/homebrew/types";
import {
  loreCategoryProblem,
  monsterCatalogProblem,
  rowsCatalogProblem,
  spellCatalogProblem,
  worldTypeProblem,
  type RowRef,
} from "@/lib/agents/authoring-catalog-logic";
import { draftedProvenance, withAiTag } from "@/lib/provenance/provenance-logic";
import { baseRefusal, refusalText, savedText, turnRefusal, workshopRefusal, type DraftKind } from "@/lib/agents/authoring-logic";
import { activeCoauthorIds, lastEdit, roleInWorkshop, shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { workshopClaims } from "@/lib/workshop/editing-claims";
import { claimKey, type ClaimKind } from "@/lib/workshop/editing-claims-logic";
import { eventProblem, eventRow, eventSavedText, eventsRead, linkProblem, linkRow, linkSavedText, linksRead, type WorldRows } from "@/lib/agents/authoring-world-logic";
import { boundResultText } from "@/lib/agents/agent-results";
import type { ConnectionGrant } from "@/lib/agents/grants";
import { WORLD_LORE_CATEGORIES } from "@/lib/dm/world-lore-logic";
import { LINK_LABELS, VERACITIES } from "@/lib/worldforge/model";
import { ID, pick, seg, type Args, type WorkbenchTool } from "@/lib/agents/workbench-kit";

const OPEN_OBJECT = { type: "object", additionalProperties: true } as const;
const workshopIdProp = { workshopId: { type: "string", description: "The workshop's id (from odm_list_workshops). Only a workshop you own or co-author." } };
const baseProp = { base: { type: "string", description: "With an id, in a shared workshop: the savedAt odm_workshop_drafts gave for this entry when you read it. A newer save by another author is then refused with theirs, never written over." } };

// Every call names a workshop the caller owns or co-authors; a connection
// pinned to one table drafts nowhere else.
function ownWorkshop(grant: ConnectionGrant, args: Args): string | null {
  const id = typeof args.workshopId === "string" ? args.workshopId : "";
  if (!ID.test(id)) {
    return JSON.stringify({ error: "Name the workshop with workshopId (from odm_list_workshops).", retry: true, saved: null });
  }
  const campaign = getCampaignById(id);
  return workshopRefusal(
    { exists: Boolean(campaign), kind: campaign?.kind ?? "", role: campaign ? roleInWorkshop(id, grant.userId) : null },
    grant.campaignId && grant.campaignId !== id ? grant.campaignId : null,
  );
}

// An update in a shared workshop keeps the editors' rules
// (src/lib/workshop/editing-claims-logic.ts, record-guard.ts): an entry
// another author has open now is theirs until they close it, and a save
// sends what it was written over. `held` names the entry the editors hold.
function sharedUpdate(held: (args: Args) => { kind: ClaimKind; recordId: string } | null, world = false) {
  return (grant: ConnectionGrant, args: Args): string | null => {
    const entry = held(args);
    if (!entry) return null;
    const workshopId = String(args.workshopId);
    const holder = workshopClaims(workshopId).find((claim) => claim.kind === entry.kind && claim.recordId === entry.recordId && claim.holder.userId !== grant.userId)?.holder;
    if (holder) return turnRefusal(holder.name);
    const shared = activeCoauthorIds(workshopId).length > 0;
    const base = world ? args.base && typeof args.base === "object" && !Array.isArray(args.base) : typeof args.base === "string";
    return shared && !base ? baseRefusal(world) : null;
  };
}

// When the entry was last saved, as an update's base: a homebrew entry's
// own time, or the workshop's note of the last save of a record that keeps
// no author ("" when nobody saved it since sharing began).
function savedAtOf(workshopId: string, what: string, row: Record<string, unknown>): string {
  const id = typeof row.id === "string" ? row.id : "";
  if (what === "tables") return lastEdit(workshopId, claimKey("table", id))?.at ?? "";
  if (what === "lore") return lastEdit(workshopId, claimKey("world", `lore:${id}`))?.at ?? "";
  return typeof row.updatedAt === "string" ? row.updatedAt : "";
}

// The world as the link and event checks read it.
function worldRowsOf(workshopId: string): WorldRows {
  const { doc, entities } = worldView(workshopId);
  return { links: doc.links, events: doc.events, calendars: doc.calendars, names: new Map(entities.map((entity) => [entity.ref, entity.name])) };
}

// A link or an event is a row of the world's document, not a record the
// editors hold one at a time, so there is no turn to wait for: the row's
// own base is what keeps another author's change (ops.ts).
function rowGuard(problem: (args: Args, world: WorldRows, shared: boolean) => string | null) {
  return (grant: ConnectionGrant, args: Args) => {
    const refused = ownWorkshop(grant, args);
    if (refused) return refused;
    const workshopId = String(args.workshopId);
    return problem(args, worldRowsOf(workshopId), activeCoauthorIds(workshopId).length > 0);
  };
}

const rowIdCheck = (a: Args) =>
  a.id === undefined || (typeof a.id === "string" && ID.test(a.id)) ? null : JSON.stringify({ error: "id is the row's id as odm_workshop_drafts lists it.", field: "id", retry: true, saved: null });

// One row saved as the editor saves it: a row operation against the base
// the agent read (null: a new row, or an update in a workshop of one).
const rowOp = (slice: "links" | "events", row: Record<string, unknown>, a: Args) => ({
  ops: { [slice]: { upsert: [{ row: { ...row, ...(typeof a.id === "string" ? { id: a.id } : {}) }, base: typeof a.base === "string" ? a.base : null }], remove: [] } },
});

const rowBaseProp = (what: string) => ({ base: { type: "string", description: `With an id: the base odm_workshop_drafts (what: ${what}) gave for this row when you read it. A change another author made since is then refused, never written over. A shared workshop needs it.` } });

const LIST_KEYS: Record<string, string> = { monsters: "monsters", spells: "entries", items: "entries", feats: "entries", tables: "tables", lore: "entries" };

// The read, with each entry's savedAt: what an update sends as its base.
function withSavedAt(text: string, args: Args): string {
  if (args.what === "links") return boundResultText(linksRead(text, args.about));
  if (args.what === "events") return boundResultText(eventsRead(text, args.about));
  const key = LIST_KEYS[String(args.what)];
  if (!key) return boundResultText(text);
  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    const rows = body[key];
    if (Array.isArray(rows)) {
      body[key] = rows.map((row) => (row && typeof row === "object" ? { ...row, savedAt: savedAtOf(String(args.workshopId), String(args.what), row as Record<string, unknown>) } : row));
    }
    return boundResultText(JSON.stringify(body));
  } catch {
    return boundResultText(text);
  }
}

// The workshop's own check first, the shared workshop's rules for an
// update, then the names a catalog covers (authoring-catalog-logic.ts),
// which an agent has no picker for.
function guardedUpdate(held: Parameters<typeof sharedUpdate>[0], catalog: (grant: ConnectionGrant, args: Args, workshopId: string) => string | null, world = false) {
  const shared = sharedUpdate(held, world);
  return (grant: ConnectionGrant, args: Args) => ownWorkshop(grant, args) ?? shared(grant, args) ?? catalog(grant, args, String(args.workshopId));
}

function spellClasses(userId: string) {
  return [
    ...CLASS_IDS.map((id) => ({ id, name: id })),
    ...listHomebrew(userId, "class").map((entry) => ({ id: workshopClassId(entry.id), name: entry.name })),
  ];
}

// The same lookups "what nothing answers to" makes for a workshop bundle
// (src/lib/db/workshop-bundle-shelf.ts), per kind of row.
function rowAnswers(caller: string, workshopId: string, drafting: string) {
  const campaign = getCampaignById(workshopId);
  // The workshop's shelf: its owner's, for a co-author too.
  const userId = shelfOwnerFor(workshopId, caller);
  return (ref: RowRef) => {
    const wanted = textKey(ref.name);
    switch (ref.kind) {
      case "table":
        return wanted === textKey(drafting) || listRollTables(workshopId).some((table) => textKey(table.name) === wanted);
      case "monster":
        return Boolean(campaign && resolveMonster(ref.name, campaign.gameSettings, { userIds: [userId] }));
      case "item":
        return listHomebrew(userId, "item").some((entry) => textKey(entry.name) === wanted) || isPublishedGearName(ref.name) || Boolean(matchGear(ref.name));
      case "npc":
        return Boolean(getNpcByName(workshopId, ref.name));
      case "lore":
        return listLoreEntries(workshopId).some((entry) => textKey(entry.title) === wanted);
      default:
        return false;
    }
  };
}

// The provenance every model-written entry carries (provenance-logic.ts),
// naming the client and the time.
const mark = (grant: ConnectionGrant) => draftedProvenance({ source: `${grant.name} (connected agent)`, at: new Date().toISOString() });

// The two answers every authoring tool gives: what was saved, or why not.
function answers(kind: DraftKind | ((args: Args) => DraftKind), updating: (args: Args) => boolean) {
  return {
    shape: (text: string, args: Args) => savedText(typeof kind === "function" ? kind(args) : kind, text, updating(args)),
    refusal: (status: number, text: string) => refusalText(status, text),
  };
}

const HOMEBREW_KINDS = ["spell", "item", "feat"] as const;

// An update names its entry by id alone, and the shelf's route saves
// whatever kind that id holds: a creature's id sent as a spell would write
// spell fields over its stat block, past the bestiary's check, and answer
// "spell saved". So the id must be an entry of the kind the call names.
function kindMismatch(grant: ConnectionGrant, args: Args, workshopId: string): string | null {
  if (typeof args.id !== "string") return null;
  const held = getHomebrew(shelfOwnerFor(workshopId, grant.userId), args.id);
  if (!held || held.kind === args.kind) return null;
  const say = held.kind === "monster" ? "a creature: update it with odm_draft_monster (monsterId)" : `a ${held.kind}, not a ${String(args.kind)}: this tool updates spells, items and feats, each as its own kind`;
  return JSON.stringify({ error: `That id is ${say}. Read the shelf again with odm_workshop_drafts.`, retry: true, saved: null });
}

export const AUTHORING_TOOLS: WorkbenchTool[] = [
  {
    name: "odm_workshop_drafts",
    scope: "read",
    description:
      "Read what a workshop you own or co-author holds, to draft beside it or update it: what is monsters (your bestiary), spells, items or feats (your homebrew shelf), tables (its roll tables), lore (its lore entries), world (its WorldForge, whose types[].id is the typeId a new entry takes), links (the world's links between entries, each end by ref and name) or events (its Timeline, with the calendars a year may count in). Entries come back in the shape the drafting tool for their kind sends (odm_draft_monster, odm_draft_homebrew, odm_draft_roll_table, odm_draft_lore, odm_draft_world_entry, odm_draft_world_link, odm_draft_world_event), each with its savedAt (a link or an event: its base): in a shared workshop an update sends it as base.",
    properties: {
      ...workshopIdProp,
      what: { type: "string", enum: ["monsters", "spells", "items", "feats", "tables", "lore", "world", "links", "events"] },
      about: { type: "string", description: "With links or events: an entry's ref, to read only the links that touch it or the events that name it." },
    },
    required: ["workshopId", "what"],
    method: "GET",
    guard: ownWorkshop,
    shape: withSavedAt,
    path: (a) => {
      const id = seg(a.workshopId);
      switch (a.what) {
        case "monsters":
          return `/api/campaigns/${id}/dm/bestiary`;
        case "spells":
        case "items":
        case "feats":
          return `/api/homebrew?kind=${String(a.what).slice(0, -1)}&workshop=${id}`;
        case "tables":
          return `/api/campaigns/${id}/dm/roll-tables`;
        case "lore":
          return `/api/campaigns/${id}/lore?for=model`;
        case "world":
          return `/api/campaigns/${id}/world`;
        case "links":
        case "events":
          return `/api/campaigns/${id}/world?lean=1`;
        default:
          throw new Error("what is one of monsters, spells, items, feats, tables, lore, world, links or events.");
      }
    },
  },
  {
    name: "odm_draft_monster",
    scope: "campaigns",
    description:
      "Create or update a creature in your bestiary, as the bestiary editor saves it. draft is the stat block: name, cr, ac, maxHp, dexMod, speed (\"30 ft., fly 60 ft.\"), attacks [{name, toHit, damage (dice the engine rolls, \"2d6+3\"), type (its damage type)}], traits (sentences), resist, immune, vulnerable, conditionImmune; read one with odm_workshop_drafts what: monsters for the whole shape. With monsterId it replaces that creature's block. The editor's checks run: a damage roll the dice cannot make, or a field past its limit, is refused with what to fix. Saved as an AI draft; nothing is published.",
    properties: {
      ...workshopIdProp,
      monsterId: { type: "string", description: "Update this creature (its id from odm_workshop_drafts). Left out, a new one is made." },
      ...baseProp,
      draft: OPEN_OBJECT,
      desc: { type: "string", maxLength: 8000, description: "Its description, in prose." },
    },
    required: ["workshopId", "draft"],
    method: (a) => (a.monsterId ? "PATCH" : "POST"),
    guard: guardedUpdate((a) => (typeof a.monsterId === "string" ? { kind: "monster", recordId: a.monsterId } : null), (_grant, a) => monsterCatalogProblem(a.draft, DAMAGE_TYPES)),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/dm/bestiary${a.monsterId ? `/${seg(a.monsterId)}` : ""}`,
    body: (a, grant) => ({
      ...(a.monsterId ? {} : { from: "draft" }),
      draft: a.draft,
      desc: typeof a.desc === "string" ? a.desc : "",
      provenance: mark(grant),
      ...(a.monsterId ? pick(a, ["base"]) : {}),
    }),
    ...answers("monster", (a) => Boolean(a.monsterId)),
  },
  {
    name: "odm_draft_homebrew",
    scope: "campaigns",
    description:
      "Create or update a spell, an item or a feat on your homebrew shelf, as its workshop editor saves it. data holds the kind's fields (desc always; a spell's level, school, classes, ritual, concentration and its mechanics block; an item's itemKind, rarity, cost, tags and weapon or magic fields; a feat's prerequisites and grants); read one with odm_workshop_drafts for the whole shape. With id it replaces that entry's fields. The editor's checks run: damage the dice engine cannot roll, a name a published entry already has, a list past its cap, are refused by field. Saved as an AI draft; nothing is published.",
    properties: {
      ...workshopIdProp,
      kind: { type: "string", enum: [...HOMEBREW_KINDS] },
      id: { type: "string", description: "Update this entry (its id from odm_workshop_drafts). Left out, a new one is made." },
      ...baseProp,
      name: { type: "string", maxLength: 80 },
      data: OPEN_OBJECT,
    },
    required: ["workshopId", "kind", "name", "data"],
    method: (a) => (a.id ? "PATCH" : "POST"),
    guard: guardedUpdate(
      (a) => (typeof a.id === "string" ? { kind: "homebrew", recordId: a.id } : null),
      (grant, a, workshopId) =>
        kindMismatch(grant, a, workshopId) ?? (a.kind === "spell" ? spellCatalogProblem(a.data, SPELL_SCHOOLS, spellClasses(shelfOwnerFor(workshopId, grant.userId))) : null),
    ),
    check: (a) =>
      (HOMEBREW_KINDS as readonly string[]).includes(String(a.kind))
        ? null
        : JSON.stringify({ error: "kind is spell, item or feat. Creatures go through odm_draft_monster.", retry: true, saved: null }),
    // The workshop's shelf: its owner's, which a co-author writes to as well.
    path: (a) => `${a.id ? `/api/homebrew/${seg(a.id)}` : "/api/homebrew"}?workshop=${seg(a.workshopId)}`,
    body: (a, grant) => {
      const data = a.data && typeof a.data === "object" && !Array.isArray(a.data) ? (a.data as Args) : {};
      const fields = { ...data, provenance: mark(grant) };
      return a.id ? { name: a.name, data: fields, ...pick(a, ["base"]) } : { kind: a.kind, name: a.name, data: fields };
    },
    ...answers((a) => (a.kind === "item" ? "item" : a.kind === "feat" ? "feat" : "spell"), (a) => Boolean(a.id)),
  },
  {
    name: "odm_draft_roll_table",
    scope: "campaigns",
    description:
      "Create or update one of the workshop's roll tables, as the tables editor saves it. rows is one row per line, in the editor's shorthand: \"1-3. A goblin patrol\", a bare line, \"x3 A weighted row\", \"@monster: wolf\", \"@item: Potion of Healing\", \"@table: Gems\" (rolls that table), \"@table: Gems (1d4 times, no repeats)\" (rolls it that many times), and dice in a row such as \"[[1d6]] goblins\". A row that rolls back onto its own table, or a count the dice cannot roll, is refused with the tables named. Saved as an AI draft.",
    properties: {
      ...workshopIdProp,
      tableId: { type: "string", description: "Update this table (its id from odm_workshop_drafts). Left out, a new one is made." },
      ...baseProp,
      name: { type: "string", maxLength: 80 },
      rows: { type: "string", maxLength: 20000 },
      noReplacement: { type: "boolean", description: "Deal each result once until the GM resets it." },
    },
    required: ["workshopId", "name", "rows"],
    method: (a) => (a.tableId ? "PATCH" : "POST"),
    guard: guardedUpdate((a) => (typeof a.tableId === "string" ? { kind: "table", recordId: a.tableId } : null), (grant, a, workshopId) =>
      rowsCatalogProblem(
        parseRollTable(typeof a.rows === "string" ? a.rows : "").flatMap((entry) => (entry.ref ? [entry.ref] : [])),
        rowAnswers(grant.userId, workshopId, typeof a.name === "string" ? a.name : ""),
      ),
    ),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/dm/roll-tables${a.tableId ? `/${seg(a.tableId)}` : ""}`,
    body: (a, grant) => ({ name: a.name, text: a.rows, ...pick(a, ["noReplacement"]), provenance: mark(grant), ...(a.tableId ? pick(a, ["base"]) : {}) }),
    ...answers("table", (a) => Boolean(a.tableId)),
  },
  {
    name: "odm_draft_lore",
    scope: "campaigns",
    description:
      "Create or update a lore entry in the workshop, as the lore editor saves it. A new entry is the GM's alone (visibility dm) until they show it; every entry this tool writes carries the ai-draft tag. Dice written as [[1d6]] in the body are rolled by the engine at the table. Over the body's limit is refused with what would be lost.",
    properties: {
      ...workshopIdProp,
      entryId: { type: "string", description: "Update this entry (its id from odm_workshop_drafts). Left out, a new one is made." },
      ...baseProp,
      category: { type: "string", enum: [...WORLD_LORE_CATEGORIES] },
      title: { type: "string", maxLength: 120 },
      body: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
    },
    required: ["workshopId", "title", "body"],
    method: (a) => (a.entryId ? "PATCH" : "POST"),
    guard: guardedUpdate((a) => (typeof a.entryId === "string" ? { kind: "world", recordId: `lore:${a.entryId}` } : null), (_grant, a) => loreCategoryProblem(a.category, WORLD_LORE_CATEGORIES)),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/lore${a.entryId ? `/${seg(a.entryId)}` : ""}`,
    body: (a) => {
      // An update keeps the entry's own tags when none are sent, with the
      // mark added, so a tool's edit never wipes what the GM tagged.
      const existing = typeof a.entryId === "string" ? getLoreEntry(a.entryId) : null;
      const sent = Array.isArray(a.tags) ? a.tags.filter((tag): tag is string => typeof tag === "string") : null;
      const tags = withAiTag(sent ?? existing?.tags ?? []);
      return a.entryId
        ? { ...pick(a, ["category", "title", "body", "base"]), tags }
        : { category: a.category ?? "other", title: a.title, body: a.body, tags, visibility: "dm" };
    },
    ...answers("lore", (a) => Boolean(a.entryId)),
  },
  {
    name: "odm_draft_world_entry",
    scope: "campaigns",
    description:
      "Create or update a WorldForge entry in the workshop (a person, a place, a faction, a lore page, or any type the world has), as WorldForge saves it. typeId is one of the world's types (odm_workshop_drafts what: world); article is the entry's prose; fields are its type's fields by id; hiddenTruth is what only the GM knows. An entry of a type marked god is a god characters can worship; unheard: true makes a new faction or god one the party has not heard of yet. Every entry this tool writes is saved as a draft (canon: draft, so the storyteller does not treat it as established until the GM makes it canon) with the ai-draft tag.",
    properties: {
      ...workshopIdProp,
      ref: { type: "string", description: "Update this entry (its ref from odm_workshop_drafts, like \"npc:...\"). Left out, a new one is made." },
      typeId: { type: "string" },
      name: { type: "string", maxLength: 80 },
      article: { type: "string" },
      aliases: { type: "array", items: { type: "string" } },
      tags: { type: "array", items: { type: "string" } },
      fields: OPEN_OBJECT,
      hiddenTruth: { type: "string" },
      say: { type: "string", maxLength: 80, description: "How the name is said, like \"shoo-LAN\"." },
      unheard: { type: "boolean", description: "A new faction or god only: the party has not heard of it yet, so no player sees it until the story names it or the GM shows it in Factions." },
      base: { ...OPEN_OBJECT, description: "With ref, in a shared workshop: the entry's fields as odm_workshop_drafts showed them (name, article, aliases, tags, fields, hiddenTruth). A field another author changed since is kept, and a field you both changed is refused with theirs." },
    },
    required: ["workshopId", "name"],
    method: (a) => (a.ref ? "PATCH" : "POST"),
    guard: guardedUpdate((a) => (typeof a.ref === "string" ? { kind: "world", recordId: a.ref } : null), (_grant, a, workshopId) => worldTypeProblem(a.typeId, worldView(workshopId).doc.types), true),
    check: (a) =>
      a.ref === undefined || (typeof a.ref === "string" && /^[a-z]+:[A-Za-z0-9_-]{1,64}$/.test(a.ref))
        ? null
        : JSON.stringify({ error: "ref is an entry's ref as odm_workshop_drafts lists it, like \"npc:<id>\".", retry: true, saved: null }),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/world/entities${a.ref ? `/${encodeURIComponent(String(a.ref))}` : ""}`,
    body: (a) => {
      // An update keeps the entry's own tags when none are sent, with the
      // mark added.
      const sent = Array.isArray(a.tags) ? a.tags.filter((tag): tag is string => typeof tag === "string") : null;
      const existing = sent === null && typeof a.ref === "string" ? worldView(String(a.workshopId)).entities.find((entity) => entity.ref === a.ref) : null;
      return {
        ...pick(a, ["typeId", "name", "article", "aliases", "fields", "hiddenTruth", "say", ...(a.ref ? ["base"] : [])]),
        tags: withAiTag(sent ?? existing?.tags ?? []),
        ...(a.unheard === true && !a.ref ? { hidden: true } : {}),
        canon: "draft",
      };
    },
    ...answers("world", (a) => Boolean(a.ref)),
  },
  {
    name: "odm_draft_world_link",
    scope: "campaigns",
    description:
      "Create or update a link between two WorldForge entries of the workshop, as the entry page's Links saves it: from stands to to as label says (\"Mira\" \"member of\" \"The Saltcoats\"). from and to are entries' refs (odm_workshop_drafts what: world). label is free words; the world's own are " +
      LINK_LABELS.join(", ") +
      ". A family, rank or alliance label reads back from the other end by itself (parent of as child of), so say it once. veracity: known (common knowledge, the default), hidden (true, but the world does not know) or believed (the world thinks so, and it is not true). rank is a member's standing, on a member of link only. With id it changes that link, keeping what you leave out. A link has no draft state: it is part of the workshop's world once saved.",
    properties: {
      ...workshopIdProp,
      id: { type: "string", description: "Update this link (its id from odm_workshop_drafts what: links). Left out, a new one is made." },
      ...rowBaseProp("links"),
      from: { type: "string", description: "The first entry's ref, like \"npc:...\"." },
      to: { type: "string", description: "The second entry's ref." },
      label: { type: "string", maxLength: 60 },
      veracity: { type: "string", enum: [...VERACITIES] },
      oneway: { type: "boolean", description: "Shown on the first entry only, never read back from the second." },
      rank: { type: "string", maxLength: 60 },
    },
    required: ["workshopId"],
    method: "PATCH",
    check: rowIdCheck,
    guard: rowGuard(linkProblem),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/world?lean=1`,
    body: (a) => rowOp("links", linkRow(typeof a.id === "string" ? worldView(String(a.workshopId)).doc.links.find((link) => link.id === a.id) : undefined, a), a),
    shape: linkSavedText,
    refusal: (status: number, text: string) => refusalText(status, text),
  },
  {
    name: "odm_draft_world_event",
    scope: "campaigns",
    description:
      "Create or update an event on the workshop's WorldForge Timeline, as the Timeline saves it. title names it; body tells it; era is the age it falls in, in the world's words; when is its year, { calendarId, yearNum } counted in one of the world's calendars (odm_workshop_drafts what: events lists them) or { year } said in words; refs are the refs of the entries it names, which then show it on their pages. With id it changes that event, keeping what you leave out. Every event this tool writes is saved as a draft (canon: draft), so the storyteller does not treat it as established until the GM makes it canon.",
    properties: {
      ...workshopIdProp,
      id: { type: "string", description: "Update this event (its id from odm_workshop_drafts what: events). Left out, a new one is made." },
      ...rowBaseProp("events"),
      title: { type: "string", maxLength: 120 },
      body: { type: "string" },
      era: { type: "string", maxLength: 60 },
      when: { type: "object", properties: { calendarId: { type: "string" }, yearNum: { type: "number" }, year: { type: "string", maxLength: 40 } }, additionalProperties: false },
      refs: { type: "array", items: { type: "string" } },
    },
    required: ["workshopId"],
    method: "PATCH",
    check: rowIdCheck,
    guard: rowGuard(eventProblem),
    path: (a) => `/api/campaigns/${seg(a.workshopId)}/world?lean=1`,
    body: (a) => rowOp("events", eventRow(typeof a.id === "string" ? worldView(String(a.workshopId)).doc.events.find((event) => event.id === a.id) : undefined, a), a),
    shape: eventSavedText,
    refusal: (status: number, text: string) => refusalText(status, text),
  },
];
