import type { PrintedBlock } from "@/lib/bestiary/printed-block";
import { textKey } from "@/lib/language/text-logic";
import { ruTables } from "./ru-tables";
import type { Locale } from "./translate";
import { publishedAbilityWords, publishedFragmentDescriptionMatches, publishedFragmentEngineMatches } from "./published-ability-normalization";

// Reuse the full source repair and its sibling guards for a compact card.
// Restrict this lookup to sections whose repairs preserve row positions.
export function recoveredPrintedAbilityWords(
  block: PrintedBlock,
  section: "traits" | "actions" | "bonus" | "reactions" | "legendary",
  ability: PrintedBlock["traits"][number],
  locale: Locale,
): { name: string; desc: string } | undefined {
  if (locale !== "ru" || !block.source) return undefined;
  const repairs = (ruTables()?.printedSourceRepairs ?? []).filter(repair =>
    repair.section === section && repair.sourceName === block.source!.name && repair.sourceDocument === block.source!.document,
  );
  if (!repairs.length || repairs.some(repair => repair.mode === "append" || repair.fragments.length !== 1)) return undefined;
  const original = block[section] ?? [];
  const index = original.indexOf(ability);
  if (index < 0 || original.filter(row => row === ability).length !== 1) return undefined;
  const displayed = printedBlockDisplay(block, locale)[section] ?? [];
  if (displayed.length !== original.length) return undefined;
  const shown = displayed[index];
  if (!shown || shown === ability || repairs.filter(repair => repair.translation.name === shown.name && repair.translation.desc === shown.desc).length !== 1) return undefined;
  return { name: shown.name, desc: shown.desc };
}

// Copies keep the published block as machine-readable English beside the
// author's compact stats. Only a source-qualified, wholly unchanged ability
// gets this display projection. Renaming or editing one leaves it literal.
export function printedBlockDisplay(block: PrintedBlock, locale: Locale): PrintedBlock {
  if (locale !== "ru" || !block.source) return block;
  const registry = ruTables()?.printedAbilities;
  if (!registry) return block;
  // A different publication can reuse an SRD creature's name and page link.
  // Prefer its exact document/name record; the link alone must not select
  // another book's rules. Unknown or conflicting sources remain literal.
  const sources = Object.values(registry).filter(record =>
    textKey(record.sourceName) === textKey(block.source!.name) &&
    block.source!.document && textKey(record.sourceDocument) === textKey(block.source!.document),
  );
  const linked = block.source.rulebook ? registry[block.source.rulebook] : undefined;
  const known = sources.length === 1 ? sources[0] : linked &&
    (!block.source.document || textKey(linked.sourceDocument) === textKey(block.source.document)) ? linked : undefined;
  if (!known || textKey(known.sourceName) !== textKey(block.source.name)) return block;
  const show = (rows: PrintedBlock["traits"], section: "traits" | "actions" | "bonus" | "reactions" | "legendary") => {
    let restored = rows;
    for (const repair of ruTables()?.printedSourceRepairs ?? []) {
      if (repair.section !== section || repair.sourceName !== known.sourceName || repair.sourceDocument !== known.sourceDocument || repair.fragments.length === 0) continue;
      // Source exporters can split a sentence into several headings. Join
      // only the entire reviewed, uniquely occurring consecutive group.
      // Edited, reordered or ambiguous copies keep their individual rows.
      const positions = restored.flatMap((_, index) => repair.fragments.every((fragment, offset) => {
        const row = restored[index + offset];
        return (row?.name === fragment.name || (fragment.savedName !== undefined && row?.name === fragment.savedName) || (row !== undefined && fragment.savedNames?.includes(row.name))) && publishedFragmentDescriptionMatches(known, fragment, row.desc) && publishedFragmentEngineMatches(fragment, row);
      }) ? [index] : []);
      if (positions.length !== 1 || repair.fragments.some(fragment => restored.filter(row =>
        (row.name === fragment.name || (fragment.savedName !== undefined && row.name === fragment.savedName) || fragment.savedNames?.includes(row.name)) && publishedFragmentDescriptionMatches(known, fragment, row.desc) && publishedFragmentEngineMatches(fragment, row),
      ).length !== 1)) continue;
      const index = positions[0];
      // Missing published actions belong only to the exact compact section.
      // A newer complete source or an author-added action must not get a
      // second, display-only copy of its rules.
      if (repair.completeSection && (index !== 0 || rows.length !== repair.fragments.length)) continue;
      // A recovered ending may also require the unchanged sibling rules.
      // An edited or different creature must never inherit missing prose.
      if (repair.requires && !repair.requires.every(({ section, fragment }) =>
        (block[section] ?? []).filter(row => row.name === fragment.name
          && (publishedFragmentDescriptionMatches(known, fragment, row.desc) || fragment.engineNormalized?.desc === row.desc)
          && publishedFragmentEngineMatches(fragment, row)).length === 1,
      )) continue;
      if (repair.mode === "append") {
        // A missing published sidebar is a display-only rule. Both full
        // references must still belong to this exact published source.
        // It never becomes an executable action or a stored trait.
        if (!repair.requires?.length) continue;
        if (restored.some(row => row.name === repair.translation.name && row.desc === repair.translation.desc)) continue;
        restored = [...restored.slice(0, index + repair.fragments.length), { ...repair.translation, engine: "text" }, ...restored.slice(index + repair.fragments.length)];
        continue;
      }
      // A proven source boundary may contain several already executable rules.
      // These rows belong only to the copied display block.
      restored = [...restored.slice(0, index), { ...restored[index], ...repair.translation }, ...(repair.additionalTranslations ?? []), ...restored.slice(index + repair.fragments.length)];
    }
    return restored.map(ability => {
      let translated = publishedAbilityWords(known, `${ability.name}\0${ability.desc}`);
      if (!translated) {
        // A saved printed heading can lose the trailing space at its exact
        // 80-character cut. Accept only the reviewed saved spelling, with
        // this source, section, rule text and engine marker unchanged.
        const aliases = (ruTables()?.printedSourceRepairs ?? []).filter(repair =>
          repair.section === section && repair.sourceName === known.sourceName && repair.sourceDocument === known.sourceDocument,
        ).flatMap(repair => repair.fragments.filter(fragment =>
          fragment.savedNames?.includes(ability.name) && publishedFragmentDescriptionMatches(known, fragment, ability.desc) && fragment.engine === ability.engine,
        ));
        if (aliases.length === 1) {
          const original = aliases[0];
          translated = publishedAbilityWords(known, `${original.name}\0${original.desc}`);
        }
      }
      return translated ? { ...ability, ...translated } : ability;
    });
  };
  return {
    ...block,
    traits: show(block.traits, "traits"),
    actions: show(block.actions, "actions"),
    ...(block.bonus ? { bonus: show(block.bonus, "bonus") } : {}),
    reactions: show(block.reactions, "reactions"),
    legendary: show(block.legendary, "legendary"),
    ...(block.legendaryDesc && known.legendary[block.legendaryDesc] ? { legendaryDesc: known.legendary[block.legendaryDesc] } : {}),
  };
}
