// What a content pack's species text grants that its trait names alone do
// not say, read into the lines and fields the engines already read.
//
// A bundled lineage (src/lib/srd/races.json) writes its rules into its trait
// lines: "Darkvision 60 ft", "Fire Resistance", "30 ft swim speed", "Bite
// (1d6 piercing unarmed strike)", and lists its skills and training in
// fields. A third-party pack row (Tome of Heroes, Open5e's own) prints the
// same rules as prose under a trait's name: "***Undead Resilience.*** You
// have resistance to necrotic damage and poison damage, you are immune to
// disease, and you have advantage on saving throws against being charmed or
// poisoned." Only the name reached the sheet, so a darakhul saw nothing in
// the dark, resisted nothing, had no bite and was proficient in nothing its
// text named. This module reads each paragraph's plain statements into the
// bundled form, and the race options (race-options.ts) add them to the row:
// the sheet carries the lines as racial features and the engines read them
// as they read a bundled lineage's.
//
// Only what a sentence states outright is read. A sentence that holds for a
// while or on a condition ("During it, you have a flying speed...", "When
// you reach 3rd level...") grants nothing here but the spells it names, and
// a choice among options (a bulleted list) stays the GM's.
//
// Pure and database-free, for the builder and the server alike.

import { ALL_SKILLS, traitHeading } from "@/lib/content/mechanics";
import { featGrantSpec, KNOWN_TOOLS } from "@/lib/srd/feat-grant-text";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import type { SpeciesSpell, SpeciesSpellGroup } from "@/lib/content/species-spells";
import type { SpeciesVariantGroup } from "@/lib/content/species-variants";
import { checklistSpell } from "@/lib/srd/spell-lists";

export type SpeciesProseGrants = {
  // Lines in the bundled lineages' words, read by the engines by name.
  lines: string[];
  skills: string[];
  skillChoice?: { count: number; from?: string[] };
  weapons: string[];
  armor: string[];
  tools: string[];
  toolChoice?: { count: number; from: string[] };
  weaponChoice?: { count: number; from: string[] };
  trainingChoice?: { count: number };
  expertiseChoice?: number;
  spells?: SpeciesSpellGroup;
  // The one pick a trait asks for (Mental Fortitude, Otherworldly Influence).
  variants?: SpeciesVariantGroup;
  // "Choose another race as your Living Origin": the size, speed and a
  // language of the people the character was in life.
  livingOrigin?: boolean;
};

const DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder",
];
const CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "paralyzed", "petrified", "poisoned", "restrained", "stunned"];
const ABILITY_WORDS: Record<string, string> = {
  strength: "Strength", dexterity: "Dexterity", constitution: "Constitution",
  intelligence: "Intelligence", wisdom: "Wisdom", charisma: "Charisma",
};
const ORDINAL_LEVEL = /\b(\d+)(?:st|nd|rd|th) level\b/;

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const skillId = (words: string | undefined) =>
  words ? (ALL_SKILLS as readonly string[]).find((id) => id === words.trim().replace(/\s+/g, "_")) : undefined;

// The paragraphs of a pack's trait text, each under its heading. A bulleted
// option under a trait ("* **Alien Appendage.** ...") is one of a choice the
// trait offers: kept apart, never read as the trait's own words.
type Paragraph = { name: string; text: string; bullets: Array<{ name: string; text: string }> };
function paragraphs(text: string): Paragraph[] {
  const out: Paragraph[] = [];
  for (const line of String(text ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("|")) {
      continue;
    }
    const bullet = /^[*-]\s+\*\*(.+?)\.?\*\*\.?\s*(.*)$/.exec(trimmed);
    if (bullet) {
      out[out.length - 1]?.bullets.push({ name: bullet[1].replace(/\.$/, "").trim(), text: bullet[2] });
      continue;
    }
    if (/^[*-]\s/.test(trimmed)) {
      continue;
    }
    const head = traitHeading(trimmed);
    if (head) {
      out.push({ name: head.name, text: head.rest, bullets: [] });
    } else if (out.length) {
      out[out.length - 1].text = `${out[out.length - 1].text} ${trimmed}`;
    }
  }
  return out;
}

