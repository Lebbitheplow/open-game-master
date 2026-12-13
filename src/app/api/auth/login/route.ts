import { z } from "zod";
import { PasswordBusyError, dummyPasswordHash, passwordBusyResponse, startSession, verifyPassword } from "@/lib/auth";
import { getUserByUsername } from "@/lib/db/users";
import { checkPasswordAttempt, clientIp, recordPasswordFailure, recordPasswordSuccess } from "@/lib/login-throttle";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(24),
  password: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  const raw = await request.json().catch(() => ({}));
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: requestT(request)("Invalid input.") }, { status: 400 });
  }

  const ip = clientIp(request);
  const gate = checkPasswordAttempt(parsed.data.username, ip);
  if (gate.blocked) {
    return Response.json(
      { error: requestT(request)("Too many attempts. Try again in {seconds}s.", { seconds: gate.retryAfterSec }) },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } },
    );
  }

  const user = getUserByUsername(parsed.data.username);
  // Unknown usernames still pay one scrypt verification (dummyPasswordHash)
  // so response timing does not reveal whether an account exists.
  let valid: boolean;
  try {
    valid = user
      ? await verifyPassword(parsed.data.password, user.passwordHash)
      : (await verifyPassword(parsed.data.password, await dummyPasswordHash())) && false;
  } catch (error) {
    if (error instanceof PasswordBusyError) {
      return passwordBusyResponse();
    }
    throw error;
  }
  if (!user || !valid) {
    recordPasswordFailure(parsed.data.username, ip);
    return Response.json({ error: requestT(request)("Wrong username or password.") }, { status: 401 });
  }

  recordPasswordSuccess(parsed.data.username, ip);
  await startSession(user.id);

  // Same shape as /api/auth/me: the client renders this object directly
  // (avatar in the header, admin link in the account menu).
  return Response.json({
    user: {
      id: user.id,
      username: user.username,
      avatar: user.avatar,
      isAdmin: user.isAdmin,
      mustChangePassword: user.mustChangePassword,
      deletionDueAt: user.deletionDueAt,
    },
  });
}
