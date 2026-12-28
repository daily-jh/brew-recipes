// 서버 저장. 실제 server/brew-store/store.py 를 띄우고 가짜 기기 둘로 맞춘다.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('node:child_process');
globalThis.Brew = { officialUrl: () => '' };
require('../src/journal.js'); require('../src/sync.js');
const S = globalThis.BrewSync, J = globalThis.BrewJournal, PORT = 18767, ORIGIN = 'https://daily-jh.github.io', ME = 'me@example.com';
let proc, dir;
const nap = ms => new Promise(r => setTimeout(r, ms));
async function boot() {
  proc = spawn('python3', [path.join(__dirname, '../server/brew-store/store.py'), '--data', dir, '--port', String(PORT)], { env: { ...process.env, BREW_ALLOWED_LOGIN: ME, BREW_ORIGIN: ORIGIN }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) return; } catch { await nap(50); } }
  throw new Error('서버가 뜨지 않음');
}
const halt = () => new Promise(r => { proc.once('exit', r); proc.kill('SIGKILL'); });
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brew-')); });
beforeEach(async () => { if (proc) await halt(); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir); await boot(); });
after(async () => { await halt(); fs.rmSync(dir, { recursive: true, force: true }); });

// 기기 하나. online 이 false 면 서버에 연결되지 않는다.
function device(data = {}) {
  const disk = new Map(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
  const d = {
    disk, online: true, sent: [], took: 0, busy: false, full: false, gate: null,
    get: k => { const v = disk.get(k); return v === undefined ? null : JSON.parse(v); }, set: (k, v) => disk.set(k, JSON.stringify(v)),
  };
  d.sync = S.create({
    read: d.get, write: (k, v) => { if (!(d.full && S.KEYS.includes(k))) d.set(k, v); }, took: () => d.took++, busy: () => d.busy, paint() {},
    async fetch(url, init) {
      if (!d.online) throw new TypeError('offline');
      if (init.body) { d.sent.push(init.body); if (d.gate) await d.gate(); }
      return fetch(url.replace(S.STORE, `http://127.0.0.1:${PORT}`), { ...init, headers: { ...init.headers, Origin: ORIGIN, 'Tailscale-User-Login': ME } });
    },
  });
  return d;
}
const bean = (id, left = 200, more = {}) => ({ ...J.makeBean({ id, name: `원두 ${id}`, grams: 200, left }, id, '2026-12-01T00:00:00.000Z'), ...more });
const brew = (id, at = '2026-12-20T00:00:00.000Z', more = {}) => ({ ...J.makeBrew({ id, at, slug: '5876', title: '5876', beanId: 'a', dose: 18 }), ...more });
const ids = (d, k) => (d.get(k) || []).map(x => x.id).sort().join('');

test('두 기기에 따로 있던 기록이 모두 모인다', async () => {
  const a = device({ 'brew-beans': [bean('a')], 'brew-journal': [brew('x')], 'brew-versions': null }), b = device({ 'brew-beans': [bean('b')], 'brew-journal': [brew('y', '2026-12-21T00:00:00.000Z')] });
  await a.sync.start(); await b.sync.start(); await a.sync.run();
  for (const d of [a, b]) { assert.equal(ids(d, 'brew-beans'), 'ab'); assert.deepEqual(d.get('brew-journal').map(x => x.id), ['y', 'x']); assert.equal(d.sync.view().state, 'ok'); }
  const n = a.sent.length + b.sent.length; await a.sync.run(); await b.sync.run();
  assert.equal(a.sent.length + b.sent.length, n, '바뀐 것이 없으면 다시 보내지 않는다');
});
test('켜지 않은 기기는 아무것도 보내지 않는다', async () => {
  let calls = 0; const s = S.create({ read: () => null, write() {}, took() {}, busy: () => false, paint() {}, fetch: async () => { calls++; } });
  s.touched('brew-journal'); await s.run(); assert.equal(calls, 0);
});
test('로그인 토큰과 설정은 보내지 않는다', async () => {
  const a = device({ 'brew-beans': [bean('a')], 'brew-xbloom-session': { memberId: 1, token: 'SECRET' }, 'brew-skin-v2': 'oled', 'brew-schedule': { time: '07:00' } });
  await a.sync.start();
  assert.ok(a.sent.length && !a.sent.join().includes('SECRET') && !a.sent.join().includes('oled') && !a.sent.join().includes('07:00'));
});
test('한 기기에서 지우면 다른 기기에서도 지워지고, 되살아나지 않는다', async () => {
  const a = device({ 'brew-beans': [bean('a'), bean('b')] }), b = device();
  await a.sync.start(); await b.sync.start(); assert.equal(ids(b, 'brew-beans'), 'ab');
  a.set('brew-beans', [bean('a')]); await a.sync.run(); await b.sync.run(); await a.sync.run();
  assert.equal(ids(a, 'brew-beans'), 'a'); assert.equal(ids(b, 'brew-beans'), 'a');
});
test('연결이 끊긴 채 두 기기에서 내려도 잔이 다 남고 원두는 두 잔만큼 준다', async () => {
  const a = device({ 'brew-beans': [bean('a')], 'brew-journal': [] }), b = device();
  await a.sync.start(); await b.sync.start();
  a.online = b.online = false;
  a.set('brew-beans', [bean('a', 182)]); a.set('brew-journal', [brew('x')]); await a.sync.run(); assert.equal(a.sync.view().state, 'away');
  b.set('brew-beans', [bean('a', 184, { grade: 'S' })]); b.set('brew-journal', [brew('y')]);
  a.online = b.online = true; await a.sync.run(); await b.sync.run(); await a.sync.run();
  for (const d of [a, b]) { assert.equal(ids(d, 'brew-journal'), 'xy'); assert.equal(d.get('brew-beans')[0].left, 166); assert.equal(d.get('brew-beans')[0].grade, 'S'); }
});
test('한쪽이 지운 것을 다른 쪽이 고쳤으면 고친 것을 살린다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }), b = device(); await a.sync.start(); await b.sync.start();
  a.set('brew-beans', []); b.set('brew-beans', [bean('a', 100)]);
  await a.sync.run(); await b.sync.run(); await a.sync.run();
  assert.equal(a.get('brew-beans')[0].left, 100); assert.equal(b.get('brew-beans')[0].left, 100);
});
test('올리는 사이 다른 기기가 고쳤으면 합쳐서 다시 올린다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }), b = device(); await a.sync.start(); await b.sync.start();
  a.set('brew-beans', [bean('a', 180)]); b.set('brew-beans', [bean('a', 190)]);
  a.gate = async () => { a.gate = null; await b.sync.run(); };
  await a.sync.run(); await b.sync.run();
  assert.equal(a.get('brew-beans')[0].left, 170); assert.equal(b.get('brew-beans')[0].left, 170);
});
test('맞추는 사이 이 기기에서 고친 것도 잃지 않는다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }), b = device(); await a.sync.start(); await b.sync.start();
  a.set('brew-beans', [bean('a', 180)]); a.gate = async () => { a.gate = null; a.set('brew-beans', [bean('a', 160)]); };
  await a.sync.run(); await a.sync.run(); await b.sync.run();
  assert.equal(b.get('brew-beans')[0].left, 160);
});
test('저장값이 통째로 사라진 것은 지운 것으로 보지 않고 서버에서 되찾는다', async () => {
  const a = device({ 'brew-beans': [bean('a')], 'brew-journal': [brew('x')] }), b = device(); await a.sync.start(); await b.sync.start();
  a.disk.delete('brew-journal'); await a.sync.run(); await b.sync.run();
  assert.equal(ids(a, 'brew-journal'), 'x'); assert.equal(ids(b, 'brew-journal'), 'x');
});
test('300잔이 넘어 빠진 옛 잔은 서버에 남고 다시 내려오지 않는다', async () => {
  const day = i => new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString(), all = Array.from({ length: 300 }, (_, i) => brew(`n${i}`, day(i))).reverse();
  const a = device({ 'brew-journal': all }); await a.sync.start();
  a.set('brew-journal', J.trim([brew('new', day(400)), ...all])); const n = a.sent.length; await a.sync.run();
  assert.deepEqual(Object.keys(JSON.parse(a.sent[n]).items), ['brew/new']);
  const b = device(); await b.sync.start(); assert.equal(b.get('brew-journal').length, 301);
  await a.sync.run(); assert.equal(a.get('brew-journal').length, 300);
});
test('저장 공간이 모자라 못 적은 기록을 지운 것으로 보지 않는다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }), b = device(); await a.sync.start();
  b.full = true; await b.sync.start(); assert.equal(b.sync.view().state, 'full'); await b.sync.run(); await a.sync.run();
  assert.equal(ids(a, 'brew-beans'), 'a'); b.full = false; await b.sync.run(); assert.equal(ids(b, 'brew-beans'), 'a');
});
test('추출 중에는 맞추지 않는다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }); a.busy = true; await a.sync.start(); assert.equal(a.sent.length, 0); a.sync.stop();
});
test('처음 켤 때 겹치면 서버 것을 쓰고 이 기기 것은 따로 남긴다', async () => {
  const a = device({ 'brew-beans': [bean('a', 150)] }), b = device({ 'brew-beans': [bean('a', 90)] }); await a.sync.start(); await b.sync.start();
  assert.equal(b.get('brew-beans')[0].left, 150); assert.equal(b.get('brew-sync-before').items['bean/a'].left, 90);
});
test('서버 저장소가 새로 만들어져도 기기의 기록이 지워지지 않고 다시 올라간다', async () => {
  const a = device({ 'brew-beans': [bean('a')] }); await a.sync.start();
  await halt(); fs.rmSync(dir, { recursive: true }); fs.mkdirSync(dir); await boot();
  await a.sync.run(); assert.equal(ids(a, 'brew-beans'), 'a');
  const b = device(); await b.sync.start(); assert.equal(ids(b, 'brew-beans'), 'a');
});
test('서버를 껐다 켜도 기록이 남는다', async () => {
  const a = device({ 'brew-beans': [bean('a')], 'brew-versions': { '5876': { def: 1, list: [{ n: 1, grind: 60, ratio: 16, why: '' }] } } }); await a.sync.start();
  await halt(); await boot(); const b = device(); await b.sync.start();
  assert.equal(ids(b, 'brew-beans'), 'a'); assert.equal(b.get('brew-versions')['5876'].list[0].grind, 60);
});
test('서버에서 온 이상한 값은 기록에 넣지 않는다', () => {
  const none = { items: new Map(), gone: new Set() }, remote = { 'bean/a': { v: '{"id":"b","name":"x"}', r: 1 }, 'bean/c': { v: 'x', r: 2 }, 'bean/"><b': { v: '{}', r: 3 }, 'evil/a': { v: '{}', r: 4 }, 'recipe/z': { v: '{"slug":"z"}', r: 5 } };
  assert.equal(S.plan(none, {}, remote).change.size, 0);
});
test('저장값 이름과 서버 주소가 다른 곳과 맞는다', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8'), app = fs.readFileSync(path.join(__dirname, '../src/app.js'), 'utf8');
  assert.match(html, new RegExp(`connect-src [^;]*${S.STORE.replace(/[.]/g, '\\.')}[; ]`));
  assert.ok(app.includes("!k.startsWith('brew-sync')")); assert.ok(!S.KEYS.some(k => /session|sync/.test(k)));
});
test('300잔이 넘어 빠진 잔도 평생 기록에서 읽고, 이 기기에는 적지 않는다', async () => {
  const at = i => new Date(Date.parse('2026-01-01T00:00:00Z') + i * 3600000).toISOString(), all = Array.from({ length: 300 }, (_, i) => brew(`n${i}`, at(i + 1))).reverse();
  const a = device({ 'brew-beans': [bean('a')], 'brew-journal': [...all.slice(1), brew('old', at(0))] });
  assert.equal(await a.sync.past(), null, '꺼 두었으면 부르지 않는다');
  await a.sync.start(); a.set('brew-journal', all); await a.sync.run();
  const kept = [...a.disk].map(x => x.join()).join(), got = await a.sync.past();
  assert.equal(got.brews.length, 301); assert.ok(got.brews.some(b => b.id === 'old')); assert.equal(got.beans.length, 1);
  assert.equal([...a.disk].map(x => x.join()).join(), kept); assert.equal(J.withPast(a.get('brew-journal'), got.brews).length, 301);
  a.online = false; await assert.rejects(a.sync.past());
});
