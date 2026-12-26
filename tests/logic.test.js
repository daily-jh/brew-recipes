// 사용법: node --test tests/   (test_register.py 를 먼저 실행하면 sample-result.json 이 생긴다)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
require('../src/logic.js');
const { importText, migrate, stateOf, officialUrl, timeline } = globalThis.Brew;
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const recipes = JSON.parse(read('../dist/recipes.json'));
const sample = read('sample-result.json');
const bySlug = s => recipes.find(r => r.slug === s);
const LINK = 'https://share-h5.xbloom.com/?id=old%3D';

test('등록 도구의 결과가 그대로 6종 모두 검증 상태가 된다', () => {
  const { store } = importText(recipes, {}, sample, 't');
  for (const r of recipes) assert.equal(stateOf(r, store[r.slug]), 'verified');
});
test('예전 링크는 보존하고 5876만 재확인으로 보낸다', () => {
  const store = migrate(recipes, Object.fromEntries(recipes.map(r => [r.slug, LINK])), 't');
  for (const r of recipes) { assert.equal(store[r.slug].url, LINK); assert.equal(stateOf(r, store[r.slug]), r.slug === '5876' ? 'recheck' : 'unverified'); }
});
test('검증된 뒤 260ml 링크를 넣어도 바뀌지 않는다', () => {
  const a = importText(recipes, {}, sample, 't').store;
  const b = importText(recipes, a, JSON.stringify({ 5876: LINK }), 't');
  assert.equal(b.items[0].outcome, 'kept'); assert.deepEqual(b.store['5876'], a['5876']);
});
test('원본 지문의 결과 파일은 조정안에 연결되지 않는다', () => {
  const data = JSON.parse(sample); data.results = data.results.filter(r => r.slug === '5876');
  data.results[0].fingerprint = bySlug('5876').original.fingerprint;
  const out = importText(recipes, {}, JSON.stringify(data), 't');
  assert.equal(out.items[0].outcome, 'outdated'); assert.equal(out.store['5876'], undefined);
});
test('실패는 문제로, 링크 없는 성공은 저장됨으로, 값 불일치는 검증을 취소한다', () => {
  const r = bySlug('4446'), one = (status, url = '') => JSON.stringify({ format: 'jh-brew-links', version: 2, results: [{ slug: r.slug, fingerprint: r.fingerprint, status, url, detail: 'x' }] });
  assert.equal(stateOf(r, importText(recipes, {}, one('failed'), 't').store[r.slug]), 'problem');
  assert.equal(stateOf(r, importText(recipes, {}, one('created'), 't').store[r.slug]), 'saved');
  const ok = importText(recipes, {}, one('matched', LINK), 't').store;
  assert.equal(stateOf(r, importText(recipes, ok, one('pending'), 't').store[r.slug]), 'verified');
  assert.equal(stateOf(r, importText(recipes, ok, one('mismatch'), 't').store[r.slug]), 'problem');
});
test('허용되지 않은 링크와 깨진 입력을 거절한다', () => {
  for (const bad of ['javascript:alert(1)', 'http://share-h5.xbloom.com/?id=a', 'https://share-h5.xbloom.com/x?id=a', 'https://share-h5.xbloom.com/', 'https://share-h5.xbloom.com.evil.test/?id=a']) assert.equal(officialUrl(bad), '', bad);
  for (const bad of ['', '{', '[]', '{"via-hot":"https://evil.test/?id=1"}', '{"__proto__":{}}']) assert.throws(() => importText(recipes, {}, bad, 't'), bad);
});
test('VIA HOT 2차 푸어는 약 46.4초에 시작한다', () => {
  assert.equal(timeline(bySlug('via-hot').config.pourList)[1].start.toFixed(1), '46.4');
});
