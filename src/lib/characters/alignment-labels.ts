// Two-letter codes are the shorthand of people who already play. A first
// character should not have to guess what "CN" means, so the picker spells
// each one out and says how it tends to play at a table.
export const ALIGNMENT_LABELS: Record<string, { name: string; blurb: string }> = {
  LG: {
    name: "Lawful Good",
    blurb:
      "Does the right thing, by the rules. Keeps promises, protects the weak, trusts institutions to be worth defending. The paladin's default.",
  },
  NG: {
    name: "Neutral Good",
    blurb:
      "Does the most good available, law or no law. Helps whoever is in front of them without much regard for who is owed what.",
  },
  CG: {
    name: "Chaotic Good",
    blurb:
      "Does the right thing, and breaks whatever rule is in the way. Rebels, smugglers with a conscience, people who free prisoners first and ask later.",
  },
  LN: {
    name: "Lawful Neutral",
    blurb:
      "Order for its own sake. The judge, the soldier, the monk: the code matters more than any one outcome it produces.",
  },
  N: {
    name: "True Neutral",
    blurb:
      "No strong pull either way. Gets on with life, takes a side when a side has to be taken. The commonest alignment for ordinary people.",
  },
  CN: {
    name: "Chaotic Neutral",
    blurb:
      "Freedom above all, their own most of all. Unpredictable but not cruel. Easy to play badly; check with your table before choosing it.",
  },
  LE: {
    name: "Lawful Evil",
    blurb:
      "Takes what they want, within a system they respect and use. Tyrants, corrupt officials, devils. Keeps their word, which makes them worse.",
  },
  NE: {
    name: "Neutral Evil",
    blurb: "Takes what they want and feels no need to dress it up. Loyal to nobody but themselves.",
  },
  CE: {
    name: "Chaotic Evil",
    blurb:
      "Destruction for its own sake. Almost always an NPC alignment; a party rarely survives one.",
  },
};

// Match only stored codes; unknown custom alignments stay as written.
export function alignmentLabel(t: (key: string) => string, code: string): string {
  return Object.hasOwn(ALIGNMENT_LABELS, code) ? t(ALIGNMENT_LABELS[code].name) : code;
}
