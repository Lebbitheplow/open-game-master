import type { TitleCard } from "@/lib/scene/state";
import { translate, type Locale } from "./translate";

// Only the encounter publisher's fixed captions are system copy. A GM's
// own opening line, including an ambush subtitle, remains authored text.
export function sceneSystemCardDisplay(card: TitleCard, locale: Locale): TitleCard {
  if (locale !== "ru" || card.tone !== "ember" || card.sting !== "sword_clash") return card;
  if (card.title === "Ambush") {
    return { ...card, title: translate(locale, "Ambush", { context: "scene.system" }) };
  }
  if (card.subtitle !== "Roll initiative" && card.subtitle !== "The party strikes first") return card;
  return {
    ...card,
    title: card.title === "Battle" ? translate(locale, "Battle") : card.title,
    subtitle: translate(locale, card.subtitle, { context: "scene.system" }),
  };
}
