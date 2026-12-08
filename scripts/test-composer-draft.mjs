// Audit F7 (the draft half): opening the character builder over a table in
// play (?view=character) draws it in the table's place, so the table
// unmounts and the line a player was typing went with it. The unsent line
// is now held for the seat while the table is out of view and is back in
// the box when the table is.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { heldDraft, holdDraft } = await import("../src/app/campaigns/[campaignId]/composer-draft.ts");

// Nothing typed, nothing held.
assert.equal(heldDraft("table-1", "aria"), "");
holdDraft("table-1", "aria", "I check the door for tr");
assert.equal(heldDraft("table-1", "aria"), "I check the door for tr", "the line typed before the builder opened");
// It is that seat's, at that table.
assert.equal(heldDraft("table-1", "brin"), "", "another account on this browser does not read it");
assert.equal(heldDraft("table-2", "aria"), "", "another table's box does not get it");
// A newer line replaces it; a sent or cleared line leaves nothing behind.
holdDraft("table-1", "aria", "I check the door for traps.");
assert.equal(heldDraft("table-1", "aria"), "I check the door for traps.");
holdDraft("table-1", "aria", "");
assert.equal(heldDraft("table-1", "aria"), "", "a sent line is not put back in the box");
// A table or a seat not known yet holds nothing.
holdDraft("", "aria", "lost");
holdDraft("table-1", "", "lost");
assert.equal(heldDraft("", "aria"), "");
assert.equal(heldDraft("table-1", ""), "");

const session = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/SessionView.tsx", import.meta.url), "utf8");
assert.match(session, /useState\(\(\) => heldDraft\(campaign\?\.id \?\? "", me\?\.id \?\? ""\)\)/, "the composer starts from the held line");
assert.match(session, /holdDraft\(draftCampaignId, draftUserId, input\)/, "the composer's line is held as it is typed");

console.log("composer-draft: ok");
