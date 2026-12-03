"use client";

import type { AnchorHTMLAttributes } from "react";
import { pushView } from "@/lib/navigation";
import { characterViewHref } from "@/app/campaigns/[campaignId]/character-view-logic";

// A door to the character builder that keeps the campaign page mounted, and
// with it the table's voice call (issue 1186). A plain click changes the
// view in place, as the prep view does; a Link would hand Next a new page
// segment and remount the page. A click asking for a new tab or window still
// has the address to open.
export function CharacterViewLink({
  campaignId,
  mode,
  start,
  onClick,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  campaignId: string;
  mode?: "edit" | "replace";
  start?: "new";
}) {
  const href = characterViewHref(campaignId, { mode, start });
  return (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        pushView(href);
      }}
    >
      {children}
    </a>
  );
}
