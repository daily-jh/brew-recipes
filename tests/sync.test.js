const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/journal.js');
const { sync } = globalThis.BrewJournal;
const a = { id: 'a', left: 200 }, b = { id: 'b', left: 200 }, c = { id: 'c', left: 200 };
const ids = list => list.map(x => x.id).sort().join('');

test('먼저 열어 둔 탭에서 저장해도 다른 탭에서 넣은 원두가 남는다', () => {
  assert.equal(ids(sync([], [a], [b])), 'ab');
  assert.equal(ids(sync([a], [a], [b, a])), 'ab');
});
test('이 탭에서 지운 것과 다른 탭에서 지운 것은 되살아나지 않는다', () => {
  assert.equal(ids(sync([a, b], [a], [a, b])), 'a');
  assert.equal(ids(sync([a, b], [a, b], [a])), 'a');
});
test('한쪽만 고친 것은 고친 쪽을 남기고, 둘 다 고쳤으면 지금 탭을 따른다', () => {
  const used = { ...a, left: 184 }, mine = { ...a, left: 168 };
  assert.deepEqual(sync([a], [a], [used]), [used]);
  assert.deepEqual(sync([a], [mine], [a]), [mine]);
  assert.deepEqual(sync([a], [mine], [used]), [mine]);
});
test('저장값이 통째로 사라졌으면 이 탭에 남은 것을 지킨다', () => {
  assert.deepEqual(sync([a, b, c], [a, b, c], null), [a, b, c]);
});
