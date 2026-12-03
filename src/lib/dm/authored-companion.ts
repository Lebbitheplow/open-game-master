import type { Campaign } from "@/lib/db/campaigns";
import { authoredCompanion } from "@/lib/db/characters";
import { tableAuthors } from "@/lib/db/homebrew";
import { libraryCompanionsOfCampaign } from "@/lib/db/companion-npcs";
import { adaptSheetToLevel } from "@/lib/characters/adapt";
import { admitSheet } from "@/lib/characters/admit";
import { multiclassEntryProblem } from "@/lib/srd/sheet-legality";
import { isPlaytest } from "@/lib/workshop/kind";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CreateSheetInput } from "@/lib/schemas/sheet";

// The companion add_companion names, when the table's authors put one of that
// name on a workshop's Party roster: that sheet, at the table's level, through
// the door a stored character comes through (src/lib/characters/admit.ts), as
// the party lead's "bring a companion" does. Before this the GM's call built
// a stranger of the same name from a class and a personality, and the
// companion the author wrote never joined. Null when no roster companion is
// called that, and the call builds one as before.
export function rosterCompanion(
  campaign: Campaign,
  name: string,
  level: number,
): { input: CreateSheetInput; libraryCharacterId: string | null; name: string } | ToolError | null {
  const found = authoredCompanion(campaign.id, tableAuthors(campaign.id), { name });
  if (!found) {
    return null;
  }
  // One copy of a roster companion per table, and one who left comes back
  // through the story (companion-return.ts), never as a fresh copy.
  const seen = libraryCompanionsOfCampaign(campaign.id).get(found.id);
  if (seen === "here") {
    return { error: `${found.name} is already in this party.`, retry: true };
  }
  if (seen === "gone") {
    return { error: `${found.name} has left this party. Only the story can bring them back to this table.`, refused: "rules" };
  }
  const adapted = adaptSheetToLevel(found.sheet, found.level, level);
  const split = multiclassEntryProblem(found.name, adapted.classes, campaign.gameSettings?.multiclassingEnabled !== false);
  if (split) {
    return { error: split, refused: "rules" };
  }
  const admitted = admitSheet({ door: "stored", level, sheet: adapted, userId: found.userId, campaign });
  if (!admitted.ok) {
    return { error: `${found.name} from the Party roster cannot join at level ${level}: ${admitted.problems[0] ?? "the sheet is not within the rules"}.`, refused: "rules" };
  }
  admitted.settle();
  // A test fight is played on copies (src/lib/workshop/test-fight.ts): no
  // library entry stands behind the one seated there.
  return { input: admitted.sheet, libraryCharacterId: isPlaytest(campaign) ? null : found.id, name: found.name };
}
