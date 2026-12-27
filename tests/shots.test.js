// 상품 화면 캡처의 크기와 파일 만들기.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert');
require('../src/shots.js');
const { fitSize, toFile } = globalThis.BrewShots;

test('캡처는 글자가 읽히는 폭으로 줄이고 키우지 않는다', () => {
  assert.deepEqual(fitSize(1170, 2532), { w: 1080, h: 2337 });
  assert.deepEqual(fitSize(600, 800), { w: 600, h: 800 });
  const long = fitSize(1170, 20000);
  assert.ok(long.w * long.h <= 8.01e6 && long.w > 600);
});
test('저장한 캡처를 사진 파일로 되돌린다', async () => {
  const f = toFile({ url: `data:image/jpeg;base64,${Buffer.from([255, 216, 255, 0]).toString('base64')}` }, 0);
  assert.equal(f.type, 'image/jpeg'); assert.equal(f.name, 'product-1.jpg');
  assert.deepEqual([...new Uint8Array(await f.arrayBuffer())], [255, 216, 255, 0]);
});
