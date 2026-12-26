import { getCampaignForUser } from "@/lib/db/campaigns";
import { listHomebrew, tableAuthors } from "@/lib/db/homebrew";
import { roleInWorkshop, shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import { nameSearch, textKey } from "@/lib/language/text-logic";

// Whose homebrew a content request reads, the one rule every picker, the
// builder, the Hand and play agree on.
//
//   - Outside a table (the library, a character made on its own): the
//     asker's own shelf.
//   - Inside a workshop (`?workshop=<id>`): the workshop's shelf, its
//     owner's, which is what a co-author edits there.
//   - At a table (`?campaign=<id>`, which the asker must belong to): the
//     shelves of whoever runs it, its owner and its DM and assistant DM
//     seats (src/lib/db/homebrew.ts tableAuthors). That is the same list the
//     cast guard, the sheet's gear, the feat and subclass readers and the
//     monster lookup read in play, so what a picker offers is what the table
//     admits, and what it admits is what plays.
//
// A player's own entry is not a rule of anybody's table until one of those
// people keeps a copy; at a table the response names the asker's own
// entries it left out (`unadmitted`), so a picker can say why.

export type ContentScope = {
  userIds: string[];
  campaignId: string | null;
  // The asker is one of the authors whose shelves count.
  admitted: boolean;
  // The table plays the Level Up add-on (src/lib/content/levelup-logic.ts).
  levelUp?: boolean;
};

export function contentScopeFor(url: URL, userId: string): ContentScope | { error: string; status: number } {
  const campaignId = (url.searchParams.get("campaign") ?? "").trim();
  const workshopId = (url.searchParams.get("workshop") ?? "").trim();
  if (!campaignId && workshopId) {
    // Inside a workshop (`?workshop=<id>`): its shelf, which is its owner's,
    // for the owner and for a co-author alike (src/lib/db/workshop-coauthors.ts),
    // so a picker offers what the workshop's own Homebrew and Bestiary hold.
    if (!roleInWorkshop(workshopId, userId)) {
      return { error: "Workshop not found.", status: 404 };
    }
    return { userIds: [shelfOwnerFor(workshopId, userId)], campaignId: null, admitted: true };
  }
  if (!campaignId) {
    return { userIds: [userId], campaignId: null, admitted: true };
  }
  const campaign = getCampaignForUser(campaignId, userId);
  if (!campaign) {
    return { error: "Campaign not found.", status: 404 };
  }
  const authors = tableAuthors(campaign.id);
  return { userIds: authors, campaignId: campaign.id, admitted: authors.includes(userId), levelUp: campaign.gameSettings.levelUp };
}

const KIND_OF: Record<string, HomebrewKind> = {
  classes: "class",
  spells: "spell",
  items: "item",
  feats: "feat",
  backgrounds: "background",
  races: "race",
  archetypes: "archetype",
  monsters: "monster",
  hazards: "hazard",
  languages: "language",
};

// The asker's own entries of a kind that this table does not admit, by name,
// matching the search; empty outside a table or for one of its authors. A
// subclass search names only the subclasses of the class it asked about
// (`classSlug`), so a fighter's picker does not explain away a wizard's.
export function unadmittedNames(scope: ContentScope, userId: string, kind: string, q: string, classSlug = ""): string[] {
  const homebrewKind = KIND_OF[kind];
  if (scope.admitted || !scope.campaignId || !homebrewKind) {
    return [];
  }
  const found = nameSearch(q);
  const ofClass = (entry: { data: Record<string, unknown> }) =>
    homebrewKind !== "archetype" || !classSlug || String(entry.data.classSlug ?? "").toLowerCase() === classSlug.toLowerCase();
  const admitted = new Set(
    scope.userIds.flatMap((author) => listHomebrew(author, homebrewKind).filter(ofClass).map((entry) => textKey(entry.name))),
  );
  return listHomebrew(userId, homebrewKind)
    .filter(ofClass)
    .map((entry) => entry.name)
    .filter((name) => found(name) !== null && !admitted.has(textKey(name)))
    .slice(0, 12);
}
