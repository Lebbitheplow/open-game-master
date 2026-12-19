"use client";

import { useCallback, useState, type ReactNode } from "react";
import { ShareDialog, type ShareSource } from "@/components/share/ShareDialog";

// One Share dialog per surface that offers sharing: `share(source)` opens it,
// and `dialog` is rendered once wherever the surface renders. The source is
// built when the button is pressed, so nothing is drawn until then, and kept
// while the dialog closes, so it leaves the way it came in. Each share is a
// fresh dialog (its own key): a new thing starts with no title or tags.
export function useShare(): { share: (source: ShareSource) => void; dialog: ReactNode } {
  const [state, setState] = useState<{ source: ShareSource | null; open: boolean; n: number }>({ source: null, open: false, n: 0 });
  const share = useCallback((source: ShareSource) => setState((was) => ({ source, open: true, n: was.n + 1 })), []);
  const close = useCallback(() => setState((was) => ({ ...was, open: false })), []);
  const dialog = state.source ? <ShareDialog key={state.n} source={state.source} open={state.open} onClose={close} /> : null;
  return { share, dialog };
}
