const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/ble.js');

const {
  crc16Kermit,
  buildFrame,
  buildFrame2,
  wireDoseAndRatio,
  buildRecipeFrames,
  buildHotWaterFrames,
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

test('xBloom 프레임은 0x58 0x01 0x01 헤더, 길이, CRC-16/KERMIT 트레일러를 가진다', () => {
  const frame = buildFrame(OPCODE.CANCEL);
  assert.equal(frame[0], 0x58);
  assert.equal(frame[1], 0x01);
  assert.equal(frame[2], 0x01);
  assert.equal(frame[3], 1);
  assert.equal(frame[4], 0);
  assert.equal(frame[5], 0x47);
  const expectedCrc = crc16Kermit(frame.slice(0, frame.length - 2));
  assert.equal(frame[frame.length - 2], expectedCrc & 0xFF);
  assert.equal(frame[frame.length - 1], (expectedCrc >>> 8) & 0xFF);

  const tare = buildFrame2(OPCODE.CMD_TARE);
  assert.equal(tare[2], 0x02);
  assert.equal(tare[5], 0x34);
  assert.equal(tare[6], 0x21);
});

test('레시피 프레임은 127ml 초과 푸어를 분할하고 RT(0°C) 바이패스를 0으로 유지한다', () => {
  const pkg = buildRecipeFrames({
    dose: 14,
    grinderSize: 65,
    rpm: 120,
    isEnableBypassWater: 1,
    bypassVolume: 30,
    bypassTemperature: 0,
    pourList: [
      { volume: 150, temperature: 94, flowRate: 3.5, pattern: 3, pausing: 20, isEnableVibrationBefore: 1, isEnableVibrationAfter: 2 },
      { volume: 109, temperature: 93, flowRate: 3.0, pattern: 1, pausing: 0, isEnableVibrationBefore: 2, isEnableVibrationAfter: 1 },
    ],
  });
  assert.equal(pkg.frames.length, 5);
  assert.equal(pkg.frames[0][5], OPCODE.SESSION_START);
  assert.equal(pkg.frames[1][5], OPCODE.BYPASS_DOSE);
  assert.equal(pkg.frames[2][5], OPCODE.STAGE_TEMPS);
  assert.equal(pkg.frames[3][5], OPCODE.POURS_GRIND);
  assert.equal(pkg.frames[4][5], OPCODE.COMMIT);
  assert.equal(pkg.meta.bypassTempRaw, 0);
  assert.equal(pkg.meta.totalWater, 259);
  assert.equal(pkg.meta.grindByte, 65);
  // 150ml -> 127ml 청크(4바이트) + 23ml 종료(8바이트) + 109ml 종료(8바이트) + [grind, ratioTail](2바이트) = 22바이트
  assert.equal(pkg.frames[3][3], 1 + 22);
  assert.equal(pkg.frames[3][6], 127);
  assert.equal(pkg.frames[3][10], 23);
  assert.equal(pkg.frames[3][14], (256 - 20) & 0xFF);
});

test('온수 추출 프레임은 분쇄 없음(0x44, 0xFE)으로 생성되고 온도·물량 범위를 제한한다', () => {
  const pkg = buildHotWaterFrames(120, 10);
  assert.equal(pkg.frames[3][5], OPCODE.POURS_NO_GRIND);
  assert.equal(pkg.meta.grindEnabled, false);
  assert.equal(pkg.meta.grindByte, 0xFE);
  assert.equal(pkg.meta.totalWater, 20);
  assert.equal(pkg.frames[3][7], 95);
});

test('wireDoseAndRatio는 머신 비율 반올림과 총 추출수를 맞춘다', () => {
  const exact = wireDoseAndRatio(16, 240);
  assert.equal(exact.wireDose, 16);
  assert.equal(exact.ratioTail, 150);
  const adjusted = wireDoseAndRatio(14, 259);
  assert.equal(adjusted.ratioTail, 185);
  assert.equal(Math.round((adjusted.ratioTail / 10) * adjusted.wireDose), 259);
});

test('텔레메트리 파서는 머신 상태 코드와 저울 무게를 안전하게 해석한다', () => {
  const buf = new Uint8Array(14);
  buf[0] = 0x58;
  buf[5] = OPCODE.STATUS_NOTIFY;
  buf[6] = 0xC1;
  buf[7] = 0x0C; // no_water
  new DataView(buf.buffer).setFloat32(8, 142.5, true);
  const parsed = parseTelemetry(buf);
  assert.equal(parsed.stateKey, 'no_water');
  assert.ok(parsed.supplyIssue.includes('물'));
  assert.equal(parsed.weightGrams, 142.5);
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
