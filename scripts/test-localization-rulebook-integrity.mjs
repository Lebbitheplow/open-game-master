import { auditRussianRulebookIntegrity } from "./audit-russian-rulebook-integrity.mjs";
const result = auditRussianRulebookIntegrity();
console.log(`Russian rulebook integrity: ${result.sourcePages} pages, ${result.tables} tables, ${result.numericCells} exact numeric cells and ${result.sourceLinkTargets} source anchors; no lost sections or changed rule quantities.`);
