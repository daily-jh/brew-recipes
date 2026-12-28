const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/ble.js');

const {
  crc16Kermit,
  buildFrame,
  buildDirectFrame,
  buildStopFrames,
  createController,
  buildRecipeFrames,
  buildHotWaterFrames,
  buildSlotFrame,
  isCustomFirmware,
  parseTelemetry,
  detectEnvironment,
  buildBluefyUrl,
  nextScheduleTimestamp,
  formatCountdown,
  OPCODE,
} = globalThis.BrewBLE;

test('CRC-16/KERMIT 표준 테스트 벡터("123456789")는 0x2189이다', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc16Kermit(bytes), 0x2189);
});

const golden = require('./ble-golden.json');
const hex = bytes => Buffer.from(bytes).toString('hex');
const bytes = text => new Uint8Array(Buffer.from(text, 'hex'));

test('명령 프레임이 공식 앱 캡처와 같은 기준 바이트와 일치한다', () => {
  assert.equal(hex(buildFrame(OPCODE.COMMIT)), golden.commands.commit);
  assert.equal(hex(buildFrame(OPCODE.STATUS_QUERY)), golden.commands.status);
  assert.equal(hex(buildDirectFrame(OPCODE.CMD_TARE)), golden.commands.tare);
  const { cancel, waterStop, grinderStop, grinderExit } = golden.commands;
  assert.deepEqual(buildStopFrames().map(hex), [cancel, waterStop, grinderStop, grinderExit, cancel]);
});

for (const c of golden.cases) {
  test(`레시피 전송 바이트가 기준값과 일치한다: ${c.name}`, () => {
    assert.deepEqual(buildRecipeFrames(c.config).frames.map(hex), c.frames);
  });
}

test('온수는 분쇄 없이 보내고 온도와 물량을 범위 안으로 맞춘다', () => {
  assert.deepEqual(buildHotWaterFrames(93, 300).frames.map(hex), golden.cases.find(c => c.name === 'hot-water-300-93').frames);
  const pkg = buildHotWaterFrames(120, 10);
  assert.equal(pkg.meta.totalWater, 20);
  assert.equal(pkg.frames[3][12], 95);
});

test('머신이 받지 않는 온도와 유속은 이유를 알리고 보내지 않는다', () => {
  const base = golden.cases[0].config;
  const change = patch => ({ ...base, pourList: [{ ...base.pourList[0], ...patch }, ...base.pourList.slice(1)] });
  assert.throws(() => buildRecipeFrames(change({ flowRate: 2.7 })), /유속/);
  assert.throws(() => buildRecipeFrames(change({ temperature: 97 })), /온도/);
  assert.doesNotThrow(() => buildRecipeFrames(change({ temperature: 0 })));
});

test('머신에서 캡처한 알림을 읽고, 상태와 저울을 섞지 않는다', () => {
  assert.equal(parseTelemetry(bytes('580207571f10000000c11f000000ce5e')).stateKey, 'armed');
  assert.equal(parseTelemetry(bytes('580207571f10000000c1010000002d33')).stateKey, 'idle');
  assert.deepEqual(parseTelemetry(bytes('580207155010000000c12d7262430000')).weightGrams, 226.4);
  assert.deepEqual(parseTelemetry(bytes('5802074b9e10000000c100007a480000')).waterGrams, 256);
  assert.equal(parseTelemetry(bytes('580207155010000000c1d7a319c20000')), null);
  assert.equal(parseTelemetry(bytes('580207a61f0c000000c12b8f')), null);
});

