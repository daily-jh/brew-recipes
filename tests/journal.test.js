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

test('저울이 잠깐 튀어도 단계와 물량이 앞서가지 않는다', () => {
  const t = run();
  for (let s = 0; s <= 5; s++) t.push(T(s * 4, 0), s * 1000 + 1000);
  t.push(T(480, 900), 6500); t.push(T(22, 1), 7000);
  assert.deepEqual([t.view(7000).phase, t.view(7000).water, t.view(7000).cup, t.view(7000).peak < 5], ['pour', 22, 1, true]);
});

test('컵을 다시 올려놓은 무게는 이어지면 받는다', () => {
  const t = run(); t.push(T(40, 20), 1000); t.push(T(40, 0), 2000);
  t.push(T(40, 220), 3000); assert.equal(t.view(3000).cup, 0);
  t.push(T(40, 220), 6100); assert.equal(t.view(6100).cup, 220);
});

test('연습 재생이 계획한 물량으로 끝난다', () => {
  const t = run(); for (let s = 0; s < 120; s++) t.push(L.rehearse(pours, 15, s), s * 1000 + 1);
  assert.equal(t.view(120000).status, 'done'); assert.equal(t.view(120000).water, 140);
});

test('AI 답과 사진에서 복사한 글자로 봉투를 읽고, 모르는 칸은 비워 둔다', () => {
  assert.deepEqual(J.parseBag('여기 있어요\n```json\n{"name":"게이샤","shop":"모모스커피","grams":"200g","roastedOn":"2026-12-20","roast":"라이트","process":"워시드","price":""}\n```', [], NOW),
    { name: '게이샤', shop: '모모스커피', grams: 200, roastedOn: '2026-12-20', roast: '라이트', process: '워시드' });
  assert.deepEqual(J.parseBag('FRITZ\n에티오피아 구지 내추럴\n중배전\n로스팅 일자\n2026.12.18\n소비기한 2027.12.17\n내용량 250g', ['프릳츠'], NOW),
    { name: '에티오피아 구지 내추럴', grams: 250, roastedOn: '2026-12-18', roast: '미디엄', process: '내추럴' });
  assert.equal(J.parseBag('소비기한 2027.12.17', [], NOW).roastedOn, undefined, '소비기한은 볶은 날이 아니다');
  assert.equal(J.parseBag('{"roastedOn":"2027-02-01"}', [], NOW).roastedOn, undefined);
  assert.equal(J.parseBag('로스팅 12/20', [], NOW).roastedOn, '2026-12-20');
  assert.deepEqual(J.parseBag('안녕하세요', [], NOW), {});
});

test('물줄기 진단은 견줄 잔이 둘 있을 때만 판단한다', () => {
  const b = (id, n, drain, cup = 210) => brew({ id, at: iso(n), status: 'done', water: 240, dose: 15, cup, trace: [[0, 0, 0], [100, 240, 150], [100 + drain, 240, cup], [106 + drain, 240, cup]] });
  assert.equal(J.diagnose(b('c', 0, 20), [b('a', 2, 20)]).need, 1);
  const past = [b('a', 2, 20), b('d', 1, 22)];
  assert.deepEqual(J.diagnose(b('c', 0, 21), past).notes, []);
  assert.deepEqual(J.diagnose(b('c', 0, 45), past).notes, [{ key: 'slow', by: 24 }]);
  assert.deepEqual(J.diagnose(b('c', 0, 6), past).notes, [{ key: 'fast', by: 15 }]);
  assert.deepEqual(J.diagnose(b('c', 0, 21, 190), past).notes, [{ key: 'kept', by: 20 }]);
  assert.equal(J.diagnose({ ...b('c', 0, 21), status: 'stopped' }, past), null);
});

