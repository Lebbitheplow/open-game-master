import { ThemeIcon } from "@/components/ThemeIcon";
import { appearanceDefinition, themeArtStyle, type AppearanceTheme, type ThemeBrightness } from "@/lib/appearance-themes";
import { hasThemeOrnaments } from "@/lib/custom-themes/client";
import type { CustomThemeLook } from "@/lib/custom-themes/look";
import { useT } from "@/lib/locale";

// A theme at thumbnail size, in its own materials: a built-in one by its id,
// or one a player made by its worked-out look.
export function ThemePreview({ theme, look, mode }: { theme: AppearanceTheme; look?: CustomThemeLook; mode: ThemeBrightness }) {
  const t = useT();
  const style: Record<string, string> = look ? look[mode] : themeArtStyle(theme, mode);
  return (
    <span
      className="appearance-preview"
      data-appearance={theme}
      data-theme={mode}
      data-theme-ornaments={hasThemeOrnaments(style)}
      data-theme-recolored={look?.recolored}
      data-theme-own={look?.own}
      style={style}
      aria-hidden="true"
    >
      <span className="appearance-preview-frame">
        <ThemeIcon icon={appearanceDefinition(theme).icon} size={28} strokeWidth={1.2} />
        <span className="appearance-preview-title">{t("The adventure awaits")}</span>
        <span className="appearance-preview-line" />
        <span className="appearance-preview-line appearance-preview-line-short" />
      </span>
    </span>
  );
}