// ---- 가짜 머신: 받은 명령에 상태 알림으로 답한다 ----
function rig({ states = {}, start = '2027-01-04T07:00:00', silent = false, writeWay = 'writeValueWithoutResponse', notifyFails = 0, notMachine = false, cancel = false } = {}) {
  const sent = [], asked = [], listeners = {}, clock = { t: new Date(start).getTime() };
  const status = { startNotifications: async () => { if (notifyFails-- > 0) throw new Error('notify busy'); }, addEventListener: (_, fn) => { status.fn = fn; }, removeEventListener: () => { status.fn = null; } };
  const say = state => status.fn && status.fn({ target: { value: bytes(`580207571f10000000c1${state.toString(16).padStart(2, '0')}0000000000`) } });
  const raw = h => status.fn({ target: { value: bytes(h) } });
  const command = { properties: { write: true, writeWithoutResponse: true },
    // 실제 머신처럼 '응답 있는 쓰기'는 거절한다
    writeValueWithResponse: async () => { throw new Error('CBATTErrorDomain Code=14'); },
    [writeWay]: async frame => {
    sent.push(hex(frame));
    const reply = states[frame[3]] ?? { 0x56: 0x01, 0x41: 0x1F, 0x44: 0x1F, 0x42: 0x22 }[frame[3]];
    if (reply && !silent) say(reply);
  } };
  const gatt = { connected: false, connects: 0, down: false,
    connect: async () => { gatt.connects++; if (gatt.down) throw new Error('꺼짐'); gatt.connected = true; return { getPrimaryService: async () => { if (notMachine) throw Object.assign(new Error('no service'), { name: 'NotFoundError' }); return { getCharacteristic: async id => id.includes('ffe1') ? command : status }; } }; },
    disconnect: () => { gatt.connected = false; } };
  const device = { name: 'XBLOOM TEST', gatt, addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener() {} };
  const drop = () => { gatt.connected = false; listeners.gattserverdisconnected(); };
  const hooks = { onSleep: null };
  const c = createController({
    nav: { userAgent: 'Bluefy', bluetooth: { requestDevice: async opts => { asked.push(opts); if (cancel) throw Object.assign(new Error('cancelled'), { name: 'NotFoundError' }); return device; } } }, doc: null, now: () => clock.t,
    sleep: async ms => { if (ms >= 20000) return new Promise(() => {}); clock.t += ms; if (hooks.onSleep) hooks.onSleep(); await null; },
  });
  const commits = () => sent.filter(f => f === golden.commands.commit).length;
  return { c, sent, asked, clock, gatt, drop, commits, say, raw, hooks };
}
const HOT = golden.cases[0].config;
const cmds = sent => sent.map(f => f.slice(6, 8));

test('추출은 접속, 점검, 전송, 시작 순서로 보내고 시작 명령은 한 번뿐이다', async () => {
  const m = rig();
  await m.c.connect();
  m.sent.length = 0;
  const meta = await m.c.sendBrew(HOT);
  assert.deepEqual(cmds(m.sent), ['a4', '56', 'a6', 'a8', '41', '42']);
  assert.equal(meta.confirmed, true);
});

test('머신이 답하지 않으면 시작했다고 단정하지 않는다', async () => {
  const m = rig({ silent: true });
  await m.c.connect();
  assert.equal((await m.c.sendBrew(HOT)).confirmed, false);
});

test('물이 없으면 레시피를 보내지 않고, 원두가 없다고 하면 정지한다', async () => {
  const dry = rig({ states: { 0x56: 0x0C } });
  await dry.c.connect();
  await assert.rejects(dry.c.sendBrew(HOT), /물/);
  assert.equal(dry.commits(), 0);
  const empty = rig({ states: { 0x42: 0x0F } });
  await empty.c.connect();
  await assert.rejects(empty.c.sendBrew(HOT), /원두/);
  assert.equal(empty.sent.at(-1), golden.commands.cancel);
});

test('전송 중 비상 정지를 누르면 추출을 시작하지 않는다', async () => {
  const m = rig();
  await m.c.connect();
  m.hooks.onSleep = () => { if (cmds(m.sent).includes('a8')) { m.hooks.onSleep = null; m.c.emergencyStop(); } };
  await assert.rejects(m.c.sendBrew(HOT), /정지/);
  assert.equal(m.commits(), 0);
  assert.ok(m.sent.includes(golden.commands.waterStop));
});

test('연결되지 않은 상태의 비상 정지는 성공한 척하지 않는다', async () => {
  const m = rig();
  await assert.rejects(m.c.emergencyStop(), /직접 멈춰/);
});

test('저울 알림이 와도 물 부족 경고는 남는다', async () => {
  const m = rig();
  await m.c.connect();
  m.say(0x0C);
  assert.equal(m.c.getState().telemetry.stateKey, 'no_water');
  m.drop();
  assert.equal(m.c.getState().telemetry, null);
});