test('한 달 결산은 그 달의 잔과 산 원두만 센다', () => {
  const beans = [{ id: 'a', name: '가', price: 20000, grams: 200, boughtAt: iso(3) }, { id: 'b', name: '나', price: 0, grams: 200, boughtAt: iso(2) }];
  const m = J.month(beans, [brew({ taste: 0, title: 'x', beanName: '가' }), brew({ title: 'y', beanName: '가' }), brew({ at: iso(40), title: 'z' })], '2026-12');
  assert.deepEqual([m.cups, m.grams, m.spent, m.unpriced, m.drunk, m.recipe.key, m.length, m.first], [2, 30, 20000, 1, 3000, 'x', 31, 2]);
});

test('추천은 새로 맞춘 분쇄도와 좋았던 레시피를 먼저, 겨울 아이스와 모자란 원두는 뒤로 둔다', () => {
  const recipes = [{ slug: 'ice', ice: 80, config: { dose: 16 } }, { slug: 'x', config: { dose: 16 } }, { slug: 's', config: { dose: 15 } }];
  const go = (bean, brews) => J.recommend({ recipes, bean, brews, now: NOW });
  assert.equal(go(null, []).slug, 'x');
  assert.deepEqual(go({ id: 'a', left: 100, grinds: {} }, [brew({ at: iso(1), taste: 0 })]).why, ['liked']);
  assert.equal(go({ id: 'a', left: 100, grinds: { s: 57 } }, [brew({ at: iso(1), taste: -1 })]).why[0], 'retry');
  assert.equal(go({ id: 'a', left: 5, grinds: {} }, []), null);
});

test('맛 대결 전적을 세고 다른 기기와 합친다', () => {
  const d = (id, votes) => ({ id, at: iso(0), a: 'p', b: 'q', aTitle: 'P', bTitle: 'Q', votes });
  const t = J.standings([d('1', [2, 0]), d('2', [1, 1]), d('3', [0, 1]), d('4', [1, 0])]);
  assert.deepEqual([t[0].slug, t[0].win, t[0].draw, t[0].lose], ['p', 2, 1, 1]);
  const out = J.merge({ beans: [], brews: [], duels: [d('1', [2, 0])] }, J.exportText({ beans: [], brews: [], duels: [d('1', [2, 0]), d('2', [1, 1])] }), iso(0));
  assert.equal(out.duels.length, 2);
});

test('배전도와 가공에 가까운 레시피를 어림하고, 멀면 없다고 한다', () => {
  const recipes = require('../dist/recipes.json'), fit = (roast, process, brews = []) => J.fit({ id: 'a', roast, process }, recipes, brews);
  assert.equal(fit('라이트', '워시드').how, 'near');
  assert.equal(fit('미디엄', '워시드').slug, 'round-one');
  assert.equal(fit('다크', '블렌드').how, 'none');
  assert.ok(!recipes.find(r => r.slug === fit('라이트', '내추럴').slug).ice);
  assert.deepEqual(fit('다크', '블렌드', [brew({ slug: '4446', taste: 0 })]).slug, '4446');
});

test('읽은 정보와 고른 레시피는 봉투를 고쳐도 남고, 이상한 값은 버린다', () => {
  const b = J.makeBean({ name: '우일라', grams: 200, about: { from: 'page', origin: '콜롬비아', notes: '복숭아' }, pick: { slug: '5876', why: '이유' } }, 'x', iso(0));
  const again = J.makeBean({ ...b, name: '우일라 2' }, 'y', iso(0));
  assert.deepEqual([again.about, again.pick, again.id], [b.about, b.pick, 'x']);
  assert.equal(J.makeBean({ name: 'x', about: { from: '몰라' }, pick: {} }, 'x', iso(0)).about, null);
  const recipes = [{ slug: 'p', config: { dose: 15 } }, { slug: 'q', config: { dose: 15 } }];
  assert.deepEqual(J.recommend({ recipes, bean: { ...b, pick: { slug: 'q' } }, brews: [], now: NOW }).slug, 'q');
});