// The lines one option of a choice states, read as the trait's own are: a
// natural weapon, a resistance, a bonus to Armor Class, a burst of damage
// around the holder as a reaction to a wound (Tainted Blood: its use and its
// effect are src/lib/dm/mt-species-spends.ts, its counter race_tainted_blood).
function optionLines(name: string, text: string): string[] {
  const out: string[] = [];
  const weapon = /\byour (\w+) (?:is|are) (?:a )?natural (?:melee )?weapons?\b/i.exec(text) ?? /\bthis (\w+) is a natural (?:melee )?weapon\b/i.exec(text);
  const dealt = /\b(\w+) damage equal to (\d+d\d+) \+ your strength modifier\b/i.exec(text);
  if (weapon && dealt && DAMAGE_TYPES.includes(dealt[1].toLowerCase())) {
    out.push(`${capital(weapon[1].toLowerCase())} (${dealt[2]} ${dealt[1].toLowerCase()} unarmed strike)`);
  }
  for (const sentence of sentences(text)) {
    if (!CONDITIONAL.test(sentence)) {
      out.push(...resisted(sentence).map((type) => `${capital(type)} Resistance`));
    }
  }
  const ac = /\ba \+(\d) bonus to your armor class\b/i.exec(text);
  if (ac) {
    out.push(`${name} (+${ac[1]} AC)`);
  }
  const burst = /\bwhen you take (\w+) or (\w+) damage, you can use your reaction\b[^.]*\.\s*you and each creature within (\d+) feet of you take (\w+) damage equal to your level\b.*?\buntil you finish a (short|long)\b/i.exec(text);
  if (burst && DAMAGE_TYPES.includes(burst[4].toLowerCase())) {
    out.push(`${name} (reaction, 1/${burst[5].toLowerCase()} rest: level in ${burst[4].toLowerCase()} to all within ${burst[3]} ft)`);
  }
  return out;
}

const optionId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// The one pick a trait asks for, as a species choice
// (src/lib/content/species-variants.ts): Otherworldly Influence's three
// bulleted forms, Mental Fortitude's ability.
function choiceOf(paragraph: Paragraph): SpeciesVariantGroup | null {
  if (paragraph.bullets.length >= 2 && /\bchoose one of the following\b/i.test(paragraph.text)) {
    return {
      label: paragraph.name,
      options: paragraph.bullets.map((bullet) => {
        const lines = optionLines(bullet.name, bullet.text);
        return { id: optionId(bullet.name), name: bullet.name, description: bullet.text, ...(lines.length ? { lines } : {}) };
      }),
    };
  }
  const ability = /\bchoose (intelligence|wisdom|charisma), (intelligence|wisdom|charisma),? or (intelligence|wisdom|charisma)\. you have advantage on saving throws made with that ability score against (?:magic|spells)\b/i.exec(paragraph.text);
  if (ability) {
    return {
      label: paragraph.name,
      options: [ability[1], ability[2], ability[3]].map((word) => {
        const name = capital(word.toLowerCase());
        return { id: optionId(name), name, description: `Advantage on ${name} saves against magic.`, lines: [`Saves with advantage against spells (${name})`] };
      }),
    };
  }
  return null;
}

const sentences = (text: string) =>
  text.replace(/[*_]/g, "").split(/(?<=[.!?])\s+(?=[A-Z])/).map((sentence) => sentence.trim()).filter(Boolean);

// A workshop species' sentence that states a rule of the holder's own: its
// subject is "you" or the holder's own ("your bite"), after at most a short
// opening phrase ("In addition, you ..."). A published species' prose
// states its rules so; a GM's words also tell of others and of hearsay
// ("Your people hate the dwarves, who are immune to poison", "Some say you
// have resistance to fire damage, though the elders deny it"), and those,
// like a negated or hedged sentence, are words for the table, not rules.
const ADDRESSED = /^(?:[^,]{0,40},\s*)?(?:you|your)\b/i;
const OTHERS = /^(?:[^,]{0,40},\s*)?your (?:people|kin|kind|kinsfolk|folk|companions?|allies|ally|friends?|party|clan|family|elders|ancestors|enemies|foes|children)\b/i;
const HEDGED = /\b(?:not|never|no longer|don't|doesn't|lacks?|might|perhaps|maybe|supposedly|rumou?red|said to|some say|it is said|legends? (?:say|tell)|claim|believe|deny|denies)\b/i;
const addressed = (sentence: string) => ADDRESSED.test(sentence) && !OTHERS.test(sentence) && !HEDGED.test(sentence);

// A sentence that holds only for a while, on a condition, or once the
// character acts: never a standing grant.
const CONDITIONAL = /^(?:during|while|when|whenever|if|until|starting at|once|after|as an action|as a bonus action|as a reaction|you can use|for (?:1|one) minute)\b/i;

