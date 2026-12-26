// DESIGN.md 의 표와 src/index.html 의 실제 CSS를 대조한다.  사용법: node --test tests/
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const css = read('src/index.html'), doc = read('DESIGN.md');
const recipes = JSON.parse(read('dist/recipes.json'));

const block = sel => {
  const at = css.indexOf(sel + '{');
  assert.ok(at >= 0, `${sel} 블록이 없음`);
  return css.slice(at, css.indexOf('}', at));
};
const tokens = body => Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):([^;}]+)/g)].map(m => [m[1], m[2].trim()]));
const SKINS = ['coffee', 'studio', 'forest', 'oled'];
const COLOR = ['--bg', '--surface', '--surface-2', '--surface-hover', '--glass', '--ink', '--soft', '--line', '--line-strong', '--green', '--green-soft', '--on', '--water', '--water-soft', '--compare', '--warn', '--warn-soft', '--band', '--band-ink', '--band-soft', '--band-water'];

test('모든 스킨이 같은 색 토큰을 빠짐없이 정한다', () => {
  for (const s of SKINS) {
    const t = tokens(block(`:root[data-skin="${s}"]`));
    for (const k of COLOR) assert.ok(t[k], `${s} 스킨에 ${k} 없음`);
  }
});

test('coffee 스킨 값이 DESIGN.md 표와 같다', () => {
  const t = tokens(block(':root[data-skin="coffee"]'));
  const rows = [...doc.split('### 레시피 색')[0].split('### coffee')[1].matchAll(/\| `(--[a-z0-9-]+)` \| `(#[0-9a-f]{6})` \|/g)];
  assert.ok(rows.length >= 10, '표를 읽지 못함');
  for (const [, k, v] of rows) assert.equal(t[k], v, `${k}`);
});

test('레시피 색이 표와 CSS에 같고, 원장의 레시피마다 서로 다른 색이 있다', () => {
  const table = [...doc.matchAll(/\| `([a-z]+)` \| [^|]+\| `(#[0-9a-f]{6})` \| `(#[0-9a-f]{6})` \|/g)];
  assert.equal(table.length, 6);
  for (const [, name, tone, deep] of table) {
    const t = tokens(block(`[data-tone="${name}"]`));
    assert.equal(t['--tone'], tone, name); assert.equal(t['--tone-deep'], deep, name);
  }
  const names = table.map(r => r[1]), used = recipes.map(r => r.tone);
  for (const u of used) assert.ok(names.includes(u), `원장의 tone ${u} 이 표에 없음`);
  assert.equal(new Set(used).size, recipes.length, '레시피 색이 겹침');
});

// WCAG 대비. 4.5:1 이상이어야 본문 글자로 쓴다.
const lum = hex => { const c = hex.match(/[0-9a-f]{2}/g).map(h => parseInt(h, 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
test('coffee 스킨 글자 대비가 4.5:1 이상이다', () => {
  const t = tokens(block(':root[data-skin="coffee"]'));
  for (const [fg, bg] of [['--ink', '--bg'], ['--soft', '--bg'], ['--soft', '--surface'], ['--on', '--green'], ['--warn', '--surface'], ['--band-ink', '--band'], ['--band-soft', '--band']])
    assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${fg} / ${bg} = ${ratio(t[fg], t[bg]).toFixed(2)}`);
  for (const [, , , deep] of [...doc.matchAll(/\| `([a-z]+)` \| [^|]+\| `(#[0-9a-f]{6})` \| `(#[0-9a-f]{6})` \|/g)])
    assert.ok(ratio(t['--band-soft'], deep) >= 4.5, `머리띠 ${deep} 위 보조 글자`);
});
