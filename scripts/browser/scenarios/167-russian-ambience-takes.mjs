// Run the native real-audio repeat/next-take regression with the Russian
// catalog. Values stored in localStorage and requests keep their canonical
// spellings; only the accessible labels are in Russian.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ambience from './92-ambience-takes.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../../../src/lib/i18n/ru.json',import.meta.url)));
const words=english=>english==='Next music take'?catalog.messages['Next {layer} take'].replace('{layer}',catalog.contexts.Music['sound.next.layer']):catalog.messages[english]??english;
for(const key of ['Sound','Next music take','Repeat the song','Repeat the room sound','Read this passage aloud']) assert.match(words(key),/[А-Яа-яЁё]/,key);
const scenario = {
 name:'russian-ambience-takes',viewports:['desktop','phone'],
 run:t=>ambience.run({...t,locale:'ru',words}),
};

export default scenario;
