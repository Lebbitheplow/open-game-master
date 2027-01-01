// A reply that opens on the narrator's own plan (src/lib/dm/planning-talk-logic.ts).
// The long opening is one a narrator wrote in a full campaign (2027-01-01),
// whole, after three refused calls on a turn's last call; what must stay is
// from the same campaign.
import assert from "node:assert/strict";
import { withoutPlanningOpening } from "../src/lib/dm/planning-talk-logic.ts";
import { tableNarrationParts, withoutToolTalk } from "../src/lib/dm/narration-tidy-logic.ts";

const PLANNED = [
  "I need to fix the grapple call \u2014 take_action with characterId means that character acts; the grapple target goes in targetEnemyId. Let me resend correctly. But wait: the \"Clay-Coated Labourer\" is not a tracked enemyId. He's an NPC. Let me think about this.",
  "The Clay-Coated Labourer is an NPC tracked via set_npc (which I already did). He's not in the enemy list for start_encounter. So I can't use enemyId for him. Grapple requires an enemyId. ",
  "Since he's an NPC not in combat, the grapple would need to be resolved differently. Actually, the take_action grapple needs targetEnemyId. Since the labourer isn't a tracked enemy, this is an NPC interaction. ",
  "Let me reconsider. The party is approaching a labourer ashore. Vesper is going to try to bluff/deceive him into reading the schedule. This is really a social situation, not a fight. Hedda's grapple is a threat, but the natural path here is: approach the labourer, Vesper's deception, and the labourer's reaction.",
  "Let me not force a grapple roll on an NPC who isn't a combatant. Instead, the scene is: they row to the hard standing, take the man off the chain line. Vesper does the talking. The labourer's attitude is indifferent (he's a story person). ",
  "Actually the players declared actions. Hedda wants to walk up and grapple if he runs or swings. Fen flanks low. Vesper does the clerk's bluff. Jory hangs back.",
  "The natural resolution: they approach him. Does he run or swing? That's uncertain \u2014 but it's an NPC. I should narrate the approach and let Vesper's deception play out, or have the labourer react. Since Vesper's a deception attempt on a tracked NPC (now registered), I could use social_check with deceive.",
  "But Hedda/Fen also declared physical positioning. Let me handle this as one scene beat: they come up on him, Vesper does the clerk line. The labourer is indifferent. I'll roll Vesper's deception against him to try to get the schedule read.",
  "Actually, let me reconsider the whole turn. The players all declared actions simultaneously. This is one scene beat. The approach to the labourer. Let me narrate them coming up, Vesper's line, and resolve the labourer's response. The labourer knows the schedule and wants to keep it secret (indifferent). ",
  "I'll use social_check for Vesper's deception. Let me do that. But should I also handle Hedda's grapple threat? Hedda said \"if he runs or swings I grapple him\" \u2014 conditional. The labourer hasn't run or swung yet. So no grapple needed unless he does. ",
  "Let me resolve Vesper's deception attempt and narrate the labourer's reaction. That's the cleanest single beat.",
  "Let me do social_check.",
  "Actually \u2014 the labourer is \"indifferent.\" A deception check against an indifferent NPC. Let me roll it.",
  "The coin for Hedda, Fen, Jory was already paid (the engine said so). Vesper got +3. So all four are paid. Good, that's resolved.",
  "Let me do the social_check for Vesper.",
  "\"Alright,\" the labourer says, not looking up from the chain line he's splicing, the wind pulling his clay-caked coat sideways. \"The tide-kept mark's not on any chart you've got, and it's not my business to say.\"",
  "He works on. The bell that rings with the chain at that mark, he'd told the cutlass man \u2014 but this is the man who works the line, and it shows in the way he sets his jaw.",
  "Vesper comes up beside Hedda with the best clerk's face she can manage in a gale. \"The grey coat sent me to check your schedule. The bells are running late. Read me the next mark and the hour, and who's meeting them.\"",
  "The labourer's hands stop. \"Late,\" he repeats, flat. \"The bells ring when the tide keeps them, not when some coat in a cabin says so. You want the mark? The mark's on the water, not in a book.\" He glances at the rope Hedda coiled at her belt, then back to Vesper. \"And who's 'meeting them'? Nobody meets the tide. You'll have to tell me which grey coat, miss, before I read you anything.\"",
  "Fen is already low behind the hard standing, out of the wind's eye; if the man bolts for the water, he meets a rope he did not expect. Jory stays back by the bells, humming, and his two trussed friends lie still and get nothing but the wind for it.",
  "The labourer is watching Vesper, and waiting on a name. What she gives him \u2014 or whether Hedda steps in first \u2014 is the players' call.",
].join("\n\n");

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

check("the whole plan goes, and the story opens on its own first line", () => {
  const told = withoutPlanningOpening(PLANNED);
  assert.ok(told.startsWith('"Alright," the labourer says, not looking up'), told.slice(0, 200));
  assert.ok(told.endsWith("is the players' call."));
  for (const read of [withoutToolTalk(PLANNED), tableNarrationParts([PLANNED], [], "english").join("\n\n"), tableNarrationParts([PLANNED], [], "german").join("\n\n")]) {
    assert.ok(read.startsWith('"Alright," the labourer says'), read.slice(0, 200));
    assert.doesNotMatch(read, /tracked via|enemyId|resend|reconsider/);
  }
});

check("a reply that is nothing but a plan leaves nothing", () => {
  assert.equal(withoutPlanningOpening("Let me resend correctly. But wait: he is an NPC. Let me think about this."), "");
});

check("somebody who says it aloud is no plan, nor is one stray line", () => {
  for (const stays of [
    '"Let me think about this," the harbourmaster says. "Let me check the book first."\n\nHe turns a page.',
    "Hedda puts her shoulder to the door. It gives.\n\nLet me resolve the rest. Let me think.",
    "He is an NPC.\n\nThe rain comes down on the quay.",
    "The engine of the tide-mill turns over once and stops. The players at the corner table look up from their cards.\n\nNobody speaks.",
    "The server sets down two bowls. Jory lets her call him Bren, and she fixes the strap herself.",
  ]) {
    assert.equal(withoutPlanningOpening(stays), stays);
  }
});

console.log(`planning-talk: ${passed} checks passed`);
