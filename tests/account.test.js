// 네트워크만 가짜 xBloom 서버로 바꾼 검사. 요청 암호문은 시험용 키로 실제로 풀어 확인한다.
const test = require('node:test'), assert = require('node:assert'), crypto = require('node:crypto'), fs = require('fs'), path = require('path');
require('../src/logic.js'); require('../src/account.js');
const A = globalThis.BrewAccount;
const recipes = JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/recipes.json'), 'utf8'));
const cfg = s => recipes.find(r => r.slug === s).config;
const clone = x => JSON.parse(JSON.stringify(x));

test('암호문을 개인 키로 풀면 원문이 나온다', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const n = Buffer.from(publicKey.export({ format: 'jwk' }).n, 'base64url').toString('hex');
  for (const text of ['x', 'a'.repeat(117), '김승백 · 5876 (259ml) '.repeat(30)]) {
    const raw = Buffer.from(A.encrypt(text, n), 'base64'), parts = [];
    for (let i = 0; i < raw.length; i += 128) parts.push(crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, raw.subarray(i, i + 128)));
    assert.equal(Buffer.concat(parts).toString(), text);
  }
});
test('실수 필드는 CLI처럼 소수점을 붙이고 푸어 문자열은 건드리지 않는다', () => {
  assert.equal(A.serialize({ dose: 16, grandWater: 18.5, rpm: 80, bypassVolume: 0, pourDataJSONStr: '[{"dose":1}]' }), '{"dose":16.0,"grandWater":18.5,"rpm":80,"bypassVolume":0.0,"pourDataJSONStr":"[{\\"dose\\":1}]"}');
});

// 여기부터는 암호화 대신 요청 종류만 보고 답하는 서버
function server(o = {}) {
  const s = { rows: [], creates: 0, hidden: 0, ...o };
  s.add = (c, extra = {}) => s.rows.push({ ...clone(c), tableId: s.rows.length + 1, shareRecipeLink: s.noLink ? '' : `https://share-h5.xbloom.com/?id=r${s.rows.length + 1}%3D`, ...extra });
  globalThis.fetch = async (url, init) => {
    const p = url.split('/').pop(), ok = d => ({ ok: true, json: async () => clone({ result: 'success', ...d }) });
    if (p === 'tuMyTeaRecipeCreated.tuhtml') { if (s.creates && s.hidden-- > 0) return ok({ list: [] }); return ok({ list: s.rows }); }
    if (p === 'tuRecipeAdd.tuhtml') { if (s.reject) return { ok: true, json: async () => ({ result: 'fail', info: '물량 검증 실패' }) }; s.creates++; s.add(s.next); if (s.drop) throw new TypeError('network'); return ok({}); }
    if (p === 'RecipeDetail.html') { const id = JSON.parse(init.body).tableIdOfRSA; return ok({ recipeVo: s.rows.find(r => `r${r.tableId}=` === id) }); }
    throw new Error(p);
  };
  return s;
}
const waits = []; const wait = async s => { waits.push(s); };
const go = (s, slug) => { s.next = cfg(slug); return A.register({ memberId: 1, token: 't' }, cfg(slug), wait); };

test('새로 만들고, 다시 실행하면 만들지 않는다', async () => {
  const s = server();
  for (const r of recipes) { const got = await go(s, r.slug); assert.equal(got.status, 'created'); assert.ok(got.url); }
  for (const r of recipes) assert.equal((await go(s, r.slug)).status, 'matched');
  assert.equal(s.creates, 6);
});
test('260ml 원본 옆에 259ml를 따로 만든다', async () => {
  const s = server(); s.add(recipes.find(r => r.slug === '5876').original.config);
  assert.equal((await go(s, '5876')).status, 'created'); assert.equal(s.rows.length, 2);
});
test('값이 다르거나 이름이 겹치면 만들거나 고르지 않는다', async () => {
  let s = server(); s.add(cfg('via-hot'), { rpm: 120 });
  let got = await go(s, 'via-hot'); assert.equal(got.status, 'mismatch'); assert.equal(got.url, ''); assert.match(got.detail, /RPM 80 → 저장값 120/);
  s = server(); s.add(cfg('4446')); s.add(cfg('4446'));
  assert.equal((await go(s, '4446')).status, 'duplicate'); assert.equal(s.creates, 0);
  const o = recipes.find(r => r.slug === '5876').original.config;
  assert.deepEqual(A.differences(o, { ...o, grandWater: 18.57 }), ['레시피 총량 259.98ml / 푸어 합계 260ml']);
});
test('거절, 끊긴 응답, 늦은 목록, 링크 없음을 구분한다', async () => {
  assert.equal((await go(server({ reject: true }), '4446')).status, 'failed');
  waits.length = 0; const s = server({ drop: true, hidden: 2 });
  assert.equal((await go(s, '4446')).status, 'created'); assert.equal(s.creates, 1); assert.deepEqual(waits, [0, 2, 4]);
  assert.equal((await go(server({ hidden: 99 }), '4446')).status, 'pending');
  const n = await go(server({ noLink: true }), '4446'); assert.equal(n.status, 'created'); assert.equal(n.url, '');
});
test('목록을 끝까지 읽지 못하면 새로 만들지 않는다', async () => {
  const s = server(); for (let i = 0; i < 100; i++) s.add({ theName: String(i) });
  assert.equal((await go(s, '4446')).status, 'unreadable'); assert.equal(s.creates, 0);
});
test('로그인 세션은 비밀번호 없이 토큰만 저장·복원하고 로그아웃 시 지운다', () => {
  const map = new Map();
  const mem = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  A.saveSession({ memberId: 42, token: 'tok-xyz', email: 'jh@example.com', password: 'secret' }, true, mem);
  const raw = map.get('brew-xbloom-session');
  assert.ok(raw && !raw.includes('secret'));
  assert.deepEqual(A.loadSession(mem), { memberId: 42, token: 'tok-xyz', email: 'jh@example.com' });
  A.clearSession(mem);
  assert.equal(A.loadSession(mem), null);
});
