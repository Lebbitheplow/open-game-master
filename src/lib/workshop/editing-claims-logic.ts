// Turn-taking in a shared workshop: who has an entry open in an editor.
// Editing is not live co-editing. The first author to open an entry holds
// it; a second one is told who has it and chooses between reading it and
// taking it over. Taking it over moves the hold, and the first author's
// editor turns read-only with their unsaved words still on screen. A hold
// lasts while its editor keeps beating (the page sends one every
// CLAIM_BEAT_MS) and lapses CLAIM_TTL_MS after the last, so a closed laptop
// does not lock an entry. One account holds an entry across its own tabs;
// two tabs of one author are the multi-tab case the save merge already
// covers. Pure: scripts/test-workshop-coauthors.mjs drives every step.

export type Claim = { userId: string; name: string; since: number; beat: number };

export type Holder = { userId: string; name: string; since: number };

export const CLAIM_BEAT_MS = 20_000;
export const CLAIM_TTL_MS = 50_000;

// What can be held: a Homebrew or Bestiary entry, a WorldForge entry (a cast
// member, a faction and a lore entry are held as theirs, whichever editor
// opens them), a storyboard card, a prepared fight, a roll table, a shop, a
// battle map, and a realm's region map, each held whole.
export const CLAIM_KINDS = ["homebrew", "monster", "world", "story", "fight", "table", "shop", "map", "region"] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

export const claimKey = (kind: ClaimKind, recordId: string) => `${kind}:${recordId}`;

export function liveClaim(claim: Claim | undefined, now: number): Claim | undefined {
  return claim && now - claim.beat < CLAIM_TTL_MS ? claim : undefined;
}

export const holderOf = (claim: Claim | undefined): Holder | null => (claim ? { userId: claim.userId, name: claim.name, since: claim.since } : null);

type Who = { userId: string; name: string };

// The answer to an editor opening: `mine` when the caller now holds it,
// `held` (with who) when someone else does and nothing changed.
export type ClaimStep = { next: Claim | undefined; outcome: "mine" | "held" | "free"; holder: Holder | null; changed: boolean };

export function openClaim(current: Claim | undefined, who: Who, now: number): ClaimStep {
  const live = liveClaim(current, now);
  if (live && live.userId !== who.userId) return { next: live, outcome: "held", holder: holderOf(live), changed: false };
  const next: Claim = { userId: who.userId, name: who.name, since: live?.since ?? now, beat: now };
  return { next, outcome: "mine", holder: holderOf(next), changed: !live };
}

// "Take over": the caller holds it from now, whoever held it before.
export function takeClaim(current: Claim | undefined, who: Who, now: number): ClaimStep {
  const live = liveClaim(current, now);
  if (live?.userId === who.userId) return { next: { ...live, beat: now }, outcome: "mine", holder: holderOf(live), changed: false };
  const next: Claim = { userId: who.userId, name: who.name, since: now, beat: now };
  return { next, outcome: "mine", holder: holderOf(next), changed: true };
}

// The editor's heartbeat. A beat from someone who no longer holds it (it
// was taken over, or it lapsed and another author opened it) is told who
// holds it now and changes nothing; one that finds it free holds it again.
export function beatClaim(current: Claim | undefined, who: Who, now: number): ClaimStep {
  const live = liveClaim(current, now);
  if (live && live.userId !== who.userId) return { next: live, outcome: "held", holder: holderOf(live), changed: false };
  return openClaim(current, who, now);
}

// Closing the editor lets go of it; anyone else's hold stays.
export function releaseClaim(current: Claim | undefined, who: Who, now: number): ClaimStep {
  const live = liveClaim(current, now);
  if (live && live.userId === who.userId) return { next: undefined, outcome: "free", holder: null, changed: true };
  return { next: live, outcome: live ? "held" : "free", holder: holderOf(live), changed: false };
}
