// What the table reads of a turn (src/lib/dm/narration-tidy-logic.ts): a
// fight's bookkeeping taken out of the story, and each sentence said once.
// The inputs are what Qwen3.6-35B at Q2 wrote on an AMD BC-250 on the full
// rules, word for word.
import assert from "node:assert/strict";
import {
  closingQuestion,
  closingVarietyNote,
  createOrphanCloserFilter,
  repeatedClosing,
  repeatedSpeech,
  repeatsEarlierNarration,
  repeatsNarration,
  speechVarietyNote,
  tableNarrationParts,
  withoutLineLabels,
  withoutCombatBookkeeping,
  withoutCompanionLabel,
  withoutForeignScript,
  withoutEarlierPassages,
  withoutOrphanClosers,
  withoutRepeatedParagraphs,
  withoutRepeatedSentences,
  withoutToolTalk,
  withoutTableSelfTalk,
  withoutPlayerEchoes,
} from "../src/lib/dm/narration-tidy-logic.ts";

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

const FIGHT = ["Avery", "Bram", "Silent Cultist 1", "Silent Cultist 2", "Silenced Captain", "Masked Thug 1", "Masked Thug 2"];

check("a turn order recited on one line goes, with the heading that opened the fight", () => {
  assert.equal(
    withoutCombatBookkeeping(
      "**Combat begins.** The undead are surprised. 1. Avery (14) 2. Silent Cultist 2 3. Bram (9) 4. Silent Cultist 1 5. Silenced Captain (12) It is Avery's turn.",
      FIGHT,
      "english",
    ),
    "The undead are surprised. It is Avery's turn.",
  );
});

check("a bold list goes with the clause that introduced it, and the story after it stays", () => {
  assert.equal(
    withoutCombatBookkeeping(
      "Avery takes initiative with a roll of 21, while Bram rolls a 6. The updated order is: 1. **Masked Thug 1** 2. **Avery** 3. **Masked Thug 2** 4. **Bram** **Masked Thug 1** is now directly in Avery's path.",
      FIGHT,
      "english",
    ),
    "Avery takes initiative with a roll of 21, while Bram rolls a 6. **Masked Thug 1** is now directly in Avery's path.",
  );
});

check("what is left of a recited order, and a turn heading, go", () => {
  assert.equal(
    withoutCombatBookkeeping("**Avery's Turn** The thug that attacked you recovers its balance. 1. 2. **Avery** **Bram**", FIGHT, "english"),
    "The thug that attacked you recovers its balance.",
  );
});

check("a round heading and a bulleted summary of the round go", () => {
  assert.equal(
    withoutCombatBookkeeping("**Round 1:**\n* **Masked Thug 1 attacks Bram.**\nThe thugs act on the surprised party's lost turn.", FIGHT, "english"),
    "The thugs act on the surprised party's lost turn.",
  );
});

// Audit 2026-12-06, C9: every bulleted line holding a combatant's name went,
// and so did a French line of dialogue set off by a dash, the choices a GM
// offered, and the bold line that asked a player what they do.
check("a bulleted line goes only as the fight's bookkeeping: dialogue set off by a dash, the choices offered and a bold question stay", () => {
  const names = ["Björn", "Mira", "Goblin 1", "Goblin Chief"];
  const french = "Le chef gobelin recule d'un pas.\n- Tu vas payer pour ça, Björn ! hurle-t-il.\n- Mira, derrière toi ! crie le garde.\nIl lève sa hache.";
  assert.equal(withoutCombatBookkeeping(french, names, "french"), french);
  const spanish = "El jefe goblin retrocede.\n- ¡Pagarás por esto, Björn! -grita.\nLevanta el hacha.";
  assert.equal(withoutCombatBookkeeping(spanish, names, "spanish"), spanish);
  const choices = "The chief backs toward the brazier. You could:\n- rush the Goblin Chief before he reaches it\n- pull Mira clear of the oil\n- hold the stair";
  assert.equal(withoutCombatBookkeeping(choices, names, "english"), choices);
  const asked = "The chief's axe bites the doorframe an inch from your ear.\n\n**Björn, it's your turn. What do you do?**";
  assert.equal(withoutCombatBookkeeping(asked, names, "english"), asked);
  for (const kept of ["- Mira could flank Goblin 1 from the stair", '- Mira: "Behind you!"', "- **Björn**, what do you do?", "* Mirabelle (14) is nobody in this fight"]) {
    const text = `The chief snarls.\n${kept}\nHe lifts his axe.`;
    assert.equal(withoutCombatBookkeeping(text, names, "english"), text, kept);
  }
  // What the cut is for still goes: a combatant's name, then its numbers or a
  // bold summary of what it did.
  for (const line of ["* **Goblin 1 attacks Mira.**", "- Goblin 1: 7/7 HP", "* **Björn** (14)", "• Mira hits Goblin 1 for 5 damage.", "- Goblin Chief - HP 21, AC 15", "- **Mira:** 12 of 20 hit points"]) {
    for (const language of ["english", "french"]) {
      assert.equal(withoutCombatBookkeeping(`The chief snarls.\n${line}\nHe lifts his axe.`, names, language), "The chief snarls.\n\nHe lifts his axe.", line);
    }
  }
  assert.equal(withoutCombatBookkeeping("**Björn's Turn**\nThe chief snarls.", names, "english"), "The chief snarls.", "a turn heading still goes");
});

check("a numbered list of anything but the fight's own names stays", () => {
  const text = "You could: 1. Run for the door 2. Fight them here.";
  assert.equal(withoutCombatBookkeeping(text, FIGHT, "english"), text);
});

check("with no fight running nothing is taken", () => {
  const text = "**Combat begins.** 1. Avery (14) 2. Bram (9)";
  assert.equal(withoutCombatBookkeeping(text, [], "english"), text);
});

check("at every other table the English headings stay as written, and the recited order and the bulleted summary go by the fight's own names", () => {
  for (const language of ["italian", "french", "spanish", "german"]) {
    assert.equal(
      withoutCombatBookkeeping("**Avery's Turn** La nebbia sale. 1. Avery (14) 2. Silent Cultist 2 3. Bram (9)\n* **Masked Thug 1 attacks Bram.**", FIGHT, language),
      "**Avery's Turn** La nebbia sale.",
      language,
    );
  }
});

check("a recited order under a bold heading of its own goes with the heading, at a table in any language", () => {
  for (const [language, heading] of [["italian", "**Ordine di iniziativa:**"], ["german", "**Initiative-Reihenfolge:**"], ["english", "**Initiative Order:**"]]) {
    assert.equal(
      withoutCombatBookkeeping(`La lotta comincia.\n\n${heading}\n1. Avery (14)\n2. Silent Cultist 2 (11)\n3. Bram (9)\n\nAvery si muove per prima.`, FIGHT, language),
      "La lotta comincia.\n\nAvery si muove per prima.",
      language,
    );
  }
});

