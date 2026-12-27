// 분쇄도 단계, µm, 다른 그라인더 환산.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert');
require('../src/grind.js');
const G = globalThis.BrewGrind;

test('단계와 µm를 오간다', () => {
  assert.deepEqual([1, 58, 66, 80].map(G.toMicron), [180, 808, 896, 1050]);
  for (let c = 1; c <= 80; c++) assert.equal(G.fromMicron(G.toMicron(c)).click, c);
  assert.deepEqual(G.fromMicron(800), { um: 800, click: 57, out: '' });
});
test('갈 수 없는 굵기는 끝 단계와 방향을 알린다', () => {
  assert.deepEqual([G.fromMicron(100).click, G.fromMicron(100).out], [1, 'fine']);
  assert.deepEqual([G.fromMicron(1400).click, G.fromMicron(1400).out], [80, 'coarse']);
  for (const v of ['', 0, -5, 'abc', NaN]) assert.equal(G.fromMicron(v), null);
});
test('다른 그라인더 눈금을 bleUI 기준값과 같게 바꾼다', () => {
  const same = { c40: [[10, 21], [16, 37], [20, 48], [24, 59], [26, 65], [30, 75]], ek43: [[8, 39], [10, 50], [11, 55], [13, 66], [14, 72]], ode2: [[1, 19], [3, 43], [5, 66], [6, 78]] };
  for (const [key, rows] of Object.entries(same)) for (const [v, click] of rows) assert.ok(Math.abs(G.convert(key, v).click - click) <= 1, `${key} ${v}: ${G.convert(key, v).click}`);
  assert.equal(G.convert('c40red', 48).click, G.convert('c40', 24).click);
  assert.equal(G.convert('c40', 41), null); assert.equal(G.convert('c40', ''), null);
});
test('xBloom 단계를 다른 그라인더로 되돌리고 없는 눈금은 비운다', () => {
  assert.equal(G.settingFor('c40', 59), 24); assert.ok(Math.abs(G.settingFor('ek43', 66) - 13) <= 0.1);
  assert.equal(G.settingFor('ode2', 5), null);
});
test('구간은 1부터 80까지 빈틈없이 이어진다', () => {
  assert.equal(G.ZONES[0].from, 1); assert.equal(G.ZONES.at(-1).to, 80);
  assert.equal(G.zone(58).name, '핸드드립'); assert.equal(G.zone(15).name, '에스프레소'); assert.equal(G.zone(16).name, '모카포트');
});