const custom = o => ({ slug: 'xb-test-1', title: '시험', tag: '공유 레시피', water: 60, notes: [], source: 'shared', shareUrl: 'https://share-h5.xbloom.com/?id=abc', fingerprint: 'f', config: { theName: '시험', dose: 15, grandWater: 4, grinderSize: 60, rpm: 80, cupType: 2, adaptedModel: 1, isEnableBypassWater: 2, bypassVolume: 0, isSetGrinderSize: 1, pourList: [{ theName: 'Bloom', volume: 60, temperature: 93, flowRate: 3, pattern: 3, pausing: 10, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 }] }, ...o });
const none = { recipes: [], links: {}, brewed: {} };

test('보관 파일은 가져온 레시피와 원두 정보까지 그대로 되돌린다', () => {
  const bean = J.makeBean({ name: '원두', grams: 200, grinds: { 5876: 58 }, about: { from: 'page', origin: '케냐', notes: '자몽' }, pick: { slug: '5876', why: '맞음' } }, 'b1', iso(1));
  const raw = J.exportText({ beans: [bean], brews: [], duels: [], at: iso(0), extras: { recipes: [custom()], links: { 5876: { url: 'https://share-h5.xbloom.com/?id=z', verified: true, fingerprint: 'q' } }, brewed: { 5876: 'q' }, settings: { ship: 2 } } });
  assert.deepEqual(J.merge({ beans: [], brews: [] }, raw, iso(0)).beans, [bean]);
  const out = J.mergeExtras(none, raw, [{ slug: '5876' }]);
  assert.deepEqual(out.recipes, [custom()]);
  assert.equal(out.links['5876'].verified, true); assert.equal(out.brewed['5876'], 'q'); assert.equal(out.settings.ship, 2);
});

test('분쇄 가이드가 따로 적던 분쇄도는 기본 버전이 된다', () => {
  const r = custom(), base = J.baseOf(r), g = base.grind - 3, cores = [{ slug: 'x' }];
  const out = J.takeGrinds({}, { [r.slug]: g, 없음: 50, x: 40 }, [r, ...cores], iso(0));
  assert.deepEqual(Object.keys(out), [r.slug]);
  assert.equal(out[r.slug].def, 2); assert.equal(out[r.slug].list[0].grind, g); assert.equal(out[r.slug].list[0].ratio, base.ratio);
  assert.deepEqual(J.takeGrinds(out, { [r.slug]: g }, [r], iso(0)), out, '다시 옮겨도 겹치지 않는다');
  assert.equal(J.takeGrinds(out, { [r.slug]: g - 1 }, [r], iso(0))[r.slug].def, 2, '이미 정한 기본은 그대로');
  for (const bad of [0, 81, 5.5, '57', null, base.grind]) assert.deepEqual(J.takeGrinds({}, { [r.slug]: bad }, [r], iso(0)), {});
  assert.equal(J.mergeExtras(none, JSON.stringify({ recipes: [r], grinds: { [r.slug]: g } }), []).versions[r.slug].def, 2, '예전 보관 파일');
});

test('되돌려도 이미 있는 레시피와 링크는 바꾸지 않는다', () => {
  const mine = custom({ title: '내 것' }), links = { 5876: { url: 'https://share-h5.xbloom.com/?id=mine' } };
  const raw = JSON.stringify({ recipes: [custom(), custom({ slug: '5876' })], links: { 5876: { url: 'https://share-h5.xbloom.com/?id=other' } } });
  const out = J.mergeExtras({ recipes: [mine], links, brewed: {} }, raw, [{ slug: '5876' }]);
  assert.deepEqual(out.recipes, [mine]); assert.equal(out.addedRecipes, 0); assert.deepEqual(out.links, links);
  assert.deepEqual(J.mergeExtras({ ...none, recipes: [mine] }, '{"format":"jh-brew-journal"}', []).recipes, [mine], '예전 형식');
});

test('다룰 수 없는 레시피는 빼고 센다', () => {
  const bad = [custom({ slug: '"><img>' }), custom({ water: 61 }), custom({ config: { ...custom().config, dose: '<b>' } }), custom({ source: 'x" onclick="' }), null];
  const out = J.mergeExtras(none, JSON.stringify({ recipes: bad }), []);
  assert.equal(out.recipes.length, 0); assert.equal(out.skipped, 5);
  assert.equal(J.makeRecipe(custom({ shareUrl: 'https://evil.example/?id=1' })).shareUrl, undefined);
});