check("an item number left alone on its line by the board-square cut goes with the rest of the recited order", () => {
  // What withoutAsides leaves of Qwen3.5 9B's "1. Shadow Aberration 1 (moves to (7,13))" (scripts/test-claims.mjs)
  // at a table in another language: the sentence quoting the square goes, its item number stays.
  assert.equal(
    withoutCombatBookkeeping("Le ombre girano.\n\n**Ordine di iniziativa:**\n1.\n2. **Avery (your turn)**\n3. Bram\n\nLa nebbia sale.", [...FIGHT, "Shadow Aberration 1"], "italian"),
    "Le ombre girano.\n\nLa nebbia sale.",
  );
  // An order of two, so only one named item is left beside the lone number: still an order, at every table.
  for (const language of ["english", "italian", "french", "spanish", "german"]) {
    assert.equal(
      withoutCombatBookkeeping("Steel flashes.\n\n**Initiative order:**\n1.\n2. Avery (your turn)\n\nWhat do you do?", FIGHT, language),
      "Steel flashes.\n\nWhat do you do?",
      language,
    );
  }
});

check("a later call repeating the earlier call's prose says it once", () => {
  assert.deepEqual(
    withoutRepeatedSentences([
      "The inn erupts into chaos as two masked figures burst in. Jory screams.\n\nIt is Avery's turn. What do you do?",
      "The inn erupts into chaos as two masked figures burst in. Bram draws his blade with a curse.",
    ]),
    ["The inn erupts into chaos as two masked figures burst in. Jory screams.\n\nIt is Avery's turn. What do you do?", "Bram draws his blade with a curse."],
  );
});

check("a reply printed twice in one part keeps one copy, and short lines may repeat", () => {
  const paragraph = "The first thug swings, his club whistling through the air at Bram's head.";
  assert.deepEqual(withoutRepeatedSentences([`${paragraph} "Run!" "Run!"\n\n${paragraph}`]), [`${paragraph} "Run!" "Run!"`]);
});

// Play test 2026-12-19 (Qwen3.6-35B, German table): the forced last call
// printed the whole reply again, and only its long sentences went, so the
// table read a second copy made of the short lines between them.
check("a paragraph a later call prints again whole goes with its short lines; new prose keeps its own", () => {
  const reply = [
    "„Gut.“ Die Hauptfrau mustert euch lange, dann zieht sie ein gefaltetes Pergament aus ihrer Tasche.",
    "„Hier ist der Passierschein.“ Das Siegel der Stadtwache prangt in rotem Wachs auf dem schweren Papier.",
    "Sie reicht euch das Pergament. „Seid vorsichtig.“ Draußen vor dem Tor warten die Händler schon seit Stunden.",
    "Sie lehnt sich vor. „Ich vertraue auf euch.“ Bringt es zurück, und die Stadt wird es euch danken.",
  ].join("\n\n");
  assert.deepEqual(withoutRepeatedSentences([reply, reply]), [reply]);
  const more = "„Gut.“ Die Hauptfrau nickt euch noch einmal zu und wendet sich dann wieder ihren Karten zu.";
  assert.deepEqual(withoutRepeatedSentences([reply, more]), [reply, more], "a short line beside new prose may be said again");
});

// The same reply from a narrator that sets its lines »…«, as German and
// Danish books do: its marks were read the French way round, so the copy left
// "»«" behind, and a sentence cut from inside such a speech left the speech's
// marks facing outward. A French line said twice left "«»" when new prose
// followed it: its » stood after a space, and went to the next sentence.
check("a line set »…« or « … » goes with its marks, and a speech keeps them when one of its sentences goes", () => {
  const german = [
    "»Gut.« Die Hauptfrau mustert euch lange, dann zieht sie ein gefaltetes Pergament aus ihrer Tasche.",
    "Sie reicht euch das Pergament. »Seid vorsichtig.« Draußen vor dem Tor warten die Händler schon seit Stunden.",
  ].join("\n\n");
  assert.deepEqual(withoutRepeatedSentences([german, german]), [german]);
  const bridge = "Mira zeigt auf die Karte. »Die Brücke ist eingestürzt, also gehen wir durch das Moor.«";
  const cut = (second) => withoutRepeatedSentences([bridge, second])[1];
  assert.equal(cut("Mira sieht nicht auf. »Die Brücke ist eingestürzt, also gehen wir durch das Moor. Packt leicht.« Pike nickt."), "Mira sieht nicht auf. »Packt leicht.« Pike nickt.", "the speech it opened");
  assert.equal(cut("Mira sieht nicht auf. »Packt leicht. Die Brücke ist eingestürzt, also gehen wir durch das Moor.« Pike nickt."), "Mira sieht nicht auf. »Packt leicht.« Pike nickt.", "the speech it closed");
  assert.equal(cut("Mira sieht nicht auf. »Die Brücke ist eingestürzt, also gehen wir durch das Moor.« Pike nickt."), "Mira sieht nicht auf. Pike nickt.", "a whole speech goes with both marks");
  const pont = "Mira montre la carte. « Le pont est coupé, alors nous passerons par le marais. »";
  const coupe = (second) => withoutRepeatedSentences([pont, second])[1];
  assert.equal(coupe("Mira ne lève pas les yeux. « Le pont est coupé, alors nous passerons par le marais. Voyagez léger. » Pike hoche la tête."), "Mira ne lève pas les yeux. « Voyagez léger. » Pike hoche la tête.");
  assert.equal(coupe("Mira ne lève pas les yeux. « Voyagez léger. Le pont est coupé, alors nous passerons par le marais. » Pike hoche la tête."), "Mira ne lève pas les yeux. « Voyagez léger. » Pike hoche la tête.");
  assert.equal(coupe("Mira ne lève pas les yeux. « Le pont est coupé, alors nous passerons par le marais. » Pike hoche la tête."), "Mira ne lève pas les yeux. Pike hoche la tête.");
});

// Audit 2026-12-06, C13: the cut took the mark that opened a speech with the
// sentence it cut, so the rest of the line was no speech to the page or the
// voices, and it cut a song's refrain as a sentence said twice.
check("a sentence said again inside a speech goes and the speech keeps its marks; a verse set in emphasis keeps its refrain", () => {
  const first = 'Mira points at the map. "The bridge is out, so we go around the marsh."';
  const cut = (second) => withoutRepeatedSentences([first, second])[1];
  assert.equal(
    cut('Pike spits. "Around? That is two days." Mira does not look up. "The bridge is out, so we go around the marsh. Pack light." Pike mutters, "Fine."'),
    'Pike spits. "Around? That is two days." Mira does not look up. "Pack light." Pike mutters, "Fine."',
    "the speech it opened",
  );
  assert.equal(cut('Mira does not look up. "Pack light. The bridge is out, so we go around the marsh." Pike mutters, "Fine."'), 'Mira does not look up. "Pack light." Pike mutters, "Fine."', "the speech it closed");
  assert.equal(cut('Mira does not look up. "The bridge is out, so we go around the marsh." Pike mutters, "Fine."'), 'Mira does not look up. Pike mutters, "Fine."', "a whole speech goes with both marks");
  assert.equal(
    withoutRepeatedSentences(["“The bridge is out, so we go around the marsh,” says Mira.", "Mira does not look up. “Pack light. The bridge is out, so we go around the marsh.” Pike nods."])[1],
    "Mira does not look up. “Pack light. The bridge is out, so we go around the marsh.” Pike nods.",
    "a sentence the first part told with its tag is another sentence",
  );
  assert.equal(
    withoutRepeatedSentences(["“The bridge is out, so we go around the marsh.”", "Mira does not look up. “Pack light. The bridge is out, so we go around the marsh.” Pike nods."])[1],
    "Mira does not look up. “Pack light.” Pike nods.",
  );
  const song = [
    "The bard strikes a chord and sings:",
    "*Down the river the lanterns go, carried where the cold winds blow,*",
    "*and none who follow them come home, however far they roam.*",
    "",
    "*My father went with the autumn rain, my brother when the spring came again,*",
    "*Down the river the lanterns go, carried where the cold winds blow,*",
    "*and none who follow them come home, however far they roam.*",
  ].join("\n");
  assert.deepEqual(withoutRepeatedSentences([song]), [song]);
  const verse = "*Down the river the lanterns go, carried where the cold winds blow,\nand none who follow them come home, however far they roam.*";
  assert.deepEqual(withoutRepeatedSentences([`${verse}\n\nThe room joins in.\n\n${verse}`]), [`${verse}\n\nThe room joins in.\n\n${verse}`], "a verse set in emphasis as one block");
});

