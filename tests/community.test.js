const test = require('node:test'), assert = require('node:assert');
require('../src/logic.js'); require('../src/community.js');
const C = globalThis.BrewCommunity;
let n = 0;
const row = o => ({ communityRecipeId: ++n, recipeName: `r${n}`, userName: 'u', official: 1, model: 'Studio', cupType: 'Omni', type: 'Single Origin', origin: ['Kenya'], varietal: [], process: ['Washed'], flavor: [], roast: 1, dose: 15, grinderSize: 60 + n, rpm: 80, pourCount: 4, grandWater: 16, likesCount: 1, shareRecipeLink: `https://share-h5.xbloom.com/?id=${n}`, ...o });
const one = o => C.clean([row(o)])[0];

test('뒤섞인 산지와 가공을 한 이름으로 모은다', () => {
  assert.deepEqual(one({ origin: ['Ethiopia · Colombia'] }).origins, ['에티오피아', '콜롬비아']);
  assert.deepEqual(one({ origin: ['["Yirgacheffe"]'], process: ['["Natural"]'] }).origins, ['에티오피아']);
  assert.deepEqual(one({ origin: ['印度尼西亚'] }).origins, ['인도네시아']);
  assert.deepEqual(one({ origin: ['India'] }).origins, ['인도']);
  assert.deepEqual(one({ origin: [], recipeName: 'Panama Geisha' }).origins, ['파나마']);
  assert.equal(one({ process: ['Anaerobic Natural'] }).process, '무산소 발효');
  assert.equal(one({ process: ['日晒'] }).process, '내추럴');
  assert.equal(one({ type: 'Blend' }).process, '블렌드');
  assert.equal(one({ recipeName: 'A ¬∑ B' }).name, 'A · B');
});

test('쓸 수 없는 줄과 겹치는 줄은 뺀다', () => {
  const same = row({ recipeName: 'x', grinderSize: 50 });
  assert.equal(C.clean([same, { ...same }, null, row({ shareRecipeLink: 'https://evil.example/?id=1' }), row({ dose: null }), row({ pourCount: 0 }), row({ model: 'Original' })]).length, 1);
  assert.deepEqual(C.clean(undefined), []);
});

test('산지와 가공이 같은 것, 산지, 배전도 순서로 고른다', () => {
  const rows = C.clean([row({ recipeName: '배전도와 가공', origin: ['Peru'], likesCount: 999 }), row({ recipeName: '산지만', process: ['Natural'], roast: 4, likesCount: 500 }), row({ recipeName: '둘 다', likesCount: 1 }), row({ recipeName: '둘 다 인기', likesCount: 9 }), row({ recipeName: '무관', origin: ['Peru'], process: ['Honey'] })]);
  const bean = { name: '케냐 니에리', roast: '라이트', process: '워시드' };
  assert.deepEqual(C.similar(rows, bean, 9).map(r => r.name), ['둘 다 인기', '둘 다', '산지만', '배전도와 가공']);
  assert.equal(C.similar(rows, bean).length, 3);
  assert.deepEqual(C.similar(rows, bean)[0].why, ['산지 케냐', '워시드 가공', '라이트 배전']);
  assert.deepEqual(C.similar(rows, { name: '이름만', roast: '다크', process: '허니' }), []);
});

test('한국어로도 찾는다', () => {
  const rows = C.clean([row({ recipeName: 'Nyeri AA' }), row({ recipeName: 'Gesha', origin: ['Panama'], process: ['Natural'] })]);
  assert.equal(C.search(rows, '케냐').length, 1);
  assert.equal(C.search(rows, '게이샤 내추럴')[0].name, 'Gesha');
  assert.equal(C.search(rows, ' ').length, 0);
});

test('목록을 받지 못하면 까닭을 말하고, 받으면 다시 받지 않는다', async () => {
  await assert.rejects(C.load(async () => { throw new TypeError('x'); }), /연결하지 못/);
  await assert.rejects(C.load(async () => ({ ok: true, json: async () => ({ code: 500 }) })), /읽지 못/);
  let calls = 0; const get = async (url, o) => { calls++; assert.equal(o.credentials, 'omit'); return { ok: true, json: async () => ({ code: 200, data: { list: [row()] } }) }; };
  await C.load(get); await C.load(get); assert.equal(calls, 1);
});
