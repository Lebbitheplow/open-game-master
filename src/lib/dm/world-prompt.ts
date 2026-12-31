import { hasWorldDoc, worldView, type WorldEntity } from "@/lib/db/world-forge";
import { typeFor, type Canon, type WorldDoc } from "@/lib/worldforge/model";
import { canonAdmits, canonLegend, canonTag, eventLine, pickEvents } from "@/lib/worldforge/canon";
import { fieldLines } from "@/lib/worldforge/time";
import { accountOf } from "@/lib/worldforge/account";
import { entryLinks } from "@/lib/worldforge/web";
import { isPast } from "@/lib/worldforge/formerly";
import { SAY_RULE, sayNote } from "@/lib/worldforge/say";
import { phraseOffsets, textKey } from "@/lib/language/text-logic";
import type { BlockParts } from "@/lib/dm/block-parts-logic";
import { secretReach, toldNames } from "@/lib/worldforge/secret-reach";
import { sheetNamesById } from "@/lib/db/sheets";

// What the AI DM is told from the table's WorldForge (src/lib/worldforge/
// model.ts), kept small: the prompt window is shared with everything else
// (issue 120).
//
// Each tracked NPC's line gains their hidden truth, their ties and the
// secrets they keep. One block then carries what the world says about who
// and what is in play now: the entries the newest messages name or the
// scene stands in (the current place and the people who live there), each
// with its article, its fields and the dated events that name it, ranked by
// relevance, so an entry made last week is found as surely as the first;
// then the secrets the party has not learned and the hidden truths of places
// and factions, the relevant ones first. Hidden truths and secrets are the
// DM's: told never to state them outright. A secret told to some of the
// party's characters (src/lib/worldforge/secret-reach.ts) is named with who
// knows it, and kept out of what the whole table reads until the rest are
// told. The secrets the party has learned come last, as what the party now
// knows. Canon follows the one policy every
// model path shares (src/lib/worldforge/canon.ts): a draft or an alternate
// entry or event is tagged and the tags explained once, a retired one is left
// out, and an entry's history is its settled events, latest first, read in
// the world's own calendar.
//
// WorldForge's calendars date the world's history; the table's in-game
// clock (src/lib/db/clock.ts) runs on its own, and nothing here moves it.

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`);
const NPC_NOTE_MAX = 280;
const BLOCK_MAX = 2_600;
const ARTICLE_MAX = 320;
const RELEVANT_MAX = 5;

export type WorldPromptContext = {
  // The newest messages and the scene label, newest last.
  text?: string;
  // On a table of several realms (issue 1352): the party's realm and the
  // realm of a place by its name (undefined for a place nobody recorded).
  // The secrets and hidden truths of the party's own realm come before
  // those of lands across the sea; nothing is dropped for it.
  realm?: { party: string; ofPlace: (name: string) => string | undefined };
};

// "Rank: Captain; Born: 61 TR": the entry's fields with something in them,
// less those its type keeps for the author alone.
function fieldsLine(doc: WorldDoc, entity: WorldEntity): string {
  const type = typeFor(doc, entity.shelf, entity.entry.typeId);
  return fieldLines(type, entity.entry, doc.calendars, false)
    .map(({ def, text }) => `${def.name}: ${cut(text, 80)}`)
    .join("; ");
}

// How strongly the text points at an entity: each mention of its name or an
// alias, the later in the text the more (the newest message last). Names
// are found by Unicode letters, in any language the table writes.
function mentionScore(entity: WorldEntity, text: string): number {
  if (!text) return 0;
  let score = 0;
  for (const name of [entity.name, ...entity.aliases, ...entity.entry.aliases]) {
    const clean = name.trim();
    if (clean.length < 3) continue;
    for (const at of phraseOffsets(text, clean)) {
      score += 1 + at / Math.max(1, text.length);
    }
  }
  return score;
}

// Whether an entry lies in another realm than the party's: a place by its
// own name, a person by the place they call home. Anything else (a faction,
// lore, a place no row records) is nowhere in particular and never away.
function realmAway(byRef: ReadonlyMap<string, WorldEntity>, realm: WorldPromptContext["realm"]): (ref: string) => boolean {
  if (!realm) {
    return () => false;
  }
  return (ref) => {
    const entity = byRef.get(ref);
    const place = entity?.shelf === "location" ? entity.name : entity?.shelf === "npc" ? String(entity.table.home ?? "") : "";
    const of = place ? realm.ofPlace(place) : undefined;
    return of !== undefined && of !== realm.party;
  };
}

// `parts`: the block as its sections and entries (block-parts-logic.ts), so
// a line of it is never told away from the heading that says whose it is.
export function worldForPrompt(campaignId: string, context: WorldPromptContext = {}): { npcNotes: Map<string, string>; block: string; parts: BlockParts | null } {
  const npcNotes = new Map<string, string>();
  if (!hasWorldDoc(campaignId)) {
    return { npcNotes, block: "", parts: null };
  }
  const { doc, entities: all } = worldView(campaignId);
  // A retired entry is history the world no longer holds to.
  const entities = all.filter((entity) => canonAdmits(entity.entry.canon, "play"));
  const byRef = new Map(entities.map((entity) => [entity.ref, entity]));
  const nameOf = (ref: string) => byRef.get(ref)?.name ?? "";
  // A secret told to some characters is one of the party's and not yet the
  // party's own: named apart, with who knows it. One whose characters have
  // all left the table is the GM's alone again.
  const told = doc.secrets.filter((secret) => secretReach(secret) === "some");
  const heroes = told.length ? sheetNamesById(campaignId) : new Map<string, string>();
  const knowers = new Map(told.map((secret) => [secret.id, toldNames(secret, (id) => heroes.get(id) ?? "")]));
  const some = told.filter((secret) => knowers.get(secret.id)!.length);
  const open = doc.secrets.filter((secret) => secretReach(secret) !== "party" && !some.includes(secret));
  const learned = doc.secrets.filter((secret) => secretReach(secret) === "party");
  const text = context.text ?? "";
  // The states the block's tags use, for the one line that explains them.
  const tagged: Canon[] = [];

  for (const entity of entities.filter((entry) => entry.shelf === "npc")) {
    const parts: string[] = [];
    if (entity.entry.hiddenTruth) parts.push(`secretly: ${cut(entity.entry.hiddenTruth, 140)}`);
    // A tie to a retired entry is left out with the entry. The ties are read
    // as the entry's page reads them (web.ts entryLinks): its own, then the
    // ones written from the other end, turned round where the words have a
    // mirror (Irene "parent of" Ashley is Ashley's "child of Irene") and
    // otherwise said whole, ending on this entry ("Mira loves Ivo"). Those
    // used to read "Mira is loves them", and a tie written from both ends
    // was said twice.
    const { rows, told } = entryLinks(entity.ref, doc.links, (ref) => byRef.has(ref));
    const ties = [
      ...rows.flatMap((row) => row.links.map(({ link, other }) => ({ link, words: `${row.label} ${nameOf(other)}` }))),
      ...told.map((link) => ({ link, words: `${nameOf(link.from)} ${link.label} ${entity.name}` })),
    ]
      // Four fit. What holds today is told before what has ended
      // (formerly.ts), so a long past never pushes out who they serve now.
      .sort((a, b) => Number(isPast(a.link.label)) - Number(isPast(b.link.label)))
      .slice(0, 4)
      .map(({ link, words }) => {
        const ranked = link.rank ? `${words} (${link.rank})` : words;
        return link.veracity === "hidden" ? `${ranked} (hidden)` : link.veracity === "believed" ? `${ranked} (believed, untrue)` : ranked;
      });
    if (ties.length) parts.push(ties.join("; "));
    const keeps = [...open, ...some].filter((secret) => secret.knownBy.includes(entity.ref)).slice(0, 3).map((secret) => secret.title);
    if (keeps.length) parts.push(`knows: ${keeps.join("; ")}`);
    if (parts.length) npcNotes.set(entity.name, cut(parts.join(" | "), NPC_NOTE_MAX));
  }

  // Who and what is in play: named in the newest messages, or where the
  // party stands and who lives there.
  const here = entities.find((entity) => entity.shelf === "location" && entity.table.here === true);
  const present = new Set<string>([
    ...(here ? [here.ref] : []),
    ...entities.filter((entity) => entity.shelf === "npc" && here && textKey(String(entity.table.home ?? "")) === textKey(here.name)).map((entity) => entity.ref),
  ]);
  const scored = entities
    .map((entity) => ({ entity, score: mentionScore(entity, text) * 2 + (present.has(entity.ref) ? 1 : 0) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  const relevant = new Set(scored.map((row) => row.entity.ref));

  const inPlay: Array<{ line: string; said: boolean }> = [];
  for (const { entity } of scored.slice(0, RELEVANT_MAX)) {
    const article = accountOf(entity);
    const fields = fieldsLine(doc, entity);
    const picked = pickEvents(doc.events.filter((event) => event.refs.includes(entity.ref)), doc.calendars, "play", 2);
    const events = picked.map((event) => `${eventLine(event, doc.calendars)}${event.body ? ` (${cut(event.body, 100)})` : ""}`);
    // A place the GM keeps off the players' map until they get there
    // (src/lib/overworld/place-visibility.ts) is one the party has not found:
    // the narrator may lead them to it, not speak of it as known.
    const unfound = entity.shelf === "location" && entity.table.hidden === true && entity.table.visited !== true && entity.table.here !== true;
    const status = `${canonTag(entity.entry.canon)}${unfound ? " (the party has not found this place yet)" : ""}`;
    const parts = [
      article ? cut(article.replace(/\s+/g, " "), ARTICLE_MAX) : "",
      fields,
      events.length ? `history: ${events.join("; ")}` : "",
      entity.shelf !== "npc" && entity.entry.hiddenTruth ? `secretly: ${cut(entity.entry.hiddenTruth, 140)}` : "",
    ].filter(Boolean);
    if (parts.length) {
      // How the name is said goes with an entry given in full, and nowhere
      // else in the note (src/lib/worldforge/say.ts).
      const said = sayNote(entity.entry);
      inPlay.push({ line: `- ${entity.name}${status}: ${[said, ...parts].filter(Boolean).join(" | ")}`, said: Boolean(said) });
      tagged.push(entity.entry.canon, ...picked.map((event) => event.canon));
    }
  }

  // Secrets and hidden truths, the ones about what is in play first, then
  // the ones of the party's own realm before those of another.
  const aboutPlay = (refs: string[]) => refs.some((ref) => relevant.has(ref));
  const awayOf = realmAway(byRef, context.realm);
  const away = (refs: string[]) => refs.some(awayOf) && !refs.some((ref) => !awayOf(ref) && byRef.has(ref));
  const secrets = [...open].sort(
    (a, b) =>
      Number(aboutPlay([b.subject, ...b.knownBy])) - Number(aboutPlay([a.subject, ...a.knownBy])) ||
      Number(away([a.subject, ...a.knownBy])) - Number(away([b.subject, ...b.knownBy])),
  );
  const lines: string[] = [];
  for (const secret of secrets.slice(0, 8)) {
    const about = secret.subject ? ` (about ${nameOf(secret.subject)})` : "";
    const knowers = secret.knownBy.map(nameOf).filter(Boolean);
    lines.push(`- Secret: ${secret.title}${about}${secret.notes ? `: ${cut(secret.notes, 140)}` : ""}${knowers.length ? ` [known by ${knowers.slice(0, 4).join(", ")}]` : ""}`);
  }
  const truths = entities
    .filter((entry) => entry.shelf !== "npc" && entry.entry.hiddenTruth && !scored.slice(0, RELEVANT_MAX).some((row) => row.entity.ref === entry.ref))
    .sort((a, b) => Number(relevant.has(b.ref)) - Number(relevant.has(a.ref)) || Number(awayOf(a.ref)) - Number(awayOf(b.ref)));
  for (const entity of truths.slice(0, 6)) {
    lines.push(`- ${entity.name}${canonTag(entity.entry.canon)}: ${cut(entity.entry.hiddenTruth, 140)}`);
    tagged.push(entity.entry.canon);
  }
  // What the party has found out is theirs now: the narrator keeps to it and
  // lets the characters speak of it, rather than forgetting it was ever a
  // secret. The ones about what is in play first.
  const known = [...learned]
    .sort((a, b) => Number(aboutPlay([b.subject, ...b.knownBy])) - Number(aboutPlay([a.subject, ...a.knownBy])))
    .slice(0, 4)
    .map((secret) => {
      const about = secret.subject && nameOf(secret.subject) ? ` (about ${nameOf(secret.subject)})` : "";
      return `- Learned: ${secret.title}${about}${secret.notes ? `: ${cut(secret.notes, 140)}` : ""}`;
    });
  const private_ = [...some]
    .sort((a, b) => Number(aboutPlay([b.subject, ...b.knownBy])) - Number(aboutPlay([a.subject, ...a.knownBy])))
    .slice(0, 4)
    .map((secret) => {
      const about = secret.subject && nameOf(secret.subject) ? ` (about ${nameOf(secret.subject)})` : "";
      return `- Only ${knowers.get(secret.id)!.join(", ")}: ${secret.title}${about}${secret.notes ? `: ${cut(secret.notes, 140)}` : ""}`;
    });
  if (!inPlay.length && !lines.length && !known.length && !private_.length) {
    return { npcNotes, block: "", parts: null };
  }
  let block = "";
  const add = (line: string) => {
    if (block.length + line.length + 1 > BLOCK_MAX) return false;
    block = block ? `${block}\n${line}` : line;
    return true;
  };
  const parts: BlockParts = { sections: [] };
  // `rule` is a line the entries that went in need after them (how a name's
  // spoken line is used), an entry like them, so it stands and moves with them.
  const section = (heading: string, entries: string[], rule?: (shown: string[]) => string) => {
    if (!entries.length) return;
    // A heading that no longer fits is left out and its lines still try, as
    // they always did.
    const shown: string[] = [];
    parts.sections.push({ heading: add(heading) ? heading : "", entries: shown });
    for (const line of entries) {
      if (!add(line)) break;
      shown.push(line);
    }
    const after = rule?.(shown);
    if (after && add(after)) shown.push(after);
  };
  const legend = canonLegend(tagged);
  if (legend && add(legend)) parts.lead = legend;
  section("From the world's WorldForge, about who and what is in play now (the article is what the world knows and may surface as the party learns it; anything marked secretly is the GM's):", inPlay.map((row) => row.line), (shown) => (inPlay.some((row) => row.said && shown.includes(row.line)) ? SAY_RULE : ""));
  section("From the world's WorldForge (GM-only; the party has not learned these, so let them surface through play and never state them outright):", lines);
  section("From the world's WorldForge, secrets only the named characters have learned (the rest of the party has not: keep them out of narration the whole table reads, and tell those characters in a whisper, until they are shared):", private_);
  section("From the world's WorldForge, secrets the party has learned (established for them now: keep to them, and the characters may speak of them):", known);
  return { npcNotes, block, parts };
}
