import { isErrorResponse, requireMember, requireStoryAuthority, seesGmSide } from "@/lib/campaign-api";
import { insertFaction, listFactions } from "@/lib/db/factions";
import { getWorldDoc, hasWorldDoc, saysOf } from "@/lib/db/world-forge";
import { standingShelf } from "@/lib/world/law";
import { groupShelf } from "@/lib/worldforge/group-ties";
import { factionTypeFor, refOf } from "@/lib/worldforge/model";
import { withSay } from "@/lib/worldforge/say";
import { listNpcs } from "@/lib/db/npcs";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { normalizeFactionAttitude, reachOrder } from "@/lib/dm/faction-logic";
import { factionView } from "@/lib/dm/faction-view";
import { whisperReaders } from "@/lib/dm/whispers";
import { publishEphemeral } from "@/lib/events";
import { factionBodySchema } from "@/lib/schemas/faction";
import { isUploadedImagePath } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Factions (docs/vtt-parity-implementation-plan.md section 6). Everyone
// reads the table's view: name, blurb, attitude, standing in words and the
// members they know of. Goal and power are the DM's. A god's favour and
// ranks go to the player of the character they are about (faction-view.ts).
// One the party has not heard of is not in a player's answer at all.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const dm = seesGmSide(context);
  const party = getParty(campaignId);
  const npcs = listNpcs(campaignId).filter((npc) => !npc.archived);
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.isCompanion);
  // The reader's own characters, and one lent to them to play.
  const mine = new Set(sheets.filter((sheet) => whisperReaders(sheet).includes(context.user.id)).map((sheet) => sheet.id));
  // How a faction's or a god's name is said, for the row that is its own
  // (src/lib/worldforge/say.ts).
  const says = saysOf(campaignId, "faction");
  const listed = listFactions(campaignId).filter((faction) => dm || !faction.hidden);
  // Who serves whom and who belongs to what, as this reader may know it
  // (src/lib/worldforge/group-ties.ts): the tree the shelf is drawn as, and
  // each group's ties on its card. A player's answer is cut on the server,
  // so a tie they have not learned is not in it at all.
  const doc = hasWorldDoc(campaignId) ? getWorldDoc(campaignId) : null;
  // The widest reach first among the tops and among brothers, a group
  // nobody sized last (the factions design, step 4).
  const shelf = groupShelf(listed.map((faction) => ({ id: faction.id, name: faction.name, rank: reachOrder(faction.reach) })), doc?.links ?? [], dm);
  // How the groups stand with one another and whether each is outlawed
  // where the party stands (the factions design, step 3), cut for this
  // reader as the ties above are.
  const stands = standingShelf(campaignId, listed, dm, doc?.links);
  // The type its WorldForge entry is filed under, for the shelf's filter.
  // An author's own types are prep, so a player reads only "god" or not.
  const typeOf = (faction: (typeof listed)[number]) => {
    const entry = dm && doc ? doc.entries[refOf("faction", faction.id)] : null;
    return entry && doc ? factionTypeFor(doc, entry, faction.kind === "deity").name : "";
  };
  const factions = listed.map((faction) => ({ ...withSay(factionView(faction, { party, npcs, sheets, dm, mine }), says), ties: shelf.ties[faction.id] ?? [], ...(stands[faction.id] ?? {}), ...(typeOf(faction) ? { type: typeOf(faction) } : {}) }));
  return Response.json({ factions, tree: shelf.tree });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = factionBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid faction." }, { status: 400 });
  }
  const raw = parsed.data;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) {
    return Response.json({ error: "A faction needs a name." }, { status: 400 });
  }
  if (raw.portraitPath && !isUploadedImagePath(raw.portraitPath)) {
    return Response.json({ error: "Not an uploaded file." }, { status: 400 });
  }
  const faction = insertFaction(campaignId, {
    name,
    blurb: typeof raw.blurb === "string" ? raw.blurb : "",
    goal: typeof raw.goal === "string" ? raw.goal : "",
    attitude: normalizeFactionAttitude(raw.attitude),
    power: typeof raw.power === "number" ? raw.power : 1,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string") : [],
    portraitPath: typeof raw.portraitPath === "string" ? raw.portraitPath : "",
    ...(raw.kind ? { kind: raw.kind } : {}),
    ...(raw.ranks ? { ranks: raw.ranks } : {}),
    ...(raw.values ? { values: raw.values } : {}),
    hidden: raw.hidden === true,
    ...(raw.reach ? { reach: raw.reach } : {}),
  });
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ faction });
}
