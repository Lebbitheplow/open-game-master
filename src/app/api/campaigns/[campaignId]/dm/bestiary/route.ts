import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { documentTitle, getEntryDetail, searchMonsters } from "@/lib/content";
import { withBestEffort } from "@/lib/content/entry-labels";
import { rulebookPageIdFor } from "@/lib/rulebook/catalog-rows";
import { reskinFor, rosterLabel, searchSrdTable } from "@/lib/bestiary";
import { textKey } from "@/lib/language/text-logic";
import { tableAuthors } from "@/lib/db/homebrew";
import { normalizeCreatureType, parseMonster } from "@/lib/bestiary/statblock";
import {
  checkMonsterDraft,
  draftFromCr,
  draftFromStats,
  MONSTER_NAME_MAX,
  readMonster,
} from "@/lib/bestiary/monster-draft";
import {
  createHomebrewMonster,
  getHomebrewMonster,
  historyFrom,
  listHomebrewMonsters,
} from "@/lib/bestiary/homebrew-monsters";
import { originOf } from "@/lib/bestiary/origin-logic";
import { copiedProvenance, madeHere, readProvenance } from "@/lib/provenance/provenance-logic";
import { markHomebrewEditor } from "@/lib/db/homebrew";
import { shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { needsLeft } from "@/lib/content/levelup-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The bestiary forge. GET lists the monsters this DM has built and searches
// the content pack for something to start from; POST adds one.
//
// A monster is owned by the USER, not by this campaign
// (src/lib/bestiary/homebrew-monsters.ts), so the campaign id in the path is
// the DM check and nothing else: it decides whether you may use this tool,
// not which monsters you see. The one exception: in a shared workshop a
// co-author sees and adds to its owner's monsters, the workshop's Bestiary
// (src/lib/db/workshop-coauthors.ts shelfOwnerFor).

// A new monster says who made it, for a shared workshop's "last edited by".
function madeBy<T extends { id: string }>(userId: string, monster: T): T & { updatedBy: string } {
  markHomebrewEditor(monster.id, userId);
  return { ...monster, updatedBy: userId };
}

const searchSchema = z.object({
  q: z.string().trim().max(80).optional(),
  maxCr: z.coerce.number().min(0).max(30).optional(),
  // The encounter roster (play=1) is not offered what a 5.1 table does not
  // play; the forge, which copies a block to change it, is, labeled.
  play: z.literal("1").optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const url = new URL(request.url);
  const parsed = searchSchema.safeParse({
    q: url.searchParams.get("q") ?? undefined,
    maxCr: url.searchParams.get("maxCr") ?? undefined,
    play: url.searchParams.get("play") ?? undefined,
  });
  const query = parsed.success ? parsed.data : {};

  // The search runs only when asked for. A DM opening the panel wants their
  // own monsters, not 3,207 rows of Open5e.
  const { levelUp } = context.campaign.gameSettings;
  const found = query.q
    ? searchMonsters({ q: query.q, limit: 25, maxCr: query.maxCr, unoffered: !query.play, levelUp }).map((entry) => ({
        slug: entry.slug,
        name: entry.name,
        source: entry.source,
        // The book it is from, for its row: two books' goblins are two blocks.
        ...(entry.document ? { document: entry.document } : {}),
        // What it uses that this game does not play, and whether its block
        // is the reader's unchecked best effort, for its labels.
        ...(needsLeft(entry.needs ?? [], levelUp).length ? { needs: needsLeft(entry.needs ?? [], levelUp) } : {}),
        ...((withBestEffort("monsters", entry) as { bestEffort?: boolean }).bestEffort ? { bestEffort: true } : {}),
        cr: typeof entry.data.cr === "number" ? entry.data.cr : 0,
        type: normalizeCreatureType(entry.data.type) ?? "",
        // The world pack's own picture of this monster, when it carries one.
        art: reskinFor(context.campaign.gameSettings, entry.slug)?.art,
      }))
    : [];
  // With no content pack, the roster still finds the SRD creatures the
  // server would deploy from its bundled table. Not the forge's search: a
  // block is copied from the pack alone (POST below).
  const table = query.q && query.play
    ? searchSrdTable(query.q, { limit: 25, maxCr: query.maxCr }).map((creature) => ({
        slug: creature.slug,
        name: creature.name,
        source: "srd" as const,
        cr: creature.cr,
        type: normalizeCreatureType(creature.type) ?? "",
        art: reskinFor(context.campaign.gameSettings, creature.slug)?.art,
      }))
    : [];

  // A search also says what a roster line should call each of the DM's own
  // monsters (MonsterRosterPicker): the ref when its name would deploy a
  // published monster of the same name.
  const authors = { userIds: tableAuthors(campaignId) };
  // Who saved each monster last, by name, for a shared workshop's list.
  const names = new Map<string, string>();
  const named = <T extends { updatedBy?: string }>(monster: T) => {
    if (!monster.updatedBy) return monster;
    if (!names.has(monster.updatedBy)) names.set(monster.updatedBy, getUserById(monster.updatedBy)?.username ?? "Someone");
    return { ...monster, updatedByName: names.get(monster.updatedBy)! };
  };
  const monsters = listHomebrewMonsters(shelfOwnerFor(campaignId, context.user.id)).map((monster) =>
    named(query.q ? { ...monster, rosterName: rosterLabel(monster.slug, monster.draft.name, context.campaign.gameSettings, authors) } : monster),
  );
  return Response.json({
    monsters,
    // The roster adds a creature by its name, and a name deploys one block
    // (resolveMonster reads the first published creature of that name), so
    // there the other books' creatures of a name were chips that did the
    // same thing twice: a GM saw two Goblins, two Owlbears and every dragon
    // doubled. The forge copies a block by its slug and keeps them all.
    found: query.play ? firstOfEachName([...found, ...table]) : [...found, ...table],
    // For the thumbnails: a high-rating monster draws this setting's boss
    // plate (src/lib/placeholders.ts).
    genre: context.campaign.gameSettings.genre,
  });
}

function firstOfEachName<T extends { name: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = textKey(row.name);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

// The three ways a monster starts: at a challenge rating, from something in
// the content pack, or from a full block a DM already has on screen.
const bodySchema = z.union([
  z.object({
    from: z.literal("cr"),
    name: z.string().trim().min(1).max(MONSTER_NAME_MAX),
    cr: z.number().min(0).max(30),
  }),
  z.object({
    from: z.literal("monster"),
    name: z.string().trim().min(1).max(MONSTER_NAME_MAX).optional(),
    slug: z.string().trim().min(1).max(120),
    // Answers with the copy instead of keeping it, so it opens unsaved and
    // nothing lands on the shelf until its author says so. A host from
    // before this keeps it at once and answers as it always did.
    preview: z.boolean().optional(),
  }),
  z.object({
    from: z.literal("draft"),
    draft: z.unknown(),
    desc: z.string().trim().max(8_000).default(""),
    origin: z.unknown().optional(),
    adjust: z.unknown().optional(),
    // Where it came from (src/lib/provenance/provenance-logic.ts): a pasted
    // block's import, a copy's inherited one, a model's draft ("Draft a
    // creature", or the GM's own AI client over MCP). Read through its schema; left
    // out, the monster was made here.
    provenance: z.unknown().optional(),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "That is not a monster this can start from." }, { status: 400 });
  }
  const body = parsed.data;

  if (body.from === "cr") {
    return Response.json(
      { monster: madeBy(context.user.id, createHomebrewMonster(shelfOwnerFor(campaignId, context.user.id), draftFromCr(body.name, body.cr), "", {}, madeHere())) },
      { status: 201 },
    );
  }

  if (body.from === "monster") {
    // Only the content pack, deliberately. getEntryDetail refuses a
    // "homebrew:" slug outright (src/lib/content/index.ts), which is the
    // behaviour wanted here: this path exists to get an owlbear onto the
    // screen, and copying one of the DM's own monsters is a different button.
    // A preview may start from one of the DM's own too ("Make it yours" in
    // the reference, where their monsters are listed beside the books').
    const own = body.preview && body.slug.startsWith("homebrew:") ? getHomebrewMonster(shelfOwnerFor(campaignId, context.user.id), body.slug.slice("homebrew:".length)) : null;
    if (own) {
      const copy = { ...own.draft, name: body.name ?? own.draft.name };
      // A copy of the DM's own keeps where the original came from.
      return Response.json({ preview: { draft: copy, desc: own.desc, readout: readMonster(copy), origin: originOf(own.draft, { name: own.draft.name, slug: own.slug }), ...(own.provenance ? { provenance: own.provenance } : {}) } });
    }
    const entry = getEntryDetail("monsters", body.slug);
    if (!entry) {
      return Response.json(
        { error: "That monster is not in the content pack." },
        { status: 404 },
      );
    }
    const cr = typeof entry.data.cr === "number" ? entry.data.cr : 0;
    const stats = parseMonster(entry.data, cr);
    // The copy remembers the entry it came from and, for the SRD's own, the
    // bundled rulebook page it is printed on (PrintedBlockView reads it).
    const page = entry.documentSlug === "wotc-srd" ? rulebookPageIdFor("monster", entry.name) : null;
    if (stats.printed) {
      stats.printed.source = { name: entry.name, document: documentTitle(entry.documentSlug), ...(page ? { rulebook: page } : {}) };
    }
    // Through the same check a save goes through, so a field the check
    // rounds or clips is not called a change the author made.
    const checked = checkMonsterDraft({ name: body.name ?? entry.name, ...draftFromStats(entry.name, stats).stats });
    if ("error" in checked) {
      return Response.json({ error: checked.error }, { status: 400 });
    }
    const draft = checked.draft;
    const origin = originOf(draft, { name: entry.name, document: documentTitle(entry.documentSlug), slug: entry.slug, ...(page ? { rulebook: page } : {}) });
    const provenance = copiedProvenance({ source: entry.documentSlug === "wotc-srd" ? "bundled" : "published", document: documentTitle(entry.documentSlug) });
    if (body.preview) {
      return Response.json({ preview: { draft, desc: "", readout: readMonster(draft), origin, provenance } });
    }
    return Response.json(
      { monster: madeBy(context.user.id, createHomebrewMonster(shelfOwnerFor(campaignId, context.user.id), draft, "", { origin }, provenance)) },
      { status: 201 },
    );
  }

  const checked = checkMonsterDraft(body.draft);
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  return Response.json(
    { monster: madeBy(context.user.id, createHomebrewMonster(shelfOwnerFor(campaignId, context.user.id), checked.draft, body.desc, historyFrom(body), readProvenance(body.provenance) ?? madeHere())) },
    { status: 201 },
  );
}
