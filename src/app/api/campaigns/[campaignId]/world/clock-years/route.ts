import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { listChapters } from "@/lib/db/chapters";
import { getClock } from "@/lib/db/clock";
import { getClockYears, setClockYears } from "@/lib/db/clock-years";
import { getWorldDoc } from "@/lib/db/world-forge";
import { requestT } from "@/lib/request-locale";
import { SHIFT_LIMIT, chapterClockYears, clockYear, clockYearsFor, clockYearsIn } from "@/lib/worldforge/chapter-dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// How the table clock's years read in one of the world's calendars
// (src/lib/worldforge/chapter-dates.ts): what places the campaign's chapters
// among the world's events on the Timeline. Whoever runs the story reads and
// sets it, as with the rest of the world; nobody else is told a year.

// What the Timeline reads: the setting (none while its calendar is gone),
// the year the clock shows now, and the clock's year each chapter closed in.
function answer(campaignId: string) {
  const clock = getClock(campaignId);
  return {
    clockYears: clockYearsIn(getClockYears(campaignId), getWorldDoc(campaignId).calendars),
    year: clockYear(clock.calendar, clock.instant),
    chapterYears: chapterClockYears(listChapters(campaignId), clock.calendar),
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(answer(campaignId));
}

// { calendarId, clockYear, worldYear }: the clock's year `clockYear` is
// `worldYear` in that calendar. The pair is sent, not the difference, so
// the game master's sentence is saved as they read it even if the clock has
// turned a year since the form opened.
const settingSchema = z.object({
  calendarId: z.string().min(1).max(80),
  clockYear: z.number().int().min(-SHIFT_LIMIT).max(SHIFT_LIMIT),
  worldYear: z.number().int().min(-SHIFT_LIMIT).max(SHIFT_LIMIT),
});

export async function PUT(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = settingSchema.safeParse(await request.json().catch(() => ({})));
  const setting = parsed.success ? clockYearsFor(parsed.data.calendarId, parsed.data.clockYear, parsed.data.worldYear) : null;
  if (!setting || !clockYearsIn(setting, getWorldDoc(campaignId).calendars)) {
    return Response.json({ error: t("Name one of the world's calendars and a year in it.") }, { status: 400 });
  }
  setClockYears(campaignId, setting);
  return Response.json(answer(campaignId));
}

// Back to no setting: every chapter returns to the band.
export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  setClockYears(campaignId, null);
  return Response.json(answer(campaignId));
}