check("a part left with nothing is dropped", () => {
  const line = "Mist curls over the ford, cold and grey in the morning light.";
  assert.deepEqual(withoutRepeatedSentences([line, line]), [line]);
});

check("a reply that is mostly the last turn's narration is a repeat; one shared line or a new scene is not", () => {
  const last =
    "Avery's blade flashes in the dim light of the ravine. The goblin staggers back against the rocks, snarling. The second goblin circles to your left, spear raised. What will you do?";
  assert.equal(repeatsNarration(last, last), true);
  assert.equal(repeatsNarration(`${last} The wind picks up.`, last), true);
  const fresh =
    "Your sword bites deep into the goblin's shoulder and it drops its spear with a howl. The second goblin circles to your left, spear raised. Bram, you are up.";
  assert.equal(repeatsNarration(fresh, last), false, "one sentence carried over is not a repeat");
  assert.equal(repeatsNarration("The goblin staggers back against the rocks, snarling.", last), false, "one sentence is too little to judge");
  assert.equal(repeatsNarration(last, ""), false);
});

// Audit 2026-12-06, C7: a terse narrator's loop was never a repeat, since the
// check counted only sentences of thirty characters and wanted two of them.
check("a reply that is an earlier passage, or a whole paragraph of one, word for word is a repeat however short its sentences; a short call or a part of a paragraph is not", () => {
  const terse = "You swing your sword. The goblin dodges. It hisses at you. What do you do?";
  assert.equal(repeatsEarlierNarration(terse, [terse]), true);
  assert.equal(repeatsNarration(terse, terse), true);
  assert.equal(repeatsEarlierNarration(terse, ["The cave mouth yawns.", `[roll:0b7a52a2-6c0f-4a53-9d0e-6a8e3a7a1c11]\n\n${terse}`, "Bram lights a torch."]), true, "under the dice cards of its turn");
  assert.equal(repeatsEarlierNarration(terse, [`The cave mouth yawns ahead of you.\n\n${terse}`]), true, "one paragraph of a longer passage");
  assert.equal(repeatsEarlierNarration("Der Gang ist dunkel... und still. Wasser tropft... irgendwo. Was tut ihr?", ["Der Gang ist dunkel... und still. Wasser tropft... irgendwo. Was tut ihr?"]), true);
  const one = "The corridor stretches ahead into darkness, damp and silent, and somewhere water drips onto stone.";
  assert.equal(repeatsEarlierNarration(one, [one]), true, "one long sentence");
  assert.equal(repeatsEarlierNarration(`${one} What do you do?`, [`${one} What do you do?`]), true);
  assert.equal(repeatsEarlierNarration("What do you do?", ["What do you do?"]), false, "a closing question alone");
  assert.equal(repeatsEarlierNarration('"Run! Run for the gate!"', ['"Run! Run for the gate!"']), false, "a call of a few words may be made again");
  assert.equal(repeatsEarlierNarration("The goblin dodges. It hisses at you. What do you do?", [terse]), false, "part of a paragraph is a callback");
  assert.equal(repeatsEarlierNarration("You swing your sword. The goblin ducks. It spits at you. What do you do?", [terse]), false, "told in other words");
});

// gpt-oss-20b, a live play of 2026-11-24: the label the transcript gives a
// player's line, at the head of the storyteller's own reply.
check("a player's line label at the head of a reply or a paragraph goes and the narration under it stays; the story's own brackets stay", () => {
  const party = ["Avery", "Bram", "Old Pike"];
  assert.equal(withoutLineLabels("[Avery] You grip your shortsword, but the nearest bandits are still far off.", party), "You grip your shortsword, but the nearest bandits are still far off.");
  assert.equal(withoutLineLabels("[Bram | turn]\nThe wind shifts, carrying the scent of pine.", party), "The wind shifts, carrying the scent of pine.");
  assert.equal(withoutLineLabels("The fire pops.\n\n[Old Pike | attempt] He leans in.", party), "The fire pops.\n\nHe leans in.");
  for (const kept of [
    "[Softly] \"Come closer,\" the witch says.",
    "The note is signed [Avery] in a careful hand.",
    "[Averys] is nobody at this table.",
    "[roll:0b7a52a2-6c0f-4a53-9d0e-6a8e3a7a1c11]\n\nThe blade bites.",
    "Two  spaces and no label stay as they came.",
  ]) {
    assert.equal(withoutLineLabels(kept, party), kept);
  }
  assert.equal(withoutLineLabels("[Avery] You wait.", []), "[Avery] You wait.", "a table with nobody named cuts nothing");
  // The label copied with another apostrophe or hyphen than the sheet's (audit 2026-12-06, C8).
  assert.equal(withoutLineLabels("[O’Brien | attempt] I open the door.", ["O'Brien"]), "I open the door.");
  assert.equal(withoutLineLabels("[Jean‑Luc] You wait.", ["Jean-Luc"]), "You wait.");
  assert.equal(withoutLineLabels("[O’Briens] is nobody at this table.", ["O'Brien"]), "[O’Briens] is nobody at this table.");
  // The turn's tidy cuts it with the rest, in or out of a fight.
  assert.deepEqual(tableNarrationParts(["[Avery] You grip your shortsword.", "[Bram | turn]\n\nThe wind shifts."], [], "english", party), ["You grip your shortsword.", "The wind shifts."]);
  assert.deepEqual(tableNarrationParts(["[Avery] You grip your shortsword."], [], "english"), ["[Avery] You grip your shortsword."], "as before for a caller that names nobody");
});

// Audit 2026-12-06, C2: the label of table talk at the head of a move's reply.
check("the table-talk label at the head of a turn's reply or of a paragraph goes and the words under it stay; a word that only starts like it stays", () => {
  const story = "Bran backs up three steps, runs and leaps.";
  assert.deepEqual(tableNarrationParts([`(ooc) Yes: a running jump clears ten feet.\n\n${story}`], [], "english"), [`Yes: a running jump clears ten feet.\n\n${story}`]);
  assert.deepEqual(tableNarrationParts([`${story}\n\n(OOC) The gap is ten feet.`], [], "english"), [`${story}\n\nThe gap is ten feet.`]);
  assert.deepEqual(tableNarrationParts([`OOC: The gap is ten feet.\n\n${story}`], [], "english"), [`The gap is ten feet.\n\n${story}`]);
  assert.deepEqual(tableNarrationParts(["(ooc)", story], [], "english"), [story], "a part of nothing but the label is dropped");
  for (const kept of ["Ooch, that's a long way down.", "The note reads (ooc) in the margin.", "Oocyte-pale, the moon rises."]) {
    assert.deepEqual(tableNarrationParts([kept], [], "english"), [kept]);
  }
  // The transcript's past passages are not read through this cut: a real
  // answer to @GM keeps its label in the prompt (prompt.ts dmText).
  assert.equal(withoutLineLabels("(ooc) Yes, about ten feet.", ["Bran"]), "(ooc) Yes, about ten feet.");
});

