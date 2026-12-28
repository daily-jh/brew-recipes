const test = require('node:test'), assert = require('node:assert/strict');
require('../src/ble.js'); require('../src/machine.js');
const M = globalThis.BrewMachine, BLE = globalThis.BrewBLE;
const hex = p => [...p.frames, p.commitFrame].map(f => Buffer.from(f).toString('hex'));
const ok = (...ids) => Object.fromEntries(ids.map(id => [id, { ok: true }]));

test('점검용 예약은 원두를 갈지 않는 온수 명령과 바이트까지 같다', () => {
  const pkg = BLE.buildRecipeFrames(M.water(50));
  assert.equal(pkg.meta.grindEnabled, false);
  assert.deepEqual(hex(pkg), hex(BLE.buildHotWaterFrames(60, 50)));
});
test('비상 정지가 확인되기 전에는 예약과 커피를 열지 않는다', () => {
  assert.equal(M.nextOpen({}), 'connect');
  for (const id of ['schedule', 'brew']) {
    assert.equal(M.isOpen(ok('connect', 'tare', 'water'), id), false);
    assert.equal(M.isOpen({ ...ok('connect', 'tare', 'water'), stop: { ok: false } }, id), false);
    assert.equal(M.isOpen(ok('connect', 'water', 'stop'), id), true);
  }
  assert.equal(M.nextOpen(ok('connect', 'tare', 'water', 'stop', 'schedule', 'brew')), '');
});
test('나온 물을 보고 흐르는지, 다 나왔는지, 멈췄는지 가린다', () => {
  assert.equal(M.flowOf([[0, null], [250, null]], 50, 250), 'none');
  assert.equal(M.flowOf([[0, 0], [1000, 5], [2000, 9]], 50, 2100), 'flowing');
  assert.equal(M.flowOf([[0, 0], [1000, 44]], 50, 1100), 'enough');
  assert.equal(M.flowOf([[0, 0], [1000, 20], [8000, 20]], 50, 8000), 'still');
  assert.equal(M.poured([[0, 10], [1000, 20], [2000, 22.5], [3000, 22.5]], 1000), 2.5);
  assert.equal(M.poured([[0, null]], 0), null);
});
test('결과 글에 여섯 단계가 모두 나온다', () => {
  const text = M.report({ connect: { ok: true, note: '대기 중' }, water: { ok: false, note: '물 부족' } }, 'Bluefy', '오늘');
  assert.match(text, /1\. 머신 연결: 됨 \(대기 중\)/); assert.match(text, /3\. 온수 50ml: 안 됨 \(물 부족\)/); assert.match(text, /6\. 커피 한 잔: 아직 안 함/);
});
test('청소는 마지막으로 한 뒤에 간 원두만 세고, 봉투 크기로 때를 정한다', () => {
  const now = new Date(2026, 11, 27, 12).getTime(), D = 864e5, cup = (n, dose = 100) => ({ at: new Date(now - n * D).toISOString(), dose });
  const brews = [cup(1), cup(5), cup(40, 700)], beans = [{ grams: 200 }, { grams: 200 }, { grams: 1000 }];
  let s = M.careState(brews, beans, M.makeCare(null), now);
  assert.deepEqual([s.grinder.ground, s.grinder.limit, s.grinder.due, s.grinder.known], [900, 800, true, false]);
  s = M.careState(brews, beans, M.makeCare({ grinder: now - 10 * D }), now);
  assert.deepEqual([s.grinder.ground, s.grinder.due], [200, false]);
  assert.equal(M.careState([], [], M.makeCare(null), now).scale.over, false);
  assert.equal(M.careState([], [], M.makeCare({ scale: new Date(2026, 8, 27).getTime() }), now).scale.over, true);
  const end = M.careState([], [], { grinder: 0, scale: new Date(2026, 10, 30).getTime(), months: 3 }, now).scale.due;
  assert.equal(new Date(end).toLocaleDateString('sv'), '2027-02-28');
});
test('망가진 청소 값은 기본값으로 읽는다', () => {
  assert.deepEqual(M.makeCare({ grinder: 'x', scale: Date.now() * 9, months: 99 }), { grinder: 0, scale: 0, months: 3 });
});

test('머신에 넣은 기록은 형식이 맞는 것만 읽는다', () => {
  const good = { title: '아침', grind: 58, water: 240, at: 1 };
  assert.deepEqual(M.makeSlots({ A: good, B: { title: 3 }, D: good }), { A: good });
  assert.deepEqual(M.makeSlots(null), {});
});
