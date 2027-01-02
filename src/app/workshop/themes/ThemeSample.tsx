import { ThemeIcon } from "@/components/ThemeIcon";
import { ThemeOrnaments } from "@/components/ThemeOrnaments";
import { appearanceDefinition, type ThemeBrightness } from "@/lib/appearance-themes";
import { hasThemeOrnaments } from "@/lib/custom-themes/client";
import type { CustomThemeLook } from "@/lib/custom-themes/look";
import { useT } from "@/lib/locale";

// A small table wearing the theme being edited: its scene, frame, panel,
// buttons and bars, in either brightness and at a phone's size. Drawn from
// the same variables and the same ornaments the real table uses
// (styles/custom-themes.css has its layout). Nothing in it can be pressed.
export function ThemeSample({ look, mode, phone }: { look: CustomThemeLook; mode: ThemeBrightness; phone: boolean }) {
  const t = useT();
  const style = look[mode];
  return (
    <div
      role="img"
      aria-label={t("A sample table wearing {name}", { name: look.name })}
      className="theme-sample"
      data-size={phone ? "phone" : "desktop"}
      data-appearance={look.base}
      data-theme={mode}
      data-theme-ornaments={hasThemeOrnaments(style)}
      data-theme-recolored={look.recolored}
      data-theme-own={look.own}
      style={style}
    >
      <ThemeOrnaments surface="table" />
      <div className="theme-sample-page" aria-hidden="true">
        <div className="theme-sample-scene">
          <span className="theme-sample-crest"><ThemeIcon icon={appearanceDefinition(look.base).icon} size={18} /></span>
          <span className="theme-sample-title">{look.name}</span>
        </div>
        <div className="theme-sample-panel">
          <p className="theme-sample-text">{t("The door gives way. Cold air rolls up the stairs, and something below stops moving.")}</p>
          <p className="theme-sample-quiet">{t("What do you do?")}</p>
          <span className="theme-sample-bar"><span /></span>
          <div className="theme-sample-keys">
            <span className="theme-sample-key" data-primary="">{t("Roll")}</span>
            <span className="theme-sample-key">{t("Look around")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