check("a sentence naming a DM tool is the model thinking aloud and goes; tool names that are words stay", () => {
  const leaked =
    'Bram presses forward through the mud. The correct next step is to call move_token for Bram to move somewhere. So we interpret: he intends to close in. The goblin snarls.';
  assert.equal(withoutToolTalk(leaked), "Bram presses forward through the mud. So we interpret: he intends to close in. The goblin snarls.");
  const story = "You travel north for a day, then heal at the shrine before you lift the gate.";
  assert.equal(withoutToolTalk(story), story);
});

// Live table of 2026-12-12, an End turn card: the reply was "We have the
// end_turn result. Now we should narrate Sera's turn.Sera's turn begins. ..."
// and the table read "Now we should narrate Sera's turn." above the story.
check("the narrator planning its reply aloud is cut with the sentence that names the tool, and the story around it stays", () => {
  const leaked = "We have the end_turn result. Now we should narrate Sera's turn.Sera’s turn begins. She steadies herself, her mace poised.";
  assert.equal(withoutToolTalk(leaked), "Sera’s turn begins. She steadies herself, her mace poised.");
  assert.equal(withoutToolTalk("Now narrate the result. The goblin falls."), "The goblin falls.");
  assert.equal(withoutToolTalk("I should narrate this briefly. Rain hammers the roof."), "Rain hammers the roof.");
  assert.equal(withoutToolTalk("The tool call succeeded. Kara's blade bites deep."), "Kara's blade bites deep.");
  // A story's own sentences that share a word with them are left alone.
  for (const story of [
    "“We should tell the elder what we saw,” Kara says. The result of the vote is plain on every face.",
    "The bard narrates the fall of the old king while the fire burns low.",
    "We have the key now, and the door stands open.",
    "Now the sprites wheel away over the water.",
  ]) {
    assert.equal(withoutToolTalk(story), story);
  }
});


// Live table of 2026-12-12: three players posted in one beat, and the reply
// opened on each of their lines under its transcript label before it told
// anything. The labels are cut (withoutLineLabels), which left the table its
// own words as the GM's first paragraphs.
check("a player's own line copied out as a paragraph of the reply is cut, and what the story says of it stays", () => {
  const lines = [
    "\"We'll take the job, Elder. Before we go in: what does it pay, and who saw the miller last?\"",
    "While Kara talks, I take the rusted key off its hook and look over the gate's lock.",
    "\"Elder, may I see one of the sheep that was found?\"",
  ];
  const reply = [
    "[Kara] “We’ll take the job, Elder. Before we go in: what does it pay, and who saw the miller last?”",
    "[Vex] *grabs the rusted key* “Nothing seems out of place.”",
    "[Sera] “Elder, may I see one of the sheep that was found?”",
    "Elder Marlowe’s face softens with a weary smile. “The miller was last seen at the mill,” he says.",
  ].join("\n\n");
  const told = withoutPlayerEchoes(tableNarrationParts([reply], [], "english", ["Kara", "Vex", "Sera"]), lines);
  assert.deepEqual(told, ["*grabs the rusted key* “Nothing seems out of place.”\n\nElder Marlowe’s face softens with a weary smile. “The miller was last seen at the mill,” he says."]);
  // A line quoted inside the story is the story's, and so is a short cry taken up.
  const woven = "Kara squares her shoulders. “We'll take the job, Elder,” she says, and the old man nods.";
  assert.deepEqual(withoutPlayerEchoes([woven], lines), [woven]);
  assert.deepEqual(withoutPlayerEchoes(["“Run!”\n\nThe bridge gives way behind you."], ["\"Run!\""]), ["“Run!”\n\nThe bridge gives way behind you."]);
  // A reply that is nothing but the players' lines is left for the checks
  // that send an empty reply back.
  const only = "“Elder, may I see one of the sheep that was found?”";
  assert.deepEqual(withoutPlayerEchoes([only], lines), [only]);
  assert.deepEqual(withoutPlayerEchoes([reply], []), [reply]);
});

check("the same closing question two replies running is found, word for word only", () => {
  // Five replies running ended this way at a table on 2026-10-23.
  const replies = [
    "Millbrook comes into view. The cows low in distress. A figure stands near the well. Elder Wren. What does Kara do?",
    'Elder Wren turns. "You came," he says. What does Kara do?',
  ];
  assert.equal(closingQuestion(replies[1]), "What does Kara do?");
  assert.equal(closingQuestion("The door creaks open."), null, "no question, no closing question");
  assert.equal(closingQuestion('"Who goes there?"'), '"Who goes there?"', "a quoted question counts");
  assert.equal(repeatedClosing(replies), "What does Kara do?");
  assert.equal(repeatedClosing([...replies, "The stag charges the cow. The ground shakes. What does Kara do?"], 3), "What does Kara do?");
  assert.equal(repeatedClosing([replies[0], "Wren leans on his staff. Where will you go first?"]), null, "two different questions");
  assert.equal(repeatedClosing([replies[0], "The stag bursts from the trees."]), null, "the newest ends on the moment");
  assert.equal(repeatedClosing([replies[1]]), null, "one reply is no pattern");
  assert.match(closingVarietyNote("What does Kara do?"), /"What does Kara do\?"/);
});

check("a line of closers nobody opened goes from the top of the narration, in every form (issue 744)", () => {
  for (const orphan of [")*", "]*", ")_", ")*_", "]_", ")**", "))*", "  )*  "]) {
    assert.equal(withoutOrphanClosers(`${orphan}\n\nThe hammer hangs from the strap.`), "The hammer hangs from the strap.", orphan);
  }
});

check("the same line goes from the middle and the end of the narration, and the blank lines close up", () => {
  assert.equal(withoutOrphanClosers("The hammer hangs.\n\n)*\n\nThe strap creaks."), "The hammer hangs.\n\nThe strap creaks.");
  assert.equal(withoutOrphanClosers("The hammer hangs.\n]*\nThe strap creaks."), "The hammer hangs.\nThe strap creaks.");
  assert.equal(withoutOrphanClosers("The hammer hangs.\n\n)_"), "The hammer hangs.");
  assert.equal(withoutOrphanClosers(")*"), "", "a reply of nothing else leaves nothing");
});

check("a closer on a line with anything else in it stays, and text with no orphan comes back untouched", () => {
  for (const kept of [
    "Nice work :)",
    ":)",
    "(like this)*",
    "*(like this)*",
    "*The door (the old one)* creaks.",
    "The door creaks open)* and stops.",
    ")* the door creaks.",
    "[roll:abc]",
    ")",
    "*",
    "***",
    "Two  spaces and\n\n\nthree lines stay as they came.",
  ]) {
    assert.equal(withoutOrphanClosers(kept), kept);
  }
});