test('일주일 넘게 보관하지 않고 새 기록이 있을 때만 알린다', () => {
  const data = { beans: [], brews: [brew({ at: iso(9) }), brew({ at: iso(1) })] };
  assert.equal(J.backupDue(data, {}, NOW), true);
  assert.equal(J.backupDue({ beans: [], brews: [] }, {}, NOW), false);
  assert.equal(J.backupDue(data, { at: NOW - 8 * D }, NOW), true);
  assert.equal(J.backupDue(data, { at: NOW - 0.5 * D }, NOW), false);
  assert.equal(J.backupDue(data, { seen: NOW - 2 * D }, NOW), false);
});

const BASE = { grind: 60, dose: 15, ratio: 16 };
const cup = (i, grind, water, taste, strength = null) => brew({ at: iso(20 - i), grind, water, taste, strength });
const step = (...c) => { const a = J.nextStep(c.map((x, i) => cup(i, ...x)), 'a', 's', BASE); return a && [a.how, a.grind, a.ratio]; };

test('다음 잔은 한 가지만 바꾼다: 시거나 쓰면 분쇄도, 농도만 아쉬우면 물', () => {
  assert.equal(step(), null);
  assert.deepEqual(step([60, 240, -1, -1]), ['step', 57, 16], '시고 연해도 분쇄도 먼저');
  assert.deepEqual(step([57, 240, 0, -1]), ['less', 57, 15]);
  assert.deepEqual(step([57, 240, 0, 1]), ['more', 57, 17]);
  assert.deepEqual(step([57, 240, 0, 0]), ['keep', 57, 16]);
  assert.deepEqual(step([57, 240, 0]), ['keep', 57, 16]);
  assert.deepEqual(step([57, 240, 0, -1], [57, 225, 0, 1]), ['limit', 57, 15], '두 값 사이를 오가지 않는다');
  assert.deepEqual(step([57, 180, 0, -1]), ['limit', 57, 12], '처음 비율에서 너무 멀면 멈춘다');
});

test('처음 분쇄도에서 6단계 넘게 멀어지면 멈춘다', () => {
  assert.deepEqual(step([60, 240, -1], [57, 240, -1]), ['step', 54, 16]);
  assert.deepEqual(step([60, 240, -1], [57, 240, -1], [54, 240, -1]), ['far', 54, 16]);
});

test('비율은 원두량을 곱해 정수가 되는 값만 고르고 배율의 끝수는 버린다', () => {
  assert.equal(J.shiftRatio(15, 16, -1), 15); assert.equal(J.shiftRatio(16, 15, 1), 15.5); assert.equal(J.shiftRatio(14, 18.5, -1), 18); assert.equal(J.shiftRatio(15, 15.73, -1), 15);
  assert.equal(J.nextStep([brew({ dose: 11.3, water: 180, taste: -1 })], 'a', 's', BASE).ratio, 16);
});

test('바꾼 레시피도 푸어 합계와 비율이 맞고 머신이 받는다', () => {
  require('../src/ble.js');
  const p = v => ({ theName: 'p', volume: v, temperature: 92, flowRate: 3, pattern: 3, pausing: 10, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 });
  const r = { slug: 's', water: 259, config: { dose: 14, grandWater: 18.5, grinderSize: 65, rpm: 80, pourList: [50, 80, 70, 59].map(p) } };
  for (const ratio of [16.5, 17, 18, 19, 20.5]) {
    const out = J.withSet(r, { grind: 62, ratio });
    assert.equal(out.water, 14 * ratio); assert.equal(out.config.pourList.reduce((n, x) => n + x.volume, 0), out.water);
    assert.equal(out.config.grandWater, ratio); assert.equal(out.config.pourList[0].volume, 50); assert.equal(out.config.grinderSize, 62);
    assert.doesNotThrow(() => globalThis.BrewBLE.buildRecipeFrames(out.config));
  }
  assert.equal(J.withSet(r, { grind: 65, ratio: 18.5 }), r); assert.equal(r.config.pourList[1].volume, 80);
});

