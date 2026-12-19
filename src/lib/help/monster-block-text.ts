// A published creature's stat block as the Reference's write-up reads it:
// its defences, then each section the book prints, in the rules text's own
// markdown (src/lib/help/rules-text.ts). From the raw row, so opening one
// does not load the reader the fights use. Pure.

type T = (key: string, vars?: Record<string, string | number>) => string;
type Entry = { name?: unknown; desc?: unknown };

const entriesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? (value as Entry[]) : [])
    .filter((entry) => typeof entry?.name === "string" && typeof entry.desc === "string" && entry.desc.trim())
    .map((entry) => `**${String(entry.name).trim()}.** ${String(entry.desc).replace(/\s+/g, " ").trim()}`);

function speedOf(value: unknown, t: T): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return Object.entries(value as Record<string, unknown>)
    .filter(([, feet]) => typeof feet === "number" && feet > 0)
    .map(([mode, feet]) => {
      const distance = t("{range} ft.", { range: Number(feet) });
      return mode === "walk" ? distance : `${t(mode)} ${distance}`;
    })
    .join(", ");
}

export function monsterBlockText(data: Record<string, unknown> | undefined, t: T): string | null {
  if (!data) return null;
  const speed = speedOf(data.speed, t);
  const facts = [
    typeof data.armor_class === "number" ? `**${t("AC")}** ${data.armor_class}` : "",
    typeof data.hit_points === "number" ? `**${t("Hit points")}** ${data.hit_points}` : "",
    speed ? `**${t("Speed")}** ${speed}` : "",
  ].filter(Boolean);
  const sections: Array<[string, string[]]> = [
    [t("Traits", { context: "monster.block.traits" }), entriesOf(data.special_abilities)],
    [t("Actions"), entriesOf(data.actions)],
    [t("Bonus actions"), entriesOf(data.bonus_actions)],
    [t("Reactions"), entriesOf(data.reactions)],
    [t("Legendary actions"), entriesOf(data.legendary_actions)],
  ];
  const parts = [facts.join(", "), ...sections.filter(([, lines]) => lines.length).flatMap(([title, lines]) => [`### ${title}`, ...lines])].filter(Boolean);
  return parts.length ? parts.join("\n\n") : null;
}
