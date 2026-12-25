// The share card for each thing the table can share (docs/sharing.md): what
// it says and which pictures it carries. Pure, and handed only what the
// person sharing can already see on their screen, so a card never shows
// more than they could (scripts/test-share-card.mjs).

import type { CardSpec, CardStat } from "@/lib/share/card-logic";
import { recapParagraphs } from "@/lib/recap";
import { labelFences } from "@/lib/dm/lore-fences-logic";
import { sealedFence, stripSecretBlocks } from "@/lib/dm/world-lore-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;

// A picture from the image generator: its path says so. Uploads may be a
// player's own drawing, so they are not claimed as generated.
export function isGeneratedPicture(url: string | null | undefined): boolean {
  return typeof url === "string" && url.startsWith("/generated/");
}

// A label that reaches a card in lower case (an outcome, a class id's
// words, a lore category) with its first letter up, as the screen's CSS
// capitalize shows it: the canvas has no text-transform.
export function capitalized(text: string): string {
  const first = Array.from(text)[0] ?? "";
  return first ? first.toUpperCase() + text.slice(first.length) : text;
}

function picture(key: string, url: string | null | undefined) {
  return url ? { key, ai: isGeneratedPicture(url) } : undefined;
}

// The words of a passage as a reader saw them: roll markers, tool text and
// Markdown emphasis gone (src/lib/recap.ts).
export function plainPassage(text: string): string {
  return recapParagraphs(text).join("\n\n");
}

export function passageCard(input: {
  t: T;
  text: string;
  speaker: string;
  portraitUrl?: string | null;
  pictureUrl?: string | null;
  campaignName?: string;
}): CardSpec {
  return {
    eyebrow: input.t("From the table"),
    heading: input.speaker,
    portrait: picture("portrait", input.portraitUrl),
    picture: picture("picture", input.pictureUrl),
    body: plainPassage(input.text),
    quote: true,
    footnote: input.campaignName,
  };
}

export function pictureCard(input: { t: T; url: string; caption?: string; campaignName?: string; heading?: string }): CardSpec {
  return {
    eyebrow: input.campaignName ? input.t("A scene from {campaign}", { campaign: input.campaignName }) : input.t("A scene"),
    heading: input.heading || input.campaignName || input.t("A scene"),
    picture: picture("picture", input.url),
    pictureFit: "cover",
    pictureLarge: true,
    body: input.caption ? plainPassage(input.caption) : undefined,
    footnote: input.campaignName,
  };
}

export type ShareableCharacter = {
  name: string;
  level: number;
  species?: string;
  className?: string;
  subclass?: string;
  background?: string;
  portraitUrl?: string | null;
  // One line about them: a persona trait, or the start of their backstory.
  hook?: string;
  ac?: number;
  maxHp?: number;
  abilities?: Partial<Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>>;
};

