// Offline source/translation/structure inventory. Writes only the chosen evidence output.
// Node >=22.18. No server, provider, installed content pack, or database is used.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import net from 'node:net';
import tls from 'node:tls';

const { values: args } = parseArgs({ options: {
  repo: { type: 'string', default: path.resolve(import.meta.dirname, '..') },
  sources: { type: 'string' },
  out: { type: 'string' }, details: { type: 'boolean', default: false },
  entries: { type: 'string' },
} });
const root = path.resolve(args.repo);
const target = path.resolve(args.out ?? path.join(root, 'docs/localization/upgrades/v0.43.1/published-prose-coverage.json'));
assert.ok(args.sources, 'Supply the pinned Open5e JSON checkout with --sources; never a game database.');
const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const denied = () => { throw new Error('Offline prose audit forbids network connections'); };
net.Socket.prototype.connect = denied; net.Server.prototype.listen = denied;
tls.connect = denied; globalThis.fetch = denied;
const readFile = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  assert.ok(!/\.(?:db|sqlite|sqlite3)(?:-(?:wal|shm))?$/i.test(String(file)), 'No database reads');
  return readFile.call(this, file, ...rest);
};
register(pathToFileURL(path.join(root, 'scripts/lib/register-alias.mjs')), import.meta.url);
await import(pathToFileURL(path.join(root, 'src/lib/i18n/ru-catalog.ts')));
const { displayRulesText } = await import(pathToFileURL(path.join(root, 'src/lib/i18n/rules-display-logic.ts')));
const { parseRulesBlocks, normalizeRulesText } = await import(pathToFileURL(path.join(root, 'src/lib/help/rules-text.ts')));
const { installRuTables, ruTables } = await import(pathToFileURL(path.join(root, 'src/lib/i18n/ru-tables.ts')));
const { ruleQuantities } = await import(pathToFileURL(path.join(root, 'scripts/lib/localization-rule-quantities.mjs')));
const originalDisplay = read('src/lib/i18n/ru-display.json');
if (args.entries) {
  const extra = JSON.parse(fs.readFileSync(path.resolve(args.entries), 'utf8'));
  const display = { ...originalDisplay };
  for (const row of extra.entries) {
    assert.equal(sha(row.english), row.englishSha256, 'Extra source hash');
    assert.equal(sha(row.russian), row.russianSha256, 'Extra translation hash');
    assert.ok(!display[row.english] || display[row.english] === row.russian, 'No competing approved entry');
    display[row.english] = row.russian;
  }
  installRuTables({ ...ruTables(), display });
}
const blockBody = b => b.kind === 'list' ? b.items.join('\n') : b.kind === 'table' ? b.rows.join('\n') : b.text ?? '';
const retained = read('docs/localization/upgrades/v0.43.1/preserved-published-literals.json').entries;
const preserved = new Map(retained.map(row => [row.sourceSha256, row.literals]));
const latinWords = (text, sourceHash) => {
  let visible = text.replace(/\{#[^}]+\}/g, '').replace(/\]\([^)]*\)/g, ']')
    .replace(/<br\s*\/?>/gi, '').replace(/\b\d*d\d+\b/gi, '');
  for (const literal of preserved.get(sourceHash) ?? []) visible = visible.replaceAll(literal, '');
  return visible.match(/[A-Za-z]{2,}/g) ?? [];
};
const legacyEnglish = (text, sourceHash) => latinWords(text, sourceHash).some(word => word.length >= 3);
const quantityReviews = read('docs/localization/qa13-rule-quantity-review.json').entries;
const useReview = quantityReviews.find(row => row.kind === 'fighter-use-count-words');
const useTable = Object.entries(originalDisplay).find(([english]) => sha(english) === useReview.englishSha256);
assert.ok(useTable && sha(useTable[1]) === useReview.russianSha256, 'The exact reviewed fighter use-count table remains pinned');
const cells = row => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(x => x.trim());
const structure = (english, russian) => {
  const before = parseRulesBlocks(english), after = parseRulesBlocks(russian);
  const a = before.filter(b => b.kind === 'table'), b = after.filter(b => b.kind === 'table');
  const issues = [];
  if (a.length !== b.length) issues.push('table-count');
  a.forEach((table, i) => {
    if (!b[i]) return;
    if (table.rows.length !== b[i].rows.length) issues.push(`table-${i}-row-count`);
    table.rows.forEach((row, j) => {
      if (!b[i].rows[j]) return;
      const source = cells(row), translated = cells(b[i].rows[j]);
      if (source.length !== translated.length) issues.push(`table-${i}-row-${j}-column-count`);
      source.forEach((cell, k) => {
        if (cell && !/^:?-+:?$/.test(cell) && !translated[k]) issues.push(`table-${i}-row-${j}-cell-${k}-emptied`);
      if (/\d/.test(cell) && /^[+\d\s/d.-]+$/i.test(cell) && cell !== translated[k]) issues.push(`table-${i}-row-${j}-cell-${k}-numeric-change`);
      });
      if (/\{#|#{2,}/.test(b[i].rows[j])) issues.push(`table-${i}-row-${j}-visible-heading-markup`);
    });
  });
  const lists = values => values.filter(b => b.kind === 'list').map(b => b.items.length);
  if (JSON.stringify(lists(before)) !== JSON.stringify(lists(after))) issues.push('list-item-count');
  const explicitAnchors = [...english.matchAll(/\{#([^}]+)\}/g)].map(m => m[1]);
  const renderedAnchors = after.filter(b => b.kind === 'heading').map(b => b.id);
  if (explicitAnchors.some(id => !renderedAnchors.includes(id))) issues.push('explicit-heading-anchor-lost');
  let quantityReview = null;
  if (JSON.stringify(ruleQuantities(english)) !== JSON.stringify(ruleQuantities(russian))) {
    // Only the pinned fighter table renders source one/two/three uses as
    // digits. The complete reviewed Russian table must still be present;
    // all quantities outside it and all numeric cells remain checked.
    const revised = english.includes(useTable[0]) ? english.replace(useTable[0], useTable[0].replace(/\b(one|two|three)(?= uses?\b)/g, word => ({ one: '1', two: '2', three: '3' })[word])) : null;
    if (revised && normalizeRulesText(russian).includes(normalizeRulesText(useTable[1])) && JSON.stringify(ruleQuantities(revised)) === JSON.stringify(ruleQuantities(russian))) quantityReview = useReview.kind;
    else issues.push('quantity-change');
  }
  const counts = blocks => Object.fromEntries([...new Set(blocks.map(b => b.kind))].map(kind => [kind, blocks.filter(b => b.kind === kind).length]));
  return { source: counts(before), russian: counts(after), issues, ...(quantityReview ? { quantityReview } : {}) };
};
const checkedFields = [];
function inspect(english, identity, classId, explicitRussian) {
  const russian = explicitRussian ?? displayRulesText('ru', english, classId);
  for (const locale of ['en', 'fr']) assert.equal(displayRulesText(locale, english, classId), english, 'Non-Russian source fallback');
  const blocks = parseRulesBlocks(russian);
  const result = { ...identity, sourceSha256: sha(english), english, russian,
    englishBlocks: blocks.flatMap(b => b.kind === 'list' ? b.items : b.kind === 'table' ? b.rows : [b.text ?? '']).filter(text => legacyEnglish(text, sha(english))).length,
    strictLatinBlocks: blocks.flatMap((b, index) => latinWords(blockBody(b), sha(english)).length ? [{ index, kind: b.kind, text: blockBody(b), words: [...new Set(latinWords(blockBody(b), sha(english)))] }] : []),
    structure: structure(english, russian) };
  checkedFields.push(result); return result;
}
const manifest = read('docs/localization/qa13-source-snapshot.json');
const ledger = read('docs/localization/qa13-catalog-coverage.json');
const kindOf = { CharClass: 'classes', Archetype: 'subclasses', Race: 'species', Subrace: 'species', Feat: 'feats', Background: 'backgrounds' };
const definitions = [], sourceFiles = [], licenses = {};
for (const file of manifest.files) {
  const sourcePath = path.join(args.sources, file.path), bytes = fs.readFileSync(sourcePath);
  assert.equal(sha(bytes), file.sha256, file.path);
  assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])).digest('hex'), file.gitBlob, file.path);
  sourceFiles.push({ ...file, localPath: sourcePath });
  const kind = kindOf[path.basename(file.path, '.json')], book = file.path.split('/')[2];
  licenses[book] ??= JSON.parse(fs.readFileSync(path.join(args.sources, 'data/v1', book, 'Document.json'), 'utf8'))[0].fields;
  for (const row of JSON.parse(bytes)) {
    const f = row.fields, slug = String(row.pk), classId = f.char_class ?? slug;
    const sourceSha256 = sha(JSON.stringify(f));
    const previous = ledger.records.find(r => r.kind === kind && r.book === book && r.slug === slug);
    assert.ok(previous, `Uninventoried source ${file.path}/${slug}`);
    assert.equal(sourceSha256, previous.sourceSha256, `Source definition drift ${slug}`);
    const texts = ['desc', 'table', 'traits'].filter(key => typeof f[key] === 'string' && f[key]);
    const combined = inspect(texts.map(key => f[key]).join('\n\n'), { scope: 'published-combined', kind, book, slug, name: f.name, sourceFile: file.path, fields: texts }, classId);
    const ownFields = [];
    // Include prose deliberately omitted by the old desc/table/traits inventory.
    for (const field of ['desc', 'table', 'traits', 'feature_desc', 'suggested_characteristics', 'equipment', 'languages', 'skill_proficiencies', 'tool_proficiencies', 'prof_skills', 'prof_tools', 'prof_armor', 'prof_weapons', 'prof_saving_throws', 'hp_at_1st_level', 'hp_at_higher_levels', 'subtypes_name']) {
      if (typeof f[field] !== 'string' || !f[field].trim()) continue;
      ownFields.push(inspect(f[field], { scope: 'published-field', kind, book, slug, name: f.name, sourceFile: file.path, field }, classId));
    }
    definitions.push({ kind, book, slug, name: f.name, classId, sourceSha256, previousEnglishBlocks: previous.englishBlocks,
      englishBlocks: combined.englishBlocks, strictLatinBlocks: combined.strictLatinBlocks.length,
      structureIssues: combined.structure.issues,
      additionalFieldsWithEnglish: ownFields.filter(r => !texts.includes(r.field) && r.strictLatinBlocks.length).map(r => r.field),
      fieldHashes: Object.fromEntries(ownFields.map(r => [r.field, r.sourceSha256])) });
  }
}
const variants = [];
for (const [file, key, kind] of [
  ['scripts/fixtures/qa13-srd-class-variants.json', 'classes', 'class'],
  ['scripts/fixtures/qa13-srd-subclass-variants.json', 'subclasses', 'subclass'],
]) for (const row of read(file)[key]) {
  const source = [row.data.desc, row.data.table].filter(Boolean).join('\n\n');
  variants.push(inspect(source, { scope: 'stored-source-fixture', kind, slug: row.slug, name: row.name, file }, row.classId ?? row.slug));
}
const englishBook = read('src/lib/rulebook/srd-5.1.json');
const russianBook = read('src/lib/rulebook/srd-5.1-ru.json');
for (const page of englishBook.pages.filter(p => p.kind === 'class')) {
  variants.push(inspect(page.md, { scope: 'rulebook-class-via-display', kind: 'class', slug: page.id, name: page.title }, page.id));
  variants.push(inspect(page.md, { scope: 'rulebook-class-direct', kind: 'class', slug: page.id, name: page.title }, page.id, russianBook.pages.find(p => p.id === page.id).md));
}
for (const [file, key] of [
  ['docs/localization/qa13-class-prose-review.json', 'bindings'],
  ['docs/localization/qa13-srd-subclass-prose-review.json', 'entries'],
]) for (const [index, row] of read(file)[key].entries()) {
  assert.equal(sha(row.english), row.englishSha256, 'Review source hash');
  variants.push(inspect(row.english, { scope: 'reviewed-source-variant', file, index, name: row.name ?? row.class, slug: row.slug ?? String(row.class).toLowerCase() }, row.classId ?? String(row.class).toLowerCase()));
  assert.equal(variants.at(-1).russian, row.russian, 'Reviewed translation exact');
}
const pack = read('scripts/fixtures/open5e-pack-rows.json');
for (const row of pack.v2Classes) for (const [index, feature] of (row.data.features ?? []).entries()) if (feature.desc) {
  variants.push(inspect(feature.desc, { scope: 'v2-partial-class-fixture', slug: row.slug, name: feature.name, feature: index }, row.slug));
}
const cleric = read('scripts/fixtures/qa13-srd-class-variants.json').classes.find(row => row.slug === 'cleric');
const sourceTable = parseRulesBlocks(cleric.data.desc).find(b => b.kind === 'table' && b.rows[0].includes('Destroys Undead'));
const damaged = sourceTable.rows.join('\n').replace(/4 or lower(?=\s*\|?\s*$)/, '');
const repaired = inspect(damaged, { scope: 'documented-damaged-source-variant', slug: 'cleric', field: 'destroy-undead-empty-final-cell' }, 'cleric');
assert.match(repaired.russian, /17-й\s*\|\s*4 или ниже/);
assert.deepEqual(ruleQuantities(repaired.russian), [...ruleQuantities(damaged), '4'].sort(), 'The damaged fixture gains only its confirmed final CR 4');
repaired.structure.issues = repaired.structure.issues.filter(issue => issue !== 'quantity-change');
repaired.structure.quantityReview = 'destroy-undead-missing-four';
repaired.documentedException = 'Display-only exact-source repair: final CR 4 from SRD 5.1; expected quantity difference. No stored source mutation.';
variants.push(repaired);
const clericTable = parseRulesBlocks(displayRulesText('ru', cleric.data.desc, 'cleric')).find(b => b.kind === 'table' && b.rows[0].includes('Уничтожает нежить'));
assert.deepEqual(clericTable.rows.slice(2).map(cells), [['5-й', '1/2 или ниже'], ['8-й', '1 или ниже'], ['11-й', '2 или ниже'], ['14-й', '3 или ниже'], ['17-й', '4 или ниже']]);
assert.match(displayRulesText('ru', cleric.data.desc), /Начиная с 6-го уровня[^\n]+Божественный канал[^\n]+18-го/);
const group = rows => Object.fromEntries([...new Set(rows.map(r => r.kind))].map(kind => {
  const values = rows.filter(r => r.kind === kind);
  return [kind, { definitions: values.length, definitionsWithEnglish: values.filter(r => r.englishBlocks).length, englishBlocks: values.reduce((n, r) => n + r.englishBlocks, 0), strictLatinDefinitions: values.filter(r => r.strictLatinBlocks).length, additionalFieldGapDefinitions: values.filter(r => r.additionalFieldsWithEnglish.length).length }];
}));
const candidates = new Map();
for (const row of checkedFields.filter(r => r.scope === 'published-field')) {
  for (const [index, english] of row.english.split(/\n\s*\n/).entries()) {
    if (!english.trim()) continue;
    const russian = displayRulesText('ru', english, definitions.find(d => d.book === row.book && d.slug === row.slug)?.classId);
    if (!latinWords(russian, row.sourceSha256).length) continue;
    const key = sha(normalizeRulesText(english).replace(/\s+/g, ' '));
    const candidate = candidates.get(key) ?? { english, englishSha256: sha(english), normalizedSha256: key, currentRussian: russian, sourceReferences: [], sourceIssues: [] };
    candidate.sourceReferences.push({ sourceFile: row.sourceFile, kind: row.kind, book: row.book, slug: row.slug, field: row.field, paragraph: index, license: licenses[row.book].license });
    candidates.set(key, candidate);
  }
}
const omit = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const result = {
  scope: 'Complete pinned 19-file workshop inventory, all stored-source fixtures and registered SRD class/subclass prose variants. Live persisted databases and unprovided versions are outside scope.',
  repo: root, version: read('package.json').version, sourceCommit: manifest.commit,
  rendererSha256: sha(fs.readFileSync(path.join(root, 'src/lib/i18n/rules-display-logic.ts'))), displaySha256: sha(JSON.stringify(ruTables().display)),
  extraEntries: args.entries ?? null,
  sourceFiles, licenses, groups: group(definitions), definitions,
  counts: { definitions: definitions.length, definitionsWithEnglish: definitions.filter(r => r.englishBlocks).length, englishBlocks: definitions.reduce((n, r) => n + r.englishBlocks, 0), additionalFieldGapDefinitions: definitions.filter(r => r.additionalFieldsWithEnglish.length).length, checkedFields: checkedFields.length, knownClassSubclassVariants: variants.length, variantLanguageGaps: variants.filter(r => r.strictLatinBlocks.length).length, uniqueParagraphCandidates: candidates.size },
  variants: variants.map(row => omit(row, 'english', 'russian')),
  structureFindings: checkedFields.filter(r => r.structure.issues.length).map(row => omit(row, 'english', 'russian')),
  translationCandidates: [...candidates.values()], checkedFields,
};
const report = args.details ? result : { ...result, sourceFiles: result.sourceFiles.map(file => omit(file, 'localPath')), checkedFields: result.checkedFields.map(row => omit(row, 'english', 'russian')), translationCandidates: result.translationCandidates.map(row => omit(row, 'english', 'currentRussian')) };
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ output: target, groups: result.groups, counts: result.counts, variantGaps: result.variants.filter(r => r.strictLatinBlocks.length).map(({ strictLatinBlocks, ...r }) => ({ ...r, strictLatinBlocks: strictLatinBlocks.length })), structureFindings: result.structureFindings.length }, null, 2));
