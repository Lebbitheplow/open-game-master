import { LINK_MIRRORS, typeFor, type Canon, type Entry, type Shelf, type WorldDoc } from "./model.ts";
import { absoluteYear, hasFieldValue, lifespan, lifespanIssue, sortEvents } from "./time.ts";
import { family, linkInView } from "./web.ts";
import { PLAY_WORDS } from "./play-fields.ts";
import { secretReach } from "./secret-reach.ts";
import { compareNames, textKey } from "../language/text-logic.ts";

// World Health, after WorldForge's continuity audit (by Smoebo): what code
// alone can find wrong or unfinished in a world, with no model. A world of
// hundreds of entries is past what its author holds in their head, and the
// two warnings the wiki already gives (a life that ends before it starts, an
// event outside a life) show only on the page where the problem sits. This
// gathers them in one list and adds what the links and fields can prove.
//
// Two lists, because they ask different things of the author. A
// contradiction is the world's own dates disagreeing, so one of them is a
// mistake. A loose end is a corner nobody has filled in yet, and is only
// worth fixing when the table will go there.
//
// The canon policy is canon.ts's: a retired entry or event is no longer true
// in this world, so it is never reported and never counts as someone's
// member, resident or keeper; a draft or an alternate is carried and tagged.
// A false belief is not true either, so a link the world only believes makes
// nobody a parent, a member or a resident.
//
// Nothing here looks for a link, a keeper or a pin that points at a deleted
// entry: the document is pruned of those when it is read and when it is
// saved (pruneDoc, model.ts), so a world on screen has none. Pure.

export const CONTRADICTION_KINDS = ["dies-before-born", "event-outside-life", "born-before-parent"] as const;
export const LOOSE_END_KINDS = ["empty-place", "empty-faction", "unkept-secret", "blank-fields"] as const;
export type HealthKind = (typeof CONTRADICTION_KINDS)[number] | (typeof LOOSE_END_KINDS)[number];

// An entry as the checks read it. `table` is what play holds for the record
// (src/lib/db/world-forge.ts worldEntities): a Cast member's home and faction
// columns, a place's parts.
export type HealthEntity = {
  ref: string;
  shelf: Shelf;
  name: string;
  entry: Entry;
  table?: Record<string, string | number | boolean>;
};

export type HealthSubject = { ref: string; name: string; canon: Canon };

// One row. The view writes the sentence; this carries what it needs.
export type HealthFinding = {
  id: string;
  kind: HealthKind;
  // The entry the row opens. Null only for a secret that is about no entry.
  entry: HealthSubject | null;
  // How far apart the two dates are, and which side of the life an event
  // falls on.
  years?: number;
  side?: "before" | "after";
  // `id` is the event's own, so its row can open that one event.
  event?: { id: string; title: string; canon: Canon };
  parent?: HealthSubject;
  secret?: { id: string; title: string };
  // The names of the type's fields, all of them empty.
  fields?: string[];
};

export type HealthGroup = { kind: HealthKind; findings: HealthFinding[] };
export type WorldHealth = {
  contradictions: HealthGroup[];
  looseEnds: HealthGroup[];
  counts: { contradictions: number; looseEnds: number };
};

// The link words that put someone somewhere or in something, read the way
// every name an author writes is (textKey), so "Lives In" is "lives in".
// They are the words play's own columns read (play-fields.ts).
const RESIDENT_WORDS = new Set(PLAY_WORDS.home.map(textKey));
const MEMBER_WORDS = new Set(PLAY_WORDS.faction.map(textKey));
// Whoever leads a faction is one of its people, though no "member of" link
// says so: the link may be written from the leader ("leads") or from the
// faction ("led by", its mirror in model.ts LINK_MIRRORS).
const LEADS = textKey("leads");
const LED_BY = textKey(LINK_MIRRORS.leads);

