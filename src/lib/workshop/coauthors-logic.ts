// Who may do what to a workshop someone shares. A workshop is one owner's
// prep (src/lib/db/workshops.ts); a co-author is another account on the
// same server the owner invited to edit it. They edit every system in it,
// as the owner does, but the workshop stays the owner's: only the owner
// throws it away, chooses who else writes in it, or ties it to another of
// their workshops. Pure, so scripts/test-workshop-coauthors.mjs holds every
// rule without a database.

export type WorkshopRole = "owner" | "coauthor";

export type CoauthorStatus = "invited" | "active";

export type CoauthorRow = { userId: string; status: CoauthorStatus };

// Everything a request can ask of a workshop, by what it changes.
export type WorkshopAction =
  // Read it and write any record in it: its world, its stories, its shelf.
  | "edit"
  // Rename it or change the party it is built for.
  | "rename"
  // Throw it away.
  | "delete"
  // Invite or remove a co-author.
  | "manage_coauthors"
  // Hand the workshop to someone else, or tie it to another workshop of
  // the owner's (a shared workshop it draws on, #159).
  | "transfer"
  | "link_common"
  // A co-author stepping out of it on their own.
  | "leave";

const OWNER_ONLY: readonly WorkshopAction[] = ["delete", "manage_coauthors", "transfer", "link_common"];

// The role a user holds in a workshop, or null for someone it is not shared
// with. An invite not yet accepted grants nothing.
export function workshopRole(ownerUserId: string, coauthors: readonly CoauthorRow[], userId: string): WorkshopRole | null {
  if (!userId) return null;
  if (userId === ownerUserId) return "owner";
  return coauthors.some((row) => row.userId === userId && row.status === "active") ? "coauthor" : null;
}

export function mayDo(role: WorkshopRole | null, action: WorkshopAction): boolean {
  if (!role) return false;
  if (action === "leave") return role === "coauthor";
  if (role === "owner") return true;
  return !OWNER_ONLY.includes(action);
}

// The plain words a refusal says, by action.
export function refusalFor(action: WorkshopAction): string {
  switch (action) {
    case "delete":
      return "Only the workshop's owner can delete it.";
    case "manage_coauthors":
      return "Only the workshop's owner can choose its co-authors.";
    case "transfer":
      return "Only the workshop's owner can hand it on.";
    case "link_common":
      return "Only the workshop's owner can tie it to another of their workshops.";
    case "leave":
      return "The owner cannot leave their own workshop.";
    default:
      return "Workshop not found.";
  }
}

// How many people may write in one workshop besides its owner. Every one of
// them reads its event stream and holds editors open; a small group that
// shares prep is the case this serves, not a public wiki.
export const COAUTHORS_MAX = 8;

// Why an invite cannot be sent, or null when it can. `target` is the
// account the name found, if any.
export function inviteProblem(input: {
  ownerUserId: string;
  target: { id: string } | null;
  coauthors: readonly CoauthorRow[];
}): string | null {
  const { ownerUserId, target, coauthors } = input;
  if (!target) return "No one on this server has that name.";
  if (target.id === ownerUserId) return "That is you. You already own this workshop.";
  const existing = coauthors.find((row) => row.userId === target.id);
  if (existing?.status === "active") return "They already write in this workshop.";
  if (existing?.status === "invited") return "They have been invited already and have not answered yet.";
  if (coauthors.length >= COAUTHORS_MAX) return `A workshop holds ${COAUTHORS_MAX} co-authors at most.`;
  return null;
}
