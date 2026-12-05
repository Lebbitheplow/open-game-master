import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { getFloor, setFloor, type Floor } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { heroFell } from "@/lib/characters/fallen-logic";
import { fightHoldsFloor, floorAfterRelease, skipCurrentTurn } from "@/lib/dm/encounter-tools";
import { getActiveEncounter } from "@/lib/db/encounters";
import { handOnFromBanner } from "@/lib/dm/invoke";
import { keepRollsLeftBehind } from "@/lib/dm/pending-roll-land";
import { requestDmTurn } from "@/lib/dm/loop";
import { settleTableWait, tableWaitHasAnswers } from "@/lib/dm/table-wait";
import { publishPersisted } from "@/lib/events";
import { spotlightHasAnswers, spotlightOn } from "@/lib/dm/spotlight-logic";
import { floorMoved, floorMovedLine } from "@/lib/dm/floor-expect-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A person running the table wants the opposite verb too: not only "let
// them go" but "hold it", and "you two, now". `set` takes the floor
// straight there; without it the route keeps its original release-only
// behavior, so nothing that already calls it changes.
const setFloorSchema = z.object({
  set: z.enum(["open", "hold", "spotlight"]).optional(),
  // spotlight only.
  characterIds: z.array(z.string()).max(12).optional(),
  prompt: z.string().trim().max(300).optional(),
  // The floor the press was made against (src/lib/dm/floor-expect-logic.ts):
  // one that has moved since is answered 409 and nothing is done.
  expect: z
    .object({
      mode: z.enum(["open", "hold", "spotlight", "initiative"]),
      currentName: z.string().max(120).optional(),
      round: z.number().int().min(0).max(100_000).optional(),
    })
    .optional(),
});

// Release, layered: a hold opens into its stored next floor (which may be a
// spotlight); a spotlight force-opens. Releasing a partially answered
// spotlight hands the answers so far to the DM; releasing a hold or a fully
// unanswered spotlight wakes nobody (there is nothing to answer).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  // The floor is left as it was through a break, so Resume picks up there;
  // a release here would also skip a turn or play the enemies.
  const paused = refuseDuringBreak(campaignId);
  if (paused) {
    return paused;
  }
  const floor = getFloor(campaignId);

  const parsed = setFloorSchema.safeParse(await request.json().catch(() => ({})));
  // A body it cannot read was taken as a bare release, which skips a turn in
  // a fight: it is refused instead.
  if (!parsed.success) {
    return Response.json({ error: "That floor request could not be read." }, { status: 400 });
  }
  if (parsed.data.expect && floorMoved(floor, parsed.data.expect)) {
    return Response.json({ error: floorMovedLine(floor), floor }, { status: 409 });
  }
  const wanted = parsed.data.set;
  if (wanted) {
    // Initiative is the encounter's to own; nothing sets the floor into or
    // out of it but the combat engine. That includes a hold that opens back
    // into it, which "open floor" used to discard.
    if (fightHoldsFloor(campaignId)) {
      return Response.json(
        { error: "The initiative order owns the floor while a fight is running." },
        { status: 409 },
      );
    }
    let next: Floor;
    if (wanted === "open") {
      next = { mode: "open" };
    } else if (wanted === "hold") {
      next = { mode: "hold", next: { mode: "open" } };
    } else {
      const wantedIds = new Set(parsed.data?.characterIds ?? []);
      const named = listSheets(campaignId)
        // A hero who fell answers nothing (issue 655): the floor would
        // wait on them until someone released it.
        .filter((sheet) => wantedIds.has(sheet.id) && !sheet.isCompanion && !heroFell(sheet));
      if (!named.length) {
        return Response.json(
          { error: "Pick at least one living player character to give the floor to." },
          { status: 400 },
        );
      }
      // Under "All active" each hero picked answers for itself (issue 1185).
      next = spotlightOn(named, parsed.data?.prompt ?? "", context.campaign.gameSettings.multiCharacter === "all_active");
    }
    setFloor(campaignId, next);
    publishPersisted(campaignId, "floor_changed", { floor: next });
    // An open floor at a table that waits for everyone starts a beat, and
    // answers now what was posted before it opened (issue 636).
    if (settleTableWait(campaignId)) {
      requestDmTurn(campaignId);
    }
    return Response.json({ ok: true, floor: next });
  }

  // An open table waiting for everyone (src/lib/dm/table-wait.ts):
  // releasing it is "go on now", and the held turn answers whoever has.
  if (floor.mode === "open" && tableWaitHasAnswers(campaignId)) {
    requestDmTurn(campaignId);
    return Response.json({ ok: true });
  }

  // In combat, "release" means skip the absent player's turn: the pointer
  // advances and the DM plays any intervening enemies.
  if (floor.mode === "initiative") {
    const before = getActiveEncounter(campaignId);
    const skipped = before?.orderReady ? before.order[before.turnIndex] : undefined;
    if (skipCurrentTurn(campaignId)) {
      // A card the skipped player left open goes with their turn.
      keepRollsLeftBehind(context.campaign, skipped?.kind === "pc" ? skipped.characterId : null);
      requestDmTurn(campaignId);
    }
    return Response.json({ ok: true });
  }
  // A hold put up for the enemies' turns: releasing it is handing the turn
  // on (src/lib/dm/enemies-due.ts, src/lib/dm/invoke.ts handOnFromBanner).
  if (floor.mode === "hold" && floor.next.mode === "initiative" && getActiveEncounter(campaignId)?.legendary.due?.length) {
    const error = handOnFromBanner(context.campaign);
    if (error) {
      return Response.json({ error }, { status: 409 });
    }
    // The turn handed on turned the round over into the next round's
    // enemies (issue 713): where the AI runs them, it is woken to play them.
    if (getActiveEncounter(campaignId)?.legendary.due?.length) {
      requestDmTurn(campaignId);
    }
    return Response.json({ ok: true });
  }
  // A hold opens into its stored spotlight; anything else opens into the
  // fight's floor while a fight runs (read fresh from the pointer, which may
  // have moved under the hold), and the open table otherwise.
  const next: Floor =
    floor.mode === "hold" && floor.next.mode === "spotlight" ? floor.next : floorAfterRelease(campaignId);
  setFloor(campaignId, next);
  publishPersisted(campaignId, "floor_changed", { floor: next });
  if (floor.mode === "spotlight" && spotlightHasAnswers(floor)) {
    requestDmTurn(campaignId);
  } else if (settleTableWait(campaignId)) {
    // A move posted while the narration was still being written, at a table
    // that holds after each narration: the hold kept the narration from
    // settling the table, so the release answers it (issue 636).
    requestDmTurn(campaignId);
  }
  return Response.json({ ok: true });
}
