const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/logic.js');
require('../src/account.js');
require('../src/grind.js'); require('../src/ai.js');

const { buildBeanPrompt, parseRecipeInput, dialInRecipe, parseNaturalSchedule } = globalThis.BrewAI;
const { normalizeCloudRecipe } = globalThis.BrewAccount;

test('원두 정보로 xBloom JSON 출력 지침이 포함된 AI 프롬프트를 만든다', () => {
  const prompt = buildBeanPrompt({ bean: '에티오피아 게이샤', roast: '라이트', process: '워시드', style: 'ICE', dose: 16, goal: '화사한 산미' });
  assert.ok(prompt.includes('에티오피아 게이샤'));
  assert.ok(prompt.includes('ICE'));
  assert.ok(prompt.includes('pourList'));
  assert.ok(prompt.includes('얼음'));
});

test('AI 마크다운 응답과 bleUI steps 형식 모두 표준 xBloom 레시피로 파싱한다', () => {
  const md = `추천 레시피입니다!\n\`\`\`json\n{"name":"파나마 게이샤","dose":15,"grind_size":64,"grind_rpm":100,"steps":[{"water":45,"temp":93,"flow":3.5,"wait":30,"pattern":"spiral","agitation_before":true},{"water":180,"temp":91,"flow":3.0,"wait":0,"pattern":"circle"}]}\n\`\`\`\n맛있게 드세요.`;
  const r = parseRecipeInput(md);
  assert.equal(r.title, '파나마 게이샤');
  assert.equal(r.water, 225);
  assert.equal(r.config.dose, 15);
  assert.equal(r.config.grinderSize, 64);
  assert.equal(r.config.pourList.length, 2);
  assert.equal(r.config.pourList[0].pattern, 3);
  assert.equal(r.config.pourList[0].isEnableVibrationBefore, 1);
  assert.equal(r.config.pourList[1].pattern, 2);
});

test('테이스팅 피드백(시다/쓰다)에 따라 분쇄도와 온도를 즉시 미세조정한다', () => {
  const base = parseRecipeInput({
    title: '테스트',
    config: { dose: 15, grinderSize: 60, rpm: 80, pourList: [{ volume: 50, temperature: 92, flowRate: 3.5, pattern: 3, pausing: 25 }, { volume: 175, temperature: 92, flowRate: 3.5, pattern: 2, pausing: 0 }] },
  });
  const sourFix = dialInRecipe(base, 'sour');
  assert.equal(sourFix.recipe.config.grinderSize, 57);
  assert.equal(sourFix.recipe.config.pourList[0].temperature, 94);
  assert.equal(sourFix.recipe.config.pourList[0].pausing, 30);

  const bitterFix = dialInRecipe(base, 'bitter');
  assert.equal(bitterFix.recipe.config.grinderSize, 63);
  assert.equal(bitterFix.recipe.config.pourList[0].temperature, 90);
});

test('한국어 자연어 예약 문장에서 시각·반복·레시피를 정확히 추출한다', () => {
  const recipes = [
    { slug: 'via-hot', title: 'VIA HOT Sweet', tag: 'HOT', config: { theName: 'VIA HOT · Sweet' } },
    { slug: '5876', title: '김승백 5876', tag: '259ml', config: { theName: '김승백 · 5876 (259ml)' } },
  ];
  const a = parseNaturalSchedule('내일 오전 7시 30분 VIA HOT 내려줘', recipes);
  assert.equal(a.time, '07:30');
  assert.equal(a.repeat, 'once');
  assert.equal(a.recipe.slug, 'via-hot');

  const b = parseNaturalSchedule('매일 오후 2시 반 김승백 5876', recipes);
  assert.equal(b.time, '14:30');
  assert.equal(b.repeat, 'daily');
  assert.equal(b.recipe.slug, '5876');
});

