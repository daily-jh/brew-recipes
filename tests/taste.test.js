// 사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert');
require('../src/logic.js'); require('../src/journal.js'); require('../src/community.js'); require('../src/taste.js'); require('../src/live.js');
const T = globalThis.BrewTaste, J = globalThis.BrewJournal;
const at = n => new Date(2026, 11, 1 + n, 9).toISOString();
const bean = (id, o = {}) => J.makeBean({ id, name: id, shop: '가게', grams: 200, roast: '라이트', process: '워시드', ...o }, id, at(0));
const cups = (beanId, tastes, o = {}) => tastes.map((taste, i) => ({ id: `${beanId}${i}`, at: at(i), slug: 's', title: 'S', beanId, beanName: beanId, dose: 15, grind: 60, water: 240, cup: 200, seconds: 150, taste, again: false, ...o }));
const ETH = bean('에티오피아 구지', { process: '내추럴' }), KEN = bean('케냐 피베리', { roast: '미디엄' });

test('세 잔이 안 되는 항목은 판단하지 않고, 맛을 안 남긴 잔은 세지 않는다', () => {
  const p = T.profile([ETH], cups(ETH.id, [0, 0, null]));
  assert.equal(p.cups, 2); assert.equal(T.sure(p).length, 0); assert.equal(T.direction(p), null);
  assert.equal(T.likeness(bean('에티오피아 시다마'), p).key, 'unknown');
  assert.equal(T.profile([], []).cups, 0);
  assert.equal(T.profile([], cups('지운 봉투', [0, 0, 0])).cups, 0);
});
test('잘 맞은 산지와 가공을 고르고 가까운 원두와 먼 원두를 가른다', () => {
  const p = T.profile([ETH, KEN], [...cups(ETH.id, [0, 0, 0, 1]), ...cups(KEN.id, [-1, -2, 1, -1])]);
  const d = T.direction(p);
  assert.equal(d.origin.name, '에티오피아'); assert.equal(d.process.name, '내추럴'); assert.equal(d.roast.name, '라이트');
  assert.equal(T.likeness(bean('에티오피아 벤치마지', { process: '내추럴' }), p).key, 'near');
  assert.equal(T.likeness(KEN, p).key, 'far');
  assert.equal(T.likeness(bean('에티오피아 예가체프', { roast: '미디엄' }), p).key, 'mixed');
  assert.equal(T.likeness(bean('브라질 세하도', { roast: '다크', process: '허니' }), p).key, 'unknown');
});
test('같은 원두를 두 번 사도 등급은 한 번만 친다', () => {
  const again = { ...ETH, id: 'e2', grade: 'SSS' };
  const g = T.profile([{ ...ETH, grade: 'SSS' }, again], [...cups(ETH.id, [0, 1]), ...cups('e2', [0])]).process[0];
  assert.equal(g.beans, 1); assert.deepEqual(g.grades, ['SSS']); assert.equal(g.rated, 3);
});
test('다시 살 원두는 좋았던 것만 권하고 B 등급은 권하지 않는다', () => {
  assert.equal(T.rebuyPick([ETH], []), null);
  assert.equal(T.rebuyPick([KEN], cups(KEN.id, [-1, 1, -2])), null);
  assert.equal(T.rebuyPick([ETH, KEN], [...cups(ETH.id, [0, 0]), ...cups(KEN.id, [-1])]).bean.id, ETH.id);
  assert.equal(T.rebuyPick([{ ...ETH, grade: 'B' }], cups(ETH.id, [0, 0, 0])), null);
});
test('AI 질문에 기록이 담기고, 기록이 없어도 질문이 된다', () => {
  const base = { want: { roast: '라이트', process: '내추럴' }, shops: [{ name: '모모스커피' }], pack: 200 }, brews = cups(ETH.id, [0, 0, 0]);
  const q = T.buyPrompt({ ...base, profile: T.profile([ETH], brews), had: J.rank([ETH], brews) });
  assert.match(q, /잘 맞음: 에티오피아 3잔 중 3잔/); assert.match(q, /좋았던 원두: 에티오피아 구지\(가게\)/); assert.match(q, /모모스커피/);
  assert.match(T.buyPrompt({ ...base, profile: T.profile([], []), had: [] }), /아직 맛을 남긴 잔이 없음/);
});
test('AI 답에서 살 원두를 읽고 위험한 주소와 모르는 값은 버린다', () => {
  const answer = '찾았어요.\n```json\n' + JSON.stringify({ beans: [{ name: '구지 내추럴', shop: '모모스커피', url: 'javascript:alert(1)', price: 18000, grams: 200, roast: '아주 연함', process: '내추럴', origin: '에티오피아', why: '가까워요' }, { name: '' }, { name: '구지 내추럴', shop: '모모스커피' }, null] }) + '\n```';
  const [k, ...rest] = T.parsePicks(answer);
  assert.equal(rest.length, 0); assert.equal(k.url, ''); assert.equal(k.roast, ''); assert.equal(k.process, '내추럴'); assert.equal(k.price, 18000); assert.equal(k.origin, '에티오피아');
  assert.throws(() => T.parsePicks('죄송해요'), /찾지 못했어요/); assert.throws(() => T.parsePicks(''), /비어/);
  assert.deepEqual(T.makePicks(T.makePicks([{ name: 'a', url: 'https://a.kr/1' }])), T.makePicks([{ name: 'a', url: 'https://a.kr/1' }]));
});
test('두 잔은 먼저 내린 쪽을 앞에 두고 달라진 것만 짚는다', () => {
  const [a] = cups('x', [-1]), b = { ...a, id: 'later', at: at(3), grind: 56, taste: 0 };
  const c = T.pair(b, a);
  assert.equal(c.a.id, a.id); assert.deepEqual(c.changed, ['grind']); assert.equal(c.diff.grind, -4); assert.equal(c.better, 'b');
  assert.deepEqual(T.pair(a, { ...b, slug: 't' }).changed, ['slug']);
  assert.equal(T.pair(a, { ...b, taste: null }).better, '');
  assert.deepEqual(T.pair(a, { ...b, grind: 0 }).changed, []);
  assert.deepEqual(T.mates(a, [a, b, { ...b, id: 'n', beanName: '' }]).map(v => v.id), ['later']);
  assert.deepEqual(T.mates({ ...a, beanName: '' }, [b]), []);
});
test('겹친 그림은 비어 있는 값을 건너뛴다', () => {
  const svg = globalThis.BrewLive.chartPair([[0, 0, null], [10, 50, 5]], [[0, 0, 0], [20, 100, 80]]);
  assert.ok(!/NaN|Infinity|undefined/.test(svg)); assert.equal((svg.match(/<polyline/g) || []).length, 4);
});
