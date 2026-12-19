import { Anvil, Blinds, Bot, Bone, Church, CircuitBoard, Cog, Eye, Flame, Flower2, Ghost, Leaf, Link, Radiation, Shield, Snowflake, Sparkles, Waves, Wrench, Zap, createLucideIcon, type LucideIcon, type LucideProps } from "lucide-react";
import type { AppearanceIcon } from "@/lib/appearance-themes";

// Lucide's lamps all belong indoors, so Gaslight's street lantern is drawn
// here on the same 24px grid and stroke.
const StreetLantern = createLucideIcon("street-lantern", [
  ["path", { d: "M12 2v2", key: "finial" }],
  ["path", { d: "m4 9 4-5h8l4 5Z", key: "roof" }],
  ["path", { d: "m6 9 2.5 10h7L18 9", key: "glass" }],
  ["path", { d: "M12 12.5v3", key: "flame" }],
  ["path", { d: "M8 22h8", key: "foot" }],
]);

// One checked map serves both the picker and the lobby emblem.
const ICONS = { anvil: Anvil, blinds: Blinds, bot: Bot, bone: Bone, chain: Link, church: Church, circuit: CircuitBoard, cog: Cog, eye: Eye, flame: Flame, flower: Flower2, ghost: Ghost, lamp: StreetLantern, leaf: Leaf, radiation: Radiation, shield: Shield, snowflake: Snowflake, sparkles: Sparkles, waves: Waves, wrench: Wrench, zap: Zap } satisfies Record<AppearanceIcon, LucideIcon>;

export function ThemeIcon({ icon, ...props }: LucideProps & { icon: AppearanceIcon }) {
  const Icon = ICONS[icon];
  return <Icon {...props} />;
}
