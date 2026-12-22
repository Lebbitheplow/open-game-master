import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { campaignCreationRefusal, canCreateCampaigns } from "@/lib/shared-host";
import { ENTRY_KINDS, type ForeignEntry } from "@/lib/format-import/format-logic";
import { REVIEW_BATCH } from "@/lib/format-import/review-logic";
import { reviewEntry } from "@/lib/format-import/review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Import from a file" (src/lib/format-import): a batch of the entries the
// page read from a 5etools, Improved Initiative, Fight Club 5e or Fantasy
// Statblocks file, each checked as a pasted stat block is and set beside
// SRD 5.1. Nothing is stored: the ticked entries become a workshop bundle
// that /api/workshops/import previews and imports like any bundle file.
// The page sends a large file a batch at a time, so neither side is held.

const record = z.record(z.string(), z.unknown());
const words = (max: number, count: number) => z.array(z.string().max(max)).max(count).default([]);

// What the review needs of an entry; the reader's own notes stay in the
// page (and an object schema drops them unread).
const entrySchema = z.object({
  id: z.string().min(1).max(60),
  kind: z.enum(ENTRY_KINDS),
  name: z.string().trim().min(1).max(200),
  credit: z.string().max(200).default(""),
  edition: z.enum(["2014", "2024"]).default("2014"),
  refs: z.object({ spell: words(120, 60).optional(), creature: words(120, 60).optional() }).optional(),
  basedOn: z.string().max(120).optional(),
  monster: record.optional(),
  spell: record.optional(),
  item: record.optional(),
  data: record.optional(),
  rows: z.array(z.object({ min: z.number(), max: z.number(), text: z.string().max(2_000) })).max(400).optional(),
});

const bodySchema = z.object({
  entries: z.array(entrySchema).min(1).max(REVIEW_BATCH),
  // Per entry id, the SRD 5.1 creature it plays as, or null for its own
  // numbers; an entry left out takes the review's own choice.
  srd: z.record(z.string().max(60), z.string().trim().max(120).nullable()).default({}),
});

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  if (!canCreateCampaigns(user)) return campaignCreationRefusal();
  const raw = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Those entries could not be read. Pick the file again." }, { status: 400 });
  }
  const { srd } = parsed.data;
  const reviews = parsed.data.entries.map((entry) =>
    reviewEntry(entry as unknown as ForeignEntry, { userId: user.id, ...(entry.id in srd ? { srd: srd[entry.id] } : {}) }),
  );
  return Response.json({ reviews });
}
