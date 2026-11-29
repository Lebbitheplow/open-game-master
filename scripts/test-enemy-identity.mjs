// What a seat that does not run the fight is told an enemy is
// (src/lib/enemy-identity-logic.ts). The fight's view sent every seat each
// enemy's stat block, so a horror table's Good Doctor went out as "werewolf"
// to every player from the first round. That seat is now sent the stat block
// only where its card already shows it (revealed, named as the creature,
// drawn as the creature's own plate), and the picture itself otherwise. Pure:
// the view's own suites (test-cast-portrait-enemy, test-enemy-reveal) hold
// the projection to it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { seatIdentity } = await import("../src/lib/enemy-identity-logic.ts");
const { enemyFace } = await import("../src/lib/enemy-face-logic.ts");

const ROOT = path.join(import.meta.dirname, "..");
let passed = 0;
function test(name, body) {
  try {
    body();
    passed += 1;
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

const foe = (name, slug, type, more = {}) => ({ id: "e1", name, slug, type, cr: 3, ...more });
// What a screen draws from what a seat was sent, and from the whole row.
const seatDraws = (enemy, genre) => {
  const known = seatIdentity(enemy, genre);
  return enemyFace({ name: enemy.name, cr: enemy.cr, type: known.type, slug: known.slug, face: known.face, race: enemy.race, gender: enemy.gender, revealed: enemy.revealed }, genre);
};
const gmDraws = (enemy, genre) =>
  enemyFace({ name: enemy.name, cr: enemy.cr, type: enemy.type, slug: enemy.slug, face: enemy.portrait, race: enemy.race, gender: enemy.gender, revealed: enemy.revealed }, genre);

test("a creature in disguise is sent as its picture, a humanoid, with no stat block", () => {
  const doctor = seatIdentity(foe("The Good Doctor", "werewolf", "humanoid"), "horror");
  assert.equal(doctor.slug, undefined);
  assert.match(doctor.face, /\/monster\/horror-good-doctor\.webp$/);
  assert.equal(doctor.groupKey, "name:the good doctor");
  assert.doesNotMatch(JSON.stringify(doctor), /werewolf/);
  // The type is the same secret: a vampire spawn behind a clerk's face is a
  // humanoid to the table, and so are the fiends, fey and monstrosities that
  // pass as people.
  for (const [genre, name, slug, type] of [
    ["mystery", "The Night Clerk", "vampire-spawn", "undead"],
    ["horror", "The Midnight Suitor", "succubusincubus", "fiend"],
    ["mystery", "The Impostor", "doppelganger", "monstrosity"],
    ["steampunk", "Sewer Guildsman", "wererat", "humanoid"],
    ["post_apocalyptic", "Skin-Taker", "doppelganger", "monstrosity"],
    ["cyberpunk", "Board Chairman", "rakshasa", "fiend"],
  ]) {
    const known = seatIdentity(foe(name, slug, type), genre);
    assert.equal(known.slug, undefined, `${name} keeps its stat block`);
    assert.equal(known.type, "humanoid", `${name} is a person to the table`);
    assert.ok(known.face, `${name} is sent a picture`);
    assert.doesNotMatch(JSON.stringify(known), new RegExp(slug), `${name} says nothing of the ${slug}`);
  }
});

test("a recorded race is a person too, and a Cast portrait is the picture sent", () => {
  const anne = seatIdentity(foe("Sister Anne", "night-hag", "fiend", { race: "high_elf", gender: "Female" }), "horror");
  assert.match(anne.face, /\/character-race\/elf-feminine\.webp$/);
  assert.equal(anne.type, "humanoid");
  const painted = seatIdentity(foe("Sister Anne", "werewolf", "humanoid", { portrait: "/uploads/anne.webp" }), "high_fantasy");
  assert.deepEqual(painted, { face: "/uploads/anne.webp", type: "humanoid", groupKey: "name:sister anne" });
  // A portrait hides the stat block even where the plate would have shown it.
  const dragon = seatIdentity(foe("Old Smoke", "adult-red-dragon", "dragon", { portrait: "/uploads/smoke.webp" }), "high_fantasy");
  assert.equal(dragon.slug, undefined);
  assert.equal(dragon.type, "dragon", "a portrait says nothing about what it is: its type is its own");
});

test("a reskin that hides nothing keeps its type, and still not its stat block", () => {
  const repo = seatIdentity(foe("Repo Unit", "bone-devil", "fiend"), "cyberpunk");
  assert.equal(repo.slug, undefined);
  assert.match(repo.face, /\/monster\/cyberpunk-repo-unit\.webp$/);
  assert.equal(repo.type, "fiend");
  // A block of the GM's own, and one somebody wrote.
  for (const slug of ["custom", "homebrew:abc"]) {
    const own = seatIdentity(foe("The Verger", slug, "undead"), "horror");
    assert.equal(own.slug, undefined);
    assert.equal(own.type, "undead");
    assert.ok(own.face);
  }
});

test("the stat block is sent where the card already shows it", () => {
  // Named as the creature, numbered or not.
  assert.deepEqual(seatIdentity(foe("Goblin 2", "goblin", "humanoid"), "high_fantasy"), { slug: "goblin", type: "humanoid", groupKey: "goblin" });
  assert.equal(seatIdentity(foe("Giant Rat", "giant-rat", "beast"), "cyberpunk").slug, "giant-rat");
  assert.equal(seatIdentity(foe("Winged Kobold 3", "winged-kobold", "humanoid"), "high_fantasy").slug, "winged-kobold", "by name, with no plate of its own");
  // Drawn as the creature's own plate under another name.
  assert.equal(seatIdentity(foe("Grik the Sly", "goblin", "humanoid"), "high_fantasy").slug, "goblin");
  assert.equal(seatIdentity(foe("Canal Crone", "green-hag", "fey"), "steampunk").slug, "green-hag", "a reskin drawn as the hag it is");
  // The plate's creature, not the block's own slug, which can say more.
  const rot = seatIdentity(foe("Captain Rot", "ghast", "undead"), "high_fantasy");
  assert.equal(rot.slug, "ghoul", "a ghast shares the ghoul's plate");
  assert.doesNotMatch(JSON.stringify(rot), /ghast/);
  // Seen for what it is.
  assert.deepEqual(seatIdentity(foe("The Good Doctor", "werewolf", "humanoid", { revealed: true }), "horror"), { slug: "werewolf", type: "humanoid", groupKey: "werewolf" });
});

test("a mob is still one line, by the name it shares, and a named stranger is not filed with its kind", () => {
  const key = (name, slug) => seatIdentity(foe(name, slug, "humanoid"), "cyberpunk").groupKey;
  assert.equal(key("Street Ganger 1", "bandit"), key("Street Ganger 2", "bandit"));
  assert.equal(key("Street Ganger 1", "bandit"), "name:street ganger");
  const horror = (name) => seatIdentity(foe(name, "werewolf", "humanoid"), "horror").groupKey;
  assert.notEqual(horror("Sister Anne"), horror("Brother Tom"), "two werewolves the table knows as two people");
});

test("a creature in another form keeps the form's type", () => {
  const goat = seatIdentity(foe("The Night Clerk", "vampire-spawn", "beast", { form: "Goat" }), "mystery");
  assert.equal(goat.type, "beast");
  assert.equal(goat.slug, undefined);
});

// Withholding the stat block changes no picture: for every enemy the
// bestiaries ship, in every genre, the seat's screen draws from what it was
// sent exactly what the person running the fight draws from the whole row,
// hidden or revealed, with a race on record or none.
test("every shipped creature draws the same picture on a seat that is not sent its stat block", () => {
  const GENRES = ["high_fantasy", "dark_fantasy", "mystery", "horror", "cyberpunk", "steampunk", "post_apocalyptic", "custom", ""];
  let withheld = 0;
  let sent = 0;
  for (const file of ["high-fantasy", "dark-fantasy", "cyberpunk", "horror", "mystery", "steampunk", "post-apocalyptic"]) {
    const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${file}.json`), "utf8")).entries;
    for (const entry of entries) {
      for (const genre of GENRES) {
        for (const look of [{}, { race: "high_elf", gender: "Female" }, { revealed: true }, { name: `${entry.name} 2` }, { name: "Somebody Else" }]) {
          const enemy = { ...foe(entry.name, entry.slug, entry.type, { cr: entry.cr }), ...look };
          assert.equal(seatDraws(enemy, genre), gmDraws(enemy, genre), `${file}/${entry.name} as ${JSON.stringify(look)} in ${genre || "no genre"}`);
          if (seatIdentity(enemy, genre).slug) sent += 1;
          else withheld += 1;
        }
      }
    }
  }
  assert.ok(withheld > 1000 && sent > 1000, `both sides of the rule are walked (${withheld} withheld, ${sent} sent)`);
});

console.log(`test-enemy-identity: ${passed} passed`);
