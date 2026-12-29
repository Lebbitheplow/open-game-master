import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import {
  WorldArchiveError,
  commitWorldImport,
  currentWorldJob,
  discardWorldTransfer,
  startWorldCheck,
  startWorldExport,
  worldTransferDir,
} from "@/lib/ops/world-archive";
import {
  commitWorldMove,
  confirmWorldMoved,
  currentMove,
  findWorldMove,
  leaveWorldMove,
  moveLookup,
  offerWorldMove,
  takeWorldMove,
  withdrawWorldMove,
} from "@/lib/ops/world-move";
import { isDeviceWorld } from "@/lib/server-env";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const worldSchema = z.object({
  action: z.enum(["export", "check", "commit", "discard"]),
  name: z.string().optional(),
  ownerPassword: z.string().optional(),
});

const deviceSchema = z.object({ id: z.string().max(64), name: z.string().max(200) });

// The same by code, straight to another device (src/lib/ops/world-move.ts).
const moveSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("move-offer"),
    tableSecrets: z.record(z.string().max(12), z.string().max(128)).default({}),
    lanOrigins: z.array(z.string().max(300)).max(4).default([]),
    code: z.string().max(60).optional(),
    device: deviceSchema.extend({ key: z.string().max(64) }).optional(),
  }),
  z.object({ action: z.literal("move-withdraw") }),
  z.object({ action: z.literal("move-arrived") }),
  z.object({ action: z.literal("move-lookup"), code: z.string().max(60) }),
  z.object({ action: z.literal("move-find"), code: z.string().max(60), origins: z.array(z.string().max(300)).max(6) }),
  z.object({ action: z.literal("move-take"), name: z.string().max(100) }),
  z.object({ action: z.literal("move-commit"), name: z.string().max(100), ownerPassword: z.string().max(200), device: deviceSchema.optional() }),
  z.object({ action: z.literal("move-leave") }),
]);

async function moveAction(body: z.infer<typeof moveSchema>): Promise<Response> {
  switch (body.action) {
    case "move-offer":
      return Response.json({ move: await offerWorldMove(body) }, { status: 202 });
    case "move-withdraw":
      withdrawWorldMove();
      return Response.json({ ok: true });
    case "move-arrived":
      confirmWorldMoved();
      return Response.json({ move: currentMove() });
    case "move-lookup":
      return Response.json({ lookup: await moveLookup(body.code) });
    case "move-find":
      return Response.json({ found: await findWorldMove(body) });
    case "move-take":
      return Response.json({ job: takeWorldMove(body.name) }, { status: 202 });
    case "move-commit":
      return Response.json({ ...(await commitWorldMove(body.name, body.ownerPassword, body.device)), restart: true });
    case "move-leave":
      await leaveWorldMove();
      return Response.json({ ok: true });
  }
}

function failed(error: unknown): Response {
  return Response.json(
    { error: error instanceof Error ? error.message : "The world transfer failed." },
    { status: error instanceof WorldArchiveError ? error.status : 500 },
  );
}

// A device world in one file and back (src/lib/ops/world-archive.ts),
// asked for by the apps' Settings. Only the apps' own worlds have it: a
// server keeps its backups (/api/admin/backup).
async function gate(): Promise<Response | null> {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  return isDeviceWorld() ? null : Response.json({ error: "Not found." }, { status: 404 });
}

// What the export or the check is doing now, and its outcome once done.
export async function GET() {
  const refused = await gate();
  if (refused) {
    return refused;
  }
  return Response.json({ job: currentWorldJob(), dir: worldTransferDir(), move: currentMove() });
}

// { action: "export" } packs the world into world-transfer/; "check" with
// the name of a file the app put there unpacks and verifies it; "commit"
// with that name and the password the app keeps for the owner swaps it in;
// "discard" drops whatever is staged. The "move-" actions are moveAction's.
export async function POST(request: Request) {
  const refused = await gate();
  if (refused) {
    return refused;
  }
  const raw = await request.json().catch(() => ({}));
  const move = moveSchema.safeParse(raw);
  if (move.success) return moveAction(move.data).catch(failed);
  const parsed = worldSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }
  const body = parsed.data;
  try {
    if (body.action === "export") {
      return Response.json({ job: startWorldExport() }, { status: 202 });
    }
    if (body.action === "check" && typeof body.name === "string") {
      return Response.json({ job: startWorldCheck(body.name) }, { status: 202 });
    }
    if (body.action === "commit" && typeof body.name === "string") {
      const committed = await commitWorldImport(body.name, typeof body.ownerPassword === "string" ? body.ownerPassword : "");
      return Response.json({ ...committed, restart: true });
    }
    if (body.action === "discard") {
      await discardWorldTransfer();
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    return failed(error);
  }
}
