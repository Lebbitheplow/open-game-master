"use client";

import { DiscordMark, GitHubMark } from "@/components/BrandMarks";
import { REPOSITORY_URL } from "@/components/StarOnGitHub";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

// The project's permanent invite, the same one the README and the issue
// forms carry.
export const DISCORD_URL = "https://discord.gg/B2tQFr3TYD";

// Discord and GitHub as two round icons in the title screen's header, where
// the app's own title screen has them too (client src/renderer/chrome.ts). A
// narrow window has no room for them beside the account menu, so they give
// way there and the footer's links stand in for them on every width.
export function CommunityIcons() {
  const t = useT();
  return (
    <div className="mr-1 hidden shrink-0 items-center gap-2 lg:flex">
      <Tooltip content={t("Join us on Discord")} side="bottom">
        <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" aria-label={t("Join us on Discord")} className="inline-flex items-center justify-center">
          <DiscordMark className="size-[17px]" />
        </a>
      </Tooltip>
      <Tooltip content={t("Open Game Master on GitHub")} side="bottom">
        <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" aria-label={t("Open Game Master on GitHub")} className="inline-flex items-center justify-center">
          <GitHubMark className="size-[17px]" />
        </a>
      </Tooltip>
    </div>
  );
}

// The invite in words, for the foot of home beside Star on GitHub.
export function JoinDiscord({ className }: { className?: string }) {
  const t = useT();
  return (
    <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5", className)}>
      <DiscordMark className="size-3.5 shrink-0" />
      {t("Join us on Discord")}
    </a>
  );
}
