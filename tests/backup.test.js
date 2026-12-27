// 자동 백업의 줄이기와 남길 날 고르기.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert');
require('../src/backup.js');
const { pack, unpack, stale } = globalThis.BrewBackup;

test('줄인 백업은 그대로 풀리고 주소에 넣을 수 있는 글자만 쓴다', async () => {
  const raw = JSON.stringify({ beans: Array.from({ length: 400 }, (_, i) => ({ id: `b${i}`, name: `케냐 ☕ ${i}` })) }), packed = await pack(raw);
  assert.match(packed, /^brew-gz:[\w-]+$/); assert.ok(packed.length < raw.length / 3);
  assert.equal(await unpack(`\n${packed}\n`), raw);
});
test('줄이지 않은 백업도 읽고, 잘린 백업은 알려 준다', async () => {
  assert.equal(await unpack(' {"a":1} '), '{"a":1}');
  const packed = await pack('{"a":"가나다라마바사"}');
  await assert.rejects(unpack(packed.slice(0, -12)), /잘려서/); await assert.rejects(unpack('brew-gz:%%'), /잘려서/);
});
test('날마다 남긴 백업은 최근 7벌만 둔다', () => {
  const days = ['2026-12-20', '2026-12-31', '2026-12-01', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
  assert.deepEqual(stale(days), ['2026-12-20', '2026-12-01']); assert.deepEqual(stale(days.slice(0, 7)), []);
});