test('버전은 2부터 쌓이고 같은 값은 다시 만들지 않으며 기본 버전은 지우지 않는다', () => {
  let all = {}, n;
  const add = (grind, ratio = 16) => { ({ all, n } = J.addVersion(all, 's', { grind, ratio, why: '시험' }, BASE, iso(0))); return n; };
  assert.deepEqual([add(60), add(57), add(57, 15), add(57)], [1, 2, 3, 2]);
  all.s = { ...all.s, def: 2 };
  for (let g = 10; g < 40; g++) add(g);
  assert.equal(all.s.list.length, 20); assert.ok(all.s.list.some(v => v.n === 2)); assert.equal(add(80), 34);
});

test('버전을 합칠 때 있던 것과 기본은 그대로 두고 없는 값만 더한다', () => {
  const v = (n, grind) => ({ n, grind, ratio: 16, why: '', beanName: '', at: iso(0) }), mine = { s: { def: 2, list: [v(2, 57)] } };
  const out = J.mergeVersions(mine, { s: { def: 3, list: [v(2, 57), v(3, 54)] }, t: { def: 2, list: [v(2, 50)] }, '"><b>': { list: [v(2, 1)] }, bad: { list: [{ n: 2, grind: 'x' }] } }, iso(0));
  assert.equal(out.s.def, 2); assert.deepEqual(out.s.list.map(x => [x.n, x.grind]), [[2, 57], [3, 54]]); assert.equal(out.t.def, 2); assert.deepEqual(Object.keys(out), ['s', 't']);
});

const share = 'https://share-h5.xbloom.com/?id=ab%2Bc%3D%3D';
test('XBRW++ 링크는 공유 주소를 한 번 더 감싸고 공식 주소가 아니면 만들지 않는다', () => {
  const href = J.xbrwLink({ title: '김승백 · 5876' }, share, { name: '케냐 & 피베리', shop: '', roast: '라이트', process: '워시드', about: null }), q = new URL(href).searchParams;
  assert.ok(href.startsWith('xbrw://import?v=1&')); assert.equal(q.get('share'), share); assert.equal(q.get('bean.name'), '케냐 & 피베리'); assert.equal(q.has('bean.roaster'), false); assert.ok(!href.includes('+'));
  assert.equal(J.xbrwLink({ title: 'x' }, 'javascript:alert(1)'), '');
});

test('XBRW++ 기록 파일을 한 잔으로 바꾼다', () => {
  const samples = Array.from({ length: 900 }, (_, i) => ({ at: i * 1000, water: Math.min(240, i * 2), cup: Math.min(220, i), pour: 1 }));
  const x = o => ({ id: 'abc', recipeUuid: 'u', recipeName: 'via hot  sweet', startedAt: NOW, endedAt: NOW + 180000, outcome: 'done', waterTotal: 238.4, cupTotal: 221, dose: 15, ratio: 16, grindSize: 58, rating: 5, ...o });
  const recipes = [{ slug: 'via', title: 'VIA HOT · Sweet', tone: 'roast', water: 240, config: { theName: 'V', dose: 15, grinderSize: 60 } }], bean = { id: 'a', name: '원두' };
  const b = J.fromXbrw(JSON.stringify({ version: 1, brew: x(), samples }), { recipes, slug: '', bean });
  assert.deepEqual([b.id, b.slug, b.beanId, b.dose, b.grind, b.water, b.cup, b.seconds, b.status, b.taste], ['xbrw-abc', 'via', 'a', 15, 58, 240, 221, 180, 'done', null]);
  assert.ok(b.trace.length <= 200 && b.trace.at(-1)[0] > 880, '끝까지 남는다'); assert.deepEqual(b.trace[1], [5, 10, 5]);
  const bare = J.fromXbrw(JSON.stringify({ version: 1, brew: x({ recipeName: '<b>', outcome: 'cancelled', dose: undefined, ratio: undefined }) }), { recipes, slug: '', bean: null });
  assert.deepEqual([bare.slug, bare.status, bare.water, bare.trace], ['xbrw', 'stopped', 238, null]);
  for (const [raw, why] of [['x', /읽지/], ['{}', /아니에요/], [JSON.stringify({ version: 2, brew: x() }), /새 형식/], [JSON.stringify({ version: 1, brew: x({ waterTotal: 0 }) }), /물이/], [JSON.stringify({ version: 1, brew: x({ beverageKind: 'tea' }) }), /차를/]]) assert.throws(() => J.fromXbrw(raw, { recipes, slug: '', bean: null }), why);
});

