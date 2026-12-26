const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/logic.js');
require('../src/account.js');
require('../src/ai.js');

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
