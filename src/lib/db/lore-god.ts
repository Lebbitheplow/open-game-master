import { getDatabase } from "@/lib/db/core";
import { insertFaction, listFactions, updateFaction } from "@/lib/db/factions";
import { deleteLoreEntry, getLoreEntry } from "@/lib/db/lore";
import { forgetRecordVersions } from "@/lib/db/record-versions";
import { getWorldDoc, saveWorldDoc, worldEntities, type EntityResult, type WorldEntity } from "@/lib/db/world-forge";
import type { Faction } from "@/lib/dm/faction-logic";
import type { WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { lorePictureText } from "@/lib/lore-picture-logic";
import { findNamed, textKey } from "@/lib/language/text-logic";
import { originKey } from "@/lib/worldforge/import-merge";
import { olderText } from "@/lib/worldforge/account";
import { sayOf } from "@/lib/worldforge/say";
import { LIMITS, factionTypeFor, godType, isLoreDeity, newId, parseRef, readEntry, refOf, remapDoc, settleGodName, typeFor, type Entry, type WorldDoc, type WorldType } from "@/lib/worldforge/model";

// "Make this a god characters can worship": a lore entry about a god turned
// into the god itself (a faction of kind "deity"), so the two are one record.
// Nothing here runs by itself. A lore god may be its author's secret, so an
// entry becomes a god only when they press for it, and one the party could
// not read becomes a god the party has not heard of.

type Failure = { error: string; status?: number };

// Why the players do not read the lore entry today: it is the GM's alone,
// written for named players, or not canon yet. "" when they all read it.
export type GodSecrecy = "" | "gm" | "some" | "draft";

// What the action would do, said before it is done.
export type GodMove = {
  name: string;
  secrecy: GodSecrecy;
  // The god of that name Factions already has, which this one joins.
  joins: { id: string; name: string; hidden: boolean } | null;
  links: number;
  events: number;
  secrets: number;
  pins: number;
  // What stays behind with the lore entry.
  pdf: boolean;
  labels: number;
  // Its picture, where the god has one or the table would see a secret one;
  // its tags, where the table would see them.
  picture: boolean;
  tags: boolean;
};

function secrecyOf(lore: WorldLoreEntry): GodSecrecy {
  if (lore.visibility === "dm") return "gm";
  if (lore.unpublished) return "draft";
  return lore.audience ? "some" : "";
}

type Found = { doc: WorldDoc; entity: WorldEntity; lore: WorldLoreEntry; type: WorldType; god: Faction | null };

function findGodLore(campaignId: string, ref: string): Found | Failure {
  const parsed = parseRef(ref);
  const lore = parsed?.shelf === "lore" ? getLoreEntry(parsed.id) : null;
  if (!lore || lore.campaignId !== campaignId) return { error: "No such entry in this world.", status: 404 };
  const doc = getWorldDoc(campaignId);
  const entity = worldEntities(campaignId, doc).find((entry) => entry.ref === ref)!;
  const type = typeFor(doc, "lore", entity.entry.typeId);
  if (!isLoreDeity(type)) return { error: `${entity.name} is filed under ${type.name}. Only an entry about a god becomes one.`, status: 400 };
  // Each of these would lose something by moving, so the author settles it
  // first; nothing is cut on their behalf.
  if (entity.name.length > 80) return { error: "A god's name holds 80 characters. Shorten this entry's name first.", status: 409 };
  if (olderText(entity)) return { error: "An older text from an import is kept beside this entry. Open Edit and choose between the two first.", status: 409 };
  if (entity.kept.length) return { error: "An import's version of some of this entry is still waiting for your choice. Settle it first.", status: 409 };
  const gods = listFactions(campaignId).filter((faction) => faction.kind === "deity");
  const god = findNamed(gods, entity.name, (faction) => [faction.name, ...(doc.entries[refOf("faction", faction.id)]?.aliases ?? [])]);
  return { doc, entity, lore, type, god };
}

// The labels on prepared battle maps that open this lore entry.
function labelsOn(campaignId: string, loreId: string): number {
  const rows = getDatabase()
    .prepare(`SELECT labels_json FROM prepared_maps WHERE campaign_id = ? AND instr(labels_json, ?) > 0`)
    .all(campaignId, loreId) as Array<{ labels_json: string }>;
  return rows.reduce((sum, row) => sum + row.labels_json.split(loreId).length - 1, 0);
}

export function godMove(campaignId: string, ref: string): GodMove | Failure {
  const found = findGodLore(campaignId, ref);
  if ("error" in found) return found;
  const { doc, entity, lore, god } = found;
  const secrecy = secrecyOf(lore);
  const shut = Boolean(god && !god.hidden && secrecy);
  return {
    name: entity.name,
    secrecy,
    joins: god ? { id: god.id, name: god.name, hidden: god.hidden } : null,
    links: doc.links.filter((link) => link.from === ref || link.to === ref).length,
    events: doc.events.filter((event) => event.refs.includes(ref)).length,
    secrets: doc.secrets.filter((secret) => secret.subject === ref || secret.knownBy.includes(ref)).length,
    pins: doc.pins.filter((pin) => pin.ref === ref).length + doc.maps.reduce((sum, atlas) => sum + atlas.regions.filter((region) => region.ref === ref).length, 0),
    pdf: Boolean(lore.attachmentPath),
    labels: labelsOn(campaignId, lore.id),
    picture: Boolean(god && entity.portrait && entity.portrait !== god.portraitPath && (shut || god.portraitPath)),
    tags: shut && entity.tags.length > 0,
  };
}

// The lore entry's own fields, as the god's type keeps them: the field of the
// same name and kind, or one added for it. Null when that type has no room for
// another, so nothing the author filled in is dropped for want of a place.
function carryFields(from: WorldType, to: WorldType, fields: Entry["fields"]): Entry["fields"] | null {
  const out: Entry["fields"] = {};
  for (const def of from.fields) {
    const value = fields[def.id];
    if (value === undefined) continue;
    let own = to.fields.find((entry) => entry.kind === def.kind && textKey(entry.name) === textKey(def.name));
    if (!own) {
      if (to.fields.length >= LIMITS.fieldsPerType) return null;
      own = { ...def, options: [...def.options], id: to.fields.some((entry) => entry.id === def.id) ? newId("f") : def.id };
      to.fields.push(own);
    }
    if (own.kind === "select" && typeof value === "string" && !own.options.includes(value)) own.options.push(value);
    out[own.id] = value;
  }
  return out;
}

const joined = (own: string, more: string) => (!more.trim() || own.includes(more.trim()) ? own : own.trim() ? `${own.trim()}\n\n${more.trim()}` : more.trim());
const union = (own: readonly string[], more: readonly string[]) => {
  const seen = new Set<string>();
  return [...own, ...more].filter((name) => !seen.has(textKey(name)) && Boolean(seen.add(textKey(name))));
};
// What one entry (readEntry) and one faction row (db/factions.ts) keep.
const ALIASES_MAX = 12;
const TAGS_MAX = 8;

// `join`: the id of the god of the same name to join, which the author was
// shown. Without it a god of that name is refused, so a second one is never
// made behind their back.
export function godFromLore(campaignId: string, ref: string, join = ""): EntityResult {
  const found = findGodLore(campaignId, ref);
  if ("error" in found) return found;
  const { doc, entity, lore, type, god } = found;
  if ((god?.id ?? "") !== join) {
    return { error: god ? `Factions already has a god called ${god.name}. Join the two instead of making another.` : "That god is not in Factions any more. Look again before making this one.", status: 409 };
  }
  if (!doc.types.some((entry) => entry.god) && doc.types.length < LIMITS.types) doc.types = settleGodName([...doc.types, godType()]);
  const secret = secrecyOf(lore) !== "";
  const before = god ? doc.entries[refOf("faction", god.id)] ?? readEntry({}) : readEntry({});
  const to = factionTypeFor(doc, before, true);
  const article = joined(before.article, entity.text);
  const hiddenTruth = joined(before.hiddenTruth, entity.entry.hiddenTruth);
  const notes = joined(before.notes, entity.entry.notes);
  if (article.length > LIMITS.article || hiddenTruth.length > LIMITS.note || notes.length > LIMITS.note) {
    return { error: `Together their text is longer than one entry holds. Shorten ${entity.name} first.`, status: 409 };
  }
  const carried = carryFields(type, to, entity.entry.fields);
  if (!carried) return { error: `The type ${to.name} has no room for another field. Remove one it does not need first.`, status: 409 };
  const aliases = union(before.aliases, [...entity.aliases, ...(!god || textKey(entity.name) === textKey(god.name) ? [] : [entity.name])]);
  if (aliases.length > ALIASES_MAX) return { error: `Together they have more than ${ALIASES_MAX} other names. Remove some first.`, status: 409 };
  // The table sees a known god's tags and picture, so a secret entry adds
  // neither, and the author is told so first (GodMove).
  const open = !god || god.hidden || !secret;
  const tags = open ? union(god?.tags ?? [], entity.tags) : (god?.tags ?? []);
  if (tags.length > TAGS_MAX) return { error: `Together they have more than ${TAGS_MAX} tags. Remove some first.`, status: 409 };
  // What the table reads of a god is its line in Factions, so it is written
  // only from what every player could read already: never a :::secret
  // passage, and nothing at all from an entry they could not open.
  const line = secret ? "" : lorePictureText(entity.text, 400);
  return getDatabase().transaction((): EntityResult => {
    const id = god
      ? god.id
      : insertFaction(campaignId, { name: entity.name, blurb: line, kind: "deity", hidden: secret, tags, portraitPath: entity.portrait }).id;
    if (god) {
      updateFaction(god.id, {
        tags,
        ...(god.portraitPath || !open ? {} : { portraitPath: entity.portrait }),
        ...(god.blurb || !line ? {} : { blurb: line }),
      });
    } else if (lore.realmId) {
      getDatabase().prepare(`UPDATE factions SET realm_ids_json = ? WHERE id = ?`).run(JSON.stringify([lore.realmId]), id);
    }
    const now = refOf("faction", id);
    const entry = readEntry({
      ...entity.entry,
      ...(god ? { canon: before.canon, wfId: before.wfId || entity.entry.wfId } : {}),
      typeId: to.id,
      folderId: before.folderId || entity.entry.folderId,
      article,
      hiddenTruth,
      notes,
      // A god already here keeps how its own name is said.
      say: sayOf(before) || sayOf(entity.entry),
      fields: { ...carried, ...before.fields },
      aliases,
      tags: [],
      // A culture's usual company does not become a god's: a god keeps none
      // (src/lib/worldforge/company.ts keepsCompany).
      company: undefined,
      tactics: undefined,
      leadWays: undefined,
      bindings: [...before.bindings, ...entity.entry.bindings.filter((binding) => !before.bindings.some((own) => own.kind === binding.kind && own.ref === binding.ref))],
    });
    // Everything that pointed at the lore entry points at the god: links both
    // ways, dates, secrets and who knows them, pins and regions.
    const moved = remapDoc(doc, (value) => (value === ref ? now : value), (id) => id);
    moved.entries[now] = entry;
    const seen = new Set<string>();
    moved.links = moved.links.filter((link) => {
      const key = `${link.from}|${link.to}|${link.label}`;
      return link.from !== link.to && !seen.has(key) && Boolean(seen.add(key));
    });
    const origin = moved.origins?.[originKey("entries", ref)];
    if (moved.origins && origin) {
      // A second import of the file it came from finds the god here, and
      // leaves it as it is (world-forge-io.ts applyWorldImport).
      delete moved.origins[originKey("entries", ref)];
      moved.origins[originKey("entries", now)] ??= { from: origin.from, at: {} };
    }
    deleteLoreEntry(lore.id);
    forgetRecordVersions("world", campaignId, ref);
    saveWorldDoc(campaignId, moved);
    return { entity: worldEntities(campaignId, moved).find((row) => row.ref === now)! };
  })();
}
