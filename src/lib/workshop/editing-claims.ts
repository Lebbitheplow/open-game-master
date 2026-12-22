import { publishEphemeral } from "@/lib/events";
import {
  beatClaim,
  claimKey,
  holderOf,
  liveClaim,
  openClaim,
  releaseClaim,
  takeClaim,
  type Claim,
  type ClaimKind,
  type ClaimStep,
  type Holder,
} from "@/lib/workshop/editing-claims-logic";

// Who holds which entry of a shared workshop open, in this process's memory
// (the rules: editing-claims-logic.ts). Memory is enough: a hold is worth
// only as long as an editor beats for it, and a restart drops every editor's
// stream with it, so each one opens again. A change of holder is told to
// the workshop's editors on its event stream (editing_changed), which every
// open workshop page already listens to (useWorkshopVersions.ts).

declare global {
  var __odmEditingClaims: Map<string, Map<string, Claim>> | undefined;
}

const claimsOf = (workshopId: string) => {
  const all = (globalThis.__odmEditingClaims ??= new Map());
  let claims = all.get(workshopId);
  if (!claims) {
    claims = new Map();
    all.set(workshopId, claims);
  }
  return claims;
};

export type ClaimAction = "open" | "beat" | "close" | "take";

const STEPS: Record<ClaimAction, (current: Claim | undefined, who: { userId: string; name: string }, now: number) => ClaimStep> = {
  open: openClaim,
  beat: beatClaim,
  close: releaseClaim,
  take: takeClaim,
};

export function stepClaim(
  workshopId: string,
  kind: ClaimKind,
  recordId: string,
  who: { userId: string; name: string },
  action: ClaimAction,
  now = Date.now(),
): { outcome: ClaimStep["outcome"]; holder: Holder | null } {
  const claims = claimsOf(workshopId);
  const key = claimKey(kind, recordId);
  const step = STEPS[action](claims.get(key), who, now);
  if (step.next) claims.set(key, step.next);
  else claims.delete(key);
  if (step.changed) {
    publishEphemeral(workshopId, "editing_changed", { kind, recordId, holder: step.holder });
  }
  return { outcome: step.outcome, holder: step.holder };
}

// Every live hold in a workshop, for a list that marks what is being
// edited. Lapsed holds are dropped on the way.
export function workshopClaims(workshopId: string, now = Date.now()): Array<{ kind: ClaimKind; recordId: string; holder: Holder }> {
  const claims = claimsOf(workshopId);
  const out: Array<{ kind: ClaimKind; recordId: string; holder: Holder }> = [];
  for (const [key, claim] of claims) {
    const live = liveClaim(claim, now);
    if (!live) {
      claims.delete(key);
      continue;
    }
    const at = key.indexOf(":");
    out.push({ kind: key.slice(0, at) as ClaimKind, recordId: key.slice(at + 1), holder: holderOf(live)! });
  }
  return out;
}

// A co-author who leaves or is removed lets go of everything they held; a
// workshop thrown away forgets its holds.
export function releaseAllFor(workshopId: string, userId: string): void {
  const claims = claimsOf(workshopId);
  for (const [key, claim] of claims) {
    if (claim.userId !== userId) continue;
    claims.delete(key);
    const at = key.indexOf(":");
    publishEphemeral(workshopId, "editing_changed", { kind: key.slice(0, at), recordId: key.slice(at + 1), holder: null });
  }
}

export function forgetWorkshopClaims(workshopId: string): void {
  globalThis.__odmEditingClaims?.delete(workshopId);
}