check("a line of closers that closes a bracket still open above it stays", () => {
  for (const kept of [
    "*(I turn to the door\nand listen.\n)*",
    "*[I turn to the door\nand listen.\n]*",
    "_(I turn to the door\n\nand listen.\n)_\n\nThe strap creaks.",
    "*(He frowns (again)\nand listens.\n)*",
    "*[(I turn\n])*",
  ]) {
    assert.equal(withoutOrphanClosers(kept), kept);
  }
  assert.equal(withoutOrphanClosers("Kara frowns :(\n\n)*\n\nThe strap creaks."), "Kara frowns :(\n\n)*\n\nThe strap creaks.", "an earlier open bracket fails safe");
});

check("a line of closers goes when the brackets above it are closed or of the other kind", () => {
  assert.equal(withoutOrphanClosers("The door (the old one) creaks.\n\n)*\n\nThe strap creaks."), "The door (the old one) creaks.\n\nThe strap creaks.");
  assert.equal(withoutOrphanClosers("*(I turn\nand listen.\n)*\n\n)*\n\nThe strap creaks."), "*(I turn\nand listen.\n)*\n\nThe strap creaks.", "the first closes the aside, the second nothing");
  assert.equal(withoutOrphanClosers("*(I turn\n]*\nand listen.)*"), "*(I turn\nand listen.)*", "a ] closes no (");
  assert.equal(withoutOrphanClosers(")*\n\n*(I turn\nand listen.\n)*"), "*(I turn\nand listen.\n)*", "an orphan above an aside goes, and the aside's closer stays");
});

// The draft as the reply streams (turn.ts): every way the chunks can split,
// the table is shown what the stored passage keeps of those lines, and never
// a ")*" that then vanishes.
function streamed(text, size) {
  const filter = createOrphanCloserFilter();
  let out = "";
  for (let at = 0; at < text.length; at += size) {
    out += filter.push(text.slice(at, at + size));
  }
  return out + filter.flush();
}

check("a streamed line of closers nobody opened never reaches the draft, however the chunks split", () => {
  const cases = [
    [")*\n\nThe hammer hangs from the strap.", "\nThe hammer hangs from the strap."],
    ["The hammer hangs.\n\n]*\n\nThe strap creaks.", "The hammer hangs.\n\n\nThe strap creaks."],
    ["The hammer hangs.\n)_", "The hammer hangs.\n"],
    ["*(I turn to the door\nand listen.\n)*\nThe strap creaks.", "*(I turn to the door\nand listen.\n)*\nThe strap creaks."],
    ["Kara frowns :(\n)*\nThe strap creaks.", "Kara frowns :(\n)*\nThe strap creaks."],
    ["*The door* creaks.\n**Kara** waits.\n***\n)* she says.", "*The door* creaks.\n**Kara** waits.\n***\n)* she says."],
    ["The door creaks open)*\nand stops.", "The door creaks open)*\nand stops."],
  ];
  for (const [text, shown] of cases) {
    for (const size of [1, 2, 3, 7, text.length]) {
      assert.equal(streamed(text, size), shown, `${JSON.stringify(text)} in chunks of ${size}`);
    }
    assert.equal(streamed(text, 1).replace(/\s+/g, " ").trim(), withoutOrphanClosers(text).replace(/\s+/g, " ").trim(), "what streamed is what is kept");
  }
});

check("a turn's parts read as the table read them, for finalize and for a reroll's parts ahead of its take", () => {
  const parts = [
    ")*\n\nThe hammer hangs from the strap. The next step is to call move_token for Bram. [roll:abc]",
    "The hammer hangs from the strap. The strap creaks and the door gives way.",
  ];
  assert.deepEqual(tableNarrationParts(parts, [], "english"), ["The hammer hangs from the strap.", "The strap creaks and the door gives way."]);
  assert.deepEqual(tableNarrationParts(["**Round 1:** The goblin snarls."], ["Goblin"], "english"), ["The goblin snarls."]);
});

// Issues 1104 and 1109: a reply told something new and pasted under it the
// paragraphs an earlier reply had closed on, once with a name changed.
check("a paragraph pasted from an earlier passage is cut; what is new, a short line and a turn of nothing else stay", () => {
  const before = [
    "The bandit staggers, blood on the snow.\n\nThe silence that follows is heavy, broken only by the crackle of the distant fire. From the tents, voices call out, confused and wary.\n\nYou stand over the dead sentry, your breath pluming in the cold air. The camp is alert now, but the fog still shrouds the trees.\n\nThe camp is waking up. What do you do?",
  ];
  const pasted = "You close the distance in a heartbeat, the snow muffling your steps.\n\nThe silence that follows is heavy, broken only by the crackle of the distant fire. From the tents, voices call out, confused and wary.\n\nYou stand over the dead bandit, your breath pluming in the cold air. The camp is alert now, but the fog still shrouds the trees.\n\nThe camp is waking up. What do you do?";
  assert.deepEqual(withoutEarlierPassages([pasted], before), ["You close the distance in a heartbeat, the snow muffling your steps.\n\nThe camp is waking up. What do you do?"]);
  // One sentence shared with an earlier passage is a callback, not a paste.
  const callback = "The fog swallows your footsteps again. This time the lookout is facing the fire, his back to you, and the path behind the wagons is clear.";
  assert.deepEqual(withoutEarlierPassages([callback], ["The fog swallows your footsteps again. A dog barks somewhere in the camp, twice, and is hushed."]), [callback]);
  // A reply that is nothing but old paragraphs is never emptied: the checks before this send it back.
  const only = "The silence that follows is heavy, broken only by the crackle of the distant fire. From the tents, voices call out, confused and wary.\n\nWhat do you do?";
  assert.deepEqual(withoutEarlierPassages([only], before), [only]);
  assert.deepEqual(withoutEarlierPassages([pasted], []), [pasted]);
  // A part cut to nothing goes; the others keep their order.
  assert.deepEqual(
    withoutEarlierPassages(["The silence that follows is heavy, broken only by the crackle of the distant fire. From the tents, voices call out, confused and wary.", "A horn sounds from the stockade, long and low, and every head in the camp turns toward it."], before),
    ["A horn sounds from the stockade, long and low, and every head in the camp turns toward it."],
  );
});

// Issue 1191: a German table asked about a rope and read the book passage
// of the turn before told again with a word changed.
check("a reply that is an earlier passage with a word or two changed is a repeat; a new paragraph over a pasted one is not", () => {
  const book =
    "Im Buch beschreibt ein Mönch die Krypta unter der Kapelle. Er schreibt von einem Brunnen, dessen Wasser in Vollmondnächten silbern leuchtet.";
  assert.equal(repeatsNarration(book.replace("Er schreibt von", "Er erzählt von"), book), true, "one verb changed");
  assert.equal(repeatsNarration(`${book.replace("Er schreibt von", "Er erzählt von")}\n\nWas tust du?`, book), true, "a closing question is nothing new");
  const pasted = `Bran knotet das Seil an den Haken und lässt sich langsam in den dunklen Schacht hinab.\n\n${book}`;
  assert.equal(repeatsNarration(pasted, book), false, "the new paragraph stands, and only the paste is cut (withoutEarlierPassages)");
  assert.deepEqual(withoutEarlierPassages([pasted], [book]), ["Bran knotet das Seil an den Haken und lässt sich langsam in den dunklen Schacht hinab."]);
  const other = "Das Seil ist alt, aber fest geknotet. Jemand hat es an einen Haken über dem Brunnenschacht gebunden.";
  assert.equal(repeatsNarration(other, book), false);
});

