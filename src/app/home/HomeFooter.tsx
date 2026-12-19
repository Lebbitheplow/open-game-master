"use client";

import { JoinDiscord } from "@/components/CommunityLinks";
import { StarOnGitHub } from "@/components/StarOnGitHub";
import { useT } from "@/lib/locale";

// The legal links, the source and the community, at the foot of home, below
// the tables.
const PILL = "tap-reach motion-press rounded-full border border-stone-700/70 px-3 py-1 text-[12px] text-stone-400 hover:border-amber-500/40 hover:text-amber-100";

export function HomeFooter() {
  const t = useT();
  return (
    <footer className="ts-footer">
      <a href="/licenses" className="ts-footer-link">
        {t("Licenses and attribution", { context: "settings.about.licenses" })}
      </a>
      <span className="ts-footer-dot" aria-hidden="true">&middot;</span>
      <a href="/privacy" className="ts-footer-link">
        {t("Privacy policy")}
      </a>
      <span className="ts-footer-dot" aria-hidden="true">&middot;</span>
      <a href="/terms" className="ts-footer-link">
        {t("Terms of service")}
      </a>
      <span className="ts-footer-dot" aria-hidden="true">&middot;</span>
      <StarOnGitHub className={PILL} />
      <JoinDiscord className={PILL} />
    </footer>
  );
}
