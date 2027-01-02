"use client";

import { Select, type SelectOption } from "@/components/ui/Select";
import { SectionHead } from "@/components/ui/SectionHead";
import { Field } from "@/app/workshop/kit";
import { leadWays, type LeadFalls, type LeadShows, type LeadStands, type LeadWays } from "@/lib/dm/lead-ways-logic";
import { useT } from "@/lib/locale";

// How a side is led, where its author says (issue 1500, step 4;
// src/lib/dm/lead-ways-logic.ts): three short pickers, each starting on "as
// usual for its kind". One block for every form that describes a fighter: a
// creature made in the Workshop, where it speaks of the side that creature
// leads, a prepared fight, where it speaks of that fight's side and is
// read before the creature's own, and a faction's or a culture's page, where
// it is that people's default and is read after both.
//
// The engine plays by these and nobody is told: not the storyteller, not a
// player. So the hint says what each answer changes at the table.

// The picker's own word for an answer left unsaid; never stored.
const USUAL = "usual";
type Pick<T extends string> = T | typeof USUAL;

export function LeadWaysFields({ of, value, onChange, disabled }: { of: "creature" | "fight" | "people"; value: LeadWays | undefined; onChange: (next: LeadWays) => void; disabled?: boolean }) {
  const t = useT();
  const ways = value ?? {};
  // "As usual" takes the answer out, so a block that says nothing stores
  // nothing.
  const set = (patch: { shows?: Pick<LeadShows>; stands?: Pick<LeadStands>; falls?: Pick<LeadFalls> }) => onChange(leadWays({ ...ways, ...patch }));
  const usual = { value: USUAL, label: t("As usual for its kind") } as const;
  const shows: SelectOption<Pick<LeadShows>>[] = [
    { ...usual, hint: t("A beast, a bigger creature or one of another kind stands out; one like the rest does not") },
    { value: "plain", label: t("Plain to see"), hint: t("Marked for the party from the start") },
    { value: "found", label: t("The party has to find it"), hint: t("By studying the group, or when it rallies them") },
  ];
  const stands: SelectOption<Pick<LeadStands>>[] = [
    { ...usual, hint: t("A beast in front, anything else behind") },
    { value: "front", label: t("In front"), hint: t("Nearest the party as the fight opens") },
    { value: "behind", label: t("Behind"), hint: t("Farthest from the party as the fight opens") },
  ];
  const falls: SelectOption<Pick<LeadFalls>>[] = [
    { ...usual, hint: t("They break") },
    { value: "break", label: t("They break"), hint: t("Each of the rest must hold its nerve against a harder number, or run") },
    { value: "next", label: t("The next one takes over"), hint: t("Nobody's nerve is tested; the strongest left leads, and can rally") },
    { value: "hold", label: t("They fight on"), hint: t("Nobody's nerve is tested, and nobody leads") },
  ];
  return (
    <div className="flex flex-col gap-2" data-lead-ways={of}>
      <SectionHead title={t("Leader and nerve")} glyph="tab-battle" level="h4" className="mb-0" />
      <p className="text-[11px] leading-snug text-stone-500">
        {of === "creature"
          ? t("For a fight where this creature leads the others. The game plays by these itself: the storyteller is not told, and neither are the players. A prepared fight's own answers are read first.")
          : of === "people"
            ? t("For whoever leads a prepared fight filled from this company. The game plays by these itself: the storyteller is not told, and neither are the players. The fight's own answers and the leader's own creature are read first.")
            : t("For whoever leads this fight. The game plays by these itself: the storyteller is not told, and neither are the players. Left as usual, the leader's own creature answers.")}
      </p>
      <div className="grid gap-2 @lg:grid-cols-3">
        <Field label={t("Is the leader plain to see?")}>
          <Select label={t("Is the leader plain to see?")} value={ways.shows ?? USUAL} onChange={(next) => set({ shows: next })} options={shows} disabled={disabled} />
        </Field>
        <Field label={t("Where does the leader stand?")}>
          <Select label={t("Where does the leader stand?")} value={ways.stands ?? USUAL} onChange={(next) => set({ stands: next })} options={stands} disabled={disabled} />
        </Field>
        <Field label={t("When the leader falls")}>
          <Select label={t("When the leader falls")} value={ways.falls ?? USUAL} onChange={(next) => set({ falls: next })} options={falls} disabled={disabled} />
        </Field>
      </div>
    </div>
  );
}