// Issue 1265: Qwen3.6-35B searched an inn for a counter-phrase. The table
// watched a whole reply stream, then read only the inscription it found and
// "The Mark of Ash.": the rest was paragraphs of two earlier passages, which
// the repeat check, reading one passage at a time, never called a repeat.
check("a reply that is mostly paste, from one passage or from several, is a repeat and is never cut down to its new line (issue 1265)", () => {
  const study =
    "They are old, older than the inn, older than the village. The script is High Elvish, a language of warding and binding, and its roots are familiar to you.\n\nYou recognize the syntax of the binding, but the specific invocation is foreign to you. The magic is tuned to something that rejects your very nature.\n\nWhat do you do?";
  const ward =
    "The ward hums, pushing back against the darkness inside you. You can feel the weight of it, the promise of safety for anyone else who crosses this threshold.\n\nYou stand in the rain, the scimitar heavy on your back, the bandages soaked through. The door waits, and the last of the Seven is somewhere in these ruins.";
  const reply = [
    "They are old, older than the inn, older than the village. The script is High Elvish, a language of warding and binding, and its roots are familiar to you.",
    "The ward hums, pushing back against the darkness inside you. You can feel the weight of it, the promise of safety for anyone else who crosses this threshold.",
    '*"By the Seal of the Seven, this place is hallowed."*',
    "The Mark of Ash.",
    "You stand in the rain, the scimitar heavy on your back, the bandages soaked through. The door waits, and the last of the Seven is somewhere in these ruins.",
  ].join("\n\n");
  assert.equal(repeatsNarration(reply, study), false, "against the study alone, the ward's paragraphs are new");
  assert.equal(repeatsNarration(reply, ward), false, "against the ward alone, the study's paragraph is new");
  assert.equal(repeatsEarlierNarration(reply, [ward, study]), true, "read together, as the cut reads them, it is all paste");
  assert.deepEqual(withoutEarlierPassages([reply], [ward, study]), [reply], "the table reads what streamed, not two lines");
  // From one passage too: four in five of the words pasted.
  const onePassage = `${study.split("\n\n").slice(0, 2).join("\n\n")}\n\nThe Mark of Ash.`;
  assert.equal(repeatsNarration(onePassage, study), true);
  // A new paragraph of its own over the paste is not one: only the paste goes.
  const told = `You run your fingers along the lintel and find a second line of runes, scorched and half hidden under the soot.\n\n${reply}`;
  assert.equal(repeatsEarlierNarration(told, [ward, study]), false);
  assert.deepEqual(withoutEarlierPassages([told], [ward, study]), [
    'You run your fingers along the lintel and find a second line of runes, scorched and half hidden under the soot.\n\n*"By the Seal of the Seven, this place is hallowed."*\n\nThe Mark of Ash.',
  ]);
});

// Audit 2026-12-06, C3: the table asked to hear a letter again, and read only
// the line that introduced it. The letter is three in four of the reply's
// words, under the share issue 1265's guard keeps a reply whole at.
check("a letter, an inscription or a verse read out again stays in the reply: a paragraph that is one quotation or one block of emphasis is no paste", () => {
  const letter =
    '"To whoever finds this: the vault under the chapel opens only at the ninth bell. Bring the silver key and leave the iron one behind. Do not trust the sexton, for he sold us to the Ash Court."';
  const rain = "Rain drums on the chapel roof while you read. The sexton shuffles past the door with his lantern and does not look in.";
  const earlier = [`Tucked in the dead courier's glove is a folded letter, its seal already broken.\n\n${letter}\n\n${rain}`, "Bram pockets the letter. Outside, the ninth hour is still a long way off."];
  const again = `Bram unfolds the letter and reads it aloud for the others.\n\n${letter}`;
  assert.equal(repeatsEarlierNarration(again, earlier), false);
  assert.deepEqual(withoutEarlierPassages([again], earlier), [again]);
  for (const [open, close] of [["„", "“"], ["« ", " »"], ["»", "«"], ["“", "”"], ['*"', '"*'], ["*", "*"], ["_", "_"]]) {
    const set = `${open}${letter.slice(1, -1)}${close}`;
    const read = `Bram unfolds the letter and reads it aloud for the others.\n\n${set}`;
    assert.deepEqual(withoutEarlierPassages([read], [earlier[0].replace(letter, set)]), [read], set.slice(0, 12));
  }
  const verse = "*Down the river the lanterns go, carried where the cold winds blow,*\n*and none who follow them come home, however far they roam.*";
  const sung = `The bard takes up the refrain once more, and this time the whole room sings.\n\n${verse}`;
  assert.deepEqual(withoutEarlierPassages([sung], [`The bard strikes a chord.\n\n${verse}`]), [sung]);
  // The story's own paragraph pasted beside it still goes, as before.
  assert.deepEqual(withoutEarlierPassages([`${again}\n\n${rain}`], earlier), [again]);
  // A paragraph that only opens on a quotation is prose, and is cut as before.
  const told = '"The vault under the chapel opens only at the ninth bell," the courier had written in a cramped hand. He had sealed it twice over with black wax and a thumbprint.';
  assert.deepEqual(withoutEarlierPassages([`Bram reads the letter over once more by the light of the lantern.\n\n${told}`], [told]), ["Bram reads the letter over once more by the light of the lantern."]);
});

check("a closing question in German or French quotation marks is read as one, so the same closing line is noticed at those tables too", () => {
  assert.equal(closingQuestion("Der Wirt lehnt sich vor. „Was wollt ihr hier?“"), "„Was wollt ihr hier?“");
  assert.equal(closingQuestion("Le garde se penche. « Que voulez-vous ? »"), "« Que voulez-vous ? »");
  assert.equal(closingQuestion("Der Wirt lehnt sich vor. »Was wollt ihr hier?«"), "»Was wollt ihr hier?«");
  assert.equal(closingQuestion("Der Wirt nickt. „Gut.“"), null);
  assert.equal(repeatedClosing(["Die Tür knarrt. „Was tut Bran?“", "Der Wind heult. „Was tut Bran?“"]), "„Was tut Bran?“");
});