test('쌍점 시각의 오후, 내일, 평일, 밤 12시를 바르게 읽는다', () => {
  const read = t => { const p = parseNaturalSchedule(t, []); return [p.time, p.repeat, p.days]; };
  assert.deepEqual(read('내일 오후 7:30 추출'), ['19:30', 'once', 1]);
  assert.deepEqual(read('평일 7:05'), ['07:05', 'weekdays', 0]);
  assert.deepEqual(read('모레 밤 12시'), ['00:00', 'once', 2]);
  assert.deepEqual(read('밤 1시'), ['01:00', 'once', 0]);
  assert.deepEqual(read('17:45'), ['17:45', 'once', 0]);
});

test('AI 값은 머신 범위로 옮기고 바뀐 값을 알리며, 받은 주소 이름은 쓰지 않는다', () => {
  const make = grinderSize => parseRecipeInput({ slug: '"><img src=x>', title: '같은 이름', config: { dose: 15, grinderSize, pourList: [{ volume: 50, temperature: 98, flowRate: 2.5, pattern: 3 }, { volume: 175, temperature: 92, flowRate: 3.2, pattern: 2 }] } });
  const r = make(60);
  assert.equal(r.config.pourList[0].temperature, 95);
  assert.equal(r.config.pourList[0].flowRate, 3);
  assert.match(r.notes[0], /1차 온도 98 → 95°C, 1차 유속 2.5 → 3ml\/s/);
  assert.match(r.slug, /^ai-[a-z0-9가-힣-]+$/);
  assert.notEqual(r.slug, make(61).slug);
});

test('맛 조정 결과는 모두 머신이 받는 범위 안에 있다', () => {
  require('../src/ble.js');
  for (const { config } of require('./ble-golden.json').cases.filter(c => c.config.pourList.length > 1)) {
    const base = parseRecipeInput({ title: '기준', config });
    for (const t of globalThis.BrewAI.TASTES) assert.doesNotThrow(() => globalThis.BrewBLE.buildRecipeFrames(dialInRecipe(base, t.key).recipe.config));
  }
});

test('xBloom 클라우드/공유 recipeVo를 대시보드 레시피로 정규화하고 실온(0°C)을 보존한다', () => {
  const vo = {
    tableId: 99812,
    theName: '지훈 시그니처 게이샤',
    dose: 15,
    grinderSize: 66,
    rpm: 110,
    isEnableBypassWater: 1,
    bypassVolume: 20,
    bypassTemp: 0,
    shareRecipeLink: 'https://share-h5.xbloom.com/?id=abc123',
    pourList: [
      { volume: 50, temperature: 94, flowRate: 3.5, pattern: 3, pausing: 30, isEnableVibrationBefore: 1, isEnableVibrationAfter: 2 },
      { volume: 150, temperature: 92, flowRate: 3.0, pattern: 2, pausing: 0, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 },
    ],
  };
  const norm = normalizeCloudRecipe(vo);
  assert.equal(norm.title, '지훈 시그니처 게이샤');
  assert.equal(norm.water, 200);
  assert.equal(norm.source, 'shared');
  assert.equal(norm.config.bypassTemperature, 0);
  assert.equal(norm.shareUrl, 'https://share-h5.xbloom.com/?id=abc123');
});

// ---- 상품 페이지를 읽고 레시피 고르기 ----
const MINE = require('../dist/recipes.json');
const answer = o => '골랐어요.\n```json\n' + JSON.stringify({ from: 'page', bean: { roast: '라이트' }, pick: { recipe: '', grind: 0, why: '향이 화사해서요.' }, recipe: null, ...o }) + '\n```';
const check = c => { require('../src/ble.js'); globalThis.BrewBLE.buildRecipeFrames(c); };

test('읽기 요청에 상품 주소와 가진 레시피의 값이 모두 들어간다', () => {
  const ask = globalThis.BrewAI.buildReadPrompt({ name: '우일라', shop: '모모스커피', url: 'https://shop.example/1', roast: '라이트', process: '워시드' }, MINE);
  assert.ok(ask.includes('https://shop.example/1') && ask.includes('짐작하지 마'));
  for (const r of MINE) assert.ok(ask.includes(`- ${r.slug}: ${r.title}`));
});

