// Entity resolution: keeping "marla", "MARLA" and "Église"/"église" one
// person without ever silently fusing two different ones. Only an exact
// match (case, spacing and punctuation aside) resolves on its own; one name
// inside another and a near-typo are suggestions for the lead, in every
// table language, English included.
import assert from "node:assert/strict";
import {
  FUZZY_THRESHOLD,
  givesName,
  levenshtein,
  matchEntity,
  mergeAliases,
  nameSimilarity,
  normalizeName,
  sameByStoryTitle,
  sameUnderTitle,
  tokensOf,
  underEpithet,
  withoutDeadNote,
} from "../src/lib/dm/entity-logic.ts";
import { commonWords } from "../src/lib/language/text-logic.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("normalizeName drops punctuation, case and spacing, never a word", () => {
  assert.equal(normalizeName("The Warden"), "the warden");
  assert.equal(normalizeName("  Marla   Venn,  "), "marla venn");
  assert.equal(normalizeName("Captain Marla"), "captain marla");
  assert.equal(normalizeName("Il fabbro"), "il fabbro");
  assert.equal(normalizeName("L'oste Bruno"), "l oste bruno");
  assert.equal(normalizeName("Église Saint-Martin"), "église saint martin");
  assert.deepEqual(tokensOf("Marla O'Venn"), ["marla", "o", "venn"]);
  assert.equal(normalizeName("!!!"), "");
});

test("exact tier matches through case, spacing and Unicode form", () => {
  const known = ["Marla Venn", "Aldric", "Il fabbro"];
  assert.deepEqual(matchEntity("marla venn", known), {
    name: "Marla Venn",
    tier: "exact",
    needsConfirmation: false,
  });
  assert.equal(matchEntity("ALDRIC", known).name, "Aldric");
  assert.equal(matchEntity("il FABBRO", known).tier, "exact");
  // A decomposed "ò" is the composed one.
  assert.equal(matchEntity("Niccolò", ["Niccolò"]).tier, "exact");
});

test("one name inside another is a suggestion for the lead, never a silent merge, in every language", () => {
  const pairs = [
    ["english", "Bruno the smith", "the smith"],
    ["english", "Marla", "Marla Venn"],
    ["english", "Captain Marla", "Marla"],
    ["english", "guard captain", "guard"],
    ["italian", "Il fabbro Bruno", "Il fabbro"],
    ["italian", "La guardia del porto", "La guardia"],
    ["french", "Le forgeron Bruno", "Le forgeron"],
    ["spanish", "El herrero Bruno", "El herrero"],
    ["german", "Der Schmied Bruno", "Der Schmied"],
  ];
  for (const [language, name, known] of pairs) {
    for (const [a, b] of [
      [name, known],
      [known, name],
    ]) {
      const match = matchEntity(a, [b]);
      assert.equal(match?.tier, "containment", `${language}: ${a} / ${b}`);
      assert.equal(match.needsConfirmation, true, `${language}: ${a} / ${b}`);
    }
  }
  // Two different roles share no name.
  assert.equal(matchEntity("temple guard", ["city guard"]), null);
});

// A word that is an article, a pronoun or a number in one language is a
// name in another ("Hans" is Danish for "his"), so no word is dropped to
// make two names equal.
test("a name whose first word is a common word is never merged on its own", () => {
  for (const [a, b] of [
    ["Hans Gruber", "Gruber"],
    ["Sei Dita", "Dita"],
    ["Sin Nombre", "Nombre"],
    ["Over the Hill", "Hill"],
    ["The Warden", "Warden"],
    ["Il fabbro", "fabbro"],
  ]) {
    const match = matchEntity(a, [b]);
    assert.equal(match?.tier, "containment", `${a} / ${b}`);
    assert.equal(match.needsConfirmation, true, `${a} / ${b}`);
  }
});

// Audit 2026-12-06, C6: "Emile" sent for "Émile" was nobody the roster knew,
// not even a near miss, so a second NPC was registered beside the first.
test("a name that is a known one but for its accents or apostrophes is a match to confirm, ahead of a name inside another or a typo", () => {
  for (const [sent, known] of [["Senora Ibanez", "Señora Ibáñez"], ["Bjorn", "Björn"], ["Zoe", "Zoë"], ["Emile", "Émile"], ["Señora Ibañez", "Señora Ibáñez"], ["OBrien", "O'Brien"]]) {
    assert.deepEqual(matchEntity(sent, [known]), { name: known, tier: "folded", needsConfirmation: true }, sent);
    assert.deepEqual(matchEntity(known, [sent]), { name: sent, tier: "folded", needsConfirmation: true }, known);
  }
  assert.equal(matchEntity("émile", ["Emile", "Émile"]).tier, "exact", "the name as stored still wins");
  assert.deepEqual(matchEntity("Emile", ["Emile Zola", "Émile"]), { name: "Émile", tier: "folded", needsConfirmation: true });
  assert.equal(matchEntity("Emil", ["Émile"]), null, "another name");
});