// Audit 2026-12-06, C10: a model that sets its closing question in bold ends
// every reply on it, and the note that names the repeated line never fired.
check("a closing question set in emphasis, or with a mark or a rule after it, is read as the question it is", () => {
  for (const close of ["**What do you do?**", "*What do you do?*", "_What do you do?_", "> What do you do?", "What do you do? 🎲", "What do you do?\n\n---", "***What do you do?***"]) {
    assert.equal(closingQuestion(`The door creaks open.\n\n${close}`), "What do you do?", close);
    assert.equal(repeatedClosing([`The door creaks open.\n\n${close}`, `Rain hammers the roof.\n\n${close}`]), "What do you do?", close);
  }
  assert.equal(closingQuestion("Die Tür knarrt.\n\n**Was tut ihr?**"), "Was tut ihr?");
  assert.equal(closingQuestion("La puerta cruje.\n\n*¿Qué hacéis?*"), "¿Qué hacéis?");
  assert.equal(closingQuestion("Der Wirt lehnt sich vor. *„Was wollt ihr hier?“*"), "„Was wollt ihr hier?“");
  assert.equal(repeatedClosing(["The door creaks open. What do you do?", "Rain hammers the roof.\n\n**What do you do?**"]), "What do you do?", "plain in one reply and bold in the next");
  assert.equal(closingQuestion("The door creaks open.\n\n**It stands ajar.**"), null);
  assert.equal(closingQuestion("What do you do? The torch gutters. 🎲"), null);
});

// Issue 1190: one NPC, then a second, came back to the same warning.
check("a line said aloud again in the newest passages is found, nearly word for word; a short call or a new line is not", () => {
  const first = "Die alte Seherin hebt die Hand. „Die alten Götter warnen mich. Hier liegt... eine Falle.“";
  const second = "Der Jäger nickt düster. „Die Götter warnen uns. Hier liegt eine Falle.“";
  assert.equal(repeatedSpeech([first, second]), "Die Götter warnen uns. Hier liegt eine Falle.");
  assert.equal(repeatedSpeech([first, "Der Jäger zeigt auf den Boden. „Seht ihr die Spuren dort? Jemand war vor uns hier.“"]), null);
  assert.equal(repeatedSpeech(['"Run!" the guard shouts.', '"Run!" she shouts again.']), null, "a short call may be said again");
  assert.equal(repeatedSpeech([second]), null, "said once");
  // Closed with the keyboard's straight quote, as a model often writes it (audit 2026-12-06, C5).
  assert.equal(
    repeatedSpeech(['Der Priester flüstert: „Die alten Götter warnen mich vor diesem Ort."', 'Die Wache nickt. „Die alten Götter warnen mich vor diesem Ort."']),
    "Die alten Götter warnen mich vor diesem Ort.",
  );
  assert.equal(repeatedSpeech([first, "The wind howls.", "Nothing moves.", second]), null, "only the newest passages count");
  assert.match(speechVarietyNote("Hier liegt eine Falle."), /^\[Variety\] "Hier liegt eine Falle\." has now been said more than once/);
});

// Play test 2026-12-20 (G#1, G#5): Qwen3.6-35B copied the Party list's label
// for a companion into the story, and the table read "Rhazul Kaldrex [AI
// companion under your control] schüttelt den Kopf".
check("the Party list's companion label copied into the story goes, and the sentence around it stays", () => {
  assert.equal(
    withoutCompanionLabel("Rhazul Kaldrex [AI companion under your control] schüttelt den Kopf."),
    "Rhazul Kaldrex schüttelt den Kopf.",
  );
  assert.equal(
    withoutCompanionLabel("Rhazul (nobody: AI companion under your control (party member)) grinst."),
    "Rhazul grinst.",
  );
  assert.equal(withoutCompanionLabel("Ember [ai companion under your control; party member], hebt den Bogen."), "Ember, hebt den Bogen.");
  const story = "Ember [softly] says nothing. The companion is under your control (as ever).";
  assert.equal(withoutCompanionLabel(story), story, "a story's own brackets stay");
  assert.deepEqual(tableNarrationParts(["Rhazul Kaldrex [AI companion under your control] nickt."], [], "german"), ["Rhazul Kaldrex nickt."]);
});

// Play test 2026-12-20 (r27): Qwen3.6-35B slipped Chinese into German prose.
check("a run of a foreign script goes, in any sentence and any table language; names, Russian tables and other text stay", () => {
  assert.equal(withoutForeignScript("Das ist zu weit für einen 近战angriff.", "german"), "Das ist zu weit für einen angriff.");
  assert.equal(withoutForeignScript("Er führt einen 近战 Angriff aus.", "german"), "Er führt einen Angriff aus.");
  assert.equal(withoutForeignScript("Ein Nahkampf-近战 ist nötig.", "german"), "Ein Nahkampf ist nötig.");
  assert.equal(withoutForeignScript("Der 近战-Angriff trifft.", "german"), "Der Angriff trifft.");
  assert.equal(withoutForeignScript("Der Angriff (近战) trifft.", "german"), "Der Angriff trifft.");
  assert.equal(withoutForeignScript("The goblin makes a 近战攻击 at you.", "english"), "The goblin makes a at you.");
  assert.equal(withoutForeignScript("Le gobelin lance une атака rapide.", "french"), "Le gobelin lance une rapide.");
  assert.equal(withoutForeignScript("El trasgo hace un 공격 contra ti.", "spanish"), "El trasgo hace un contra ti.");
  assert.equal(withoutForeignScript("Der Nebel lichtet sich. 你好，世界！ Grima nickt.", "german"), "Der Nebel lichtet sich. Grima nickt.");
  assert.equal(withoutForeignScript("Der Nebel lichtet sich.", "german"), "Der Nebel lichtet sich.");
  assert.equal(withoutForeignScript("Дождь идёт. Он взял 近战 меч.", "russian"), "Дождь идёт. Он взял меч.");
  assert.equal(withoutForeignScript("Дождь идёт, Grima.", "russian"), "Дождь идёт, Grima.");
  assert.equal(withoutForeignScript("Li Wei (李伟) nickt.", "german", ["李伟"]), "Li Wei (李伟) nickt.");
  assert.equal(withoutForeignScript("李伟 nickt dem 近战 Kämpfer zu.", "german", ["李伟"]), "李伟 nickt dem Kämpfer zu.");
  assert.deepEqual(tableNarrationParts(["Das ist zu weit für einen 近战angriff. Grima wartet."], [], "german"), ["Das ist zu weit für einen angriff. Grima wartet."]);
});

// The table language lists sixteen languages. A group that plays in another
// leaves the setting on English and the narrator follows the players.
check("a table that plays in a script the language setting does not list keeps its story", () => {
  const chinese = "哥布林嚎叫着倒下。你听见门后有脚步声。你要怎么做？";
  assert.equal(withoutForeignScript(chinese, "english"), chinese, "a passage told in the script");
  assert.deepEqual(tableNarrationParts([chinese, "Гоблін падає. Що ви робите?"], [], "english"), [chinese, "Гоблін падає. Що ви робите?"]);
  const mixed = "The goblin falls. 门后有脚步声。 The torch gutters.";
  assert.equal(withoutForeignScript(mixed, "english", [], ["我检查门"]), mixed, "the players write in it");
  assert.equal(withoutForeignScript(mixed, "english", [], ["I check the door"]), "The goblin falls. The torch gutters.");
  assert.equal(withoutForeignScript("近战", "english"), "近战", "a reply is never emptied");
});

check("a word the table wrote, a name it spells and a line said aloud in another script stay", () => {
  assert.equal(withoutForeignScript("The rune 火 glows on the 近战 door.", "english", [], ["I trace the rune 火 with a finger"]), "The rune 火 glows on the door.");
  assert.equal(withoutForeignScript('The guard says "Здравствуйте, путник!" and bows.', "english"), 'The guard says "Здравствуйте, путник!" and bows.');
  assert.equal(withoutForeignScript("Der Wirt ruft „你好！“ und winkt.", "german"), "Der Wirt ruft „你好！“ und winkt.");
  assert.deepEqual(tableNarrationParts(["李伟 nods at the 近战 guard."], [], "english", [], { names: ["李伟"], written: [] }), ["李伟 nods at the guard."]);
});

