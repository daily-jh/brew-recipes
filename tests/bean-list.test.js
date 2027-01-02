// 매주 쌓는 원두 목록(src/bean-list.json)의 모양과 순서.  사용법: node --test tests/bean-list.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
require('../src/logic.js'); require('../src/journal.js'); require('../src/bean-list.js');
const W = globalThis.BrewBeanList, J = globalThis.BrewJournal, rules = { roasts: J.ROASTS, processes: J.PROCESSES };
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/bean-list.json'), 'utf8'));
const one = (o = {}) => ({ name: '구지', shop: '가게', roast: '', process: '', origin: '', notes: '', packs: [{ g: 200, won: 10000 }], seen: '2027-01-01', checked: '2027-01-01', source: '공식몰', url: '', gone: '', was: [], ...o });
const list = (...beans) => ({ updated: '2027-01-05', log: [], beans });

test('지금 목록이 약속한 모양이다', () => assert.deepEqual(W.problems(DATA, rules), []));
test('어긋난 목록을 짚어 낸다', () => {
  const bad = o => W.problems(list(one(o)), rules).length;
  assert.equal(bad({}), 0);
  for (const o of [{ memo: '내 기록' }, { url: 'javascript:alert(1)' }, { url: 'http://a.kr/' }, { packs: [] }, { packs: [{ g: 200, won: 0 }] }, { roast: '중배전' }, { process: '수세식' }, { seen: '2027-1-5' }, { checked: '2027-01-06' }, { name: '<b>' }, { shop: '' }, { was: [{ on: '어제', g: 200, from: 1, to: 2 }] }]) assert.ok(bad(o) > 0, JSON.stringify(o));
  assert.ok(W.problems(list(one(), one()), rules).length); assert.ok(W.problems({}, rules).length); assert.ok(W.problems(list(), rules).length);
});
test('한 잔 값은 가장 싼 봉투로 센다', () => assert.equal(W.cup(one({ packs: [{ g: 200, won: 10000 }, { g: 500, won: 20000 }] })), 600));
test('마지막으로 고친 날에 달라진 것만 표시한다', () => {
  const old = one(), fresh = one({ name: '새것', seen: '2027-01-05' }), was = (from, to, on = '2027-01-05') => one({ name: `${from}`, was: [{ on, g: 200, from, to }] });
  const d = list(old, fresh);
  assert.equal(W.state(old, d), ''); assert.equal(W.state(fresh, d), 'new'); assert.equal(W.state(fresh, list(fresh)), '');
  assert.equal(W.state(was(12000, 10000), d), 'down'); assert.equal(W.state(was(9000, 10000), d), 'up'); assert.equal(W.state(was(12000, 10000, '2027-01-02'), d), '');
  assert.equal(W.state(one({ gone: '2027-01-05' }), d), 'gone');
});
test('품절은 뒤로, 나머지는 고른 순서로 놓는다', () => {
  const a = one({ name: 'a', gone: '2027-01-05', packs: [{ g: 200, won: 5000 }] }), b = one({ name: 'b' }), c = one({ name: 'c', packs: [{ g: 200, won: 12000 }], seen: '2027-01-05' });
  const names = (how, near) => W.order(list(c, a, b), how, near).map(x => x.name).join('');
  assert.equal(names('cheap'), 'bca'); assert.equal(names('fresh'), 'cba'); assert.equal(names('taste', x => x.name === 'c' ? 1 : 0), 'cba');
});