// The damage types a standing sentence resists: "You have resistance to
// necrotic damage and poison damage, you are immune to disease...".
function resisted(sentence: string): string[] {
  const at = /\bresistan(?:ce|t) (?:to|against) /i.exec(sentence);
  if (!at) {
    return [];
  }
  const rest = sentence.slice(at.index + at[0].length);
  // A resistance that holds only against some blows (nonmagical, from a
  // kind of creature) is not a standing one.
  const clause = rest.split(/;|, (?:and )?you\b|\.\s/)[0];
  if (/\bfrom\b|\bthat aren't\b|\bexcept\b/i.test(clause)) {
    return [];
  }
  return DAMAGE_TYPES.filter((type) => new RegExp(`\\b${type}\\b`, "i").test(clause));
}

// What a standing sentence gives advantage on saves against: conditions,
// poison, a damage type, or one ability's saves against spells or magic.
function saveAdvantage(sentence: string): { against: string[]; spellAbilities: string[] } {
  const out = { against: [] as string[], spellAbilities: [] as string[] };
  // "Choose Intelligence, Wisdom, or Charisma. You have advantage on saving
  // throws made with that ability score against magic" is a choice, the GM's.
  // "you make saving throws against poison with advantage" (Stoor Hardiness)
  // says the same as "advantage on saving throws against poison".
  const turned = /\bmake saving throws against ([^.;,]+?) with advantage\b/i.exec(sentence);
  const plain = /\badvantage on ((?:(?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?:,? (?:and |or )?)?)*)saving throws? against ([^.;]*)/i.exec(sentence);
  const said = turned ? { abilities: "", against: turned[1] } : plain ? { abilities: plain[1], against: plain[2] } : null;
  if (!said) {
    return out;
  }
  const abilities = Object.keys(ABILITY_WORDS).filter((word) => new RegExp(`\\b${word}\\b`, "i").test(said.abilities));
  // What the advantage is against ends where the sentence turns to another
  // rule: "against being charmed, and magic can't put you to sleep".
  const what = said.against.toLowerCase().split(/,\s*(?:and|but)\b|,\s*you\b/)[0];
  if (/\b(?:spells|magic)\b/.test(what) && !/\bdeal\b/.test(what)) {
    out.spellAbilities = abilities.length ? abilities.map((word) => ABILITY_WORDS[word]) : Object.values(ABILITY_WORDS);
    return out;
  }
  if (abilities.length) {
    // An ability's saves against something else ("Dexterity saves against
    // traps") is not read here.
    return out;
  }
  for (const condition of CONDITIONS) {
    // "being charmed" and "charm" alike; "poison" is read below.
    const stem = condition === "poisoned" ? condition : condition.replace(/ed$/, "");
    if (new RegExp(`\\b(?:${condition}|${stem})\\b`).test(what)) {
      out.against.push(condition);
    }
  }
  // "against poison" is the poisoned condition and poison's other harms.
  if (/\bpoison\b/.test(what) && !out.against.includes("poisoned")) {
    out.against.push("poison");
  }
  if (/\bdisease\b/.test(what)) {
    out.against.push("disease");
  }
  // "against spells and other effects that deal cold damage" (Wooly).
  for (const type of DAMAGE_TYPES) {
    if (type !== "poison" && new RegExp(`\\b${type} damage\\b`).test(what)) {
      out.against.push(type);
    }
  }
  return out;
}

