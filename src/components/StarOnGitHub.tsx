"use client";

import { Star } from "lucide-react";
import { GitHubMark } from "@/components/BrandMarks";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

export const REPOSITORY_URL = "https://github.com/Lebbitheplow/open-game-master";

// A plain link to the repository, where the Star button is GitHub's own.
// Starring is left to the player's browser on purpose: whoever is signed in
// to GitHub there stars in one click, and anyone signed out is asked to sign
// in by GitHub itself. The app never reads or holds a GitHub login. In the
// desktop app and on Android a new-window link opens the system browser.
export function StarOnGitHub({ className }: { className?: string }) {
  const t = useT();
  return (
    <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1.5", className)}>
      <GitHubMark className="size-3.5 shrink-0" />
      {t("Star on GitHub")}
      <Star className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}
