import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseRulesBlocks } from '../../src/lib/help/rules-text.ts';
import { ruleQuantities } from './localization-rule-quantities.mjs';

// A full published block keeps its original structure even when the compact
// exporter flattened every newline. This proof never rewrites the source.
export function assertPublishedSourceFormatting(row) {
  const proof = row.sourceFormattingRepair;
  if (!proof) {
    assert.deepEqual(parseRulesBlocks(row.russian).map(value => value.kind), parseRulesBlocks(row.english).map(value => value.kind));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-malleable-join-options') {
    const variants=new Map([
      ['tob2:minor-malleable:Join Malleables',{markers:['* Four minor malleables','* Eight minor malleables','* Sixteen minor malleables'],others:'хотя бы от трёх других малых изменчивцев',items:['Четыре малых изменчивца могут слиться в одного среднего изменчивца.','Восемь малых изменчивцев могут слиться в одного старшего изменчивца.','Шестнадцать малых изменчивцев могут слиться в одного громадного изменчивца.']}],
      ['tob2:moderate-malleable:Join Malleables',{markers:['* Two moderate malleables','* Four moderate malleables'],others:'хотя бы от одного другого среднего изменчивца',items:['Два средних изменчивца могут слиться в одного старшего изменчивца.','Четыре средних изменчивца могут слиться в одного громадного изменчивца.']}],
    ]);
    const variant=variants.get(`${row.document}:${row.slug}:${row.ability}`);assert.ok(variant,'Only the two exact published malleable fusion lists');
    assert.equal(proof.sourceName,row.name);assert.equal(proof.sourceDocument,row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'),proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g,' ').trim(),row.english);
    const positions=variant.markers.map(marker=>{assert.equal(row.english.split(marker).length,2);return row.english.indexOf(marker)});
    assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
    const after=parseRulesBlocks(row.russian);assert.deepEqual(after.map(x=>x.kind),['paragraph','list']);assert.equal(after[1].items.length,variant.items.length);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(after[0].text));
    assert.ok(after[0].text.includes(variant.others));assert.ok(after[0].text.includes('одновременно использовать этот вариант действия'));
    assert.ok(after[0].text.includes('равны сумме хитов'));assert.ok(after[0].text.includes('все состояния, заклинания и другие магические эффекты'));assert.ok(after[0].text.includes('хотя бы один из них'));
    assert.deepEqual(after[1].items,variant.items);
    for(let i=0;i<variant.items.length;i++)assert.deepEqual(ruleQuantities(row.english.slice(positions[i],positions[i+1])),ruleQuantities(after[1].items[i]));
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-alchemy-options-with-ending' || proof.kind === 'restore-explicit-published-inline-mead-options') {
    const alchemy = proof.kind === 'restore-explicit-published-inline-alchemy-options-with-ending';
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, alchemy ? 'blackflag:master_alchemist_bf:Hasty Concoction' : 'tob2:mead-archon:Divine Guzzle (Recharge 4-6)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g,' ').trim(), row.english);
    const markers = alchemy ? ['- **Disorienting Vapors.**','- **Poisonous Cloud.**','- **Slick Floor.**','When the master alchemist makes a Hasty Concoction attack,'] : ['* The archon belches fire','* The archon has advantage','* The archon regains'];
    const positions = markers.map(marker=>{assert.equal(row.english.split(marker).length,2);return row.english.indexOf(marker)});
    assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
    const after=parseRulesBlocks(row.russian);
    assert.deepEqual(after.map(part=>part.kind),alchemy?['paragraph','list','paragraph']:['paragraph','list']);
    assert.equal(after[1].items.length,3);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(after[0].text));
    for(let i=0;i<3;i++) assert.deepEqual(ruleQuantities(row.english.slice(positions[i],positions[i+1])),ruleQuantities(after[1].items[i]));
    if(alchemy){
      for(const[i,label]of ['Дезориентирующие пары.','Ядовитое облако.','Скользкий пол.'].entries()) assert.ok(after[1].items[i].startsWith('**'+label+'**'));
      assert.deepEqual(ruleQuantities(row.english.slice(positions[3])),ruleQuantities(after[2].text));
      assert.ok(after[1].items[0].includes('перемещается в свой следующий ход'));
      assert.ok(after[1].items[1].includes('впервые за ход'));assert.ok(after[1].items[1].includes('до конца своего следующего хода'));
      assert.ok(after[1].items[2].includes('до начала следующего хода мастера-алхимика'));
      assert.ok(after[2].text.includes('не причиняет урона'));assert.ok(after[2].text.includes('только один из перечисленных эффектов'));
    }else{
      assert.ok(after[1].items[0].includes('урона огнём'));assert.ok(after[1].items[1].includes('броски атаки и спасброски до конца своего следующего хода'));assert.equal(after[1].items[2],'Архонт восстанавливает 10 хитов.');
    }
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-jewelry-effects' || proof.kind === 'restore-explicit-published-inline-location-options-with-ending') {
    const table = proof.kind === 'restore-explicit-published-inline-jewelry-effects';
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, table ? 'tob:gilded-devil:Betrayal of Riches (Recharge 5-6)' : 'tob-2023:gildeddevil-tob1-2023:Betrayal of Riches (Recharge 4-6)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g,' ').trim(), row.english);
    const markers = table ? ['arms: ', 'hand: ', 'eyes: ', 'head: ', 'feet: ', 'neck: ', 'other: '] : ['on upper limbs, ', 'on lower limbs, ', 'on head, ', 'on body, ', 'On a success, '];
    const names = table ? ['Руки','Кисть','Глаза','Голова','Ступни','Шея','Иное'] : ['Верхние конечности.','Нижние конечности.','Голова.','Туловище.'];
    const positions = markers.map(marker=>{assert.equal(row.english.split(marker).length,2);return row.english.indexOf(marker)});
    assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
    const after=parseRulesBlocks(row.russian);
    assert.deepEqual(after.map(part=>part.kind),table?['paragraph','table']:['paragraph','list','paragraph']);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(after[0].text));
    if(table){
      const cells=line=>line.split('|').slice(1,-1).map(text=>text.trim());
      assert.deepEqual(cells(after[1].rows[0]),['Место','Дополнительный эффект']);
      assert.equal(after[1].rows.length,9);
      for(let index=0;index<7;index++){
        const translated=cells(after[1].rows[index+2]);assert.equal(translated.length,2);assert.equal(translated[0],names[index]);assert.ok(translated[1]);
        assert.deepEqual(ruleQuantities(row.english.slice(positions[index],positions[index+1])),ruleQuantities(translated[1]));
      }
      assert.ok(row.russian.includes('колющего урона'));assert.ok(row.russian.includes('на 24 часа'));assert.ok(row.russian.includes('навсегда становится ослеплённой'));
    }else{
      assert.equal(after[1].items.length,4);
      for(let index=0;index<4;index++){assert.ok(after[1].items[index].startsWith(names[index]));assert.deepEqual(ruleQuantities(row.english.slice(positions[index],positions[index+1])),ruleQuantities(after[1].items[index]));}
      assert.deepEqual(ruleQuantities(row.english.slice(positions[4])),ruleQuantities(after[2].text));
      assert.ok(row.russian.includes('дробящего урона'));assert.ok(row.russian.includes('до окончания короткого отдыха'));assert.ok(after[1].items[3].includes('уязвимость к дробящему урону'));
    }
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-unnamed-options-with-ending') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:clockwork-tactician:Quick Study');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = [
      'Tactician has advantage on melee attack rolls vs. the attacker.',
      'Attacker has disadvantage on attack rolls vs. the tactician.',
      'Tactician has resistance to damage type of attack that hit it.',
      'Can have more than one benefit active at a time.',
    ];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'list', 'paragraph']);
    assert.equal(translated[1].items.length, 3);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    assert.ok(translated[0].text.includes('проверку Интеллекта со Сл 13'));
    assert.doesNotMatch(translated[0].text, /спасбросок/);
    for (let index = 0; index < 3; index++) assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1])), ruleQuantities(translated[1].items[index]));
    assert.ok(translated[1].items[0].includes('рукопашных атак по атакующему с преимуществом'));
    assert.ok(translated[1].items[1].includes('броски атаки по тактику с помехой'));
    assert.ok(translated[1].items[2].includes('сопротивление типу урона атаки'));
    assert.deepEqual(ruleQuantities(row.english.slice(positions[3])), ruleQuantities(translated[2].text));
    assert.ok(translated[2].text.includes('несколько таких эффектов'));
    assert.ok(translated[2].text.includes('атакует другое существо'));
    assert.ok(translated[2].text.includes('Быструю учёбу в отношении другого существа'));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-current-options') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:drake-riptide:Manipulate Currents');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ["A 20' cube", 'The current shoots', 'The drake takes the Dash action.'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a,b)=>a-b), positions);
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part=>part.kind), ['paragraph','list']);
    assert.equal(translated[1].items.length,3);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(translated[0].text));
    for (let index=0;index<3;index++) assert.deepEqual(ruleQuantities(row.english.slice(positions[index],positions[index+1])),ruleQuantities(translated[1].items[index]));
    assert.ok(translated[0].text.includes('Находясь под водой'));
    assert.ok(translated[0].text.includes('до начала его следующего хода'));
    assert.ok(translated[1].items[0].includes('плывёт в этой области'));
    assert.ok(translated[1].items[0].includes('прямо от дрейка'));
    assert.ok(translated[1].items[1].includes('вдоль этой линии'));
    assert.ok(translated[1].items[2].includes('действие Рывок'));
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-zilaq-speech-options') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:zilaq:Enthralling Speech (2/Day)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['Creature becomes hostile', 'Creature rolls d100'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.ok(positions[0] < positions[1]);
    const target = parseRulesBlocks(row.russian);
    assert.deepEqual(target.map(part => part.kind), ['paragraph', 'list']);
    assert.equal(target[1].items.length, 2);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(target[0].text));
    for (let index = 0; index < 2; index++) assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1])), ruleQuantities(target[1].items[index]));
    assert.ok(target[1].items[0].includes('тоже очаровано зилаком'));
    assert.ok(target[1].items[1].includes('d100 в начале каждого своего хода'));
    assert.ok(target[1].items[1].includes('51-100'));
    assert.ok(target[1].items[1].endsWith('до начала своего следующего хода.'));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-heart-benefits') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'cc:yakirian:Consume Heart');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['* The yakirian absorbs', "* The yakirian's maximum", '* The yakirian has advantage'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const target = parseRulesBlocks(row.russian);
    assert.deepEqual(target.map(part => part.kind), ['paragraph', 'list']);
    assert.equal(target[1].items.length, 3);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(target[0].text));
    for (let index = 0; index < 3; index++) assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1])), ruleQuantities(target[1].items[index]));
    assert.ok(target[1].items[0].includes('два вопроса'));
    assert.ok(target[1].items[1].includes('Максимум и текущее количество хитов'));
    assert.ok(target[1].items[2].includes('основанным на Силе, а также ко всем спасброскам'));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-draconic-visage-benefits') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'cc:wizard-kobold:Draconic Visage (1/Day)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['* A creature hostile', '* The wizard gains immunity', '* When the wizard uses'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const target = parseRulesBlocks(row.russian);
    assert.deepEqual(target.map(part => part.kind), ['paragraph', 'list']);
    assert.equal(target[1].items.length, 3);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(target[0].text));
    for (let index = 0; index < 3; index++) assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1])), ruleQuantities(target[1].items[index]));
    assert.ok(target[1].items[0].includes('начинает свой ход'));
    assert.ok(target[1].items[0].includes('Мудрости Сл 14'));
    assert.ok(target[1].items[0].includes('24 часа'));
    assert.ok(target[1].items[1].includes('иммунитет к типу урона'));
    assert.ok(target[1].items[2].includes('бонусным действием в свои последующие ходы'));
    assert.ok(target[1].items[2].endsWith('Дыхание образа.'));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-color-options-with-ending') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'cc:wirbeln-fungi:Spore Cloud');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['green is', 'red is', 'yellow is', 'blue is', 'purple is', 'black is', 'The target can repeat'];
    const labels = ['**Зелёный.**', '**Красный.**', '**Жёлтый.**', '**Синий.**', '**Фиолетовый.**', '**Чёрный.**'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'list', 'paragraph']);
    assert.equal(translated[1].items.length, 6);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    for (let index = 0; index < 6; index++) {
      assert.ok(translated[1].items[index].startsWith(labels[index]));
      assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1])), ruleQuantities(translated[1].items[index]));
    }
    assert.equal(translated[1].items[5], '**Чёрный.** Цель получает 5 (2d4) урона ядом каждый раунд.');
    assert.equal(translated[2].text, 'Цель может повторять спасбросок в конце каждого своего хода, оканчивая эффект на себе при успехе.');
    assert.deepEqual(ruleQuantities(row.english.slice(positions[6])), ruleQuantities(translated[2].text));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-named-options') {
    // Only these reviewed exports flatten their explicitly named choices into one
    // paragraph. Recover a readable list without introducing engine actions.
    const sources = new Map([
      ['tob2:zouyu:Alter Luck', {markers:['* Bestow Luck.','* Steal Luck.'],names:['**Даровать удачу.**','**Похитить удачу.**']}],
      ['blackflag:wight_bf:Command Horde', {markers:['- **Protect.**','- **Overwhelm.**','- **Shamble.**'],names:['**Защита.**','**Численное превосходство.**','**Перемещение.**']}],
      ['blackflag:winter_wolf_bf:Freezing Nose', {markers:['- **Body.**','- **Head.**','- **Lower Limb.**','- **Upper Limb.**'],names:['**Тело.**','**Голова.**','**Нижняя конечность.**','**Верхняя конечность.**']}],
      ['tob2:virtuoso-lich:Corrupted Art', {markers:['* Non-Undead.','* Undead.'],names:['**Цель, не являющаяся нежитью.**','**Нежить.**']}],
      ['blackflag:virtuoso_lich_bf:Corrupted Art', {markers:['- **Non-Undead.**','- **Undead.**'],names:['**Цель, не являющаяся нежитью.**','**Нежить.**']}],
      ['tob3:the-flesh:Manipulate Flesh', {
        markers: ['Manifold Bite:', 'Tentacle Melee', 'Acidic Mucus:'],
        names: ['**Множественный укус.**', '**Щупальце.**', '**Кислотная слизь.**'],
      }],
      ['blackflag:stone_giant_bf:Wrestle', {
        markers: ['- **Armbar.**', '- **Chinlock.**', '- **Takedown.**', '- **Throw.**'],
        names: ['**Рычаг руки.**', '**Захват подбородка.**', '**Перевод в партер.**', '**Бросок.**'],
      }],
      ['blackflag:stone_golem_bf:Rearrange Stone', {
        markers: ['- **Jagged Stones.**', '- **Protective Slabs.**'],
        names: ['**Острые камни.**', '**Защитные плиты.**'],
      }],
      ['blackflag:solar_bf:Celestial Tactics', {
        markers: ['- **Empower Strikes.**', '- **Inspire Resolve.**', '- **Manipulate Battlefield.**'],
        names: ['**Усиление ударов.**', '**Воодушевление стойкости.**', '**Управление полем боя.**'],
      }],
      ['tob2:silver-dragon-wyrmling-skeleton:Breath Weapons (Recharge 5-6)', {
        markers: ['* Shard Breath.', '* Noxious Breath.'],
        names: ['**Дыхание осколками.**', '**Ядовитое дыхание.**'],
      }],
      ['blackflag:satyr_bf:Revelries', {
        markers: ['- **Celebrate.**', '- **Overindulge.**', '- **Unnerve.**'],
        names: ['**Праздновать.**', '**Увлечься без меры.**', '**Напугать.**'],
      }],
      ['tob3:scarab-suncatcher:Wing Beat (Recharge 5-6)', {
        markers: ['Closed Elytra:', 'Open Elytra:'],
        names: ['Закрытые надкрылья.', 'Открытые надкрылья.'],
      }],
      ['tob2:runeswarm:Runecast', {
        markers: ['1. Algiz.', '2. Dagaz.', '3. Ehwaz, Raido.', '4. Ingwaz.', '5. Isaz, Kaunen, Sowilo, Turisaz.', '6. Tewaz.'],
        names: ['**1. Альгиз.**', '**2. Дагаз.**', '**3. Эхваз, Райдо.**', '**4. Ингваз.**', '**5. Исаз, Каунен, Совило, Турисаз.**', '**6. Теваз.**'],
      }],
      ['tob3:rock-salamander:Manipulate Stone', {
        markers: ['Rumbling Earth:', 'Softened Earth One', 'Stone Armor Salamander'],
        names: ['Гул земли.', 'Размягчение земли.', 'Каменный доспех.'],
      }],
      ['tob3:primordial-surge:Primordial Storm (Recharge 6)', {
        markers: ['Restorative Rain Each', 'Ruinous Rain Each'],
        names: ['**Восстанавливающий дождь.**', '**Губительный дождь.**'],
      }],
      ['cc:pillar-of-the-lost-magocracy:Anger of the Ancient Mage', {
        markers: ['1. Mutant Plants. ', '2. Acid Rain. ', '3. Noxious Cloud. ', '4. Shrinking Ray. '],
        names: ['**1. Изменённые растения.**', '**2. Кислотный дождь.**', '**3. Ядовитое облако.**', '**4. Уменьшающий луч.**'],
      }],
      ['tob-2023:mirrorhag-tob1-2023:Reconfiguring Curse',{markers:['Disfigured. ','Sickly. ','Twisted. ','Withered. '],names:['**Обезображивание.**','**Болезненность.**','**Искривление.**','**Иссушение.**']}],
      ['blackflag:marilith_bf:Marilith Tactics', {markers:['- **March!**','- **Protect Yourself!**','- **Remember Your Training!**'],names:['**Марш!**','**Защищайтесь!**','**Вспомните выучку!**']}],
      ['tob2:magnetic-elemental:Magnetic Pulse (Recharge 4-6)', {markers:['* Pull.','* Push.'],names:['Притяжение.','Отталкивание.']}],
      ['tob3:howler-of-the-hill:Gloaming Howl', {markers:['Bright Howl When','Dim Howl When','Dark Howl When'],names:['Вой на свету.','Вой в полумраке.','Вой во тьме.']}],
      ['blackflag:husk_demon_bf:Soul Feed', {markers:['- **Happiness Feast.**','- **Hope Feast.**','- **Motivation Feast.**'],names:['**Пир счастьем.**','**Пир надеждой.**','**Пир стремлениями.**']}],
      ['tob3:hirudine-stalker:Spit Tooth', {markers:['Anesthetic On','Debilitating On','Magebane On'],names:['Обезболивание.','Ослабление.','Гроза магов.']}],
      ['blackflag:hobgoblin_commander_bf:Martial Tactics', {markers:['- **Emboldening Shout.**','- **Pressing Advance.**'],names:['**Ободряющий возглас.**','**Напористое наступление.**']}],
      ['blackflag:gynosphinx_bf:Psychic Connection', {
        markers: ['- **Disoriented.**', '- **Distracted.**', '- **Seeing Double.**'],
        names: ['**Дезориентация.**', '**Отвлечение.**', '**Двоение в глазах.**'],
      }],
      ['tob3:gremlin-rum-story-keeper:Drinking Stories', {
        markers: ['Tale of Liquid Courage Rum', 'Tale of the Bar Room Rush Each', 'Tale of the Great Shindig Each'],
        names: ['Байка о храбрости из бутылки.', 'Байка о барной суматохе.', 'Байка о большой гулянке.'],
      }],
      ['blackflag:grimlock_bf:Strange Bauble', {
        markers: ['- **Flashing Rock.**', '- **Illusory Dancer.**', '- **Whirling Death.**'],
        names: ['**Сверкающий камень.**', '**Иллюзорный танцор.**', '**Вращающаяся смерть.**'],
      }],
      ['menagerie:fallen-solar-a5e:Deafening Command (Costs 2 Actions)', { markers: ['Abase yourself! ', 'Approach! ', 'Flee! ', 'Surrender! '], names: ['Пади ниц!', 'Подойди!', 'Беги!', 'Сдайся!'] }],
      ['tob-2023:einherjar-tob1-2023:Celestial Blessing (Recharge 5-6)', { markers: ["Odin's Strength. ", "Valkyries' Mercy. "], names: ['Сила Одина.', 'Милосердие валькирий.'] }],
      ['tob-2023:dwarvenringmage-tob1-2023:Ring Magic', { markers: ['Rings of Binding. ', 'Rings of Bravery. ', 'Rings of Protection. ', 'Rings of Retribution. '], names: ['Кольца сковывания.', 'Кольца храбрости.', 'Кольца защиты.', 'Кольца возмездия.'] }],
      ["tob3:drake-shepherd:Breath Weapons (Recharge 5-6)", {"markers": ["Calming Breath Breathes", "Protective Roar Each"], "names": ["Успокаивающее дыхание.", "Защитный рёв."]}],
      ["blackflag:drow_bf:Poison Weapon", {"markers": ["- **Beetle's Bite.**", "- **Dark Caress.**", "- **Nightmare's Kiss.**", "- **Slumber's Call.**"], "names": ["Укус жука.", "Тёмная ласка.", "Поцелуй кошмара.", "Зов сна."]}],
      ['tob3:giant-thursir-hearth-priestess:Hearth Blessing', {
        markers: ["Hearth's Burn Target's weapon", "Hearth's Comfort If target", "Hearth's Protection Target's"],
        names: ['Жар очага.', 'Утешение очага.', 'Защита очага.'],
      }],
      ['tob3:blaspheming-hand:Evil Fingers', {
        markers: ['Beckoning Finger Target:', 'Punishing Finger Target:', 'Repelling Finger Target:', 'Unravelling Finger Target:'],
        names: ['Манящий палец.', 'Карающий палец.', 'Отталкивающий палец.', 'Разрушающий палец.'],
      }],
      ['cc:blood-giant:Blood Magic (Recharge 5-6)', {
        markers: ['Impale. ', 'Drown. ', 'Vaporize. '],
        names: ['Пронзание.', 'Утопление.', 'Испарение.'],
      }],
      ['tob3:catamount:Control Earth', {
        markers: ['Stone Wall Causes', 'Fissure Catamount', 'Tremors Catamount'],
        names: ['Каменная стена.', 'Расщелина.', 'Сотрясения.'],
      }],
      ['tob2:dancing-foliage:Flower Dance (Recharge 4-6)', {
        markers: ['* Alluring Dance. ', '* Serrated Dance. '],
        names: ['Чарующий танец.', 'Режущий танец.'],
      }],
      ['tob2:chronomatic-enhancer:Time-Infused Gears', {
        markers: ['* Energizing Electricity. ', '* Slowing Gas. ', '* Stasis (Recharge 6). '],
        names: ['Бодрящее электричество.', 'Замедляющий газ.', 'Стазис (перезарядка 6).'],
      }],
      ['tob3:doom-creeper:Death\'s Rose', {
        markers: ['Disorienting Petal. ', 'Frightful Petal. ', 'Slowing Petal. ', 'Wasting Petal. '],
        names: ['Дезориентирующий лепесток.', 'Устрашающий лепесток.', 'Замедляющий лепесток.', 'Истощающий лепесток.'],
      }],
      ['tob3:dragon-prismatic-adult:Breath Weapon (Recharge 5-6)', {
        markers: ['Light Beam. ', 'Rainbow Blast. '],
        names: ['Луч света.', 'Радужный выброс.'],
      }],
      ['tob3:dragon-prismatic-ancient:Breath Weapon (Recharge 5-6)', {
        markers: ['Light Beam. ', 'Rainbow Blast. '],
        names: ['Луч света.', 'Радужный выброс.'],
      }],
      ...['dragon-sand-adult','dragon-sand-ancient','dragon-sand-wyrmling','dragon-sand-young'].map(slug=>[`tob3:${slug}:Breath Weapon (Recharge 5-6)`, {
        markers: ['Sand Blast. ', 'Blinding Sand. '],
        names: ['Песчаный выброс.', 'Ослепляющий песок.'],
      }]),
      ['tob3:drake-bakery:Breath Weapon (Recharge 5-6)', {
        markers: ['Purifying Breath Exhales', 'Yeast Slurry Expels'],
        names: ['Очищающее дыхание.', 'Дрожжевая жижа.'],
      }],
    ]);
    const source = sources.get(`${row.document}:${row.slug}:${row.ability}`);
    assert.ok(source);
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const positions = source.markers.map(marker => {
      assert.equal(row.english.split(marker).length, 2);
      return row.english.indexOf(marker);
    });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'list']);
    assert.equal(translated[1].items.length, source.markers.length);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    for (let index = 0; index < source.markers.length; index++) {
      assert.ok(translated[1].items[index].startsWith(source.names[index]));
      assert.deepEqual(ruleQuantities(row.english.slice(positions[index], positions[index + 1] ?? row.english.length)), ruleQuantities(translated[1].items[index]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  // The old Thuellai export flattens a four-row die table into its prose.
  // Rebuild only this exact source and verify each range and outcome separately.
  if (proof.kind === 'restore-explicit-published-wind-outcome-table') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob:thuellai:Howl of the Maddening Wind (3/day)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['1 - Act normally', '2-4 - Do nothing but babble incoherently', '5-6 - Do 1d8 damage + Str modifier to self with item in hand', '7-8 - Attack nearest target; select randomly if more than one'];
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.equal(row.english.slice(positions[0]), markers.join(' '));
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'table']);
    const cells = line => line.split('|').slice(1, -1).map(text => text.trim());
    const rows = translated[1].rows;
    assert.deepEqual(cells(rows[0]), ['Бросок', 'Результат']);
    assert.equal(rows.length, 6);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    const names = ['Действует как обычно.', 'Не делает ничего, кроме бессвязного бормотания.', 'Наносит себе 1d8 урона плюс модификатор Силы предметом в руке.', 'Атакует ближайшую цель; если их несколько, выбирает случайную.'];
    for (const [index, marker] of markers.entries()) {
      const [range, outcome] = marker.split(' - '), russian = cells(rows[index + 2]);
      assert.deepEqual(russian, [range, names[index]]);
      assert.deepEqual(ruleQuantities(range), ruleQuantities(russian[0]));
      assert.deepEqual(ruleQuantities(outcome), ruleQuantities(russian[1]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-pouch-options') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:astralsupial:Astral Pouch');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const labels = ['Ball Bearings', 'Cooking Utensils', 'Tangled Threads', 'Astral Mirror', 'Smelly Trash', 'Magic Beans'];
    const markers = labels.map((label, index) => `${index + 1} ${label} `);
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'table']);
    const cells = line => line.split('|').slice(1, -1).map(text => text.trim());
    assert.deepEqual(cells(translated[1].rows[0]), ['Бросок', 'Эффект']);
    assert.equal(translated[1].rows.length, 8);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    const names = ['Металлические шарики.', 'Кухонная утварь.', 'Спутанные нити.', 'Астральное зеркало.', 'Зловонный мусор.', 'Волшебные бобы.'];
    for (let index = 0; index < 6; index++) {
      const russian = cells(translated[1].rows[index + 2]);
      assert.equal(russian.length, 2);
      assert.equal(russian[0], String(index + 1));
      assert.ok(russian[1].startsWith(names[index]));
      assert.deepEqual(ruleQuantities(row.english.slice(positions[index] + markers[index].length, positions[index + 1] ?? row.english.length)), ruleQuantities(russian[1]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-summons') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:alpine-creeper:Cleaning Call (1/Day)');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const source = row.english.split(/\s*•\s*/);
    assert.equal(source.length, 14);
    assert.ok(source[0].endsWith('Summoned Beasts:[br/]'));
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'table']);
    const cells = line => line.split('|').slice(1, -1).map(text => text.trim());
    assert.deepEqual(cells(translated[1].rows[0]), ['Бросок', 'Призванные Звери']);
    assert.equal(translated[1].rows.length, 15);
    assert.deepEqual(ruleQuantities(source[0]), ruleQuantities(translated[0].text));
    const ranges = ['01-04','05-09','10-13','14-17','18-20','21-30','31-34','35-40','41-44','45-60','61-71','72-75','76-100'];
    for (let index = 0; index < ranges.length; index++) {
      assert.ok(source[index + 1].startsWith(ranges[index] + ': '));
      const russian = cells(translated[1].rows[index + 2]);
      assert.equal(russian.length, 2);
      assert.equal(russian[0].replace('–', '-'), ranges[index]);
      assert.deepEqual(ruleQuantities(source[index + 1].slice(ranges[index].length + 2)), ruleQuantities(russian[1]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-arm-options') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:ahu-nixta-mechanon:Utility Arm');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const markers = ['Grabbing Claw Melee Weapon Attack:', 'Sonic Disruptor Ranged Spell Attack:', 'Telekinetic Projector Mechanon fires'];
    const positions = markers.map(marker => { assert.equal(proof.rawEnglish.split(marker).length, 2); return proof.rawEnglish.indexOf(marker); });
    assert.deepEqual([...positions].sort((a,b) => a-b), positions);
    assert.equal(proof.rawEnglish.slice(0,positions[0]), 'Uses one of the following attack options:');
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), Array(4).fill('paragraph'));
    const names = ['Хватательная клешня.', 'Звуковой подавитель.', 'Телекинетический излучатель.'];
    assert.deepEqual(ruleQuantities(proof.rawEnglish.slice(0,positions[0])), ruleQuantities(translated[0].text));
    for (let index=0; index<3; index++) {
      assert.ok(translated[index+1].text.startsWith(names[index]));
      assert.deepEqual(ruleQuantities(proof.rawEnglish.slice(positions[index],positions[index+1]??proof.rawEnglish.length)),ruleQuantities(translated[index+1].text));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-inline-breaths') {
    assert.ok(new Set([
      'cc:adult-light-dragon:Breath Weapon (Recharge 5-6)',
      'cc:ancient-light-dragon:Breath Weapon (Recharge 5-6)',
      'cc:light-dragon-wyrmling:Breath Weapon (Recharge 5-6)',
      'cc:young-light-dragon:Breath Weapon (Recharge 5-6)',
    ]).has(`${row.document}:${row.slug}:${row.ability}`));
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const source = proof.rawEnglish.split('\n').map(line => line.trim()).filter(Boolean);
    const translated = parseRulesBlocks(row.russian);
    assert.equal(source.length, 3);
    assert.equal(source[0], 'The dragon uses one of the following breath weapons:');
    assert.ok(source[1].startsWith('Radiant Breath.'));
    assert.ok(source[2].startsWith('Flaring Breath.'));
    assert.deepEqual(translated.map(part => part.kind), Array(3).fill('paragraph'));
    assert.ok(translated[1].text.startsWith('Дыхание излучением.'));
    assert.ok(translated[2].text.startsWith('Слепящее дыхание.'));
    for (let index = 0; index < source.length; index++) {
      assert.deepEqual(ruleQuantities(source[index]), ruleQuantities(translated[index].text));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-limb-loss-table') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`,'tob:mahoru:Vorpal Bite');
    assert.equal(proof.sourceName,row.name);assert.equal(proof.sourceDocument,row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'),proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g,' ').trim(),row.english);
    const source=['1-2: right hand','3-4: left hand','5-6: right food','7-8: left foot','9: right forearm','10: left forearm','11: right lower leg','12: left lower leg'];
    const ranges=['1-2','3-4','5-6','7-8','9','10','11','12'];
    const limbs=['Правая кисть','Левая кисть','Правая стопа','Левая стопа','Правое предплечье','Левое предплечье','Правая голень','Левая голень'];
    const positions=source.map(marker=>{assert.equal(row.english.split(marker).length,2);return row.english.indexOf(marker)});assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
    const translated=parseRulesBlocks(row.russian);assert.deepEqual(translated.map(x=>x.kind),['paragraph','table']);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(translated[0].text));
    const cells=line=>line.split('|').slice(1,-1).map(text=>text.trim());assert.equal(translated[1].rows.length,10);assert.deepEqual(cells(translated[1].rows[0]),['Результат','Потерянная часть тела']);
    for(let i=0;i<8;i++){const rowCells=cells(translated[1].rows[i+2]);assert.deepEqual(rowCells,[ranges[i],limbs[i]]);assert.deepEqual(ruleQuantities(row.english.slice(positions[i],positions[i+1])),ruleQuantities(rowCells.join(' ')));}
    assert.ok(translated[0].text.includes('критическое попадание'));assert.ok(translated[0].text.includes('спасброске Силы Сл 14'));
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));return;
  }
  if (proof.kind === 'restore-explicit-published-teratoma-table') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob3:troll-tumor:Uncontrolled Growth');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const labels = ['New Senses', 'Many Feet', 'Adrenal Overdrive', 'Clinging Limbs', 'Echo Chambers', 'New Pain Nerves'];
    const russian = ['Новые чувства', 'Множество ног', 'Адреналиновый всплеск', 'Цепкие конечности', 'Резонирующие полости', 'Новые болевые нервы'];
    const markers = labels.map((label, index) => `${index + 1} ${label}:`);
    const positions = markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    assert.ok(row.english.slice(0, positions[0]).endsWith('Teratomas (d6):'));
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'table']);
    const cells = line => line.split('|').slice(1, -1).map(text => text.trim());
    assert.deepEqual(cells(translated[1].rows[0]), ['Результат', 'Тератома']);
    assert.equal(translated[1].rows.length, 8);
    assert.deepEqual(ruleQuantities(row.english.slice(0, positions[0])), ruleQuantities(translated[0].text));
    for (let index = 0; index < 6; index++) {
      const original = row.english.slice(positions[index] + markers[index].length, positions[index + 1] ?? row.english.length);
      const target = cells(translated[1].rows[index + 2]);
      assert.equal(target.length, 2);
      assert.equal(target[0], String(index + 1));
      assert.ok(target[1].startsWith(russian[index] + '.'));
      assert.deepEqual(ruleQuantities(original), ruleQuantities(target[1]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-disease-stages') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, "cc:spawn-of-chernobog:Night's Blood");
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const source = proof.rawEnglish.split(/\n# /).map(text => text.trim());
    const translated = parseRulesBlocks(row.russian);
    assert.equal(source.length, 6);
    assert.deepEqual(translated.map(part => part.kind), ['paragraph', 'list']);
    assert.equal(translated[1].items.length, 5);
    assert.deepEqual(ruleQuantities(source[0]), ruleQuantities(translated[0].text));
    const stages = [
      ["The creature can't speak", 'теряет способность говорить'],
      ["The creature's eyes turn a deep red", 'Глаза существа становятся тёмно-красными'],
      ['The creature secretes black oil', 'Кожа существа выделяет чёрное масло'],
      ["The creature's veins turn black", 'Вены существа чернеют'],
      ['When the blackened veins reach its head', 'Когда после последнего продолжительного отдыха'],
    ];
    for (const [index, [english, russian]] of stages.entries()) {
      assert.ok(source[index + 1].startsWith(english));
      assert.ok(translated[1].items[index].includes(russian), 'Every stage remains in its published order');
      assert.deepEqual(ruleQuantities(source[index + 1]), ruleQuantities(translated[1].items[index]));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
    return;
  }
  if (proof.kind === 'restore-explicit-published-mutation-table') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob:rift-swine:Chaos mutations');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const source = parseRulesBlocks(proof.rawEnglish), target = parseRulesBlocks(row.russian);
    assert.deepEqual(source.map(part => part.kind), Array(7).fill('paragraph'));
    assert.deepEqual(target.map(part => part.kind), ['paragraph', 'table']);
    assert.equal(source[0].text, '50% of rift swine have additional mutant features. Choose or roll on the table below.');
    const labels = ['Acid Boils', 'Tentacular Tongue', 'Covered in Slime', 'Acid Saliva', 'Poison Spit', 'Roll Twice'];
    const russianLabels = ['Кислотные нарывы', 'Язык-щупальце', 'Покрытие слизью', 'Кислотная слюна', 'Ядовитый плевок', 'Бросьте дважды'];
    const cells = line => line.split('|').slice(1, -1).map(value => value.trim());
    const rows = target[1].rows;
    assert.equal(rows.length, 8);
    assert.deepEqual(cells(rows[0]), ['Бросок', 'Мутация и эффект']);
    assert.deepEqual(ruleQuantities(target[0].text), ruleQuantities(source[0].text));
    for (let index = 0; index < 6; index++) {
      const prefix = `${index + 1} - `, original = source[index + 1].text;
      assert.ok(original.startsWith(prefix + labels[index]));
      const translated = cells(rows[index + 2]);
      assert.equal(translated.length, 2);
      assert.equal(translated[0], String(index + 1));
      assert.ok(translated[1].startsWith(russianLabels[index]), 'Every explicit mutation outcome is retained');
      assert.deepEqual(ruleQuantities(translated[1]), ruleQuantities(original.slice(prefix.length)));
    }
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(proof.rawEnglish));
    return;
  }
  // This older publication exports its four outcome rows as paragraphs. Only
  // this exact source may restore those explicit cells as a Markdown table.
  if (proof.kind === 'restore-explicit-published-outcome-table') {
    assert.equal(`${row.document}:${row.slug}:${row.ability}`, 'tob:ghoul-darakhul:Darakhul Fever');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const source = parseRulesBlocks(proof.rawEnglish), target = parseRulesBlocks(row.russian);
    assert.deepEqual(source.map(part => part.kind), ['paragraph', 'paragraph', 'paragraph', 'paragraph', 'paragraph']);
    assert.deepEqual(target.map(part => part.kind), ['paragraph', 'table']);
    assert.ok(source[0].text.endsWith('Adjustment Table Roll Result:'));
    const english = [['1-9', 'None; victim is simply dead'], ['10-16', 'Ghoul'], ['17-20', 'Ghast'], ['21+', 'Darakhul']];
    assert.deepEqual(source.slice(1).map(part => part.text), english.map(cells => cells.join(' ')));
    const cells = line => line.split('|').slice(1, -1).map(value => value.trim());
    const rows = target[1].rows;
    assert.equal(rows.length, 6);
    assert.deepEqual(cells(rows[0]), ['Бросок', 'Результат']);
    assert.deepEqual(rows.slice(2).map(cells), [['1-9', 'Нет; жертва просто мертва.'], ['10-16', 'Упырь'], ['17-20', 'Вурдалак'], ['21+', 'Даракхул']]);
    for (const [index, original] of english.entries()) for (const [column, value] of original.entries()) assert.deepEqual(ruleQuantities(cells(rows[index + 2])[column]), ruleQuantities(value));
    assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(proof.rawEnglish));
    return;
  }
  if (proof.kind === 'restore-explicit-published-fate-tables') {
    const sources = new Map([
      ['tob:fate-eater:Spectral Bite', {
        markers: ['1- Seeing the Alternates:', '2- Untied from the Loom:', '3- Shifting Memories:', '4- Not So Fast:', '5- Lost Potential:', '6- Took the Lesser Path:'],
        names: ['Видение иных возможностей.', 'Вырванная нить.', 'Изменённые воспоминания.', 'Не так быстро.', 'Утраченный потенциал.', 'Менее удачный путь.'],
        kinds: ['paragraph', 'table', 'paragraph'], ending: ' effects 3-6 are permanent',
      }],
      ['tob-2023:fateeater-tob1-2023:Alter Fate (Recharge 5-6)', {
        markers: ['1. Forgotten Training.', '2. Lost Potential.', '3. Seeing the Alternates.', '4. Shifting Memories.', '5. Took the Lesser Path.', '6. Untied from the Loop.'],
        names: ['Забытая подготовка.', 'Утраченный потенциал.', 'Видение иных возможностей.', 'Изменённые воспоминания.', 'Менее удачный путь.', 'Разрыв петли.'],
        kinds: ['paragraph', 'paragraph', 'table'],
      }],
    ]);
    const identity = `${row.document}:${row.slug}:${row.ability}`, source = sources.get(identity);
    assert.ok(source, 'Only the two reviewed source-qualified Fate Eater tables can use this restoration');
    assert.equal(proof.sourceName, row.name);
    assert.equal(proof.sourceDocument, row.sourceTitle);
    assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
    assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
    const positions = source.markers.map(marker => { assert.equal(row.english.split(marker).length, 2); return row.english.indexOf(marker); });
    assert.deepEqual([...positions].sort((a,b) => a-b), positions);
    const ending = source.ending ? row.english.indexOf(source.ending) : row.english.length;
    if (source.ending) { assert.equal(row.english.split(source.ending).length, 2); assert.ok(ending > positions[5]); }
    const translated = parseRulesBlocks(row.russian);
    assert.deepEqual(translated.map(part => part.kind), source.kinds);
    const tableIndex = source.kinds.indexOf('table'), table = translated[tableIndex];
    const cells = line => line.split('|').slice(1,-1).map(text => text.trim());
    assert.equal(table.rows.length, 8);
    assert.ok(table.rows.every(line => cells(line).length === 2 && cells(line).every(Boolean)));
    assert.deepEqual(cells(table.rows[0]), ['Бросок', 'Эффект']);
    assert.deepEqual(ruleQuantities(row.english.slice(0,positions[0])),ruleQuantities(translated.slice(0,tableIndex).map(part => part.text).join(' ')));
    for (let index=0;index<6;index++) {
      const russian = cells(table.rows[index+2]);
      assert.equal(russian[0], String(index+1));
      assert.ok(russian[1].startsWith(source.names[index]));
      assert.deepEqual(ruleQuantities(row.english.slice(positions[index]+source.markers[index].length,positions[index+1]??ending)),ruleQuantities(russian[1]));
    }
    if (source.ending) assert.deepEqual(ruleQuantities(row.english.slice(ending)),ruleQuantities(translated[tableIndex+1].text));
    assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
    return;
  }
  const allowed = {
    'tob2:psychic-vampire:Psychic Assault': ['paragraph', 'table'],
    'tob-2023:fetalsavant-tob1-2023:Soul Exchange (Recharge 6)': ['paragraph', 'paragraph'],
    'cc:elophar:Possessed by Ancestors': ['paragraph', 'table'],
    'tob2:eonic-savant:Past and Future, Present': ['paragraph', 'list'],
    'blackflag:erinyes_bf:Disciplined Fighter': ['paragraph', 'list'],
    'cc:giant-shark-bowl:Engulf': ['paragraph', 'paragraph', 'paragraph', 'paragraph'],
    "tob:hraesvelgr-the-corpse-swallower:Hraesvelgr's Lair": ['paragraph', 'list', 'list', 'list'],
    'tob:hraesvelgr-the-corpse-swallower:Regional Effects': ['paragraph', 'list', 'list', 'list', 'paragraph'],
    'blackflag:iron_golem_bf:Warrior Stance': ['paragraph', 'list'],
    'tob2:keelbreaker-crab:Wail': ['paragraph', 'table'],
    'blackflag:knight_bf:Chivalrous Presence': ['paragraph', 'list'],
    "tob:koschei:Koschei's Lair Actions": ['paragraph', 'list', 'list', 'list'],
    'tob:koschei:Regional Effects': ['paragraph', 'list', 'list', 'list', 'paragraph'],
    'tob2:luck-leech:Turn Luck': ['paragraph', 'list'],
    "tob2:mountain-dryad:Mountain's Aspect": ['paragraph', 'list'],
    'cc:necrotic-tick:Blood Drain': ['paragraph', 'paragraph'],
    'tob2:peat-mammoth:Engulf': ['paragraph', 'paragraph', 'paragraph', 'paragraph'],
    'cc:oth:Multiple Roles': ['paragraph', 'list', 'paragraph', 'list'],
    'cc:sammael:Sacred Duty': ['paragraph', 'list'],
    'cc:sooze:Multiple Roles': ['paragraph', 'list'],
    'tob:spectral-guardian:Variant: Arcane Guardian': Array(7).fill('paragraph'),
    'tob:tosculi-hive-queen:Hive Queen Lair': ['paragraph', 'list', 'list', 'list', 'paragraph'],
    'tob:tosculi-hive-queen:Regional Effects': ['paragraph', 'list', 'list', 'paragraph'],
    'cc:vampire-patrician:Misty Escape': Array(3).fill('paragraph'),
    'cc:vampire-priestess:Misty Escape': Array(3).fill('paragraph'),
    'tob2:alchemical-skunk:Alchemical Spray': ['paragraph', 'list'],
    'blackflag:androsphinx_bf:Roar': ['paragraph', 'list'],
    'tob2:anzu:Breath Weapons (Recharge 5-6)': ['paragraph', 'list'],
    'menagerie:archpriest-a5e:Divine Word (7th-Level; V)': ['paragraph', 'list', 'paragraph'],
    'tob:aridni:Slaver Arrows': Array(5).fill('paragraph'),
    'tob3:akkorokamui:Spellcasting': Array(4).fill('paragraph'),
    'tob2:garlicle:Cloves of Fate (Recharge 4-6)': ['paragraph', 'table'],
    'tob2:ghillie-dubh:Forest Knowledge (Recharge 6)': ['paragraph', 'list'],
    'blackflag:glabrezu_bf:Manipulating Whispers': ['paragraph', 'list'],
    'tob2:graveyard-dragon:Breath Weapon (Recharge 5-6)': ['paragraph', 'list'],
  };
  const identity = `${row.document}:${row.slug}:${row.ability}`;
  assert.ok(Object.hasOwn(allowed, identity), `An explicit same-publication source-format review is required: ${identity}`);
  assert.equal(proof.kind, 'restore-exact-published-source-linebreaks');
  assert.equal(proof.sourceName, row.name);
  assert.equal(proof.sourceDocument, row.sourceTitle);
  assert.equal(createHash('sha256').update(proof.rawEnglish).digest('hex'), proof.rawSha256);
  assert.equal(proof.rawEnglish.replace(/\s+/g, ' ').trim(), row.english);
  const before = parseRulesBlocks(proof.rawEnglish), after = parseRulesBlocks(row.russian);
  assert.deepEqual(before.map(value => value.kind), allowed[identity]);
  assert.deepEqual(after.map(value => value.kind), allowed[identity]);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(proof.rawEnglish));
  const cells = line => line.split('|').slice(1, -1).map(value => value.trim());
  for (const [index, original] of before.entries()) {
    const translated = after[index];
    if (original.kind === 'table') {
      assert.equal(translated.rows.length, original.rows.length);
      assert.deepEqual(original.rows.map(value => cells(value).length), translated.rows.map(value => cells(value).length));
      for (let j = 0; j < original.rows.length; j++) for (const [column, value] of cells(original.rows[j]).entries()) {
        const target = cells(translated.rows[j])[column];
        assert.ok(target, 'No published table cell can disappear');
        assert.deepEqual(ruleQuantities(target), ruleQuantities(value));
      }
      const expectedOutcomes = {
        'tob2:psychic-vampire:Psychic Assault': ['1', '2', '3', '4'],
        'cc:elophar:Possessed by Ancestors': ['1', '2', '3', '4', '5', '6'],
        'tob2:keelbreaker-crab:Wail': ['1-2', '3-4', '5-6'],
        'tob2:garlicle:Cloves of Fate (Recharge 4-6)': ['0', '1', '2', '3', '4', '5'],
      };
      assert.ok(Object.hasOwn(expectedOutcomes, identity), 'Every published table has explicit reviewed outcome indices');
      assert.deepEqual(translated.rows.slice(2).map(value => cells(value)[0]), expectedOutcomes[identity]);
    }
    if (original.kind === 'list') {
      assert.equal(translated.items.length, original.items.length);
      for (const [position, value] of original.items.entries()) assert.deepEqual(ruleQuantities(translated.items[position]), ruleQuantities(value));
    }
  }
}
