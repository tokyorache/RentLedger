import test from 'node:test';
import assert from 'node:assert/strict';
import { matchGameList, normalizeGameTitle, splitGameList } from '../prototypes/payback/payback-import.js';

const catalog = [
  { id: '1', name: 'No Rest for the Wicked', platform: 'steam' },
  { id: '2', name: 'Nioh 3', platform: 'steam' },
  { id: '3', name: 'Hogwarts Legacy', platform: 'steam' },
  { id: '4', name: 'Counter-Strike 2', platform: 'steam' },
  { id: '5', name: 'Grand Theft Auto V', platform: 'steam' },
  { id: '6', name: 'The Witcher 3 Wild Hunt', platform: 'steam' },
  { id: '7', name: 'PUBG BATTLEGROUNDS', platform: 'steam' },
  { id: '8', name: 'Hogwarts Legacy DLC Dark Arts Pack', platform: 'steam' },
];

test('import: нормализация снимает регистр, пунктуацию и ё', () => {
  assert.equal(normalizeGameTitle('  Ёлки-Палки: THE GAME! '), 'елки палки the game');
});

test('import: строки, нумерация, маркеры и разделители разбираются', () => {
  assert.deepEqual(splitGameList('1. No Rest for the Wicked\n• Nioh 3 (Steam), Hogwarts Legacy;\n- Counter-Strike 2\nNioh 3 — Steam'), ['No Rest for the Wicked', 'Nioh 3', 'Hogwarts Legacy', 'Counter-Strike 2', 'Nioh 3']);
});

test('import: точные названия, алиасы и популярные сокращения находятся', () => {
  const r = matchGameList('No Rest for the Wicked, Nioh 3\nGTA V, PUBG, cs2', catalog);
  assert.deepEqual(r.matches.map(row => row.game.id), ['1', '2', '5', '7', '4']);
  assert.equal(r.unmatched.length, 0);
});

test('import: неточное название с опечаткой сопоставляется, если совпадение уверенное', () => {
  const r = matchGameList('No Rest for the Wickd', catalog);
  assert.deepEqual(r.matches.map(row => row.game.name), ['No Rest for the Wicked']);
});

test('import: неизвестные названия возвращаются отдельно и не добавляются', () => {
  const r = matchGameList('Неизвестная игра 2027\nHogwarts Legacy', catalog);
  assert.deepEqual(r.matches.map(row => row.game.id), ['3']);
  assert.equal(r.unmatched[0].input, 'Неизвестная игра 2027');
});

test('import: дополнение к короткому названию не даёт ложного совпадения', () => {
  const r = matchGameList('Hogwarts Legacy DLC Dark Arts Pack', catalog);
  assert.deepEqual(r.matches.map(row => row.game.id), ['8']);
});

test('import: повторяющиеся названия и алиасы не дублируют игру', () => {
  const r = matchGameList('Nioh 3\nnioh 3\nGTA V\nGrand Theft Auto V', catalog);
  assert.deepEqual(r.matches.map(row => row.game.id), ['2', '5']);
  assert.equal(r.duplicates, 2);
});