test("fuzzy tier catches a typo but always asks first", () => {
  const match = matchEntity("Marlla Venn", ["Marla Venn"]);
  assert.equal(match.name, "Marla Venn");
  assert.equal(match.tier, "fuzzy");
  assert.equal(match.needsConfirmation, true, "a fuzzy match must never apply silently");
});

test("fuzzy does not fuse two genuinely different names", () => {
  // One edit apart, but plausibly two real people, so no auto-merge.
  const match = matchEntity("Aldric", ["Alaric"]);
  if (match) {
    assert.equal(match.tier, "fuzzy");
    assert.equal(match.needsConfirmation, true);
  }
  // Short names are excluded: edit distance is meaningless there.
  assert.equal(matchEntity("Ana", ["Ane"]), null);
  assert.equal(matchEntity("Bo", ["Jo"]), null);
  assert.equal(matchEntity("Innkeeper", ["Shopkeeper"]), null);
});

test("unknown names resolve to nothing", () => {
  assert.equal(matchEntity("Vhaeric", ["Marla Venn", "Aldric"]), null);
  assert.equal(matchEntity("Marla", []), null);
  assert.equal(matchEntity("", ["Marla"]), null);
});

test("similarity helpers behave", () => {
  assert.equal(levenshtein("marla", "marla"), 0);
  assert.equal(levenshtein("", "abc"), 3);
  assert.equal(levenshtein("marla", "marlla"), 1);
  assert.equal(nameSimilarity("marla", "marla"), 1);
  assert.ok(nameSimilarity("marla venn", "marlla venn") >= FUZZY_THRESHOLD);
  assert.ok(nameSimilarity("marla", "vhaeric") < FUZZY_THRESHOLD);
});

test("mergeAliases dedupes on the normalized form and bounds growth", () => {
  assert.deepEqual(mergeAliases([], "Marla"), ["Marla"]);
  // The same name in another case: nothing new. With an article it is a
  // spelling of its own.
  assert.deepEqual(mergeAliases(["Warden"], "WARDEN"), ["Warden"]);
  assert.deepEqual(mergeAliases(["Warden"], "the warden"), ["Warden", "the warden"]);
  assert.deepEqual(mergeAliases(["Marla"], "Marla Venn"), ["Marla", "Marla Venn"]);
  assert.deepEqual(mergeAliases(["Marla"], "  "), ["Marla"]);
  const many = Array.from({ length: 12 }, (_, index) => `Name${index}`);
  assert.equal(mergeAliases(many, "Overflow").length, 12);
});

test("a tracked name with a title beside it is the same person when the record calls them that, and only then", () => {
  // The run's pair (arc run 2026-12-26, F207), with Corl's own trait.
  const corl = { name: "Corl", described: "A weathered old ferryman who has rowed this lake for forty years; quiet, economical with words, and grieving." };
  const same = (name, described = "") => sameUnderTitle({ name, described }, corl);
  assert.ok(same("Ferryman Corl"));
  assert.ok(same("ferryman corl"), "case aside");
  assert.ok(sameUnderTitle({ name: "Corl the ferryman", described: "" }, { name: "Corl", described: "the old ferryman of the lake" }), "the role after the name, each word of it in his own line");
  assert.ok(!same("Corl the ferryman"), "a word his line never uses is no title of his");
  assert.ok(sameUnderTitle(corl, { name: "Ferryman Corl", described: "" }), "either way round");
  // Somebody else: nothing in Corl's own line calls him that.
  assert.ok(!same("Young Corl", "Corl's young son, who walked into the water"), "what is said of the longer name proves nothing");
  assert.ok(!same("Jorin Corl"));
  assert.ok(!same("Captain Corl"));
  assert.ok(!same("Corl"), "the same name is the exact tier's, not a title");
  assert.ok(!same("Ferryman"), "a title alone names nobody");
  assert.ok(!same("Ferryman Corlan"));
  assert.ok(!same("Corl Ferryman Aldous"), "the name is not at one end");
  // A relative named in a line is written with a capital: never a title.
  assert.ok(!sameUnderTitle({ name: "Sabine Hollis", described: "" }, { name: "Hollis", described: "brother of Sabine, is the whole watch" }));
  // The shorter name's own words are what count, whichever side it is on.
  assert.ok(sameUnderTitle({ name: "Hobb", described: "the ferryman who rows the evening crossing" }, { name: "Ferryman Hobb", described: "" }));
  assert.ok(!sameUnderTitle({ name: "Hobb", described: "" }, { name: "Ferryman Hobb", described: "a ferryman" }));
  // Another language reads the same way where it writes common nouns small.
  assert.ok(sameUnderTitle({ name: "Il traghettatore Corl", described: "" }, { name: "Corl", described: "il vecchio traghettatore del lago" }));
  assert.ok(!sameUnderTitle({ name: "Fährmann Corl", described: "" }, { name: "Corl", described: "Ein alter Fährmann am See" }), "nouns with capitals: left to the lead, as before");
});