// Play test 2026-12-20 (J#10): Qwen3.6-35B planned its reply in German, with
// no tag around it, and the table read it as the story.
check("the narrator planning its reply in the table's language goes; the story and anyone speaking of a player stay", () => {
  const leaked =
    "Der Spieler hat versucht, Grima auf den Goblin zulaufen zu lassen. Ich muss dem Spieler erklären, dass der Weg versperrt ist. Grima knurrt und bleibt an der Mauer stehen.";
  assert.equal(withoutTableSelfTalk(leaked, "german"), "Grima knurrt und bleibt an der Mauer stehen.");
  assert.equal(withoutTableSelfTalk("Ich muss jetzt die Szene beschreiben. Der Nebel lichtet sich.", "german"), "Der Nebel lichtet sich.");
  const story = "Der Spieler am Kartentisch grinst. „Der Spieler hat gewonnen!“, ruft der Wirt. Ich muss gehen, sagt Grima.";
  assert.equal(withoutTableSelfTalk(story, "german"), story);
  assert.equal(withoutTableSelfTalk("Le joueur a essayé de courir. Le gobelin rit.", "french"), "Le gobelin rit.");
  assert.equal(withoutTableSelfTalk("Debo explicarle al jugador que no llega. El goblin ríe.", "spanish"), "El goblin ríe.");
  assert.equal(withoutTableSelfTalk("Der Spieler hat versucht zu laufen.", "italian"), "Der Spieler hat versucht zu laufen.");
  assert.deepEqual(tableNarrationParts([leaked], [], "german"), ["Grima knurrt und bleibt an der Mauer stehen."]);
});

// The words the cut reads are also a tavern's: a gambler at a table is "der
// Spieler", and someone promising a tale says "Ich werde euch ... erzählen".
check("a passage with a game in it keeps its gamblers, and a tale promised to the heroes is not the narrator planning", () => {
  const dice = "Am Würfeltisch schiebt ein Mann seine Münzen vor. Der Spieler hat schon drei Runden gewonnen.";
  assert.equal(withoutTableSelfTalk(dice, "german"), dice);
  const cards = "Ein Spieler mit Narbe winkt euch heran. Der Spieler will seinen Einsatz verdoppeln.";
  assert.equal(withoutTableSelfTalk(cards, "german"), cards);
  const cheat = "Der Falschspieler lächelt dünn. Die Spielerin sagt nichts und mischt weiter.";
  assert.equal(withoutTableSelfTalk(cheat, "german"), cheat);
  const tale = "Ich werde euch alles erzählen, verspricht der Alte und setzt sich ans Feuer.";
  assert.equal(withoutTableSelfTalk(tale, "german"), tale);
  // Planning stays cut in a passage with a game in it.
  assert.equal(withoutTableSelfTalk(`${dice} Ich muss dem Spieler erklären, dass er nicht mitspielen kann.`, "german"), dice);
  assert.equal(withoutTableSelfTalk("Ich muss jetzt die Szene beschreiben. Der Nebel lichtet sich.", "german"), "Der Nebel lichtet sich.");
  const french = "Un joueur aux doigts bagués bat les cartes. Le joueur a déjà gagné trois manches.";
  assert.equal(withoutTableSelfTalk(french, "french"), french);
  const spanish = "En la mesa de juego ruedan los dados. El jugador ha ganado tres rondas seguidas.";
  assert.equal(withoutTableSelfTalk(spanish, "spanish"), spanish);
  assert.equal(withoutTableSelfTalk("El jugador quiere correr. El goblin ríe.", "spanish"), "El goblin ríe.");
});

// Play run K4#14 and K4#21: a paragraph said again in one message, or one the
// GM told many messages back.
check("a paragraph repeated word for word is cut, whatever the window, and nothing short or spoken is", () => {
  const nebel = "Der Nebel liegt schwer über dem Moor, und irgendwo in der Ferne heult ein Tier.";
  const kurz = "Ein Rabe krächzt zweimal laut.";
  const earlier = [`${nebel}\n\nDie Tür knarrt.`, ...Array.from({ length: 30 }, (_, i) => `Nachricht ${i} der Geschichte mit eigenen Worten.`)];
  // Far back in the window, with other spacing and punctuation.
  assert.deepEqual(withoutRepeatedParagraphs([`Neues geschieht am Tor, und die Wachen treten vor.\n\n${nebel.replace(",", " ,").toUpperCase()}`], earlier), ["Neues geschieht am Tor, und die Wachen treten vor."]);
  // Twice in one message, across its parts, and short paragraphs of six words or more.
  const rune = "Die Rune leuchtet blass auf dem Stein.";
  assert.deepEqual(withoutRepeatedParagraphs([`${rune}\n\nDer Wind dreht.\n\n${rune}`, `${rune}\n\nEin neuer Gedanke kommt dir in den Sinn, Held.`], []), [`${rune}\n\nDer Wind dreht.`, "Ein neuer Gedanke kommt dir in den Sinn, Held."]);
  // A one-liner under six words, a spoken refrain and a quoted line stay.
  const refrain = "„Wir halten die Linie, bis der Morgen graut.“";
  const text = `${kurz}\n\n${refrain}\n\nDer Hauptmann nickt.`;
  assert.deepEqual(withoutRepeatedParagraphs([`${text}\n\nAndere Worte folgen hier, lang genug.`], [text]), [`${text}\n\nAndere Worte folgen hier, lang genug.`]);
  // The question a round ends on is asked again every round.
  const asks = "Kara, it is your turn. What do you do now?";
  const round = `The ogre's club cracks the flagstones beside you.\n\n${asks}`;
  assert.deepEqual(withoutRepeatedParagraphs([round], [`The goblin falls.\n\n${asks}`]), [round]);
  // A notice a player asked to hear again is most of the reply, and stays.
  const notice = "The notice by the gate reads that the bridge is shut until the river falls, by order of the reeve, and that travellers must take the ford at the old mill.";
  const reread = `You lean in and look again.\n\n${notice}`;
  assert.deepEqual(withoutRepeatedParagraphs([reread], [notice]), [reread]);
  // A reply that is only old paragraphs is not emptied.
  assert.deepEqual(withoutRepeatedParagraphs([nebel], [nebel]), [nebel]);
});

check("the table's tidy takes the engine's words out of the story and leaves an out-of-character answer whole", () => {
  const story = "Ilvane's fire bolt does not leave her hand — the table says it is no longer her turn to act, and a spell cast off her own turn is refused, not fumbled. Nothing was tried, and no slot was spent.\n\nThe gallery holds its breath.";
  assert.deepEqual(tableNarrationParts([story], [], "english"), ["Ilvane's fire bolt does not leave her hand.\n\nThe gallery holds its breath."]);
  const answer = "(ooc) The Mage Armor from this morning was still running, so no slot was spent for it.";
  assert.match(tableNarrationParts([answer], [], "english")[0], /no slot was spent for it\.$/);
});

console.log(`narration tidy: ${passed} checks passed`);
