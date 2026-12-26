const test = require('node:test'), assert = require('node:assert');
require('../src/logic.js'); require('../src/journal.js'); require('../src/live.js');
const J = globalThis.BrewJournal, L = globalThis.BrewLive;
const NOW = new Date(2026, 11, 27, 9, 0).getTime(), D = J.DAY, iso = n => new Date(NOW - n * D).toISOString();
const brew = o => ({ at: iso(0), dose: 15, beanId: 'a', slug: 's', grind: 60, taste: null, again: false, ...o });
const ymd = n => { const d = new Date(NOW - n * D); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const grindAfter = (...rows) => J.nextGrind(rows.map(([grind, taste], i) => brew({ at: iso(rows.length - i), grind, taste })), 'a', 's');

test('볶은 날에서 쉬는 중, 좋은 때, 늦음을 가른다', () => {
  assert.deepEqual(J.freshness({ roast: '라이트', roastedOn: ymd(3) }, NOW), { key: 'resting', age: 3, wait: 4 });
  assert.equal(J.freshness({ roast: '라이트', roastedOn: ymd(7) }, NOW).key, 'best');
  assert.equal(J.freshness({ roast: '라이트', roastedOn: ymd(30) }, NOW).key, 'late');
  assert.equal(J.freshness({ roast: '라이트', roastedOn: '' }, NOW).key, 'unknown');
});

test('떨어질 날에서 배송과 쉬는 기간을 겹쳐 빼 주문할 날을 정한다', () => {
  const bean = { id: 'a', left: 300, grams: 300, roast: '라이트', boughtAt: iso(1) };
  const s = J.supply([bean], [], NOW);
  assert.equal(s.guessed, true); assert.equal(s.cups, 20); assert.equal(s.lead, 8); assert.equal(s.wait, 12); assert.equal(s.key, 'ok');
  assert.equal(J.supply([{ ...bean, left: 150 }], [], NOW).key, 'soon');
  assert.equal(J.supply([{ ...bean, left: 60 }], [], NOW).key, 'now');
  assert.equal(J.supply([{ ...bean, left: 5 }], [], NOW).key, 'empty');
  assert.equal(J.supply([], [], NOW).key, 'none');
  assert.equal(J.supply([bean], [], NOW, { shipDays: 10 }).lead, 11);
});

test('기록이 쌓이면 실제로 쓴 양으로 센다', () => {
  const brews = [0, 0, 1, 1, 2, 2, 3, 3].map(n => brew({ at: iso(n) }));
  assert.deepEqual(J.pace(brews, NOW), { perDay: 30, guessed: false });
});

test('시면 가늘게, 쓰면 굵게, 양쪽을 알면 그 사이로 좁힌다', () => {
  assert.equal(J.nextGrind([], 'a', 's'), null);
  assert.equal(grindAfter([60, -1]).grind, 57);
  assert.equal(grindAfter([60, 2]).grind, 65);
  assert.deepEqual([grindAfter([60, -1], [54, 1]).grind, grindAfter([60, -1], [54, 1]).how], [57, 'between']);
  assert.equal(grindAfter([60, -1], [57, 0]).how, 'keep');
  assert.deepEqual([grindAfter([57, 0], [60, -1]).grind, grindAfter([57, 0], [60, -1]).how], [57, 'back']);
  assert.equal(grindAfter([58, -1], [57, 1]).how, 'limit');
  assert.equal(grindAfter([2, -2]).grind, 1);
  assert.equal(grindAfter([57, 0], [57, -1]).grind, 54, '같은 값이 시어졌으면 다시 움직인다');
});

test('완성 시각은 잰 기록의 가운데 값만큼 앞당겨 시작한다', () => {
  assert.equal(J.overhead([]).seconds, 90);
  const done = s => brew({ status: 'done', planned: 120, seconds: s });
  assert.deepEqual(J.overhead([done(200), done(180), done(400)]), { seconds: 80, measured: 3 });
  assert.equal(new Date(J.startFor(new Date(2026, 11, 28, 7, 0).getTime(), 134, 90)).getMinutes(), 56);
});

test('다시 살 순서는 만족한 잔이 많은 원두가 먼저다', () => {
  const beans = [{ id: 'a', name: '가', shop: 'x', boughtAt: iso(9) }, { id: 'b', name: '나', shop: 'x', boughtAt: iso(3) }];
  const brews = [brew({ taste: 0 }), brew({ taste: 0 }), brew({ beanId: 'b', taste: 2 }), brew({ beanId: 'b', taste: -1 })];
  assert.deepEqual(J.rank(beans, brews).map(x => x.bean.name), ['가', '나']);
  assert.equal(J.cupPrice({ price: 20000, grams: 200 }, 15), 1500);
});

test('다른 기기의 기록을 합쳐도 있던 것은 남고 두 번 세지 않는다', () => {
  const bean = J.makeBean({ id: 'a', name: '가', grams: 200, url: 'javascript:alert(1)' }, 'a', iso(5));
  assert.equal(bean.url, '');
  const b1 = J.makeBrew(brew({ id: '1' })), b2 = J.makeBrew(brew({ id: '2' }));
  const out = J.merge({ beans: [bean], brews: [b1] }, J.exportText({ beans: [bean], brews: [b1, b2] }), iso(0));
  assert.deepEqual([out.beans.length, out.brews.length, out.addedBrews, out.beans[0].left], [1, 2, 1, 185]);
  assert.throws(() => J.merge({ beans: [], brews: [] }, '{}', iso(0)), /형식/);
});

const pours = [{ volume: 40, flowRate: 4, pausing: 30 }, { volume: 100, flowRate: 4, pausing: 0 }];
const T = (waterGrams, weightGrams, stateKey = 'brewing') => ({ waterGrams, weightGrams, stateKey, busy: stateKey === 'brewing', supplyIssue: '' });
const run = () => L.createTracker({ pours, dose: 15, startedAt: 0 });

test('분쇄, 붓기, 쉬기, 배수를 저울로 가려낸다', () => {
  const t = run();
  t.push(T(null, null), 1000); assert.equal(t.view(1000).phase, 'prep');
  t.push(T(20, 0), 20000); assert.deepEqual([t.view(20000).phase, t.view(20000).poured], ['pour', 20]);
  t.push(T(40, 5), 25000); assert.deepEqual([t.view(35000).phase, t.view(35000).left], ['rest', 20]);
  t.push(T(90, 40), 60000); assert.deepEqual([t.view(60000).phase, t.view(60000).index], ['pour', 1]);
  t.push(T(140, 90), 70000); assert.equal(t.view(70000).phase, 'drain');
  t.push(T(140, 108), 74000); t.push(T(140, 108), 79000); assert.equal(t.view(79000).status, 'running');
  t.push(T(140, 108.1), 80000); assert.equal(t.view(80000).status, 'done');
});

test('쉬는 동안 컵 무게가 멈춰도 끝으로 보지 않는다', () => {
  const t = run(); t.push(T(40, 10), 1000); t.push(T(40, 10), 30000);
  assert.equal(t.view(30000).status, 'running');
});

test('추출 전의 준비됨 신호를 완료로 읽지 않고, 중간에 멈추면 중단으로 남긴다', () => {
  const t = run(); t.push(T(null, 0, 'ready'), 1000); assert.equal(t.view(1000).status, 'running');
  t.push(T(30, 0), 9000); t.push(T(30, 0, 'idle'), 10000); assert.equal(t.view(10000).status, 'stopped');
});

test('저울 값이 없는 머신도 상태 신호로 끝난다', () => {
  const t = run(); t.push(T(null, null), 2000); t.push(T(null, null, 'complete'), 90000);
  assert.equal(t.view(90000).status, 'done');
});

test('연습 재생이 계획한 물량으로 끝난다', () => {
  const t = run(); for (let s = 0; s < 120; s++) t.push(L.rehearse(pours, 15, s), s * 1000 + 1);
  assert.equal(t.view(120000).status, 'done'); assert.equal(t.view(120000).water, 140);
});
