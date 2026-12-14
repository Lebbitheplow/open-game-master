// Open5e descriptions mix Markdown and HTML. A heading tag's level or a
// table's formatting attributes are not quantities from the game rules.
// Text inside those tags remains subject to the same numeric comparison.
export function ruleQuantities(text) {
  return (text
    .replace(/\{#[\w-]+\}/g, "")
    .replace(/<\/?(?:table|thead|tbody|tfoot|tr|th|td|h[1-6]|em|strong|p|div|span|br)\b[^<>]*>/gi, "")
    // Two explicitly labelled stats are not a thousands-grouped number:
    // the Serveros helm is "AC 22, 100 hit points", never AC 22100.
    .replace(/\b((?:AC|Armor Class)\s+\d+),\s*(\d+)(?=\s+(?:hit points?|hp)\b)/gi, "$1; $2")
    .replace(/((?:КД|Класс(?:ом)? Доспеха)\s+\d+),\s*(\d+)(?=\s+хит(?:ов|ами|а|ы|ом)?(?!\p{L}))/giu, "$1; $2")
    // Some exports write a thousands separator as "1, 000". Russian uses
    // spaces; neither that punctuation nor a nonbreaking space is a rule.
    .replace(/(\d)(?:,[ \u00a0\u202f]*|[ \u00a0\u202f])(?=\d{3}(?!\d))/g, "$1")
    .match(/\d+(?:[.,]\d+)?/g) ?? []).sort();
}