test("a whole name with where they belong after it is the same person, and a bare first name is not enough", () => {
  assert.ok(underEpithet("Sergeant Thessaly of the Third Lamp", "Sergeant Thessaly"));
  assert.ok(underEpithet("Hessa Thorn of the Cartography Guild", "Hessa Thorn"));
  assert.ok(sameUnderTitle({ name: "Hessa Thorn", described: "" }, { name: "Hessa Thorn of the Cartography Guild", described: "" }));
  assert.ok(underEpithet("Marla Venn von der Mühle", "Marla Venn"));
  for (const [longer, shorter] of [
    ["Mother Quill's Student", "Mother Quill"],
    ["Bruno the smith", "Bruno"],
    ["Uomo armato del mulino", "Uomo armato"],
    ["The Guard of the East Gate", "The Guard"],
    ["Sabine Hollis Marrow", "Sabine Hollis"],
    ["Hessa Thornwood of the Guild", "Hessa Thorn"],
  ]) {
    assert.ok(!underEpithet(longer, shorter), `${longer} / ${shorter}`);
  }
});

test("a title the story says as a common word names the same person, unless a line about either tells them apart", () => {
  const common = commonWords(["The captain signs the order. A young drover counts the mother of all storms, and the sergeant nods where the reeds and the reed grow."]);
  const same = (tracked, said, trackedLine = "", saidLine = "") => sameByStoryTitle({ name: tracked, described: trackedLine }, { name: said, described: saidLine }, common);
  assert.ok(same("Captain Ibbeth", "Ibbeth", "Former garrison commander of the Third Lamp; signs everything in her own hand"));
  assert.ok(same("Sergeant Thessaly", "Thessaly", "", "keeps the holdout banner lit"));
  assert.ok(same("Ibbeth", "Captain Ibbeth"), "nothing known of the one with the bare name");
  assert.ok(!same("Corl", "Young Corl", "a weathered old ferryman"), "a described Corl is not the young one");
  assert.ok(!same("Young Corl", "Corl", "Corl's young son, who walked into the water"));
  assert.ok(!same("Sabine Hollis", "Hollis"), "no common word");
  assert.ok(!same("Mother Quill's Student", "Mother Quill"));
  assert.ok(!same("Brother Reed", "Reed"), "a common word is no name");
});

test("somebody gives their own name in so many words, and nobody else's", () => {
  const said = "My name is Cael. Cael Ordry,";
  assert.ok(givesName(said, "Cael"));
  assert.ok(givesName(said, "Cael Ordry"));
  assert.ok(givesName("I'm Tamsin Roe, and you are late.", "Tamsin Roe"));
  assert.ok(givesName("Ich heiße Jorin. Setzt euch.", "Jorin"));
  assert.ok(givesName("Je m’appelle Élodie.", "Élodie"));
  assert.ok(!givesName("I am looking for Cael Ordry.", "Cael Ordry"));
  assert.ok(!givesName("I am Cael Ordry's sister.", "Cael Ordry"));
  assert.ok(!givesName("His name was Cael Ordry.", "Cael Ordry"));
  assert.ok(!givesName("I am tired,", "Cael"));
});

test("a note after a name that says they are dead is their condition, never part of the name", () => {
  assert.deepEqual(withoutDeadNote("Ilvane's mentor Maerin (deceased)"), { name: "Ilvane's mentor Maerin", dead: true });
  assert.deepEqual(withoutDeadNote("Old Fenwick [Dead]"), { name: "Old Fenwick", dead: true });
  assert.deepEqual(withoutDeadNote("  Maerin  ( late ) "), { name: "Maerin", dead: true });
  // Any other note is how the table tells two people apart, and stays.
  for (const name of ["Marla Venn", "Bram (the younger)", "Guard (2)", "The Late Shift", "Deceased", "(deceased)", "Maerin (deceased) Vale"]) {
    assert.deepEqual(withoutDeadNote(name), { name, dead: false }, name);
  }
});

console.log(`test-entity: ${passed} tests passed`);
