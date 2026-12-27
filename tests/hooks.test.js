// 디자인을 바꾸다 누름에 쓰는 속성이나 id가 빠지면 알려 준다.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
const js = ['app.js', 'screens.js', 'live.js', 'machine.js'].map(read).join('\n'), all = js + read('index.html') + read('account.js') + read('schedule-link.js');
const found = (re, text) => [...new Set([...text.matchAll(re)].map(m => m[1]))];

test('코드가 찾는 data 속성이 화면 어딘가에 있다', () => {
  const wanted = found(/\[(data-[a-z-]+)/g, js);
  assert.ok(wanted.length > 40, '속성을 읽지 못함');
  // tasteRow 는 data-${name} 으로 쓴다
  const missing = wanted.filter(n => n !== 'data-taste' && !new RegExp(`<[^<]*\\s${n}(?=[\\s=>"$/])`).test(all));
  assert.deepEqual(missing, []);
});
test('코드가 찾는 id가 화면 어딘가에 있다', () => {
  const wanted = [...found(/getElementById\('([^']+)'\)/g, js), ...found(/target\.id === '([^']+)'/g, js)];
  assert.ok(wanted.length > 40, 'id를 읽지 못함');
  const missing = wanted.filter(id => !all.includes(`id="${id}"`) && !all.includes(`'${id}'}"`) && !js.includes(`pick('${id}'`));
  assert.deepEqual([...new Set(missing)], []);
});
test('보관 파일에 로그인 토큰이 들어가지 않는다', () => {
  const extras = read('app.js').match(/extras: \(\) => \((.*)\),/)[1];
  assert.ok(!/session|token/i.test(extras) && !/brew-xbloom-session/.test(read('screens.js')));
});
