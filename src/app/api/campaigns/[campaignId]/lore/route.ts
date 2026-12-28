import { hasInlineDice } from "@/lib/dm/inline-dice-logic";
import { keptInlineTotals, loreAsRolled, loreSubject } from "@/lib/db/inline-rolls";
import {
  isErrorResponse,
  requireStoryAuthority,
  requireMember,
  steersStory,
} from "@/lib/campaign-api";
import { insertLoreEntry, listLoreEntries } from "@/lib/db/lore";
import { ingestLoreAttachment } from "@/lib/dm/lore-attachments";
import {
  loreVisibleTo,
  normalizeLoreAudience,
  normalizeLoreInput,
  normalizeLoreStyle,
  loreBodyOverflow,
  sealedFence,
  stripSecretBlocks,
  withWriting,
} from "@/lib/dm/world-lore-logic";
import { loreReaderFor } from "@/lib/dm/lore-reader";
import { hasWriting, writtenIn } from "@/lib/language/table-dictionaries";
import { loreEntryBodySchema } from "@/lib/schemas/lore-entry";
import { isUploadedImagePath, isUploadedPdfPath } from "@/lib/uploads";
import { publishEphemeral } from "@/lib/events";
import { recordsChanged } from "@/lib/workshop/record-events";
import { normalizeLoreAliases, normalizeLorePriority } from "@/lib/dm/lore-keys-logic";
import { loreAliasesOf, saysOf, setLoreAliases } from "@/lib/db/world-forge";
import { withSay } from "@/lib/worldforge/say";
import { playerLore } from "@/lib/worldforge/player-view-logic";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The world bible is party-visible; only the lead writes it. An entry the
// lead marked as theirs alone (docs/workshop-parity-audit.md phase 14) is
// left out of a player's list here, so it never crosses the wire to a
// browser that should not hold it.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const dm = steersStory(context);
  // "View as a player" (src/lib/worldforge/player-view-logic.ts): the
  // story's seat asks for the list exactly as a player who was written
  // nothing by name receives it, through the same filter the players' own
  // request takes below.
  // At a table, [[dice]] in an entry are the engine's: the GM sees each die
  // with the total kept for it, and a player reads the number the
  // storyteller read (src/lib/db/inline-rolls.ts). A workshop is prep, where
  // a tap only tries the roll, so its entries come back as written.
  const table = context.campaign.kind !== "workshop";
  // Rolled on the whole entry, the words the storyteller and the GM keep the
  // totals against, and only then are the secrets taken out: rolling the cut
  // text would key the totals to other words, and every reading would roll
  // them afresh for the other side.
  const asRolled = (entry: ReturnType<typeof listLoreEntries>[number]) => (table && hasInlineDice(entry.body) ? loreAsRolled(campaignId, entry) : entry);
  const query = new URL(request.url).searchParams;
  // How an entry's title is said goes to every seat that reads the entry
  // (src/lib/worldforge/say.ts).
  const says = saysOf(campaignId, "lore");
  if (dm && query.get("as") === "player") {
    // The player's view reads the numbers the players read.
    return Response.json(playerLore(listLoreEntries(campaignId).map(asRolled).map((entry) => withSay(entry, says)), writtenIn(campaignId)));
  }
  const entries = loreVisibleTo(listLoreEntries(campaignId), dm, context.user.id);
  const aliases = dm ? loreAliasesOf(campaignId) : new Map<string, string[]>();
  // A secret passage never crosses the wire to a player's browser, nor the
  // words of one written in a language none of their heroes reads.
  const reader = loreReaderFor(campaignId, context.user.id);
  const written = writtenIn(campaignId);
  // An agent program's read (src/lib/agents): how a passage looks on the page
  // is words nobody can follow, and would only lengthen what it reads.
  const page = query.get("for") !== "model";
  return Response.json({
    entries: dm
      ? entries.map((entry) => ({
          ...withSay(entry, says),
          // The other names an entry is found by are the GM's working: an
          // alias can be the very name a secret hides behind.
          aliases: aliases.get(entry.id) ?? [],
          // The browser has no dictionary to write a passage with, so a page
          // with one comes twice more: as the GM reads it, how each passage
          // looks beside its words, and as a player who reads none of it
          // holds it, for the handout the GM prints or shares.
          ...(page && hasWriting(entry.body, written)
            ? { writtenBody: withWriting(entry.body, written), playerBody: stripSecretBlocks(entry.body, { sealed: sealedFence, original: written }) }
            : {}),
          ...(table && hasInlineDice(entry.body) ? { rolled: keptInlineTotals(campaignId, loreSubject(entry.id), entry.body) } : {}),
        }))
      : entries.map((entry) => ({ ...withSay(entry, says), body: stripSecretBlocks(asRolled(entry).body, page ? reader : { ...reader, original: undefined }) })),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = loreEntryBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Invalid lore entry.") }, { status: 400 });
  }
  const raw = parsed.data;
  // Over the cap is refused with what would be lost, never cut (issue #302).
  const overflow = loreBodyOverflow(raw.body);
  if (overflow) {
    return Response.json({ error: engineLine(overflow, t) }, { status: 400 });
  }
  const input = normalizeLoreInput(raw);
  if (!input) {
    return Response.json({ error: t("Invalid lore entry.") }, { status: 400 });
  }
  // The picture went through /api/upload first; only a path this app wrote
  // is accepted, and anything else is refused rather than sanitized.
  if (raw.imagePath !== undefined && raw.imagePath !== "" && !isUploadedImagePath(raw.imagePath)) {
    return Response.json({ error: t("Not an uploaded file.") }, { status: 400 });
  }
  if (raw.attachmentPath !== undefined && raw.attachmentPath !== "" && !isUploadedPdfPath(raw.attachmentPath)) {
    return Response.json({ error: t("Not an uploaded PDF.") }, { status: 400 });
  }
  const entry = insertLoreEntry({
    campaignId,
    ...input,
    imagePath: typeof raw.imagePath === "string" ? raw.imagePath : "",
    audience: normalizeLoreAudience(raw.audience),
    attachmentPath: typeof raw.attachmentPath === "string" ? raw.attachmentPath : "",
    style: normalizeLoreStyle(raw.style),
    priority: normalizeLorePriority(raw.priority),
  });
  if (raw.aliases?.length) {
    setLoreAliases(campaignId, entry.id, normalizeLoreAliases(raw.aliases));
  }
  if (entry.attachmentPath) {
    void ingestLoreAttachment(entry).catch((error) => console.error("[lore] pdf ingest failed", error));
  }
  recordsChanged(campaignId, "lore", "world");
  // The Lore panel at every seat reads lore_updated; records_changed reaches
  // only the story's seats, so an entry shown to the party showed to nobody.
  publishEphemeral(campaignId, "lore_updated", {});
  return Response.json({ entry });
}