// The first sentence or two of a backstory, short enough for a card.
export function hookOf(text: string | null | undefined, max = 220): string {
  const plain = (text ?? "").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return stop > 60 ? cut.slice(0, stop + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

export function characterCard(input: { t: T; character: ShareableCharacter; campaignName?: string }): CardSpec {
  const { t, character } = input;
  const what = [character.species, [character.className, character.subclass ? `(${character.subclass})` : ""].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(" ");
  const stats: CardStat[] = [];
  const scores = character.abilities ?? {};
  for (const [key, label] of [
    ["str", t("STR")],
    ["dex", t("DEX")],
    ["con", t("CON")],
    ["int", t("INT")],
    ["wis", t("WIS")],
    ["cha", t("CHA")],
  ] as const) {
    const score = scores[key];
    if (typeof score === "number") stats.push({ label, value: String(score) });
  }
  return {
    eyebrow: t("Level {level}", { level: character.level }),
    heading: character.name,
    subheading: what || undefined,
    portrait: picture("portrait", character.portraitUrl),
    body: character.hook ? hookOf(character.hook) : undefined,
    stats: stats.length === 6 ? stats : undefined,
    lines: [
      typeof character.ac === "number" ? { label: t("Armor Class"), value: String(character.ac) } : null,
      typeof character.maxHp === "number" ? { label: t("Hit Points"), value: String(character.maxHp) } : null,
      character.background ? { label: t("Background"), value: character.background } : null,
    ].filter((line): line is CardStat => Boolean(line)),
    footnote: input.campaignName,
  };
}

export type ShareableFight = {
  outcome: string;
  rounds: number;
  kills: number;
  spared?: number;
  fled: number;
  fighters: Array<{ name: string; dealt: number; healed: number; nat20s: number }>;
  totals: { dealt: number; taken: number; healed: number; nat20s: number; nat1s: number };
};

// Who carried the fight: the most damage dealt, healing counted half, so a
// healer who kept the party standing can take it.
export function fightStar(fighters: ShareableFight["fighters"]): string | null {
  let best: { name: string; score: number } | null = null;
  for (const fighter of fighters) {
    const score = fighter.dealt + fighter.healed / 2 + fighter.nat20s * 5;
    if (score > 0 && (!best || score > best.score)) best = { name: fighter.name, score };
  }
  return best?.name ?? null;
}

export function fightCard(input: { t: T; fight: ShareableFight; campaignName?: string; pictureUrl?: string | null }): CardSpec {
  const { t, fight } = input;
  const star = fightStar(fight.fighters);
  const stats: CardStat[] = [
    { label: t("Rounds"), value: String(fight.rounds) },
    { label: t("Defeated"), value: String(fight.kills + (fight.spared ?? 0)) },
    { label: t("Damage dealt"), value: String(fight.totals.dealt) },
    { label: t("Damage taken"), value: String(fight.totals.taken) },
    { label: t("Healed"), value: String(fight.totals.healed) },
    { label: t("Natural 20s"), value: String(fight.totals.nat20s) },
  ];
  return {
    eyebrow: t("After the fight"),
    heading: fight.outcome,
    subheading: star ? t("Hero of the fight: {name}", { name: star }) : undefined,
    picture: picture("picture", input.pictureUrl),
    stats,
    footnote: input.campaignName,
  };
}

export function levelUpCard(input: { t: T; name: string; level: number; className?: string; portraitUrl?: string | null; campaignName?: string }): CardSpec {
  return {
    eyebrow: input.t("Level up"),
    heading: input.name,
    subheading: input.className ? input.t("{class}, level {level}", { class: input.className, level: input.level }) : input.t("Reached level {level}", { level: input.level }),
    portrait: picture("portrait", input.portraitUrl),
    stats: [{ label: input.t("Level"), value: String(input.level) }],
    footnote: input.campaignName,
  };
}

export function lootCard(input: { t: T; item: string; tier: "epic" | "rare" | "common"; finder?: string; description?: string; campaignName?: string }): CardSpec {
  const eyebrow = input.tier === "epic" ? input.t("Legendary find") : input.tier === "rare" ? input.t("Magic item found") : input.t("Treasure found");
  return {
    eyebrow,
    heading: input.item,
    subheading: input.finder ? input.t("Found by {name}", { name: input.finder }) : undefined,
    body: input.description ? hookOf(input.description, 360) : undefined,
    footnote: input.campaignName,
  };
}

export function deathCard(input: {
  t: T;
  name: string;
  level?: number;
  cause?: string;
  lastWords?: string;
  // Who they were, when there are no last words to quote.
  epitaph?: string;
  portraitUrl?: string | null;
  campaignName?: string;
}): CardSpec {
  return {
    eyebrow: input.t("Fallen"),
    heading: input.name,
    subheading: [input.level ? input.t("Level {level}", { level: input.level }) : "", input.cause ?? ""].filter(Boolean).join(" · ") || undefined,
    portrait: picture("portrait", input.portraitUrl),
    body: input.lastWords ? plainPassage(input.lastWords) : input.epitaph ? hookOf(input.epitaph) : undefined,
    quote: Boolean(input.lastWords),
    footnote: input.campaignName,
  };
}

export function rollCard(input: { t: T; roller: string; label: string; natural: 20 | 1; total: number; dc?: number | null; success?: boolean | null; campaignName?: string }): CardSpec {
  const { t } = input;
  const stats: CardStat[] = [{ label: t("Total"), value: String(input.total) }];
  if (typeof input.dc === "number") stats.push({ label: t("Against"), value: String(input.dc) });
  return {
    eyebrow: input.natural === 20 ? t("Natural 20") : t("Natural 1"),
    heading: input.roller,
    subheading: input.label,
    body: input.success === true ? t("It worked.") : input.success === false ? t("It did not go well.") : undefined,
    stats,
    footnote: input.campaignName,
  };
}

export function handoutCard(input: { t: T; title: string; body: string; imageUrl?: string | null; category?: string; campaignName?: string }): CardSpec {
  return {
    style: "parchment",
    eyebrow: input.category || input.t("Handout"),
    heading: input.title,
    picture: picture("picture", input.imageUrl),
    pictureFit: "contain",
    // Seen by whoever it is sent to, so a passage in a language is sealed.
    body: labelFences(stripSecretBlocks(input.body, { sealed: sealedFence }), input.t).replace(/[#*_>`]/g, "").trim(),
    footnote: input.campaignName,
  };
}

export function chapterCard(input: { t: T; index: number; title: string; summary: string; when?: string; campaignName?: string }): CardSpec {
  return {
    eyebrow: input.t("Chapter {n}", { n: input.index }),
    heading: input.title,
    subheading: input.when || undefined,
    body: plainPassage(input.summary),
    footnote: input.campaignName,
  };
}

export type ShareableMonster = {
  name: string;
  size?: string;
  type?: string;
  alignment?: string;
  ac: number;
  maxHp: number;
  speed?: string;
  cr?: string | number;
  abilities?: Partial<Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>>;
  traits?: string[];
  attacks?: string[];
};

function modifier(score: number): string {
  const mod = Math.floor((score - 10) / 2);
  return mod >= 0 ? `+${mod}` : String(mod);
}

export function monsterCard(input: { t: T; monster: ShareableMonster; author?: string }): CardSpec {
  const { t, monster } = input;
  const kind = [monster.size, monster.type].filter(Boolean).join(" ");
  const stats: CardStat[] = [];
  for (const [key, label] of [
    ["str", t("STR")],
    ["dex", t("DEX")],
    ["con", t("CON")],
    ["int", t("INT")],
    ["wis", t("WIS")],
    ["cha", t("CHA")],
  ] as const) {
    const score = monster.abilities?.[key];
    if (typeof score === "number") stats.push({ label, value: `${score} (${modifier(score)})` });
  }
  const lines: CardStat[] = [
    { label: t("Armor Class"), value: String(monster.ac) },
    { label: t("Hit Points"), value: String(monster.maxHp) },
  ];
  if (monster.speed) lines.push({ label: t("Speed"), value: monster.speed });
  if (monster.cr !== undefined && monster.cr !== "") lines.push({ label: t("Challenge"), value: String(monster.cr) });
  for (const trait of (monster.traits ?? []).slice(0, 3)) {
    const [name, ...rest] = trait.split(/[.:]\s/);
    lines.push({ label: name.trim(), value: rest.join(". ").trim() || trait });
  }
  for (const attack of (monster.attacks ?? []).slice(0, 3)) {
    const [name, ...rest] = attack.split(/[.:]\s/);
    lines.push({ label: name.trim(), value: rest.join(". ").trim() || attack });
  }
  return {
    style: "parchment",
    eyebrow: t("Homebrew creature"),
    heading: monster.name,
    subheading: [kind, monster.alignment].filter(Boolean).join(", ") || undefined,
    stats: stats.length === 6 ? stats : undefined,
    lines,
    footnote: input.author ? t("Made by {name}", { name: input.author }) : undefined,
  };
}

export function mapCard(input: { t: T; name: string; campaignName?: string; overworld?: boolean; explored?: number }): CardSpec {
  return {
    eyebrow: input.overworld ? input.t("Our world so far") : input.t("Where we've been"),
    heading: input.name,
    picture: { key: "map" },
    pictureFit: "contain",
    pictureLarge: true,
    subheading: typeof input.explored === "number" ? input.t("{n}% explored", { n: input.explored }) : undefined,
    footnote: input.campaignName,
  };
}
