import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./lib/register-alias.mjs', import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const { createElement } = await import('react');
const { renderToStaticMarkup, renderToReadableStream } = await import('react-dom/server');
const { renderRules } = await import('../src/components/ui/InfoDialog.tsx');
const { LineageDetails } = await import('../src/app/characters/builder/LineageCarousel.tsx');
const { lineageFits } = await import('../src/app/characters/builder/lineageFits.ts');
const { LocaleProvider } = await import('../src/lib/locale.tsx');
const { contentName, trainingLanguageLabel } = await import('../src/lib/content/names.ts');
const { translate } = await import('../src/lib/i18n/translate.ts');
const authored = '| Range | Name |\n|-------|------|\n| 1-2 | Strength |\n| 1/2 | Captain_Willow |\n| 21+ | Tower Old Miller |';
const markup = node => renderToStaticMarkup(createElement('div', null, node));
const before = authored;
for (const locale of ['ru', 'en', 'fr']) {
  const html = markup(renderRules(authored, 'en', undefined, locale === 'ru' ? 'ru' : undefined));
  for (const literal of ['Strength', 'Captain_Willow', 'Tower Old Miller', '1-2', '1/2', '21+']) assert.ok(html.includes(literal), `${locale}: authored text remains literal`);
  assert.ok(html.includes(`aria-label="${locale === 'ru' ? 'Таблица правил' : 'Rules table'}"`));
  assert.equal((html.match(/whitespace-nowrap/g) ?? []).length, locale === 'ru' ? 3 : 0);
}
const published = markup(renderRules(authored, 'ru'));
assert.ok(published.includes('Сила') && !published.includes('Strength'), 'Known published table values still use the Russian rules dictionary');
assert.equal(authored, before);
const slide = {
  id: 'qa-authored-lineage', name: 'My lineage Captain_Willow', asi: { wis: 2 },
  speed: 30, languages: ['Common', 'Dwarvish', 'My private language'], note: '',
  art: '/assets/placeholders/character-race/human-neutral.webp', group: null,
  recommended: false, info: { text: authored },
};
const snapshot = JSON.stringify(slide), fits = lineageFits(slide);
assert.equal(fits.kind, 'classes');
for (const locale of ['ru', 'en', 'fr']) {
  const stream = await renderToReadableStream(createElement(LocaleProvider, { initialLocale: locale }, createElement(LineageDetails, { slide })));
  await stream.allReady;
  const html = await new Response(stream).text();
  const speed = locale === 'ru' ? translate('ru', '{feet} ft', { feet: 30 }) : '30 ft';
  assert.ok(html.includes(speed), `${locale}: lineage speed uses the shared unit template`);
  if (locale === 'ru') {
    assert.ok(html.includes('Общий') && html.includes('Дварфский'));
    assert.ok(html.includes('aria-label="Таблица правил"'));
    for (const name of fits.names) assert.ok(html.includes(contentName('classes', name, 'ru')) && !html.includes(name));
  } else {
    for (const name of fits.names) assert.ok(html.includes(contentName('classes', name, locale)), `${locale}: the upstream builder uses the shared class-name projection`);
    assert.ok(html.includes(slide.languages.map(language => trainingLanguageLabel(language, locale)).join(', ')), `${locale}: built-in language labels follow the existing locale projection`);
  }
  for (const literal of ['My private language', 'Strength', 'Captain_Willow', 'Tower Old Miller']) assert.ok(html.includes(literal));
  assert.equal(JSON.stringify(slide), snapshot, 'Rendering never changes authored text, language IDs, speed or ability bonuses');
}
console.log(JSON.stringify({ locales: 3, authoredTables: 3, lineageRenders: 3, numericCellsStayTogether: true, russianInterfaceLabels: true, sharedClassLanguageAndUnitNames: true, originalDataUnchanged: true, englishFrenchRenderingRetained: true }));