function arm(m, patch = {}) {
  const events = [];
  m.c.armSchedule({ title: 'VIA HOT', config: HOT, time: '07:30', repeat: 'once', targetTs: new Date('2027-01-04T07:30:00').getTime(), ...patch }, { onEvent: (type, item, info) => events.push([type, info]) });
  return events;
}

test('예약은 30초 전에 다시 연결하고 정각에 한 번 추출한다', async () => {
  const m = rig();
  await m.c.connect();
  const events = arm(m);
  m.drop();
  m.clock.t = new Date('2027-01-04T07:29:35').getTime();
  await m.c.tick();
  assert.equal(m.c.getState().connected, true);
  assert.equal(m.commits(), 0);
  m.clock.t = new Date('2027-01-04T07:30:00').getTime();
  await m.c.tick();
  await m.c.tick();
  assert.deepEqual(events.map(e => e[0]), ['precheck', 'started']);
  assert.equal(m.commits(), 1);
  assert.equal(m.c.getState().schedule, null);
});

test('화면이 잠들어 5분 넘게 늦으면 추출하지 않는다', async () => {
  const m = rig();
  await m.c.connect();
  const events = arm(m);
  m.clock.t = new Date('2027-01-04T09:00:00').getTime();
  await m.c.tick();
  assert.equal(events[0][0], 'skipped');
  assert.equal(m.commits(), 0);
});

test('반복 예약은 다음 날 준비 확인이 없으면 추출하지 않는다', async () => {
  const m = rig();
  await m.c.connect();
  const events = arm(m, { repeat: 'daily' });
  m.clock.t = new Date('2027-01-04T07:30:00').getTime();
  await m.c.tick();
  let s = m.c.getState().schedule;
  assert.equal(s.ready, false);
  assert.equal(s.targetTs, new Date('2027-01-05T07:30:00').getTime());
  m.clock.t = s.targetTs;
  await m.c.tick();
  assert.equal(m.commits(), 1);
  m.c.confirmReady();
  m.clock.t = m.c.getState().schedule.targetTs;
  await m.c.tick();
  assert.equal(m.commits(), 2);
  assert.deepEqual(events.map(e => e[0]), ['started', 'skipped', 'started']);
  m.c.stopSchedule();
});

test('추출을 시작하는 순간 예약을 취소하면 추출하지 않고 다시 예약하지도 않는다', async () => {
  const m = rig();
  await m.c.connect();
  const events = arm(m, { repeat: 'daily' });
  m.clock.t = new Date('2027-01-04T07:30:00').getTime();
  m.hooks.onSleep = () => { m.hooks.onSleep = null; m.c.stopSchedule(); };
  await m.c.tick();
  assert.equal(m.commits(), 0);
  assert.equal(m.c.getState().schedule, null);
  assert.deepEqual(events, []);
});

test('내일 예약과 평일 예약의 날짜를 맞게 고른다', () => {
  const early = new Date('2027-01-04T06:00:00'); // 월요일
  const day = ts => new Date(ts).getDate();
  assert.equal(day(nextScheduleTimestamp('07:00', early)), 4);
  assert.equal(day(nextScheduleTimestamp('07:00', early, { days: 1 })), 5);
  assert.equal(day(nextScheduleTimestamp('07:00', new Date('2027-01-08T08:00:00'), { weekdays: true })), 11);
});