export function worldHealth(doc: Pick<WorldDoc, "types" | "links" | "calendars" | "events" | "secrets">, entities: readonly HealthEntity[]): WorldHealth {
  // Read once: every check below asks the same few things of every entry,
  // and a world holds up to 4,000 of them.
  const live = new Map<string, HealthEntity>();
  const retired = new Set<string>();
  for (const entity of entities) {
    if (entity.entry.canon === "retired") retired.add(entity.ref);
    else live.set(entity.ref, entity);
  }
  const subject = (entity: HealthEntity): HealthSubject => ({ ref: entity.ref, name: entity.name, canon: entity.entry.canon });
  // Two entries of one name keep the order the world lists them in.
  const byName = (a: HealthFinding, b: HealthFinding) => compareNames(a.entry?.name ?? "", b.entry?.name ?? "");
  const types = new Map<string, ReturnType<typeof typeFor>>();
  const typeOf = (entity: HealthEntity) => {
    const key = `${entity.shelf}|${entity.entry.typeId}`;
    const known = types.get(key);
    if (known) return known;
    const type = typeFor(doc, entity.shelf, entity.entry.typeId);
    types.set(key, type);
    return type;
  };
  const spans = new Map<string, { birth: number | null; death: number | null }>();
  for (const entity of live.values()) {
    const span = lifespan(typeOf(entity), entity.entry, doc.calendars);
    if (span.birth !== null || span.death !== null) spans.set(entity.ref, span);
  }

  // ---- contradictions ----

  const diesBeforeBorn: HealthFinding[] = [];
  for (const [ref, span] of spans) {
    if (span.birth !== null && span.death !== null && span.death < span.birth) {
      diesBeforeBorn.push({ id: `dies:${ref}`, kind: "dies-before-born", entry: subject(live.get(ref)!), years: span.birth - span.death });
    }
  }

  // In the timeline's own order, so the list reads as the history does.
  const eventOutsideLife: HealthFinding[] = [];
  for (const event of sortEvents(doc.events.filter((entry) => entry.canon !== "retired"), doc.calendars)) {
    const at = absoluteYear(event.when, doc.calendars);
    for (const ref of event.refs) {
      const span = spans.get(ref);
      // The same test the Timeline and the entry's page make, so the three
      // never disagree about which events are outside a life.
      if (!span || !lifespanIssue(span, at)) continue;
      const before = span.birth !== null && at < span.birth;
      eventOutsideLife.push({
        id: `event:${event.id}:${ref}`,
        kind: "event-outside-life",
        entry: subject(live.get(ref)!),
        years: before ? span.birth! - at : at - span.death!,
        side: before ? "before" : "after",
        event: { id: event.id, title: event.title, canon: event.canon },
      });
    }
  }

  const bornBeforeParent: HealthFinding[] = [];
  const kin = family(doc.links, new Set(live.keys()), "truth");
  for (const [parentRef, children] of kin.children) {
    const parentBorn = spans.get(parentRef)?.birth ?? null;
    if (parentBorn === null) continue;
    for (const childRef of children) {
      const childBorn = spans.get(childRef)?.birth ?? null;
      if (childBorn === null || childBorn >= parentBorn) continue;
      bornBeforeParent.push({
        id: `parent:${parentRef}:${childRef}`,
        kind: "born-before-parent",
        entry: subject(live.get(childRef)!),
        years: parentBorn - childBorn,
        parent: subject(live.get(parentRef)!),
      });
    }
  }

  // ---- loose ends ----

  // Who is somewhere and who belongs to something, said two ways: by a link
  // that ends there, and by the column play reads (a Cast member's home and
  // faction, a place's parts), which an author may have set in the Cast or
  // on the Region map and never linked.
  const lived = new Set<string>();
  const joined = new Set<string>();
  for (const link of doc.links) {
    if (!live.has(link.from) || !live.has(link.to) || !linkInView(link, "truth")) continue;
    const label = textKey(link.label);
    if (RESIDENT_WORDS.has(label)) lived.add(link.to);
    else if (MEMBER_WORDS.has(label) || label === LEADS) joined.add(link.to);
    else if (label === LED_BY) joined.add(link.from);
  }
  const homes = new Set<string>();
  const sides = new Set<string>();
  for (const entity of live.values()) {
    if (entity.shelf !== "npc") continue;
    if (typeof entity.table?.home === "string" && entity.table.home) homes.add(textKey(entity.table.home));
    if (typeof entity.table?.faction === "string" && entity.table.faction) sides.add(textKey(entity.table.faction));
  }

  const emptyPlace: HealthFinding[] = [];
  const emptyFaction: HealthFinding[] = [];
  const blankFields: HealthFinding[] = [];
  for (const entity of live.values()) {
    if (entity.shelf === "location" && !lived.has(entity.ref) && !homes.has(textKey(entity.name)) && !entity.table?.parts) {
      emptyPlace.push({ id: `place:${entity.ref}`, kind: "empty-place", entry: subject(entity) });
    }
    // A god is kept as a faction (src/lib/dm/faction-ranks-logic.ts) and
    // has worshippers, not members.
    if (entity.shelf === "faction" && !entity.table?.god && !joined.has(entity.ref) && !sides.has(textKey(entity.name))) {
      emptyFaction.push({ id: `faction:${entity.ref}`, kind: "empty-faction", entry: subject(entity) });
    }
    const type = typeOf(entity);
    if (type.fields.length && !type.fields.some((def) => hasFieldValue(def, entity.entry.fields[def.id]))) {
      blankFields.push({ id: `fields:${entity.ref}`, kind: "blank-fields", entry: subject(entity), fields: type.fields.map((def) => def.name) });
    }
  }

  // A secret the party has learned is known to someone, and so is one told
  // to some of its characters. One about a retired entry is about something
  // no longer true, and is left alone with it.
  const unkeptSecret: HealthFinding[] = [];
  for (const secret of doc.secrets) {
    if (secretReach(secret) !== "none" || retired.has(secret.subject) || secret.knownBy.some((ref) => live.has(ref))) continue;
    const about = secret.subject ? live.get(secret.subject) : undefined;
    unkeptSecret.push({ id: `secret:${secret.id}`, kind: "unkept-secret", entry: about ? subject(about) : null, secret: { id: secret.id, title: secret.title } });
  }

  const group = (kind: HealthKind, findings: HealthFinding[], sorted = true): HealthGroup => ({ kind, findings: sorted ? findings.sort(byName) : findings });
  const contradictions = [group("dies-before-born", diesBeforeBorn), group("event-outside-life", eventOutsideLife, false), group("born-before-parent", bornBeforeParent)];
  const looseEnds = [
    group("empty-place", emptyPlace),
    group("empty-faction", emptyFaction),
    group("unkept-secret", unkeptSecret.sort((a, b) => compareNames(a.secret!.title, b.secret!.title)), false),
    group("blank-fields", blankFields),
  ];
  const count = (groups: HealthGroup[]) => groups.reduce((sum, entry) => sum + entry.findings.length, 0);
  return { contradictions, looseEnds, counts: { contradictions: count(contradictions), looseEnds: count(looseEnds) } };
}
