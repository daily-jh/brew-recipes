// 컵 노트를 맛 갈래로 풀기.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert');
require('../src/logic.js'); require('../src/journal.js'); require('../src/flavor.js');
const F = globalThis.BrewFlavor, J = globalThis.BrewJournal, key = w => { const f = F.family(w); return f && f.key; };

test('노트를 알맞은 갈래로 나눈다', () => {
  const want = { '밀크 초콜릿': 'milkchoco', '다크 초콜릿': 'choco', '말린 과일': 'dried', '가벼운 산미': 'acid', '부드러운 단맛': 'sweet', '스위트 오렌지': 'citrus', '달콤한 자몽': 'citrus', '오렌지 블라썸': 'flower', '청사과': 'pome', '배': 'pome', '얼그레이 티': 'tea', 'Dried Fruits': 'dried', 'milk chocolate': 'milkchoco', '스무스': 'body' };
  for (const [w, k] of Object.entries(want)) assert.equal(key(w), k, w);
  for (const w of ['중배전', '티라미수', '', '알 수 없음']) assert.equal(key(w), null, w);
});
test('쉼표로 나누고 겹친 노트는 한 번만 남긴다', () => {
  assert.deepEqual(F.parse('밀크 초콜릿, 말린 과일 ,밀크초콜릿, ').map(n => n.word), ['밀크 초콜릿', '말린 과일']);
  assert.deepEqual(F.parse(undefined), []);
});
test('세기는 적힌 칸 수 그대로 두고 이상한 값은 버린다', () => {
  assert.deepEqual(F.level('2/4'), { n: 2, of: 4 });
  for (const v of ['5/4', '2', '', null, '1/99']) assert.equal(F.level(v), null);
  assert.deepEqual(J.makeAbout({ from: 'photo', notes: 'a', body: ' 2 / 4', acidity: '9/4' }), { from: 'photo', origin: '', notes: 'a', body: '2/4', acidity: '' });
});
test('다시 읽은 답에 빠진 값이 있어도 알던 것은 남는다', () => {
  const old = J.makeAbout({ from: 'user', notes: '꿀', body: '2/4' });
  assert.deepEqual(J.mergeAbout(old, J.makeAbout({ from: 'photo', notes: '', acidity: '1/4' })), { from: 'photo', origin: '', notes: '꿀', body: '2/4', acidity: '1/4' });
  assert.equal(J.mergeAbout(old, null), old); assert.equal(J.mergeAbout(undefined, null), null);
});
test('맛을 표시한 잔만 세고, 기록을 옮겨도 남는다', () => {
  const rows = [{ beanId: 'a', felt: ['밀크 초콜릿'] }, { beanId: 'a', felt: [] }, { beanId: 'a' }, { beanId: 'b', felt: ['꿀'] }];
  assert.deepEqual(F.felt(rows, 'a'), { cups: 1, count: { '밀크 초콜릿': 1 } });
  assert.equal(F.mine(rows).length, 2);
  assert.deepEqual(J.makeBrew({ id: '1', felt: ['꿀', '꿀', ''] }).felt, ['꿀']);
});