test('아이폰 Safari / Bluefy 감지 및 Bluefy 딥링크·예약 시각 계산', () => {
  const safari = detectEnvironment({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' });
  assert.equal(safari.isIOS, true);
  assert.equal(safari.hasWebBluetooth, false);
  assert.equal(safari.isSafari, true);

  const bluefy = detectEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Bluefy',
    bluetooth: { requestDevice() {}, setScreenDimEnabled() {} },
  });
  assert.equal(bluefy.isBluefy, true);
  assert.equal(bluefy.hasWebBluetooth, true);

  assert.equal(
    buildBluefyUrl('https://daily-jh.github.io/brew-recipes/#schedule?recipe=via-hot&auto=1'),
    'bluefy://open?url=https%3A%2F%2Fdaily-jh.github.io%2Fbrew-recipes%2F%23schedule%3Frecipe%3Dvia-hot%26auto%3D1',
  );

  const now = new Date(2026, 11, 26, 22, 30, 0, 0);
  const morning = nextScheduleTimestamp('07:00', now);
  const d = new Date(morning);
  assert.equal(d.getDate(), 27);
  assert.equal(d.getHours(), 7);
  assert.equal(d.getMinutes(), 0);
  assert.equal(formatCountdown(3665000), '1시간 01분 05초');
  assert.equal(formatCountdown(28000), '00:28');
});

test('머신이 거절하는 쓰기 방식은 쓰지 않고, 브라우저에 있는 방식으로 연결한다', async () => {
  for (const writeWay of ['writeValueWithoutResponse', 'writeValue']) {
    const m = rig({ writeWay });
    assert.equal(await m.c.connect(), 'XBLOOM TEST');
    assert.equal(m.asked[0].acceptAllDevices, true);
    assert.deepEqual(cmds(m.sent), ['a4', '56']);
    assert.equal((await m.c.sendBrew(HOT)).confirmed, true);
    assert.equal(m.commits(), 1);
  }
  const none = rig({ writeWay: 'x' });
  await assert.rejects(none.c.connect(), /명령을 보내지 못했어요.*Code=14/);
  assert.equal(none.c.getState().connected, false);
});

test('상태 알림은 다시 해 보고, 끝내 안 되면 연결됐다고 하지 않는다', async () => {
  const slow = rig({ notifyFails: 2 });
  await slow.c.connect();
  assert.equal(slow.c.getState().connected, true);
  const dead = rig({ notifyFails: 9 });
  await assert.rejects(dead.c.connect(), /상태를 받지 못했어요/);
  assert.equal(dead.c.getState().connected, false);
});

test('다른 기기를 고른 것과 선택을 취소한 것을 다르게 알려 준다', async () => {
  await assert.rejects(rig({ notMachine: true }).c.connect(), /xBloom Studio가 아니에요/);
  await assert.rejects(rig({ cancel: true }).c.connect(), /취소/);
});

test('알림 하나에 붙어 온 여러 프레임을 모두 읽는다', async () => {
  const m = rig();
  await m.c.connect();
  m.raw('580207155010000000c12d7262430000' + '580207571f10000000c10c0000000000');
  const t = m.c.getState().telemetry;
  assert.equal(t.weightGrams, 226.4);
  assert.equal(t.stateKey, 'no_water');
});

// ---- 머신 A·B·C에 넣기, 머신 버전 ----
const commandOf = f => f.slice(6, 10); // 명령 두 바이트
const SAVE = 'f62c', LEAVE = '4e9e';

test('A·B·C에 넣는 바이트가 공식 앱 캡처와 같다', () => {
  // golden.slot 은 공식 앱이 A에 저장할 때 잡은 값이다
  assert.equal(hex(buildSlotFrame(golden.slot.config, 'A')), golden.slot.frame);
  const [a, c] = ['A', 'C'].map(k => buildSlotFrame(golden.slot.config, k));
  assert.deepEqual([a[10], c[10]], [0, 2]);
  assert.throws(() => buildSlotFrame(golden.slot.config, 'D'), /A, B, C/);
  assert.throws(() => buildSlotFrame({ ...golden.slot.config, grinderSize: 0 }, 'A'), /분쇄도/);
  assert.throws(() => buildSlotFrame({ ...golden.slot.config, dose: 5 }, 'A'), /비율/);
});

test('추출 뒤에 더하는 물은 마지막 가운데 푸어로 붙고 표시가 켜진다', () => {
  const plain = buildSlotFrame(golden.slot.config, 'B');
  const more = buildSlotFrame({ ...golden.slot.config, isEnableBypassWater: 1, bypassVolume: 30, bypassTemperature: 80 }, 'B');
  assert.deepEqual([plain[11], more[11]], [0x12, 0x13]);
  assert.equal(more[12], plain[12] + 8);
  assert.deepEqual([...more.slice(-12, -4)], [30, 80, 0, 0, 0, 0, 0, 0]);
});

