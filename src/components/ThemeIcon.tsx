import { Anvil, Blinds, Bot, Bone, Church, CircuitBoard, Cog, Eye, Flame, Flower2, Ghost, Lamp, Leaf, Link, Radiation, Shield, Snowflake, Sparkles, Waves, Wrench, Zap, type LucideIcon, type LucideProps } from "lucide-react";
import type { AppearanceIcon } from "@/lib/appearance-themes";

// One checked map serves both the picker and the lobby emblem.
const ICONS = { anvil: Anvil, blinds: Blinds, bot: Bot, bone: Bone, chain: Link, church: Church, circuit: CircuitBoard, cog: Cog, eye: Eye, flame: Flame, flower: Flower2, ghost: Ghost, lamp: Lamp, leaf: Leaf, radiation: Radiation, shield: Shield, snowflake: Snowflake, sparkles: Sparkles, waves: Waves, wrench: Wrench, zap: Zap } satisfies Record<AppearanceIcon, LucideIcon>;

export function ThemeIcon({ icon, ...props }: LucideProps & { icon: AppearanceIcon }) {
  const Icon = ICONS[icon];
  return <Icon {...props} />;
}
