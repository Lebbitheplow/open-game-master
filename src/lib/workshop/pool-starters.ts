import { optionsOfKind } from "@/lib/srd/options";
import { textKey } from "@/lib/language/text-logic";
import type { PoolOption, PoolOptionReq } from "@/lib/srd/workshop-pools";

// The published choose-N lists a workshop pool may start from: the SRD
// 5.1's own, the warlock's eldritch invocations and the sorcerer's
// metamagic. Their words are OGM's own (src/lib/srd/options.json); the
// lists the SRD does not print (the later books' invocations and metamagic,
// the maneuvers, which are not SRD 5.1) are left out. A copied option is
// the pool's own from then on: words for the GM, run by the table only
// through the uses and effects the author gives it, as a renamed feature is.

const SRD_INVOCATIONS = new Set(
  [
    "Agonizing Blast", "Armor of Shadows", "Ascendant Step", "Beast Speech", "Beguiling Influence", "Bewitching Whispers",
    "Book of Ancient Secrets", "Chains of Carceri", "Devil's Sight", "Dreadful Word", "Eldritch Sight", "Eldritch Spear",
    "Eyes of the Rune Keeper", "Fiendish Vigor", "Gaze of Two Minds", "Lifedrinker", "Mask of Many Faces", "Master of Myriad Forms",
    "Minions of Chaos", "Mire the Mind", "Misty Visions", "One with Shadows", "Otherworldly Leap", "Repelling Blast",
    "Sculptor of Flesh", "Sign of Ill Omen", "Thief of Five Fates", "Thirsting Blade", "Visions of Distant Realms",
    "Voice of the Chain Master", "Whispers of the Grave", "Witch Sight",
  ].map(textKey),
);
const SRD_METAMAGIC = new Set(
  ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Quickened Spell", "Subtle Spell", "Twinned Spell"].map(textKey),
);

export const POOL_STARTERS = [
  { id: "invocation", label: "The warlock's eldritch invocations (SRD)", kind: "invocation", keep: SRD_INVOCATIONS },
  { id: "metamagic", label: "The sorcerer's metamagic (SRD)", kind: "metamagic", keep: SRD_METAMAGIC },
] as const;

export type PoolStarterId = (typeof POOL_STARTERS)[number]["id"];

const slug = (name: string) => textKey(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "option";

// A published prerequisite ("level 5, Pact of the Blade", "Eldritch Blast
// cantrip") as a pool's picks: the level, the cantrip as a spell known, a
// pact boon as the feature it is held by.
function reqOf(text: string | undefined): PoolOptionReq | undefined {
  const req: PoolOptionReq = {};
  for (const part of (text ?? "").split(",").map((piece) => piece.trim()).filter(Boolean)) {
    const level = /^level (\d+)$/i.exec(part);
    const cantrip = /^(.+) cantrip$/i.exec(part);
    if (level) req.level = Number(level[1]);
    else if (cantrip) req.spell = cantrip[1].trim();
    else if (/^pact of the /i.test(part)) req.feature = `Pact Boon: ${part}`;
  }
  return Object.keys(req).length ? req : undefined;
}

// The starter's options as a pool holds them.
export function starterOptions(id: PoolStarterId): PoolOption[] {
  const starter = POOL_STARTERS.find((entry) => entry.id === id);
  if (!starter) return [];
  return optionsOfKind(starter.kind)
    .filter((option) => starter.keep.has(textKey(option.n)))
    .map((option) => {
      const req = reqOf(option.req);
      return { id: slug(option.n), name: option.n, d: option.d, ...(req ? { req } : {}) };
    });
}
