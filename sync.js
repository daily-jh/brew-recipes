// 서버 저장. 이 브라우저의 기록을 지훈의 서버(server/brew-store)와 맞춘다. 백업 화면에서 켠 기기만 쓴다.
//   원두, 추출 기록, 맛 대결, 내 레시피, 레시피 버전을 기록 하나씩 맞춘다. 로그인 토큰, 상품 캡처, 화면 설정, 예약은 보내지 않는다.
//   서버는 내 Tailscale 기기에서만 열린다. 연결되지 않으면 이 브라우저에 두었다가 다음에 올린다.
// 'brew-sync'      켜 두었는지와 마지막으로 맞춘 때
// 'brew-sync-base' 마지막으로 맞춘 모습. 항목마다 서버 번호 r과 내용 표시 h. 여기와 다르면 이 기기에서 고친 것이다
(function (root) {
  const STORE = 'https://toss-server.tail4391eb.ts.net:8444'; // index.html 의 connect-src 와 같아야 한다
  const CFG = 'brew-sync', BASE = 'brew-sync-base', J = root.BrewJournal, OLD = '1970-01-01T00:00:00.000Z';
  const ID = /^[\w-]{1,40}$/, SLUG = /^[\w가-힣-]{1,80}$/;
  // 받은 것은 백업을 읽을 때와 같은 검사를 거친다. 못 읽는 것은 null.
  const KINDS = {
    bean: { key: 'brew-beans', id: 'id', ok: ID, make: (v, id) => v.name ? J.makeBean(v, id, OLD) : null },
    brew: { key: 'brew-journal', id: 'id', ok: ID, make: v => v.slug ? J.makeBrew(v) : null },
    duel: { key: 'brew-duels', id: 'id', ok: ID, make: v => v.a && v.b ? J.makeDuel(v, OLD) : null },
    recipe: { key: 'brew-custom-recipes', id: 'slug', ok: SLUG, make: v => J.makeRecipe(v) },
    version: { key: 'brew-versions', map: true, ok: SLUG, make: (v, id) => J.mergeVersions({}, { [id]: v }, OLD)[id] || null },
  };
  const KEYS = Object.values(KINDS).map(k => k.key);
  const kindOf = k => KINDS[k.slice(0, k.indexOf('/'))], idOf = k => k.slice(k.indexOf('/') + 1);
  // 내용 표시. 같은지만 보면 되므로 짧게 줄인다 (53비트 두 갈래 해시와 길이).
  function mark(text) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${text.length.toString(36)}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
  }

  // 저장값을 항목으로 편다. 저장값이 통째로 없으면 지운 것이 아니라 모르는 것이라 gone 에 적는다.
  function spread(read) {
    const items = new Map(), gone = new Set();
    for (const [name, k] of Object.entries(KINDS)) {
      const v = read(k.key);
      if (k.map ? !v || typeof v !== 'object' || Array.isArray(v) : !Array.isArray(v)) { gone.add(name); continue; }
      for (const [id, x] of k.map ? Object.entries(v) : v.map(x => [x && x[k.id], x])) if (x && typeof id === 'string' && k.ok.test(id)) items.set(`${name}/${id}`, x);
    }
    return { items, gone };
  }
  // 항목 변화를 저장값에 얹는다. 자리를 지키고 새것은 앞에 둔다.
  function lay(read, changes) {
    const out = {};
    for (const [name, k] of Object.entries(KINDS)) {
      const mine = [...changes].filter(([key]) => key.startsWith(`${name}/`)).map(([key, v]) => [idOf(key), v]);
      if (!mine.length) continue;
      const now = read(k.key), by = new Map(mine);
      if (k.map) {
        const next = { ...(now && typeof now === 'object' && !Array.isArray(now) ? now : {}) };
        for (const [id, v] of mine) if (v) next[id] = v; else delete next[id];
        out[k.key] = next;
      } else {
        const list = Array.isArray(now) ? now : [], had = new Set(list.map(x => x && x[k.id]));
        const next = [...mine.filter(([id, v]) => v && !had.has(id)).map(([, v]) => v), ...list.map(x => x && by.has(x[k.id]) ? by.get(x[k.id]) : x).filter(Boolean)];
        out[k.key] = name === 'brew' ? next.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : next;
      }
    }
    return out;
  }

  // 두 기기가 같은 것을 함께 고쳤을 때. 칸마다 한쪽만 고쳤으면 고친 쪽, 둘 다면 이 기기. 원두의 남은 양은 양쪽에서 쓴 만큼 뺀다.
  function blend(was, mine, theirs) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), out = { ...theirs };
    if (!was) return mine;
    for (const f of new Set([...Object.keys(mine), ...Object.keys(theirs)])) if (!same(mine[f], was[f])) out[f] = mine[f];
    if (Number.isFinite(was.left) && Number.isFinite(mine.left) && Number.isFinite(theirs.left)) out.left = Math.max(0, Math.round((theirs.left + mine.left - was.left) * 10) / 10);
    return out;
  }

  // 이 기기의 모습, 마지막으로 맞춘 모습, 서버에서 온 것을 견준다.
  //   change  이 기기에 적을 것(null 이면 지움)   push  서버로 보낼 것   items  새 base
  function plan({ items: here, gone }, base, remote) {
    const items = { ...base }, change = new Map(), push = {}, before = {};
    // 기록은 300잔까지만 둔다. 넘쳐서 빠진 옛 잔은 지운 것이 아니므로 서버에 남긴다.
    const brews = [...here].filter(([k]) => k.startsWith('brew/')).map(([, v]) => Date.parse(v.at) || 0), oldest = brews.length >= 300 ? Math.min(...brews) : -Infinity;
    for (const k of new Set([...here.keys(), ...Object.keys(base), ...Object.keys(remote)])) {
      const kind = kindOf(k);
      if (!kind || !kind.ok.test(idOf(k))) continue;
      const mine = here.get(k), b = base[k], text = mine ? JSON.stringify(mine) : '', r = remote[k] && (!b || remote[k].r > b.r) ? remote[k] : null;
      let theirs = null;
      if (r && r.v !== null) { try { theirs = kind.make(JSON.parse(r.v), idOf(k)); } catch { theirs = null; } if (!theirs || (kind.id && theirs[kind.id] !== idOf(k))) { if (mine) push[k] = { v: JSON.stringify(mine), was: r.r }; continue; } }
      const old = k.startsWith('brew/') && (Date.parse((theirs || {}).at) || (b || {}).at || 0) < oldest;
      const lost = !mine && (gone.has(k.slice(0, k.indexOf('/'))) || old);
      const dirty = !lost && (b ? (mine ? mark(text) !== b.h : b.h !== '') : Boolean(mine));
      const note = (rev, v, t) => ({ r: rev, h: v ? mark(t || JSON.stringify(v)) : '', ...(v && k.startsWith('bean/') ? { v } : {}), ...(v && k.startsWith('brew/') ? { at: Date.parse(v.at) || 0 } : {}) });
      if (!r) { if (dirty) push[k] = { v: mine ? text : null, was: b ? b.r : 0 }; continue; }
      if (lost && old) { items[k] = note(r.r, theirs); continue; }
      if (!dirty || (theirs && mine && (r.v === text || JSON.stringify(theirs) === text))) {
        const alike = theirs && r.v === text;
        items[k] = note(r.r, alike ? mine : theirs);
        if (!alike && (theirs ? JSON.stringify(theirs) !== text : mine)) change.set(k, theirs);
        continue;
      }
      // 양쪽이 함께 고쳤다. 한쪽이 지웠으면 남아 있는 쪽을 살린다.
      if (!b) { items[k] = note(r.r, theirs); if (theirs) { before[k] = mine; change.set(k, theirs); } else push[k] = { v: text, was: r.r }; continue; } // 처음 켤 때 겹치면 서버 것을 쓴다
      items[k] = note(r.r, theirs);
      const next = !mine ? theirs : !theirs ? mine : blend(b.v, mine, theirs);
      if (!next) continue;
      if (JSON.stringify(next) !== text) change.set(k, next);
      if (!theirs || JSON.stringify(next) !== JSON.stringify(theirs)) push[k] = { v: JSON.stringify(next), was: r.r };
    }
    return { change, push, items, before };
  }

  // ctx: read, write, took(바뀐 저장값을 화면에 알림), busy(추출 중), paint(상태 글자를 고침), fetch
  function create(ctx) {
    const { read, write } = ctx, get = ctx.fetch || ((...a) => root.fetch(...a));
    let state = read(CFG) && read(CFG).on ? 'wait' : 'off', running = null, again = false, timer = 0;
    const on = () => Boolean((read(CFG) || {}).on);
    const set = next => { state = next; ctx.paint(); };

    async function call(path, body) {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
      try {
        const res = await get(STORE + path, { method: body ? 'POST' : 'GET', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), credentials: 'omit', cache: 'no-store', signal: stop.signal });
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        return await res.json();
      } finally { clearTimeout(t); }
    }

    async function round() {
      const kept0 = read(BASE) || {}, { gone } = spread(read);
      // 이 브라우저의 목록만 사라졌으면(저장값 정리 등) 서버에서 처음부터 다시 받는다
      const saved = Object.keys(kept0.items || {}).some(k => gone.has(k.slice(0, k.indexOf('/')))) ? {} : kept0;
      let got = await call(`/api/state?since=${Number(saved.seq) || 0}`), base = saved;
      // 서버 저장소가 새로 만들어졌거나 옛 백업으로 되돌린 것이면 처음 켤 때처럼 맞춘다. 양쪽 어디에 있든 남는다.
      if (saved.id !== got.id || got.seq < saved.seq) { base = {}; if (saved.seq) got = await call('/api/state?since=0'); }
      if (!on()) return true;
      if (ctx.busy()) { again = true; return true; } // 기다리는 사이 추출이 시작됐다
      const p = plan(spread(read), base.items || {}, got.items);
      if (Object.keys(p.before).length) write('brew-sync-before', { at: new Date().toISOString(), items: p.before });
      if (p.change.size) for (const [key, v] of Object.entries(lay(read, p.change))) write(key, v);
      // 이 브라우저에 다 적혔는지 확인한 뒤에만 맞춘 것으로 친다. 저장 공간이 모자라 못 적은 것을 지운 것으로 보면 안 된다.
      const wrote = spread(read).items;
      for (const [k, v] of p.change) if ((v ? JSON.stringify(v) : '') !== (wrote.has(k) ? JSON.stringify(wrote.get(k)) : '')) throw Object.assign(new Error('저장 공간'), { full: true });
      const kept = { id: got.id, seq: got.seq, items: p.items };
      write(BASE, kept);
      if (p.change.size) ctx.took();
      const keys = Object.keys(p.push);
      if (!keys.length) return true;
      const sent = await call('/api/push', { id: got.id, items: p.push });
      if (!on()) return true;
      for (const [k, r] of Object.entries(sent.took)) {
        const v = p.push[k].v === null ? null : JSON.parse(p.push[k].v);
        kept.items[k] = { r, h: v ? mark(p.push[k].v) : '', ...(v && k.startsWith('bean/') ? { v } : {}), ...(v && k.startsWith('brew/') ? { at: Date.parse(v.at) || 0 } : {}) };
      }
      write(BASE, kept);
      return !sent.stale.length;
    }

    function run() {
      if (!on()) return Promise.resolve();
      if (running) { again = true; return running; }
      if (ctx.busy()) { later(30000); return Promise.resolve(); }
      clearTimeout(timer); again = false; set('busy');
      running = (async () => {
        let next = 0;
        try {
          for (let i = 0; i < 4; i++) if (await round()) break; // 그사이 다른 기기가 고쳤으면 다시 받아 합친다
          if (on()) { write(CFG, { on: true, at: Date.now() }); set('ok'); }
        } catch (e) {
          if (on()) set(e.full ? 'full' : e.status === 403 ? 'login' : e.status ? 'error' : 'away');
          next = e.status === 409 ? 2000 : 0;
        }
        running = null;
        if (again || next) later(next || 1500);
      })();
      return running;
    }
    // 서버에 있는 잔과 원두를 모두 읽기만 한다. 300잔이 넘어 이 브라우저에서 빠진 옛 잔을 보려는 것이라 저장값은 건드리지 않는다.
    async function past() {
      if (!on()) return null;
      const { items } = await call('/api/state?since=0'), out = { bean: [], brew: [] };
      for (const [k, x] of Object.entries(items)) {
        const name = k.slice(0, k.indexOf('/'));
        if (!out[name] || !x || typeof x.v !== 'string' || !KINDS[name].ok.test(idOf(k))) continue;
        try { const v = KINDS[name].make(JSON.parse(x.v), idOf(k)); if (v && v.id === idOf(k)) out[name].push(v); } catch { /* 못 읽는 것은 세지 않는다 */ }
      }
      return { beans: out.bean, brews: out.brew };
    }
    function later(ms = 2000) { if (!on()) return; clearTimeout(timer); timer = setTimeout(run, ms); if (timer.unref) timer.unref(); }

    return {
      run, later, past,
      touched(key) { if (KEYS.includes(key)) { if (running) again = true; else later(); } },
      start() { write(BASE, null); write(CFG, { on: true, at: 0 }); return run(); },
      stop() { clearTimeout(timer); write(CFG, null); write(BASE, null); set('off'); },
      view: () => ({ state, at: Number((read(CFG) || {}).at) || 0 }),
    };
  }

  root.BrewSync = { STORE, KEYS, spread, lay, blend, plan, mark, create };
})(typeof window !== 'undefined' ? window : globalThis);