// The racial spells a paragraph teaches: "You know the vicious mockery
// cantrip. When you reach 3rd level, you can cast the enthrall spell with
// this trait, and starting at 5th level, you can cast the fear spell with
// it. ... Charisma is your spellcasting ability for these spells."
function taughtSpells(text: string): SpeciesSpellGroup | null {
  const ability = /\b(intelligence|wisdom|charisma) is your spellcasting ability\b/i.exec(text)?.[1]?.toLowerCase();
  if (!ability) {
    return null;
  }
  const spells: SpeciesSpell[] = [];
  const cantrip = /\byou know the ([a-z' ]+?) cantrip\b/i.exec(text);
  if (cantrip) {
    spells.push({ spell: titleCase(cantrip[1]), level: 1, circle: 0 });
  }
  const shortRest = /\bshort or long rest\b|\bshort rest\b/i.test(text);
  for (const sentence of sentences(text)) {
    for (const clause of sentence.split(/,\s*and\s+(?=starting|when|at)/i)) {
      const level = ORDINAL_LEVEL.exec(clause);
      const cast = /\byou can cast (?:the )?([a-z' ]+?)(?: spell)?(?: once)?(?: with (?:this trait|it)| and\b|[.,]|$)/i.exec(clause);
      if (level && cast) {
        // Once a long rest is a row's default, written as nothing.
        spells.push({ spell: titleCase(cast[1]), level: Number(level[1]), ...(shortRest ? { rest: "short" as const } : {}) });
      }
    }
  }
  // Each spell as the bundled list names it, with its own level, as a
  // workshop species stores its rows (src/lib/content/species-spells.ts).
  const named = spells.map((row) => {
    const known = checklistSpell(row.spell);
    return known ? { ...row, spell: known.name, circle: known.level } : row;
  });
  return named.length ? { ability: ability.slice(0, 3) as SpeciesSpellGroup["ability"], spells: named } : null;
}

const titleCase = (words: string) =>
  words.trim().split(/\s+/).map((word, index) => (index > 0 && /^(?:of|the|and|from|to)$/i.test(word) ? word.toLowerCase() : capital(word.toLowerCase()))).join(" ");

// `skip`: a paragraph not read, by its trait's name (a workshop species'
// trait the engine already runs by name, src/lib/content/race-options.ts).
// `ownOnly`: a workshop species' words, read only where they are addressed
// to the holder (`addressed`).
export function speciesProseGrants(data: { vision?: unknown; traits?: unknown }, skip?: (name: string) => boolean, ownOnly = false): SpeciesProseGrants {
  const out: SpeciesProseGrants = { lines: [], skills: [], weapons: [], armor: [], tools: [] };
  const add = (line: string) => {
    if (!out.lines.includes(line)) {
      out.lines.push(line);
    }
  };

  // Darkvision sits in its own field on the pack's rows.
  const vision = String(data.vision ?? "");
  const feet = /\bwithin (\d+) feet\b/i.exec(vision)?.[1];
  if (feet) {
    add(/superior darkvision/i.test(vision) ? `Superior Darkvision ${feet} ft` : `Darkvision ${feet} ft`);
  }

  const saveAgainst: string[] = [];
  const spellSaves: string[] = [];
  for (const read of paragraphs(String(data.traits ?? ""))) {
    if (skip?.(read.name)) {
      continue;
    }
    const paragraph = ownOnly ? { ...read, text: sentences(read.text).filter(addressed).join(" ") } : read;
    for (const sentence of sentences(paragraph.text)) {
      if (CONDITIONAL.test(sentence)) {
        continue;
      }
      for (const type of resisted(sentence)) {
        add(`${capital(type)} Resistance`);
      }
      const advantage = saveAdvantage(sentence);
      saveAgainst.push(...advantage.against.filter((entry) => !saveAgainst.includes(entry)));
      spellSaves.push(...advantage.spellAbilities.filter((entry) => !spellSaves.includes(entry)));
      if (/\byou are immune to disease\b|\bimmune to disease\b/i.test(sentence)) {
        add("Disease Immunity");
      }
      for (const [, mode, ft] of sentence.matchAll(/\b(swimming|climbing|burrowing|flying) speed of (\d+) feet\b/gi)) {
        const word = mode.toLowerCase();
        add(word === "flying" ? `Flying speed of ${ft} ft` : `${ft} ft ${word === "swimming" ? "swim" : word === "climbing" ? "climb" : "burrow"} speed`);
      }
      const hp = /\byour hit point maximum increases by (\d+), and it increases by \1 every time you gain a level\b/i.exec(sentence);
      if (hp) {
        add(`+${hp[1]} HP per level (${paragraph.name})`);
      }
    }
    // A natural weapon: "Your bite is a natural melee weapon ... your bite
    // deals piercing damage equal to 1d4 + your Strength modifier".
    const weapon = /\byour (\w+) (?:is|are) (?:a )?natural (?:melee )?weapons?\b/i.exec(paragraph.text);
    const dealt = /\b(\w+) damage equal to (\d+d\d+) \+ your strength modifier\b/i.exec(paragraph.text);
    if (weapon && dealt && DAMAGE_TYPES.includes(dealt[1].toLowerCase())) {
      add(`${capital(weapon[1].toLowerCase())} (${dealt[2]} ${dealt[1].toLowerCase()} unarmed strike)`);
    }
    // Proficiencies, read as a feat's are, and the forms a species writes
    // that a feat does not: "proficiency in the Performance skill, and ...",
    // "proficient with one martial weapon of your choice and with light
    // armor", "one of the following musical instruments: bagpipes, drum...".
    const grant = featGrantSpec(paragraph.text);
    const text = paragraph.text.toLowerCase().replace(/[‘’]/g, "'");
    const named = [...text.matchAll(/\bproficiency in the ([a-z ]+?)(?: and ([a-z ]+?))? skills?\b/g)].flatMap((hit) => [hit[1], hit[2]]).map(skillId).filter((id): id is string => Boolean(id));
    const armor = /\bproficien(?:cy|t) with\b[^.]*?\b((?:light|medium|heavy)(?:(?:,|,? and|,? or) (?:light|medium|heavy))*) armor\b/.exec(text);
    const toolList = /\bone of the following (?:musical instruments|tools|artisan's tools|gaming sets): ([^.]+)/.exec(text);
    const anyTool = /\b(?:one|a) tool (?:proficiency )?of your choice\b/.test(text);
    for (const skill of [...grant.fixedSkills, ...named]) {
      if (!out.skills.includes(skill)) out.skills.push(skill);
    }
    for (const entry of grant.fixedWeapons) {
      if (!out.weapons.includes(entry)) out.weapons.push(entry);
    }
    for (const entry of [...grant.armor, ...(armor ? armor[1].split(/,|\band\b|\bor\b/).map((word) => word.trim()).filter(Boolean) : [])]) {
      if (!out.armor.includes(entry)) out.armor.push(entry);
    }
    for (const entry of grant.fixedTools) {
      if (!out.tools.includes(entry)) out.tools.push(entry);
    }
    // "You gain proficiency with two of the following skills of your choice:
    // History, Insight, Performance, and Persuasion" (Born Leader): a feat
    // writes "in", a species also "with".
    const listed = grant.skills > 0 ? null : /\bproficiency with (one|two|three) of the following skills(?: of your choice)?: ([^.]+)/.exec(text);
    const picks = listed ? { count: { one: 1, two: 2, three: 3 }[listed[1]] ?? 1, from: ALL_SKILLS.filter((id) => new RegExp(`\\b${id.replace(/_/g, " ")}\\b`).test(listed[2])) } : null;
    if (grant.skills > 0 || picks) {
      const from = picks ? picks.from : grant.skillsFrom;
      out.skillChoice = {
        count: (out.skillChoice?.count ?? 0) + (picks ? picks.count : grant.skills),
        ...(from.length ? { from } : {}),
      };
    }
    // "You gain proficiency in two skills or tools of your choice" (Adaptable
    // Acumen): picks in any mix of the two kinds; "your proficiency bonus is
    // doubled for any ability check you make that uses the chosen skill":
    // expertise in one.
    if (grant.any > 0 && grant.anyKinds.every((kind) => kind === "skills" || kind === "tools")) {
      out.trainingChoice = { count: (out.trainingChoice?.count ?? 0) + grant.any };
    }
    if (/\bproficiency bonus is doubled for any ability check you make that uses the chosen skill\b/.test(text)) {
      out.expertiseChoice = (out.expertiseChoice ?? 0) + 1;
    }
    // "you are proficient with two martial weapons of your choice": a pick
    // from that category of the SRD's weapons table.
    const weaponPick = /\bproficien(?:cy|t) with (one|two|three) (simple |martial )?weapons? of your choice\b/.exec(text);
    if (weaponPick) {
      const kind = weaponPick[2]?.trim();
      out.weaponChoice = {
        count: (out.weaponChoice?.count ?? 0) + ({ one: 1, two: 2, three: 3 }[weaponPick[1]] ?? 1),
        from: SRD_WEAPONS.filter((weapon) => (kind ? weapon.category === kind : weapon.category === "simple" || weapon.category === "martial")).map((weapon) => weapon.name),
      };
    }
    const toolsFrom = toolList
      ? toolList[1].split(/,|\bor\b|\band\b/).map((word) => word.trim()).filter((word) => KNOWN_TOOLS.includes(word))
      : anyTool ? [...KNOWN_TOOLS] : grant.tools > 0 ? grant.toolsFrom : [];
    if (toolsFrom.length) {
      out.toolChoice = { count: (out.toolChoice?.count ?? 0) + Math.max(1, toolList || anyTool ? 1 : grant.tools), from: toolsFrom };
    }
    const spells = taughtSpells(paragraph.text);
    if (spells && !out.spells) {
      out.spells = spells;
    }
    const choice = choiceOf(paragraph);
    if (choice && !out.variants) {
      out.variants = choice;
    }
    if (/\bchoose another race as your living origin\b/i.test(paragraph.text)) {
      out.livingOrigin = true;
    }
  }
  if (saveAgainst.length) {
    add(`Saves with advantage against ${saveAgainst.join(", ")}`);
  }
  if (spellSaves.length) {
    add(`Saves with advantage against spells (${spellSaves.join(", ")})`);
  }
  return out;
}