test('AI가 고른 가진 레시피와 분쇄도를 읽고, 없는 이름은 받지 않는다', () => {
  const { parseBeanAnswer } = globalThis.BrewAI;
  const got = parseBeanAnswer(answer({ pick: { recipe: '5876', grind: 62, why: '이유' } }), MINE, check);
  assert.deepEqual([got.slug, got.grind, got.recipe, got.from], ['5876', 62, null, 'page']);
  assert.equal(parseBeanAnswer(answer({ pick: { recipe: '5876', grind: 65 }, from: '아무거나' }), MINE).grind, 0);
  assert.equal(parseBeanAnswer(answer({ pick: { recipe: '5876' }, from: 'page | search | none' }), MINE).from, 'none');
  assert.throws(() => parseBeanAnswer(answer({ pick: { recipe: '없는 것' } }), MINE), /새 레시피도 없어요/);
});

test('새 레시피는 머신이 받는 값인지 확인하고, 계정의 이름과 겹치지 않게 한다', () => {
  const { parseBeanAnswer } = globalThis.BrewAI, config = { ...MINE[0].config, dose: 15, pourList: [{ volume: 45, temperature: 88, flowRate: 3.2, pattern: 3, pausing: 30 }, { volume: 180, temperature: 86, flowRate: 3, pattern: 1, pausing: 0 }] };
  const got = parseBeanAnswer(answer({ recipe: { title: '브라질 다크 (HOT)', config } }), MINE, check);
  assert.equal(got.recipe.water, 225); assert.equal(got.slug, got.recipe.slug);
  assert.notEqual(got.recipe.config.theName, MINE[0].config.theName);
  assert.throws(() => parseBeanAnswer(answer({ recipe: { title: 'x', config } }), MINE, () => { throw new Error('비율'); }), /비율/);
});

test('AI 앱 링크에 질문을 싣고, 너무 길거나 Gemini면 비워서 연다', () => {
  const { askLink, APPS, buildReadPrompt } = globalThis.BrewAI;
  assert.deepEqual(APPS.map(a => a.key), ['claude', 'chatgpt', 'gemini']);
  const ask = buildReadPrompt({ name: '에티오피아 예가체프 아리차 내추럴 G1', shop: '모모스커피', url: 'https://shop.example/p?a=1&b=2', roast: '라이트', process: '내추럴' }, MINE);
  for (const key of ['claude', 'chatgpt']) {
    const { href, filled } = askLink(key, ask);
    assert.ok(filled && href.length < 8000, `${href.length}`);
    assert.equal(new URL(href).searchParams.get('q'), ask);
  }
  assert.deepEqual([askLink('gemini', ask).href, askLink('gemini', ask).filled], ['https://gemini.google.com/app', false]);
  assert.deepEqual([askLink('claude', '가'.repeat(3000)).href, askLink('claude', '가'.repeat(3000)).filled], ['https://claude.ai/new', false]);
});

test('네이버 상품은 캡처를 읽게 하고, 못 읽어도 끝까지 고르게 한다', () => {
  const { needsPhoto, buildReadPrompt, askLink, parseBeanAnswer } = globalThis.BrewAI;
  for (const u of ['https://smartstore.naver.com/x/products/1', 'https://m.smartstore.naver.com/x', 'https://brand.naver.com/x', 'https://naver.me/abc']) assert.ok(needsPhoto(u), u);
  for (const u of ['https://momos.co.kr/x', 'https://notnaver.com/', '', undefined]) assert.ok(!needsPhoto(u));
  const bean = { name: 'BLEND AIR', shop: '바이아커피', url: 'https://smartstore.naver.com/x/products/1', roast: '미디엄-라이트', process: '블렌드' }, ask = buildReadPrompt(bean, MINE);
  assert.ok(ask.includes('캡처를 붙였어') && ask.includes('되묻지 말고') && askLink('chatgpt', ask).href.length < 8000);
  assert.ok(buildReadPrompt({ ...bean, url: 'https://momos.co.kr/x' }, MINE).includes('페이지를 열어'));
  assert.ok(buildReadPrompt({ ...bean, url: 'https://momos.co.kr/x' }, MINE, true).includes('캡처를 붙였어'));
  assert.equal(parseBeanAnswer(answer({ from: 'photo', pick: { recipe: 'via-hot' } }), MINE).from, 'photo');
});