test('백업을 열어 보면 만든 때와 개수를 알려 주고, 다른 파일은 받지 않는다', () => {
  const extras = { recipes: [custom()], links: {}, brewed: {}, settings: {} }, shots = [{ id: 's1', beanId: 'b', at: 1, url: 'x' }];
  const info = J.readBackup(J.exportText({ beans: [], brews: [brew({ at: iso(1) })], duels: [], at: iso(0), extras, shots }));
  assert.deepEqual({ ...info, shots: info.shots.length }, { at: iso(0), beans: 0, brews: 1, recipes: 1, duels: 0, shots: 1 });
  assert.equal(J.readBackup('{"format":"jh-brew-journal","beans":[],"brews":[]}').at, '', '예전 형식');
  for (const bad of ['', '{', '{}', '[]', 'null', '{"format":"jh-brew-journal"}']) assert.throws(() => J.readBackup(bad));
});

test('화면에 들어갈 수 없는 id의 원두와 기록은 받지 않는다', () => {
  const raw = JSON.stringify({ format: 'jh-brew-journal', beans: [{ id: '"><img src=x>', name: '나쁜 봉투', grams: 200 }], brews: [{ ...brew({ at: iso(1) }), id: "x' onclick" }] });
  const out = J.merge({ beans: [], brews: [], duels: [] }, raw, iso(0));
  assert.equal(out.addedBeans + out.addedBrews, 0);
});
test('평생 기록은 해마다 따로 세고, 전체를 고르면 해를 견준다', () => {
  const mk = (id, at, more) => J.makeBrew({ id, at, slug: 'r', title: 'R', beanId: 'a', beanName: '가', dose: 15, grind: 60, ...more });
  const all = [mk('1', '2026-03-05T03:00:00Z', { taste: 0 }), mk('2', '2026-03-09T03:00:00Z'), mk('3', '2025-07-01T03:00:00Z', { beanName: '나' })];
  const bags = [J.makeBean({ id: 'a', name: '가', grams: 200, price: 20000, boughtAt: '2026-03-01T03:00:00Z' }, 'a', '2026-03-01T03:00:00Z'), J.makeBean({ id: 'b', name: '나', grams: 200, price: 9000, boughtAt: '2025-06-20T03:00:00Z' }, 'b', '2025-06-20T03:00:00Z')];
  const y = J.lifetime(bags, all, 2026), t = J.lifetime(bags, all, 0);
  assert.deepEqual(y.years, [2026, 2025]); assert.equal(y.cups, 2); assert.equal(y.spent, 20000); assert.equal(y.bars.length, 12); assert.equal(y.most.key, 3); assert.equal(y.most.cups, 2); assert.equal(y.bean.key, '가');
  assert.equal(t.cups, 3); assert.equal(t.spent, 29000); assert.deepEqual(t.bars, [{ key: 2025, cups: 1 }, { key: 2026, cups: 2 }]); assert.equal(t.kinds, 2);
  assert.equal(J.lifetime([], [], 0).most, null);
});
test('잘 맞던 분쇄도는 봉투가 달라도 이름으로 잇고, 좋았던 잔만 본다', () => {
  let n = 0; const mk = (beanId, beanName, grind, taste) => J.makeBrew({ id: `s${n++}`, at: '2026-03-05T03:00:00Z', slug: 'r', title: 'R', beanId, beanName, dose: 15, grind, taste });
  const bag = (id, name) => J.makeBean({ id, name, grams: 200, roast: '라이트' }, id, '2026-03-01T03:00:00Z');
  const s = J.sweetSpots([bag('a', '가'), bag('b', '가'), bag('c', '나')], [mk('a', '가', 60, 0), mk('b', '가', 64, 0), mk('b', '가', 40, 2), mk('c', '나', 70, -1)]);
  assert.equal(s.same.length, 1); assert.deepEqual([s.same[0].lo, s.same[0].hi, s.same[0].grind, s.same[0].good, s.same[0].rated], [60, 64, 62, 2, 3]);
  assert.equal(s.roast.length, 0, '한 가지 원두만으로는 처음 사는 원두를 말하지 않는다');
  const more = J.sweetSpots([bag('a', '가'), bag('c', '나')], [mk('a', '가', 60, 0), mk('a', '가', 62, 0), mk('c', '나', 70, 0)]);
  assert.deepEqual([more.roast[0].name, more.roast[0].lo, more.roast[0].hi, more.roast[0].beans], ['라이트', 60, 70, 2]);
});
test('잘못 고른 원두의 잔을 옮기면 두 봉투의 남은 양이 함께 맞는다', () => {
  const a = J.makeBean({ name: 'A', grams: 200, left: 100 }, 'a', iso(0)), b = J.makeBean({ name: 'B', grams: 200, left: 50 }, 'b', iso(0)), cup = o => J.makeBrew({ id: 'x', at: iso(0), slug: 's', beanId: 'a', beanName: 'A', dose: 15, grind: 60, taste: 0, felt: ['꿀'], ...o });
  const left = r => r.beans.map(x => x.left), go = (o, to, list = [a, b]) => J.moveBrew(list, cup(o), to);
  const r = go({}, b);
  assert.deepEqual(left(r), [115, 35]); assert.equal(r.brew.beanId, 'b'); assert.equal(r.brew.beanName, 'B'); assert.equal(r.brew.took, 15); assert.equal(r.brew.taste, 0); assert.equal(r.brew.grind, 60); assert.deepEqual(r.brew.felt, ['꿀']);
  const back = J.moveBrew(r.beans, r.brew, r.beans[0]);
  assert.deepEqual(left(back), [100, 50], '다시 고르면 처음으로 돌아온다');
  assert.deepEqual(left(go({ took: 4 }, b)), [104, 35], '봉투에 모자라게 남았던 잔은 뺀 만큼만 돌려놓는다');
  const last = go({}, { ...b, left: 6 }, [a, { ...b, left: 6 }]);
  assert.deepEqual(left(last), [115, 0]); assert.equal(last.brew.took, 6);
  assert.deepEqual(left(go({ unused: true }, b)), [100, 50], '빼지 않기로 한 잔');
  const none = go({}, null);
  assert.deepEqual(left(none), [115, 50]); assert.equal(none.brew.beanId, ''); assert.ok(!('took' in none.brew)); assert.deepEqual(left(J.moveBrew(none.beans, none.brew, none.beans[1])), [115, 35]);
  const gone = go({ beanId: 'z' }, b);
  assert.deepEqual(left(gone), [100, 50], '지운 봉투의 잔'); assert.equal(gone.brew.beanId, 'b'); assert.deepEqual(left(J.moveBrew(gone.beans, gone.brew, gone.beans[0])), [100, 50]);
  assert.deepEqual(left(go({}, b, [{ ...a, left: 195 }, b])), [200, 35], '봉투 크기를 넘지 않는다');
  assert.deepEqual(go({}, a).beans, [a, b]);
  assert.ok(!('took' in cup()) && !('unused' in cup()), '예전 기록의 모양은 그대로다');
});
