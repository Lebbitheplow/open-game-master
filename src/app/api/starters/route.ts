import { currentUser, unauthorized } from "@/lib/auth";
import { listUserStarters, saveUserStarter } from "@/lib/db/user-starters";
import { readStarterBody, SAVED_STARTER_KINDS, savedStarterInput, type SavedStarterKind } from "@/lib/workshop/starters/saved-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A GM's own starters: GET lists them (?kind= one kind), POST saves one.
// They are the signed-in person's alone, like their homebrew shelf, so
// there is no campaign to check: the account is the scope.

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const kind = new URL(request.url).searchParams.get("kind");
  const known = (SAVED_STARTER_KINDS as readonly string[]).includes(kind ?? "") ? (kind as SavedStarterKind) : undefined;
  return Response.json({ starters: listUserStarters(user.id, known) });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const parsed = savedStarterInput.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A starter needs a kind, a name of up to 80 letters, and what it holds." }, { status: 400 });
  }
  const body = readStarterBody(parsed.data.kind, parsed.data.starter);
  if (!body.ok) {
    return Response.json({ error: body.error }, { status: 400 });
  }
  const saved = saveUserStarter(user.id, parsed.data.kind, parsed.data.name, body.body);
  if ("error" in saved) {
    return Response.json({ error: saved.error }, { status: 409 });
  }
  return Response.json({ starter: saved }, { status: 201 });
}
