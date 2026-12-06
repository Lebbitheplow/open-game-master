import { useEffect } from "react";

// The arc was changed from somewhere other than the Chapters tab's own
// editor: an approved planning proposal in Ask (issue 1227). The arc rides no
// stream event (it is the story's secret), so the card that shows it would
// keep the old beat until reopened. A window event, heard only in the tab
// that made the change, tells it to read the arc again.
const ARC_CHANGED = "ogm:arc-changed";

export function announceArcChanged() {
  window.dispatchEvent(new Event(ARC_CHANGED));
}

export function useArcChanged(onChange: () => void) {
  useEffect(() => {
    window.addEventListener(ARC_CHANGED, onChange);
    return () => window.removeEventListener(ARC_CHANGED, onChange);
  }, [onChange]);
}
