"use client";

import { PageSection } from "@/components/PageShell";
import { AppearancePicker } from "@/components/AppearancePicker";
import { DisplayOptions } from "@/components/DisplayOptions";
import { useT } from "@/lib/locale";

export function AppearanceSection() {
  const t = useT();
  return (
    <PageSection
      heading={t("Appearance")}
      glyph="sense-darkvision"
      intro={t("Kept on this device: the theme, text size, motion and reading font.")}
    >
      <AppearancePicker />
      <DisplayOptions />
    </PageSection>
  );
}