test('푸어가 하나뿐인 레시피도 추출하고 넣을 수 있다', () => {
  const one = { ...golden.slot.config, dose: 15, pourList: [{ ...golden.slot.config.pourList[0], volume: 120 }] };
  assert.equal(buildRecipeFrames(one).meta.totalWater, 120);
  assert.equal(buildSlotFrame(one, 'A')[12], 8);
});

test('A·B·C에 넣을 때 추출을 시작하는 명령은 나가지 않는다', async () => {
  const m = rig({ states: { 0xF6: 0x25 } });
  await m.c.connect();
  m.sent.length = 0;
  assert.deepEqual(await m.c.saveSlot(HOT, 'A'), { slot: 'A' });
  assert.deepEqual(m.sent.map(commandOf), ['a41f', '561f', SAVE]);
  assert.equal(m.commits(), 0);
  assert.equal(m.c.getState().uploading, false);
});

test('머신이 저장 화면에 머무르면 처음 화면으로 돌려보낸다', async () => {
  const m = rig({ states: { 0xF6: 0x43, 0x4E: 0x01 } });
  await m.c.connect();
  await m.c.saveSlot(HOT, 'C');
  assert.equal(commandOf(m.sent.at(-1)), LEAVE);
  assert.equal(m.commits(), 0);
});

test('답이 없거나, 추출 중이거나, 예약이 있으면 넣었다고 하지 않는다', async () => {
  const quiet = rig({ states: { 0xF6: 0 } });
  await quiet.c.connect();
  await assert.rejects(quiet.c.saveSlot(HOT, 'A'), /답을 보내지/);
  const busy = rig({ states: { 0x56: 0x23 } });
  await busy.c.connect();
  await assert.rejects(busy.c.saveSlot(HOT, 'A'), /추출 중/);
  assert.ok(!busy.sent.some(f => commandOf(f) === SAVE));
  const booked = rig();
  await booked.c.connect();
  booked.c.armSchedule({ slug: 'x', title: 'x', config: HOT, time: '08:00', repeat: 'once', targetTs: booked.clock.t + 3600000 });
  await assert.rejects(booked.c.saveSlot(HOT, 'A'), /예약/);
  assert.ok(booked.c.getState().schedule);
  booked.c.stopSchedule();
});

test('물이 없다는 상태여도 A·B·C에는 넣을 수 있다', async () => {
  const m = rig({ states: { 0x56: 0x0C, 0xF6: 0x25 } });
  await m.c.connect();
  await assert.doesNotReject(m.c.saveSlot(HOT, 'B'));
});

test('머신 버전을 읽고, 연결이 끊기면 지운다. 상태 값은 건드리지 않는다', async () => {
  const info = Buffer.concat([Buffer.from('58020749101b000000c1', 'hex'), Buffer.from('J15V12.0D.530'), Buffer.from([0, 0, 0, 0])]);
  assert.deepEqual(parseTelemetry(new Uint8Array(info)), { firmware: 'V12.0D.530' });
  const m = rig();
  await m.c.connect();
  const before = m.c.getState().telemetry;
  m.raw(info.toString('hex'));
  assert.equal(m.c.getState().firmware, 'V12.0D.530');
  assert.deepEqual(m.c.getState().telemetry, before);
  m.drop();
  assert.equal(m.c.getState().firmware, '');
  assert.deepEqual(['V12.0D.530', 'V12.0D.535', ''].map(isCustomFirmware), [false, true, false]);
});

test('순정 머신이 모르는 값은 어떤 레시피에도 실리지 않는다', () => {
  // 비공식 버전은 무늬와 진동 바이트의 남는 자리에 반대 방향, 반지름, 그라인더 되돌리기를 싣는다
  for (const { config } of golden.cases.filter(c => c.config.pourList.every(p => p.volume <= 127))) {
    const f = buildRecipeFrames(config).frames[3], n = f[10];
    for (let i = 0; i < n; i += 8) { assert.ok(f[11 + i + 2] <= 2); assert.ok(f[11 + i + 3] <= 3); }
  }
});
