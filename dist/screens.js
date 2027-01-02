// 실시간 추출(#live), 추출 기록(#journal), 원두(#beans) 화면과 그 저장값.
// app.js 가 BrewScreens.create(ctx)로 만들고, 화면을 그릴 때와 눌렀을 때 불러 준다.
(function (root) {
  const J = root.BrewJournal, L = root.BrewLive, AI = root.BrewAI, S = root.BrewShots, B = root.BrewBackup, G = root.BrewGrind, F = root.BrewFlavor, C = root.BrewCommunity, T = root.BrewTaste, W = root.BrewBeanList, LIST = root.BrewBeanData;
  const BEANS = 'brew-beans', BREWS = 'brew-journal', PREFS = 'brew-bean-prefs', PENDING = 'brew-pending-buy', DRAFT = 'brew-live', DUELS = 'brew-duels', DUEL = 'brew-duel', READING = 'brew-reading', GRINDS = 'brew-grinds', BACKUP = 'brew-backup', PICKS = 'brew-picks', VERSIONS = 'brew-versions', UNDO = 'brew-undo', UNSURE = 'brew-unsure';
  const SAVER = '브루 백업'; // 아이폰 단축어 이름. 화면의 안내와 같아야 한다
  const naver = q => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`;
  const won = n => `${n.toLocaleString('ko-KR')}원`;
  const day = ts => new Date(ts).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
  const ext = 'target="_blank" rel="noopener noreferrer"';

  // 원두 이름 뒤의 조사. 받침을 알 수 없는 글자(영문 등)는 받침이 없는 것으로 본다.
  function josa(name, withFinal, without) {
    // 숫자는 0부터 9까지 읽는 소리의 받침 번호로 본다
    const end = name.slice(-1), code = end.charCodeAt(0) - 0xAC00, final = /\d/.test(end) ? [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][end] : code >= 0 && code < 11172 ? code % 28 : 0;
    return name + (final && !(withFinal === '으로' && final === 8) ? withFinal : without);
  }

  function create(ctx) {
    const { read, write, esc, clock, notify, render, findRecipe, toneOf, total, addLog, ble } = ctx;
    const nowIso = () => new Date().toISOString();
    const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const list = key => Array.isArray(read(key)) ? read(key) : [];
    let beans = list(BEANS).filter(b => b && b.id), brews = list(BREWS).filter(b => b && b.id);
    let prefs = { active: '', ship: 3, ...(read(PREFS) || {}) };
    let live = null, form = null, openBrew = '', moved = '', fixing = '', shopQuery = '', find = null, monthKey = '', bagText = '';
    let reading = read(READING) || '', answer = null, readText = '', openShot = ''; // 레시피를 고르는 중인 원두와 AI가 준 답
    let duels = list(DUELS), duel = read(DUEL), revealed = null;
    let picks = T.makePicks(read(PICKS)), pickText = '', openPick = null, pairWith = ''; // AI가 찾아 준 살 원두, 견줄 잔
    let listSort = '', listAll = false, openItem = ''; // 쌓는 원두 목록의 순서, 모두 보기, 펼친 원두
    const folds = new Set(); // 다음에 살 원두에서 펼쳐 둔 칸
    const setPicks = next => { picks = T.makePicks(next); write(PICKS, picks); };

    let versions = J.mergeVersions({}, read(VERSIONS), nowIso());
    let backup = { at: 0, sent: 0, seen: 0, asked: 0, ...(read(BACKUP) || {}) };
    const setBackup = next => { backup = { ...backup, ...next }; write(BACKUP, backup); };

    // 저장하기 전에 다른 탭이 남긴 것을 먼저 합친다. base 는 마지막으로 맞춘 목록이다.
    let base = { beans, brews, duels, versions };
    const rows = v => Object.entries(v || {}).map(([id, value]) => ({ id, value }));
    function pull() {
      const byTime = (a, b) => Date.parse(b.at) - Date.parse(a.at), stored = read(VERSIONS), old = JSON.stringify([beans, brews, duels, versions]);
      beans = J.sync(base.beans, beans, read(BEANS)); brews = J.sync(base.brews, brews, read(BREWS)).sort(byTime); duels = J.sync(base.duels, duels, read(DUELS)).sort(byTime);
      if (stored) versions = Object.fromEntries(J.sync(rows(base.versions), rows(versions), rows(J.mergeVersions({}, stored, nowIso()))).map(x => [x.id, x.value]));
      return old !== JSON.stringify([beans, brews, duels, versions]);
    }
    // fresh 는 백업으로 통째로 바꿀 때다. 저장된 것을 합치지 않고 지금 목록만 남긴다.
    function save(fresh = false) {
      if (fresh !== true) pull();
      brews = J.trim(brews); base = { beans, brews, duels, versions };
      write(BEANS, beans); write(BREWS, brews); write(DUELS, duels); write(VERSIONS, versions);
    }
    // 다른 탭에서 바뀌었거나 이 탭으로 돌아왔을 때 새 목록을 보여 준다. 적던 글이 있으면 화면은 그대로 둔다.
    function catchUp(more = false) {
      const changed = pull() || more;
      base = { beans, brews, duels, versions };
      if (changed && !form && !(document.activeElement && document.activeElement.matches('input, textarea, select'))) render();
    }
    root.addEventListener('storage', e => { if ([BEANS, BREWS, DUELS, VERSIONS].includes(e.key)) catchUp(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') catchUp(); });
    const setPrefs = next => { prefs = { ...prefs, ...next }; write(PREFS, prefs); };
    const setDuel = next => { duel = next; write(DUEL, duel); };
    const hidden = b => Boolean(duel && b.duel && b.duel === duel.id); // 대결이 끝날 때까지 이름을 가린다
    const nameOf = b => hidden(b) ? '맛 대결 커피' : b.title;
    const beanOf = id => beans.find(b => b.id === id);
    const activeBean = () => { const b = beanOf(prefs.active); return b && b.left > 0 ? b : null; };
    const patchBean = (id, next) => { beans = beans.map(b => b.id === id ? { ...b, ...next } : b); save(); };
    const cupsLeft = (b, dose = 15) => Math.floor(b.left / dose);
    const supply = () => J.supply(beans, brews, Date.now(), { shipDays: prefs.ship });

    // 지금 쓰는 원두에 맞춘 값이 먼저이고, 없으면 기본으로 정한 버전을 쓴다. 원본 레시피는 그대로다.
    const original = J.baseOf;
    const versionsOf = slug => versions[slug] || { def: 1, list: [] };
    const setVersions = next => { versions = next; save(); };
    // 버전이 생기기 전에 분쇄 가이드가 원두 없이 정해 둔 값은 기본 버전으로 옮긴다.
    if (read(GRINDS)) { setVersions(J.takeGrinds(versions, read(GRINDS), ctx.recipes(), nowIso())); if (read(VERSIONS)) write(GRINDS, null); }
    function usedSet(r, b = activeBean()) {
      const o = original(r), mine = b && (b.grinds[r.slug] || (b.ratios || {})[r.slug]);
      if (mine) return { grind: b.grinds[r.slug] || o.grind, ratio: (b.ratios || {})[r.slug] || o.ratio, by: 'bean' };
      const { def, list } = versionsOf(r.slug), d = list.find(v => v.n === def);
      return d ? { grind: d.grind, ratio: d.ratio, by: 'default' } : { grind: o.grind, ratio: o.ratio, by: '' };
    }
    function tuned(r) {
      if (!r || r.tuned) return r;
      const set = usedSet(r), next = set.by ? J.withSet(r, set) : r;
      return next === r ? r : { ...next, tuned: { by: set.by, grind: r.config.grinderSize, water: r.water } };
    }
    // 원두에 맞춘 값을 바꾸고 버전으로 남긴다. 원두를 고르지 않았으면 기본 버전으로 정한다.
    function useSet(r, set, why, bean = activeBean()) {
      const o = original(r), full = { grind: set.grind || o.grind, ratio: set.ratio || o.ratio };
      const { all, n } = J.addVersion(versions, r.slug, { ...full, why, beanName: bean ? bean.name : '' }, o, nowIso());
      if (bean) { setVersions(all); patchBean(bean.id, { grinds: { ...bean.grinds, [r.slug]: full.grind }, ratios: { ...bean.ratios, [r.slug]: Math.round(full.ratio * 1000) / 1000 } }); }
      else setVersions({ ...all, [r.slug]: { ...(all[r.slug] || { list: [] }), def: n } });
      return n;
    }
    const versionWay = n => n === 1 ? '처음 값으로' : josa(`버전 ${n}`, '으로', '로');
    const changeText = (from, to, dose) => [from.grind !== to.grind ? `분쇄도 ${from.grind}에서 ${to.grind}` : '', Math.abs(from.ratio - to.ratio) > 0.05 ? `물 ${Math.round(from.ratio * dose)}ml에서 ${Math.round(to.ratio * dose)}ml` : ''].filter(Boolean).join(', ') || '처음 값과 같아요';
    function versionBox(r) {
      const { def, list } = versionsOf(r.slug), o = original(r), now = usedSet(r), b = activeBean();
      if (!list.length) return '';
      const mine = v => brews.filter(x => x.slug === r.slug && x.grind === v.grind && x.dose && Math.abs(x.water / x.dose - v.ratio) < 0.1 && x.taste !== null && !hidden(x));
      return `<section class="block stack" id="versions"><h2>버전</h2><p class="small soft">맛을 보고 바꾼 값이에요. 처음 값은 늘 버전 1에 있어요.</p><ul class="rebuy">${[{ n: 1, ...o, why: '' }, ...list].map(v => {
        const rated = mine(v), good = rated.filter(x => x.taste === 0 && !x.strength).length, on = v.grind === now.grind && Math.abs(v.ratio - now.ratio) < 0.05;
        return `<li><div><strong>버전 ${v.n}${v.n === def ? ', 기본' : ''}</strong><p class="small">${v.n === 1 ? `처음 값, 분쇄도 ${o.grind}, 물 ${r.water}ml` : esc(changeText(o, v, o.dose))}</p>
          <p class="small soft">${[v.beanName ? `${esc(v.beanName)}에 맞춤` : '', rated.length ? `${rated.length}잔 중 ${good}잔이 딱 좋았어요` : v.n === 1 ? '' : '아직 맛을 남기지 않았어요'].filter(Boolean).join('. ')}</p></div>
          <div class="shop-links">${on ? '<span class="chip ok">쓰는 중</span>' : `<button type="button" class="btn sm" data-use-version="${v.n}" data-slug="${esc(r.slug)}">쓰기</button>`}${v.n !== def && (good || v.n === 1) ? `<button type="button" class="btn sm" data-default-version="${v.n}" data-slug="${esc(r.slug)}">기본으로</button>` : ''}</div></li>`; }).join('')}</ul>
        <p class="small soft">${b ? `‘쓰기’는 ${esc(b.name)}에만, ‘기본으로’는 따로 맞추지 않은 모든 원두에 써요.` : '‘기본으로’ 정한 값은 따로 맞추지 않은 모든 원두에 써요.'}</p></section>`;
    }

    // ---- 실시간 추출 ----
    function begin(recipe, { demo = false, blind = '' } = {}) {
      if (live) clearInterval(live.timer);
      const bean = demo ? null : activeBean(), startedAt = demo ? 0 : Date.now();
      live = { recipe, demo, blind, bean, startedAt, clock: demo ? 0 : null, brewId: '', tracker: L.createTracker({ pours: recipe.config.pourList, dose: recipe.config.dose, startedAt }) };
      if (!demo) {
        write(DRAFT, { slug: recipe.slug, title: recipe.title, tone: toneOf(recipe), dose: recipe.config.dose, grind: recipe.config.grinderSize, water: recipe.water, planned: Math.round(total(recipe)), beanId: bean ? bean.id : '', beanName: bean ? bean.name : '', duel: blind && duel ? duel.id : '', at: new Date(startedAt).toISOString() });
        ble.keepAwake(true);
      }
      live.timer = setInterval(step, demo ? 125 : 500);
      if (ctx.route().name === 'live') render(); else location.hash = '#live';
    }
    const time = () => live.demo ? live.clock : Date.now();

    function step() {
      if (live.demo) live.clock += 1500; // 12배속
      const now = time();
      live.tracker.push(live.demo ? L.rehearse(live.recipe.config.pourList, live.recipe.config.dose, now / 1000 - 12) : ble.getState().telemetry, now);
      if (live.tracker.view(now).status !== 'running') end(); else paint();
    }

    function record(draft, result, use = true) {
      const bean = beanOf(draft.beanId), took = bean && use ? Math.min(bean.left, draft.dose) : undefined;
      const brew = J.makeBrew({ ...draft, id: newId(), taste: null, again: false, took, unused: !use, ...result });
      brews = [brew, ...brews];
      if (took) beans = beans.map(b => b === bean ? { ...b, left: Math.max(0, Math.round((b.left - brew.dose) * 10) / 10) } : b);
      save();
      return brew;
    }

    function end() {
      clearInterval(live.timer);
      const v = live.tracker.view(time());
      if (!live.demo) {
        const draft = read(DRAFT);
        write(DRAFT, null);
        if (!ble.getState().schedule) ble.keepAwake(false);
        // 머신이 값을 보내지 않았으면 내렸는지 알 수 없다. 조용히 버리지 않고 사람에게 묻는다.
        if (draft && v.status === 'lost' && v.flowing === 0) {
          write(UNSURE, draft);
          addLog('stop', `${live.blind ? '맛 대결 커피' : draft.title} 추출을 확인하지 못함`);
        } else if (draft) {
          live.brewId = record(draft, { status: v.status, seconds: Math.round(v.elapsed), cup: v.peak > 0 ? Math.round(v.peak) : null, trace: v.trace.length > 2 ? v.trace : null }).id;
          addLog(v.status === 'done' ? 'brew' : 'stop', `${live.blind ? '맛 대결 커피' : draft.title} ${v.status === 'done' ? '추출 완료' : v.status === 'stopped' ? '추출 중단' : '끝을 확인하지 못함'} (${clock(v.elapsed)})`);
        }
      }
      if (ctx.route().name === 'live') render(); else if (!live.demo && !live.brewId && read(UNSURE)) { notify('추출을 확인하지 못했어요. 커피가 나왔는지 알려 주세요'); render(); } else if (live.brewId) notify(live.blind ? `${live.blind} 추출이 끝났어요` : `${live.recipe.title} 추출이 끝났어요. 맛을 남겨 주세요`);
    }

    function unsureBox() {
      const d = read(UNSURE);
      if (!d || !d.slug) return '';
      return `<section class="ask stack" id="unsure" role="status"><p><strong>${esc(when(d.at))}에 ${d.duel ? '맛 대결 커피' : esc(d.title)}, 커피가 나왔나요?</strong></p><p class="small">머신이 추출 값을 보내지 않아 확인하지 못했어요.</p>
        <div class="btn-row"><button type="button" class="btn main sm" data-unsure="yes">네, 기록할게요</button><button type="button" class="btn subtle sm" data-unsure="no">아니요</button></div></section>`;
    }
    // 다 내린 한 잔의 기록. 그 원두에 맞춘 분쇄도와 물로 적는다.
    function cupOf(base, bean, at) {
      const r = J.withSet(base, usedSet(base, bean || null));
      return { slug: r.slug, title: r.title, tone: toneOf(r), dose: r.config.dose, grind: r.config.grinderSize, water: r.water, planned: Math.round(total(r)), beanId: bean ? bean.id : '', beanName: bean ? bean.name : '', duel: '', at };
    }
    const UNTIMED = { status: 'done', seconds: 0, cup: null, trace: null };

    // ---- 첫 화면의 ‘방금 내렸어요’ ----
    let quick = null; // 방금 남긴 잔 { id, took: { 원두: g } }. ask 는 이미 남은 잔이 있어 한 번 더 묻는 중이다
    const localTime = ts => new Date(ts - new Date(ts).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    function quickLog(slug, sure = false) {
      const base = findRecipe(slug), near = brews.find(b => Math.abs(Date.now() - Date.parse(b.at)) < 15 * 60000);
      if (!base) return;
      if (running()) { notify('지금 내리는 커피는 끝나면 저절로 기록돼요'); return; }
      if (near && !sure) { quick = { ask: true, slug, near: near.id }; render(); return; }
      const bean = activeBean(), had = bean ? bean.left : 0, brew = record(cupOf(base, bean, nowIso()), UNTIMED);
      quick = { id: brew.id, beanId: brew.beanId, took: bean ? had - beanOf(bean.id).left : 0 };
      notify('기록했어요. 맛을 남겨 보세요'); render();
    }
    // 잘못 남긴 잔을 없던 것으로 한다. 뺀 원두도 돌려놓는다.
    function quickUndo() {
      const { id, beanId, took } = quick;
      brews = brews.filter(b => b.id !== id);
      beans = beans.map(b => b.id === beanId ? { ...b, left: Math.round((b.left + took) * 10) / 10 } : b);
      quick = null; save();
    }
    function quickBox(r) {
      const brew = quick && !quick.ask && brews.find(b => b.id === quick.id);
      if (quick && quick.ask) {
        const near = brews.find(b => b.id === quick.near);
        return `<div class="ask stack" id="quick" role="status"><p><strong>${near ? esc(when(near.at)) : '방금'}에 내린 잔이 이미 있어요</strong></p><p class="small">홈페이지에서 내린 커피는 저절로 기록돼요.</p>
          <div class="btn-row"><button type="button" class="btn sm" data-quick-log="${esc(quick.slug)}" data-sure>한 잔 더 기록하기</button><button type="button" class="btn subtle sm" data-quick="close">그만두기</button></div></div>`;
      }
      if (!brew) return `<button type="button" class="btn subtle" data-quick-log="${esc(r.slug)}">방금 내렸어요</button>`;
      const now = localTime(Date.now());
      return `<div class="ask stack" id="quick"><p role="status"><strong>${esc(brew.title)}, 기록했어요. 맛은 어때요?</strong></p>${tasteRow(brew)}
        <details><summary>${esc([when(brew.at), brew.beanName || '원두 고르지 않음'].join(', '))}. 다르면 바꾸기</summary><form id="quick-form" class="form-grid">
          <div><label for="quick-bean">원두</label><select id="quick-bean">${beans.map(b => `<option value="${esc(b.id)}" ${b.id === brew.beanId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}<option value="" ${brew.beanId ? '' : 'selected'}>원두 고르지 않음</option></select></div>
          <div><label for="quick-recipe">레시피</label><select id="quick-recipe">${ctx.recipes().map(x => `<option value="${esc(x.slug)}" ${x.slug === brew.slug ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div>
          <div><label for="quick-at">내린 때</label><input class="field" id="quick-at" type="datetime-local" required value="${localTime(Date.parse(brew.at))}" max="${now}"></div>
          <button type="submit" class="btn">바꾸기</button></form></details>
        <div class="btn-row"><button type="button" class="btn subtle sm" data-quick="close">다 했어요</button><button type="button" class="btn subtle sm" data-quick="undo">기록 되돌리기</button></div></div>`;
    }

    // 공식 앱이나 다른 앱으로 내린 잔은 홈페이지가 알 수 없어 직접 남긴다.
    function logBox(bean = activeBean()) {
      const stock = [...beans].sort((x, y) => (y === bean) - (x === bean) || (y.left > 0) - (x.left > 0)), pick = (bean && bean.pick && findRecipe(bean.pick.slug) || findRecipe(read('brew-last')) || {}).slug;
      const now = localTime(Date.now());
      return `<section class="block card-details"><details id="log-box"><summary>내린 잔 직접 남기기</summary><form id="log-form" class="form-grid"><p class="small soft">xBloom 앱으로 내렸거나 기록에 빠진 잔을 남겨요.</p>
        <div><label for="log-bean">원두</label><select id="log-bean">${stock.map(b => `<option value="${esc(b.id)}" ${b === bean ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}<option value="" ${bean ? '' : 'selected'}>원두 고르지 않음</option></select></div>
        <div><label for="log-recipe">레시피</label><select id="log-recipe">${ctx.recipes().map(r => `<option value="${esc(r.slug)}" ${r.slug === pick ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select></div>
        <div><label for="log-at">내린 때</label><input class="field" id="log-at" type="datetime-local" required value="${now}" max="${now}"></div>
        <label class="check"><input type="checkbox" id="log-use" checked> <span>쓴 원두만큼 남은 양에서 빼기</span></label>
        <button type="submit" class="btn main">기록하기</button></form></details></section>`;
    }

    function words(v) {
      const p = live.recipe.config.pourList, n = v.index, next = p[n];
      if (v.phase === 'prep') return ['분쇄하고 물을 데우는 중', `첫 물은 ${p[0].volume}ml, ${p[0].temperature}°C예요`];
      if (v.phase === 'pour') return [`${n + 1}차 물 붓는 중`, `${next.volume}ml 중 ${Math.min(next.volume, v.poured)}ml를 부었어요`];
      if (v.phase === 'rest') return [`${v.left}초 쉬는 중`, p[n + 1] ? `이어서 ${n + 2}차 ${p[n + 1].volume}ml를 부어요` : '남은 물이 내려가고 있어요'];
      return ['남은 물이 내려가는 중', '컵 무게가 멈추면 끝난 것으로 볼게요'];
    }

    function paint() {
      const box = document.getElementById('live');
      if (!box || !live) return;
      if (live.blind) { document.getElementById('blind-time').textContent = clock(live.tracker.view(time()).elapsed); return; }
      const v = live.tracker.view(time()), st = ble.getState(), [head, sub] = words(v);
      const set = (id, text) => { const n = document.getElementById(id); if (n && n.textContent !== text) n.textContent = text; };
      const lost = !live.demo && !st.connected;
      set('live-head', head);
      if (location.hash.startsWith('#live')) { const t = `${liveTitle()} · 지훈의 브루 레시피`; if (document.title !== t) document.title = t; }
      set('live-sub', lost ? '연결이 끊겨 값을 받지 못하고 있어요. 머신은 계속 내리고 있을 수 있어요' : sub);
      set('live-cup', String(Math.round(v.cup || 0))); box.querySelector('.live-num')?.classList.toggle('low', (v.cup || 0) < v.target * 0.25); set('live-water', `${Math.round(v.water || 0)} / ${v.target}ml`); set('live-time', clock(v.elapsed));
      L.fill(box.querySelector('.server'), v.cup || 0, live.recipe);
      if (box.dataset.points !== String(v.trace.length)) { box.dataset.points = v.trace.length; box.querySelector('.versus-box').innerHTML = L.chart(live.recipe.config.pourList, v.trace); }
      for (const li of box.querySelectorAll('[data-step]')) {
        const i = Number(li.dataset.step), mark = v.phase !== 'prep' && (i < v.index || v.phase === 'drain') ? 'past' : i === v.index && v.phase !== 'prep' ? 'now' : '';
        if (li.className !== mark) li.className = mark;
      }
    }

    // 잰 값을 먼저 말하고, 지난 잔과 견준 판단은 근거가 있을 때만 붙인다.
    function diagnosis(brew) {
      const d = J.diagnose(brew, brews);
      if (!d) return '';
      const say = {
        slow: n => `마지막 물이 평소보다 ${n}초 늦게 빠졌어요. 맛이 쓰거나 떫다면 분쇄도를 굵게 해 보세요.`,
        fast: n => `마지막 물이 평소보다 ${n}초 빨리 빠졌어요. 맛이 시거나 묽다면 분쇄도를 가늘게 해 보세요.`,
        late: n => `물을 다 붓기까지 평소보다 ${n}초 더 걸렸어요. 물탱크와 필터가 막히지 않았는지 봐 주세요.`,
        kept: n => `컵에 평소보다 ${n}g 덜 나왔어요. 필터 가장자리로 물이 새거나 덜 빠졌을 수 있어요.`,
      };
      const facts = `마지막 물이 빠지는 데 ${d.drain}초 걸렸고, 원두가 물 ${Math.round(d.kept)}g을 머금었어요.`;
      const judge = d.need ? `<p class="small soft">같은 레시피로 ${d.need}잔을 더 기록하면 평소와 견주어 드려요.</p>` : d.notes.length ? d.notes.map(n => `<p><strong>${say[n.key](n.by)}</strong></p>`).join('') : `<p>지난 ${d.count}잔과 비슷하게 내려졌어요.</p>`;
      return `<div class="diag"><h3>물줄기 진단</h3>${judge}<p class="small soft">${facts}</p></div>`;
    }

    const tasteRow = (brew, name = 'taste') => `<div class="tastes" role="group" aria-label="맛">${J.TASTES.map(t => `<button type="button" data-${name}="${t.value}" data-brew="${brew.id}" aria-pressed="${brew.taste === t.value}">${t.label}</button>`).join('')}</div>${brew.taste === null ? '' : `<div class="tastes three" role="group" aria-label="농도 (선택)">${J.STRENGTHS.map(s => `<button type="button" data-strength="${s.value}" data-brew="${brew.id}" aria-pressed="${brew.strength === s.value}">${s.label}</button>`).join('')}</div>`}`;

    // 내린 뒤에 원두를 잘못 골랐던 것을 알았을 때. 기록과 두 봉투의 남은 양을 함께 고친다. 추출 기록은 줄마다, 추출이 끝난 화면은 한 번 나온다.
    function beanPick(brew, more = '') {
      const b = beanOf(brew.beanId), lost = brew.beanId && !b, stock = [...beans].sort((x, y) => (y === b) - (x === b) || (y.left > 0) - (x.left > 0));
      return `<select data-brew-bean="${brew.id}" ${more}>${lost ? `<option value="" selected>${esc(brew.beanName || '지운 원두')}</option>` : ''}${stock.map(x => `<option value="${esc(x.id)}" ${x === b ? 'selected' : ''}>${esc(x.name)}${x === b ? '' : x.left > 0 ? `, ${Math.round(x.left)}g 남음` : ', 빈 봉투'}</option>`).join('')}${lost ? '' : `<option value="" ${b ? '' : 'selected'}>원두 고르지 않음</option>`}<option value="new">목록에 없는 원두 등록하기</option></select>`;
    }
    const nextToo = brew => { const b = beanOf(brew.beanId); return moved === brew.id && b && b.left > 0 && activeBean() !== b ? `<button type="button" class="btn subtle" data-use-bean="${b.id}">다음 잔도 이 원두로 내리기</button>` : ''; };
    const beanFix = brew => hidden(brew) ? '' : `<div class="bean-fix"><label for="brew-bean">내린 원두</label>${beanPick(brew, 'id="brew-bean"')}<p class="small soft">잘못 골랐으면 여기에서 바꾸세요. 남은 양도 함께 맞춰요.</p>${nextToo(brew)}</div>`;
    const beanLine = brew => hidden(brew) ? '' : `<div class="brew-bean">${beanPick(brew, `aria-label="${esc(when(brew.at))} 잔의 원두 바꾸기"`)}${nextToo(brew)}</div>`;
    function moveTo(brew, bean) {
      const next = J.moveBrew(beans, brew, bean);
      beans = next.beans; brews = brews.map(x => x === brew ? next.brew : x); moved = brew.id; save();
    }

    function stepWhy(a, dose) {
      const ml = v => Math.round(v * dose);
      return {
        keep: `분쇄도 ${a.grind}, 물 ${ml(a.ratio)}ml가 이 원두에 맞아요.`,
        back: `맛이 좋았던 분쇄도 ${a.grind}로 돌아가 보세요.`,
        between: `${a.hi}에서는 시고 ${a.lo}에서는 썼어요. 그 사이인 ${a.grind}로 내려 보세요.`,
        step: `다음 잔은 분쇄도를 ${a.from}에서 ${a.grind}로 ${a.grind < a.from ? '더 가늘게' : '더 굵게'} 해 보세요.`,
        less: `맛은 좋으니 분쇄도는 그대로 두고, 물을 ${ml(a.fromRatio)}ml에서 ${ml(a.ratio)}ml로 줄여 보세요.`,
        more: `맛은 좋으니 분쇄도는 그대로 두고, 물을 ${ml(a.fromRatio)}ml에서 ${ml(a.ratio)}ml로 늘려 보세요.`,
        limit: '이 레시피로는 더 좁히기 어려워요. 마셔 본 것 중 나은 쪽으로 정하거나 다른 레시피를 찾아 보세요.',
        far: `처음 분쇄도에서 6단계 넘게 멀어져요. 이 원두에는 다른 레시피가 더 맞을 거예요.`,
      }[a.how];
    }
    const stepShort = a => ({ back: '좋았던 분쇄도로', between: '신맛과 쓴맛 사이로', step: a.grind < a.from ? '시어서 더 가늘게' : '써서 더 굵게', less: '연해서 물을 줄임', more: '진해서 물을 늘림' }[a.how] || '');
    // 기록 화면과 AI 스튜디오가 같은 계산을 쓴다. 방금 고른 맛을 지금까지의 기록 뒤에 붙여 본다.
    function tryTaste(slug, key) {
      const r = findRecipe(slug), b = activeBean(), set = usedSet(r), o = original(r), [taste, strength] = { sour: [-1, null], bitter: [1, null], weak: [0, -1], strong: [0, 1] }[key];
      const cup = { beanId: b ? b.id : '', slug, grind: set.grind, dose: o.dose, water: Math.round(o.dose * set.ratio), taste, strength, at: nowIso() };
      const a = J.nextStep([cup, ...brews.filter(x => !hidden(x))], cup.beanId, slug, o), stop = ['limit', 'far', 'keep'].includes(a.how);
      return { recipe: J.withSet(r, stop ? set : a), reason: stepWhy(a, o.dose), stop, apply: () => versionWay(useSet(r, a, stepShort(a))) };
    }

    function advice(brew) {
      if (brew.taste === null) return '';
      const base = findRecipe(brew.slug), bean = beanOf(brew.beanId);
      if (!base) return '';
      const o = original(base), a = J.nextStep(brews, brew.beanId, brew.slug, o);
      if (!a) return '';
      const set = { grind: (bean && bean.grinds[brew.slug]) || o.grind, ratio: (bean && bean.ratios && bean.ratios[brew.slug]) || o.ratio }, same = set.grind === a.grind && Math.abs(set.ratio - a.ratio) < 0.05;
      const act = ['limit', 'far'].includes(a.how) ? `<a class="btn" href="#community${bean ? `?bean=${bean.id}` : ''}">다른 레시피 찾기</a>`
        : !bean ? '<p class="small soft">원두를 등록해 두면 원두마다 맞는 값을 기억해요. <a href="#beans">원두 등록하기</a></p>'
        : same ? '<p class="small soft">다음에도 이대로 내려요.</p>'
        : `<button type="button" class="btn main" data-set-grind="${a.grind}" data-brew="${brew.id}">다음 잔부터 이렇게</button>`;
      return `<div class="advice" role="status"><p>${stepWhy(a, o.dose)}</p>${act}</div>`;
    }

    function livePage() {
      if (!live) return `<div class="in page"><header class="band plain"><h1 tabindex="-1">지금 내리는 커피가 없어요</h1></header><p class="soft">추출을 시작하면 컵이 차는 모습과 물줄기가 여기에 보여요.</p>
        <div class="btn-row" style="margin-top:16px"><a class="btn main" href="#">레시피 고르기</a><a class="btn subtle" href="#journal">지난 기록 보기</a></div></div>`;
      const r = live.recipe, v = live.tracker.view(time()), done = v.status !== 'running', brew = brews.find(b => b.id === live.brewId);
      const title = live.demo ? '연습 재생이 끝났어요' : v.status === 'done' ? '다 내렸어요. 맛은 어때요?' : v.status === 'stopped' ? '추출이 중간에 멈췄어요' : '끝을 확인하지 못했어요';
      if (live.blind) return blindPage(r, v, done);
      const [head, sub] = done ? [title, `${r.title}, ${clock(v.elapsed)} 걸렸어요`] : words(v);
      return `<div class="live-field" id="live" data-tone="${toneOf(r)}"><div class="in live-grid">
        <div class="live-cup">${L.server(r, { live: true })}<p class="live-num${((done ? v.peak : v.cup) || 0) < v.target * 0.25 ? ' low' : ''}"><strong id="live-cup">${Math.round((done ? v.peak : v.cup) || 0)}</strong><span>g</span></p></div>
        <div class="live-side">
          ${live.demo ? '<p class="demo-note">12배속 연습 재생이에요. 머신은 움직이지 않고 기록도 남지 않아요.</p>' : ''}
          <div ${done ? '' : 'aria-live="polite"'}><h1 tabindex="-1" id="live-head">${esc(head)}</h1></div><p class="soft" id="live-sub">${esc(sub)}</p>
          ${done && !brew && !live.demo ? unsureBox() : ''}${brew ? `${tasteRow(brew)}${beanFix(brew)}${feltRow(brew)}${advice(brew)}${diagnosis(brew)}` : ''}
          <div class="versus-box">${L.chart(r.config.pourList, v.trace)}</div>
          <p class="versus-key"><span class="k-plan">계획</span><span class="k-water">부은 물 <b id="live-water">${Math.round(v.water || 0)} / ${v.target}ml</b></span><span class="k-cup">컵</span><span class="k-time" id="live-time">${clock(v.elapsed)}</span></p>
          <ol class="steps">${r.config.pourList.map((p, i) => `<li data-step="${i}" class="${done ? 'past' : ''}"><b>${p.volume}ml</b><span>${p.temperature}°C${p.pausing ? `, ${p.pausing}초 쉬기` : ''}</span></li>`).join('')}</ol>
          ${live.bean && !done ? huntCard(beanOf(live.bean.id)) : ''}
          <div class="btn-row">${done
            ? `<a class="btn subtle" href="#">레시피로 돌아가기</a>${live.demo ? '' : '<a class="btn subtle" href="#journal">기록 보기</a>'}`
            : live.demo ? '<button type="button" class="btn subtle" data-demo-stop>연습 그만 보기</button>'
            : '<button type="button" class="btn danger" data-ble-stop>비상 정지</button><button type="button" class="btn subtle" data-live-end>추출이 끝났어요</button>'}</div>
        </div></div></div>`;
    }

    // 이름, 물줄기, 물량을 보여 주면 어느 레시피인지 알 수 있어 시간만 보여 준다.
    const blindPage = (r, v, done) => `<div class="live-field" id="live" data-tone="roast"><div class="in page stack blind">
        <h1 tabindex="-1">${done ? `${esc(live.blind)} 준비됐어요` : `${esc(live.blind)} 내리는 중`}</h1>
        <p class="blind-time" id="blind-time">${clock(v.elapsed)}</p><p class="soft">${done ? '이름은 투표가 끝나면 알려 드려요.' : '어느 레시피인지는 비밀이에요.'}</p>
        <div class="btn-row">${done ? '<a class="btn main" href="#duel">맛 대결로 돌아가기</a>' : '<button type="button" class="btn danger" data-ble-stop>비상 정지</button><button type="button" class="btn subtle" data-live-end>추출이 끝났어요</button>'}</div></div></div>`;

    // ---- 이름을 가린 맛 대결 ----
    function duelPage() {
      const all = ctx.recipes(), title = slug => (findRecipe(slug) || {}).title || slug;
      const table = J.standings(duels), rank = table.length ? `<section class="block"><h2>전적</h2><ul class="log-list">${table.map(x => `<li><strong>${esc(x.title)}</strong><span>${x.win}승 ${x.draw}무 ${x.lose}패</span></li>`).join('')}</ul></section>` : '';
      let main;
      if (revealed) {
        const [x, y] = revealed.votes, win = x === y ? '' : x > y ? revealed.aTitle : revealed.bTitle;
        main = `<section class="duel-end"><h2>${win ? `${esc(win)}의 승리예요` : '비겼어요'}</h2><p>컵 1: ${esc(revealed.flip ? revealed.bTitle : revealed.aTitle)}<br>컵 2: ${esc(revealed.flip ? revealed.aTitle : revealed.bTitle)}</p>
          <p>${esc(revealed.aTitle)} ${x}표, ${esc(revealed.bTitle)} ${y}표</p><button type="button" class="btn main" data-duel-new>다시 대결하기</button></section>`;
      } else if (duel) {
        const total = duel.votes[0] + duel.votes[1];
        main = `<div class="duel-cups">${[0, 1].map(i => { const r = findRecipe(cupSlug(i)); return `<section class="duel-cup"><h2>컵 ${i + 1}</h2>
            <p>${r ? `원두 ${r.config.dose}g${r.ice ? `, 얼음 ${r.ice}g` : ''}` : '레시피가 지워졌어요'}</p>
            <button type="button" class="btn${duel.brewed[i] ? ' subtle' : ''}" data-duel-brew="${i}">${duel.brewed[i] ? '다시 내리기' : '내리기'}</button>
            <button type="button" class="btn main" data-duel-vote="${i}">이 컵이 더 좋아요</button><p class="duel-votes" aria-live="polite">${duel.votes[i]}표</p></section>`; }).join('')}</div>
          <p class="soft">마신 사람마다 한 번씩 눌러 주세요. 잔에 1과 2를 표시해 두면 섞이지 않아요.</p>
          <details><summary>내려 주는 사람만 보기</summary><p>컵 1: ${esc(title(cupSlug(0)))}<br>컵 2: ${esc(title(cupSlug(1)))}</p><p class="small soft">머신을 연결하지 않고 앱에서 내릴 때 써요.</p></details>
          <div class="btn-row"><button type="button" class="btn main" data-duel-end ${total ? '' : 'disabled'}>결과 보기</button><button type="button" class="btn subtle" data-duel-cancel>그만두기</button></div>`;
      } else {
        const pick = (id, label, sel) => `<div><label for="${id}">${label}</label><select id="${id}">${all.map(r => `<option value="${esc(r.slug)}" ${r.slug === sel ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select></div>`;
        main = `<form id="duel-form" class="block form-grid">${pick('duel-a', '첫 번째 레시피', '5876')}${pick('duel-b', '두 번째 레시피', '4446')}
          <p class="small soft">두 레시피를 컵 1과 컵 2에 무작위로 숨겨요. 투표가 끝나야 이름이 보여요.</p><button type="submit" class="btn main">대결 시작</button></form>`;
      }
      return `<header class="band plain"><div class="in"><a class="back" href="#journal">추출 기록</a><h1 tabindex="-1">맛 대결</h1><p class="soft">이름을 가리고 마신 뒤 더 좋은 컵을 골라요.</p></div></header><div class="in page stack">${main}${rank}</div>`;
    }
    const cupSlug = i => (i === 0) !== duel.flip ? duel.a : duel.b;

    // ---- 한 달 결산 ----
    function monthPage() {
      const nowKey = J.monthOf(Date.now()), key = monthKey || nowKey, m = J.month(beans, brews, key), [y, mo] = key.split('-').map(Number);
      const shift = n => J.monthOf(new Date(y, mo - 1 + n, 1).getTime());
      const cells = [...Array(m.first).fill(''), ...Array.from({ length: m.length }, (_, i) => { const d = m.days[i + 1] || []; return `<li${d.length ? ` aria-label="${i + 1}일 ${d.length}잔"` : ''}><small>${i + 1}</small><span>${d.slice(0, 4).map(b => `<i data-tone="${esc(hidden(b) ? 'roast' : b.tone || 'roast')}"></i>`).join('')}</span></li>`; })];
      const secret = brews.some(hidden) && key === nowKey;
      return `<header class="band plain"><div class="in"><a class="back" href="#journal">추출 기록</a><div class="title"><h1 tabindex="-1">${y}년 ${mo}월 커피</h1><div class="btn-row month-nav"><button type="button" class="chip" data-month="${shift(-1)}">지난달</button>${key < nowKey ? `<button type="button" class="chip" data-month="${shift(1)}">다음 달</button>` : ''}</div></div></div></header>
        <div class="in page stack">${m.cups || m.bags ? `<section class="month">
          <p class="month-lead">${m.cups}잔을 내려 마셨어요.${m.spent ? ` 원두에 ${won(m.spent)}을 썼어요.` : ''}</p>
          <ul class="calendar"><li class="wd">일</li><li class="wd">월</li><li class="wd">화</li><li class="wd">수</li><li class="wd">목</li><li class="wd">금</li><li class="wd">토</li>${cells.map(c => c || '<li aria-hidden="true"></li>').join('')}</ul>
          <ul class="log-list">
            ${m.recipe && !secret ? `<li><span>${m.recipe.good ? '가장 좋았던' : '가장 많이 내린'} 레시피</span><strong>${esc(m.recipe.key)}, ${m.recipe.cups}잔</strong></li>` : ''}
            ${m.bean ? `<li><span>${m.bean.good ? '가장 좋았던' : '가장 많이 마신'} 원두</span><strong>${esc(m.bean.key)}, ${m.bean.cups}잔</strong></li>` : ''}
            ${m.rated ? `<li><span>딱 좋았던 잔</span><strong>맛을 남긴 ${m.rated}잔 중 ${m.good}잔</strong></li>` : ''}
            <li><span>갈아 쓴 원두</span><strong>${m.grams}g</strong></li>
            ${m.priced ? `<li><span>한 잔 평균 원두값</span><strong>${won(Math.round(m.drunk / m.priced))}</strong></li>` : ''}</ul>
          ${m.unpriced ? `<p class="small soft">가격을 적지 않은 봉투 ${m.unpriced}개는 쓴 돈에서 빠졌어요.</p>` : ''}
          <button type="button" class="btn subtle" data-month-share="${key}">결산 공유하기</button></section>` : '<p>이달에는 기록이 없어요.</p><div class="btn-row"><a class="btn main" href="#">레시피 고르기</a></div>'}</div>`;
    }
    async function shareText(text) {
      try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); notify('결산을 복사했어요'); } } catch (err) { if (err.name !== 'AbortError') notify('공유하지 못했어요'); }
    }
    function monthText(key) {
      const m = J.month(beans, brews, key), [y, mo] = key.split('-').map(Number), secret = brews.some(hidden);
      return [`${y}년 ${mo}월 커피`, `${m.cups}잔, 원두 ${m.grams}g`, m.spent ? `원두에 쓴 돈 ${won(m.spent)}` : '', m.recipe && !secret ? `레시피 ${m.recipe.key} ${m.recipe.cups}잔` : '', m.bean ? `원두 ${m.bean.key} ${m.bean.cups}잔` : ''].filter(Boolean).join('\n');
    }

    // ---- 평생 기록 ----
    // 이 브라우저에는 300잔까지만 있다. 서버 저장을 켠 기기는 열 때마다 옛 잔까지 읽어 함께 센다. 읽은 것은 저장하지 않는다.
    let past = null, pastState = '', year = null, allSpots = false;
    async function loadPast() {
      if (!ctx.server() || ctx.server().view().state === 'off') { past = null; pastState = 'off'; return; }
      pastState = 'busy';
      try { past = await ctx.server().past(); pastState = past ? 'ok' : 'off'; } catch { pastState = 'away'; }
      const box = document.getElementById('history'); if (box) box.innerHTML = historyBox();
    }
    const lifeOf = y => { const all = J.withPast(brews, past ? past.brews : []).filter(b => !hidden(b)), bags = J.withPast(beans, past ? past.beans : []); return { all, bags, m: J.lifetime(bags, all, y) }; };
    const spot = g => `<li><span>${esc(g.name)}<small>${esc(g.title)}, 좋았던 ${g.good}잔</small></span><strong>${g.lo === g.hi ? g.grind : `${g.lo}~${g.hi}`}</strong></li>`;
    function historyBox() {
      const newest = lifeOf(0).m.years[0] || 0, y = year === null ? newest : year, { all, bags, m } = lifeOf(y), extra = all.length - brews.filter(b => !hidden(b)).length;
      const note = { busy: '서버에서 옛 기록을 가져오고 있어요.', away: '서버에 연결되지 않아 이 브라우저의 기록만 세었어요. Tailscale을 켜고 다시 열어 주세요.', ok: extra > 0 ? `서버에만 남은 옛 기록 ${extra}잔도 함께 세었어요.` : '' }[pastState] || '';
      const from = pastState === 'off' ? '<p class="small soft">이 브라우저에는 최근 300잔까지만 남아요. 서버 저장을 켠 기기에서는 그보다 옛 잔도 함께 볼 수 있어요.</p><a class="link small" href="#backup">서버 저장 켜기</a>' : note ? `<p class="small soft">${note}</p>` : '';
      if (!all.length) return `<p>아직 기록이 없어요.</p>${from}<div class="btn-row"><a class="btn main" href="#">레시피 고르기</a></div>`;
      const top = Math.max(1, ...m.bars.map(b => b.cups)), unit = y ? '월' : '년', { same, roast } = J.sweetSpots(bags, all), some = allSpots ? same : same.slice(0, 6), secret = brews.some(hidden);
      return `<div class="hub-2col"><section class="month">
          <div class="note-chips" role="group" aria-label="볼 해">${[...m.years, 0].map(v => `<button type="button" class="chip" data-year="${v}" aria-pressed="${v === y}">${v ? `${v}년` : '전체'}</button>`).join('')}</div>
          <p class="month-lead">${y ? `${y}년에` : `${new Date(m.since).getFullYear()}년 ${new Date(m.since).getMonth() + 1}월부터`} ${m.cups}잔을 내려 마셨어요.${m.spent ? ` 원두에 ${won(m.spent)}을 썼어요.` : ''}</p>
          <ul class="year-bars">${m.bars.map(b => `<li aria-label="${b.key}${unit} ${b.cups}잔"${b.cups && b === m.most ? ' class="most"' : ''}><b>${b.cups || ''}</b><i style="height:${Math.round(b.cups / top * 100)}%"></i><small>${y ? b.key : `${b.key}년`}</small></li>`).join('')}</ul>
          <ul class="log-list">
            ${m.cups && y ? `<li><span>가장 많이 마신 달</span><strong>${m.most.key}월, ${m.most.cups}잔</strong></li>` : ''}
            ${m.recipe ? `<li><span>${m.recipe.good ? '가장 좋았던' : '가장 많이 내린'} 레시피</span><strong>${esc(m.recipe.key)}, ${m.recipe.cups}잔</strong></li>` : ''}
            ${m.bean ? `<li><span>${m.bean.good ? '가장 좋았던' : '가장 많이 마신'} 원두</span><strong>${esc(m.bean.key)}, ${m.bean.cups}잔</strong></li>` : ''}
            ${m.like ? `<li><span>입에 맞던 원두</span><strong>${m.like.roast}, ${m.like.process}</strong></li>` : ''}
            ${m.rated ? `<li><span>딱 좋았던 잔</span><strong>맛을 남긴 ${m.rated}잔 중 ${m.good}잔</strong></li>` : ''}
            <li><span>갈아 쓴 원두</span><strong>${m.grams.toLocaleString('ko-KR')}g${m.kinds ? `, ${m.kinds}가지` : ''}</strong></li></ul>
          ${m.unpriced ? `<p class="small soft">가격을 적지 않은 봉투 ${m.unpriced}개는 쓴 돈에서 빠졌어요.</p>` : ''}${secret ? '<p class="small soft">맛 대결 중인 잔은 끝난 뒤에 더해요.</p>' : ''}${from}
          <button type="button" class="btn main" data-year-share="${y}">${y ? `${y}년` : '전체'} 결산 공유하기</button></section>
        <div class="stack"><section class="block stack"><h2>잘 맞던 분쇄도</h2>${same.length ? `<p class="small soft">지금까지 딱 좋았다고 남긴 잔의 분쇄도예요. 같은 원두를 다시 살 때 여기서 시작하세요.</p>
          <ul class="log-list spots">${some.map(spot).join('')}</ul>${same.length > 6 ? `<button type="button" class="link small" data-spots>${allSpots ? '줄여 보기' : `${same.length}가지 모두 보기`}</button>` : ''}` : '<p class="small soft">맛을 ‘딱 좋아요’로 남긴 잔이 생기면 원두마다 맞던 분쇄도를 모아 드려요.</p>'}</section>
          ${roast.length ? `<section class="block stack"><h2>처음 사는 원두라면</h2><p class="small soft">볶은 정도가 같은 다른 원두에서 좋았던 분쇄도예요.</p><ul class="log-list spots">${roast.slice(0, 5).map(g => spot({ ...g, name: `${g.name} 원두` })).join('')}</ul></section>` : ''}</div></div>`;
    }
    function historyPage() {
      return `<header class="band plain"><div class="in"><a class="back" href="#journal">추출 기록</a><h1 tabindex="-1">평생 기록</h1></div></header><div class="in hub-grid" id="history">${historyBox()}</div>`;
    }
    function yearText(y) {
      const { m } = lifeOf(y);
      return [y ? `${y}년 커피 결산` : '지금까지의 커피', `${m.cups}잔, 원두 ${m.grams}g`, m.spent ? `원두에 쓴 돈 ${won(m.spent)}` : '', m.recipe ? `레시피 ${m.recipe.key} ${m.recipe.cups}잔` : '', m.bean ? `원두 ${m.bean.key} ${m.bean.cups}잔` : '', m.rated ? `딱 좋았던 잔 ${m.good}잔` : ''].filter(Boolean).join('\n');
    }

    // ---- 오늘의 추천 ----
    const WHY = {
      picked: '이 원두에 맞춰 고른 레시피예요', liked: '이 원두로 딱 좋았던 레시피예요', retry: '새로 맞춘 값을 확인할 차례예요', likedBefore: '전에 맛이 좋았어요', new: '아직 내려 보지 않은 레시피예요',
      longAgo: '마신 지 일주일이 넘었어요', summer: '시원하게 마시기 좋은 때예요', late: '늦은 시간이라 원두를 적게 쓰는 쪽이에요',
    };
    function suggestion(current) {
      const s = J.recommend({ recipes: ctx.recipes(), bean: activeBean(), brews, now: Date.now() });
      if (!s || !s.why.length || running()) return '';
      const r = findRecipe(s.slug), why = s.why.map(k => WHY[k]).join('. ');
      return s.slug === current ? `<li><p class="todo-row"><strong>오늘은 고른 그대로가 좋아요</strong><small>${why}</small></p></li>`
        : `<li><button type="button" class="todo-row" data-pick="${esc(s.slug)}"><strong>오늘은 ${esc(r.title)} 어때요?</strong><small>${why}</small></button></li>`;
    }

    // ---- 추출 기록 ----
    const when = iso => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const verdict = b => hidden(b) ? '대결 중' : b.taste !== null ? J.tasteLabel(b.taste) : b.status === 'done' ? '맛 남기기' : b.status === 'stopped' ? '중단' : '끝 확인 못 함';

    // ---- 같은 원두의 두 잔 비교 ----
    function pairBox(brew) {
      const mates = T.mates(brew, seen()).slice(0, 30), other = mates.find(b => b.id === pairWith);
      if (!mates.length) return '';
      const name = b => `${when(b.at)}, ${b.title}, 분쇄도 ${b.grind}${b.taste === null ? '' : `, ${J.tasteLabel(b.taste)}`}`;
      return `<div class="stack pair"><h3><label for="pair-with">다른 잔과 비교</label></h3><select id="pair-with"><option value="">같은 원두로 내린 잔 고르기</option>${mates.map(b => `<option value="${esc(b.id)}" ${b === other ? 'selected' : ''}>${esc(name(b))}</option>`).join('')}</select>${other ? pairView(brew, other) : ''}</div>`;
    }
    function pairView(x, y) {
      const c = T.pair(x, y), { a, b } = c, lines = a.trace && a.trace.length > 1 && b.trace && b.trace.length > 1, tasted = v => v.taste === null ? '맛 안 남김' : J.tasteLabel(v.taste);
      const row = (label, get) => `<tr><th scope="row">${label}</th><td>${get(a)}</td><td>${get(b)}</td></tr>`, cell = (k, unit) => v => v[k] ? `${v[k]}${unit}` : '모름';
      const way = { grind: d => `분쇄도를 ${Math.abs(d)}단계 ${d < 0 ? '가늘게' : '굵게'}`, dose: d => `원두를 ${Math.abs(d)}g ${d < 0 ? '적게' : '많이'}`, water: d => `물을 ${Math.abs(d)}ml ${d < 0 ? '적게' : '많이'}` };
      const end = { b: '나중 잔이 더 좋았어요', a: '먼저 잔이 더 좋았어요', same: '맛 평가는 비슷했어요', '': '두 잔 모두 맛을 남기면 어느 쪽이 나았는지 알려 드려요' }[c.better], one = c.changed.length === 1 && c.changed[0] !== 'slug';
      const say = c.changed[0] === 'slug' ? `레시피가 달라요. ${end}.` : !c.changed.length ? `내리는 방법은 같았어요. ${end}.` : `나중 잔은 ${c.changed.map(k => way[k](c.diff[k])).join(', ')} 내렸어요. ${end}.${one || !c.both ? '' : ' 여러 가지가 함께 달라서 무엇 때문인지는 알 수 없어요.'}`;
      return `<p><strong>${say}</strong></p>${lines ? `<div class="versus-box">${L.chartPair(a.trace, b.trace)}</div><p class="versus-key"><span class="k-pair-a">먼저 잔</span><span class="k-pair-b">나중 잔</span></p><p class="small soft">굵은 줄은 부은 물, 가는 줄은 컵이에요.</p>` : '<p class="small soft">물줄기는 최근 40잔에만 남아 있어 이 두 잔은 겹쳐 그리지 못해요.</p>'}
        <table class="pair-table"><thead><tr><td></td><th scope="col">먼저 잔<small>${esc(when(a.at))}</small></th><th scope="col">나중 잔<small>${esc(when(b.at))}</small></th></tr></thead><tbody>
        ${row('맛', tasted)}${a.strength !== null && b.strength !== null && a.strength !== undefined && b.strength !== undefined ? row('농도', v => J.STRENGTHS.find(s => s.value === v.strength).label) : ''}${a.slug === b.slug ? '' : row('레시피', v => esc(v.title))}${row('분쇄도', cell('grind', ''))}${row('원두', cell('dose', 'g'))}${row('물', cell('water', 'ml'))}${row('컵', cell('cup', 'g'))}${row('시간', v => v.seconds ? clock(v.seconds) : '모름')}</tbody></table>`;
    }

    function brewRow(b) {
      const r = findRecipe(b.slug), open = openBrew === b.id;
      return `<li class="brew" data-tone="${esc(hidden(b) ? 'roast' : b.tone || 'roast')}"><button type="button" class="brew-head" data-open-brew="${b.id}" aria-expanded="${open}">
          <span><strong><i class="dot" aria-hidden="true"></i>${esc(nameOf(b))}</strong><small>${esc(when(b.at))}</small></span>
          <span class="brew-side"><b class="t${b.taste === null ? '' : b.taste < 0 ? ' sour' : b.taste > 0 ? ' bitter' : ' good'}">${verdict(b)}</b><small>${hidden(b) ? '' : `분쇄도 ${b.grind}`}</small></span></button>${beanLine(b)}
        ${open ? `<div class="brew-body stack">${r && b.trace && !hidden(b) ? `<div class="versus-box">${L.chart(r.config.pourList, b.trace)}</div><p class="versus-key"><span class="k-plan">계획</span><span class="k-water">부은 물</span><span class="k-cup">컵</span></p>` : ''}
          ${hidden(b) ? '' : `<p class="small soft">원두 ${b.dose}g, 물 ${b.water}ml${b.cup ? `, 컵 ${b.cup}g` : ''}${b.seconds ? `, ${clock(b.seconds)}` : ''}</p>`}
          ${hidden(b) ? '<p class="small soft">맛 대결이 끝나면 이름과 맛 평가가 열려요.</p>' : `${tasteRow(b)}${feltRow(b)}${advice(b)}${diagnosis(b)}${pairBox(b)}`}
          <div class="btn-row"><button type="button" class="chip" data-again="${b.id}" aria-pressed="${b.again}">${b.again ? '또 마실 원두로 골랐어요' : '이 원두 또 마실래요'}</button>
          <button type="button" class="link small" data-del-brew="${b.id}">기록 지우기</button></div></div>` : ''}</li>`;
    }

    // 같은 원두와 레시피로 내린 잔을 분쇄도 줄 위에 놓는다. 왼쪽이 가늘고 쓰기 쉽고, 오른쪽이 굵고 시기 쉽다.
    function grindMap() {
      const groups = new Map();
      for (const b of brews) if (b.taste !== null && b.grind) { const k = `${b.beanId}|${b.slug}`; groups.set(k, [...(groups.get(k) || []), b]); }
      const rows = [...groups.values()].slice(0, 4).map(g => {
        const all = g.map(b => b.grind), a = J.nextGrind(brews.filter(b => !hidden(b)), g[0].beanId, g[0].slug) || { grind: g[0].grind }, lo = Math.max(1, Math.min(...all, a.grind) - 3), hi = Math.min(80, Math.max(...all, a.grind) + 3);
        const x = v => ((v - lo) / (hi - lo) * 100).toFixed(1), stack = {};
        return `<li><p><strong>${esc(g[0].beanName || '원두 미등록')}</strong> <span class="soft">${esc(g[0].title)}</span></p>
          <div class="grind-line" role="img" aria-label="분쇄도 ${all.join(', ')}로 내렸고 다음은 ${a.grind}">
            ${g.map(b => { const n = stack[b.grind] = (stack[b.grind] || 0) + 1; return `<i class="${b.taste < 0 ? 'sour' : b.taste > 0 ? 'bitter' : 'good'}" style="left:${x(b.grind)}%;bottom:${n * 13 - 7}px"></i>`; }).join('')}
            <b style="left:${x(a.grind)}%">${a.grind}</b></div></li>`;
      });
      return rows.length ? `<section class="block"><h2>분쇄도 맛 지도</h2><p class="small soft">왼쪽이 가늘고 오른쪽이 굵어요. 숫자는 다음에 내릴 분쇄도예요.</p><ul class="grind-map">${rows.join('')}</ul>
        <p class="versus-key"><span class="k-good">딱 좋았어요</span><span class="k-sour">시었어요</span><span class="k-bitter">썼어요</span></p></section>` : '';
    }

    // ---- 향미 ----
    let tasting = ''; // 향미 화면에서 보고 있는 원두
    const notesOf = b => F.parse(b && b.about ? b.about.notes : '');
    const dot = f => `<i class="note-dot" style="background:${f ? f.color : 'var(--line-strong)'}" aria-hidden="true"></i>`;
    function levels(b) {
      const rows = [['바디', b.about && b.about.body], ['산미', b.about && b.about.acidity]].map(([n, v]) => [n, F.level(v)]).filter(x => x[1]);
      return rows.length ? `<ul class="levels">${rows.map(([name, v]) => `<li><span>${name}</span><span class="pips" role="img" aria-label="${v.of}칸 중 ${v.n}칸">${Array.from({ length: v.of }, (_, i) => `<i class="${i < v.n ? 'on' : ''}"></i>`).join('')}</span></li>`).join('')}</ul>` : '';
    }
    const gradeTag = b => b.grade ? `<span class="badge grade">${b.grade}</span>` : '';
    const gradeRow = b => `<div><p class="pick-label">내 등급</p><div class="pick" role="group" aria-label="${esc(b.name)} 내 등급">${J.GRADES.map(g => `<button type="button" data-grade="${g}" data-bean="${esc(b.id)}" aria-pressed="${b.grade === g}">${g}</button>`).join('')}</div></div>`;
    function flavorCard(b) {
      const notes = notesOf(b), origin = b.about && b.about.origin;
      if (!notes.length && !levels(b) && !origin) return `<a class="link small" href="#flavor?bean=${b.id}">설명과 향미 보기</a>`;
      return `<div class="stack">${origin ? `<p class="small soft">${esc(origin)}</p>` : ''}${levels(b)}
        ${notes.length ? `<ul class="notes">${notes.map(n => `<li>${dot(n.family)}${esc(n.word)}</li>`).join('')}</ul>` : ''}<a class="link small" href="#flavor?bean=${b.id}">설명과 향미 보기</a></div>`;
    }
    // 내리는 동안 이번 잔에서 무엇을 찾을지 미리 알려 준다
    function huntCard(b) {
      const notes = notesOf(b).filter(n => n.family);
      return notes.length ? `<section class="block stack"><h2>이번 잔에서 찾아볼 맛</h2><ul class="note-list">${notes.slice(0, 4).map(n => `<li>${dot(n.family)}<div><strong>${esc(n.word)}</strong><p class="small">${n.family.hint}</p></div></li>`).join('')}</ul></section>` : '';
    }
    const feltChip = (brew, word, f) => `<button type="button" class="chip" data-felt="${esc(word)}" data-brew="${brew.id}" aria-pressed="${(brew.felt || []).includes(word)}">${dot(f)}${esc(word)}</button>`;
    function feltRow(brew) {
      if (hidden(brew)) return '';
      const notes = notesOf(beanOf(brew.beanId)), known = new Set(notes.map(n => n.word)), used = new Set(notes.map(n => n.family)), felt = brew.felt || [];
      const extra = felt.filter(w => !known.has(w)), rest = F.FAMILIES.filter(f => !used.has(f) && !extra.includes(f.name));
      return `<div class="stack felt"><p class="pick-label">${notes.length ? '느껴진 맛을 눌러 주세요' : '어떤 맛이 났나요?'}</p>
        ${notes.length || extra.length ? `<div class="note-chips">${notes.map(n => feltChip(brew, n.word, n.family)).join('')}${extra.map(w => feltChip(brew, w, F.family(w))).join('')}</div>` : ''}
        <details data-more="${brew.id}" ${moreFelt === brew.id ? 'open' : ''}><summary>${notes.length ? '노트에 없는 맛도 느꼈어요' : '맛 고르기'}</summary><div class="note-chips">${rest.map(f => feltChip(brew, f.name, f)).join('')}</div></details></div>`;
    }
    let moreFelt = '';
    // 이 원두에 고른 레시피와 분쇄도. 다른 원두를 보고 있었다면 여기서 바로 이 원두로 바꾼다.
    // 아직 맛을 모르는 원두만 견준다. 마셔 본 원두는 그 잔의 평가가 먼저다.
    function nearLine(b) { const say = brews.some(x => x.beanId === b.id && x.taste !== null) ? '' : nearText(b, taste()); return say ? `<p class="small">${esc(say)}</p>` : ''; }
    function fitCard(b) {
      const r = b.pick && findRecipe(b.pick.slug), g = r && usedSet(r, b).grind;
      return `<section class="block stack"><h2>맞는 레시피</h2>${r ? `<p><a class="link" href="#${esc(r.slug)}">${esc(r.title)}</a> · 분쇄도 <strong>${g}</strong> (약 ${G.toMicron(g)}µm)</p>${b.pick.why ? `<p class="small soft">${esc(b.pick.why)}</p>` : ''}` : '<p class="small soft">아직 고른 레시피가 없어요.</p>'}
        <div class="btn-row">${b.left > 0 && activeBean() !== b ? `<button type="button" class="btn main" data-use-bean="${b.id}">이 원두로 바꾸기</button>` : ''}${r ? `<a class="btn subtle sm" href="#grind?recipe=${esc(r.slug)}">분쇄도 바꾸기</a><a class="btn subtle sm" href="#ai?dial=${esc(r.slug)}">맛 조정</a>` : `<a class="btn subtle" href="#beans?read=${b.id}">레시피 고르기</a>`}</div></section>`;
    }
    function flavorPage() {
      const b = beanOf(tasting) || activeBean() || beans[0];
      const head = `<header class="band plain"><div class="in"><a class="back" href="#beans">원두 모두 보기</a><h1 tabindex="-1">${b ? `${esc(b.name)} ${gradeTag(b)}` : '향미 노트'}</h1></div></header>`;
      if (!b) return `${head}<div class="in page"><section class="block editorial-empty"><img src="img/bean-bag.jpg" alt="스페셜티 원두 봉투와 원두" width="840" height="630"><div class="stack"><h2>원두별 컵 노트와 테이스팅 가이드</h2><p class="soft">원두를 등록하면 노트마다 어떻게 느껴지는지, 식는 동안 어떤 향이 열리는지 차례로 알려 드려요.</p><div class="btn-row"><a class="btn main" href="#beans">원두 등록하기</a></div></div></section></div>`;
      const notes = notesOf(b), got = F.felt(brews, b.id), last = brews.find(x => x.beanId === b.id && !hidden(x)), mine = F.mine(brews.filter(x => !hidden(x))).slice(0, 6);
      const count = w => got.cups ? `<p class="small ${got.count[w] ? '' : 'soft'}">${got.count[w] ? `맛을 남긴 ${got.cups}잔 중 ${got.count[w]}잔에서 느꼈어요` : '아직 찾지 못했어요'}</p>` : '';
      const group = Object.entries(F.WHEN).map(([k, w]) => ({ ...w, rows: notes.filter(n => n.family && n.family.when === k) })), other = notes.filter(n => !n.family);
      return `${head}<div class="in hub-grid"><div class="hub-2col"><div class="stack">
        <section class="block stack">${beans.length > 1 ? `<div><label for="flavor-bean">원두</label><select id="flavor-bean">${beans.map(x => `<option value="${x.id}" ${x === b ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}
          ${b.about && b.about.desc ? `<p>${esc(b.about.desc)}</p>` : ''}
          <p class="small soft">${[b.shop, b.about && b.about.origin, b.roast, b.process].filter(Boolean).map(esc).join(' · ')}</p>
          <p class="small">${b.left > 0 ? `${Math.round(b.left)}g, ${cupsLeft(b)}잔 남음` : '다 마신 원두예요'}</p>${levels(b)}
          ${notes.length ? `<ul class="notes">${notes.map(n => `<li>${dot(n.family)}${esc(n.word)}</li>`).join('')}</ul>${b.about.from === 'search' ? '<p class="small warn">검색으로 찾은 노트라 실제와 다를 수 있어요.</p>' : ''}`
            : `<p>아직 컵 노트가 없어요. 상품 화면을 읽거나 직접 적어 주세요.</p><div class="btn-row"><a class="btn main" href="#beans?read=${b.id}">상품 화면 읽기</a></div>`}
          <button type="button" class="link small" data-flavor-edit="${b.id}">설명과 노트 고치기</button>
          ${nearLine(b)}
          ${gradeRow(b)}</section>
        ${fitCard(b)}
        ${notes.length ? `<section class="block stack"><h2>식는 동안 차례로 찾아보기</h2>
          ${group.map(g => `<div class="stage"><h3>${g.name}</h3><p class="small soft">${g.note}</p>${g.rows.length ? `<ul class="note-list">${g.rows.map(n => `<li>${dot(n.family)}<div><strong>${esc(n.word)}</strong><p>${n.family.hint}</p><p class="small soft">${n.family.try}</p>${count(n.word)}</div></li>`).join('')}</ul>` : ''}</div>`).join('')}
          ${other.length ? `<p class="small soft">${other.map(n => esc(n.word)).join(', ')}: 설명을 준비하지 못한 노트예요. 비슷한 음식의 향을 떠올리며 찾아보세요.</p>` : ''}</section>` : ''}</div>
        <div class="stack">${last ? `<section class="block stack"><h2>${esc(when(last.at))}에 내린 잔</h2>${feltRow(last)}</section>` : '<section class="block stack"><h2>느낀 맛 표시하기</h2><p class="small soft">이 원두로 한 잔 내리면 느낀 맛을 여기에 남길 수 있어요.</p></section>'}
        ${logBox(b)}
        ${tasteBox()}
        ${mine.length ? `<section class="block stack"><h2>내가 자주 느낀 맛</h2><ul class="grind-same">${mine.map(m => `<li><span>${dot(m.family)} ${m.family.name}</span><strong>${m.n}잔</strong></li>`).join('')}</ul></section>` : ''}
        <section class="block card-details"><details><summary>맛 갈래 모두 보기</summary><ul class="note-list">${F.FAMILIES.map(f => `<li>${dot(f)}<div><strong>${f.name}</strong><p class="small">${f.hint}</p><p class="small soft">${f.try}</p></div></li>`).join('')}</ul></details></section></div></div></div>`;
    }

    // ---- 분쇄 가이드 ----
    let dial = null, other = { key: 'um', value: '' }; // 고르는 중인 { slug, click } 와 바꿔 볼 다른 그라인더
    const signed = n => `${n > 0 ? '+' : ''}${n}`;
    function dialNow() {
      if (!dial || !findRecipe(dial.slug)) { const r = findRecipe(read('brew-last')) || ctx.recipes()[0]; dial = { slug: r.slug, click: 0 }; }
      const base = findRecipe(dial.slug), now = tuned(base).config.grinderSize;
      if (!dial.click) dial.click = now;
      return { base, now, original: base.config.grinderSize };
    }
    function dialView() {
      const { now, original } = dialNow(), c = dial.click, z = G.zone(c), d = c - original, um = G.toMicron(c);
      const diff = d ? `레시피의 ${original}보다 ${Math.abs(d)}단계(약 ${Math.abs(um - G.toMicron(original))}µm) ${d < 0 ? '가늘어요' : '굵어요'}` : '레시피에 적힌 분쇄도예요';
      const b = activeBean();
      return `<p class="dial-num"><strong>${c}</strong><span>약 ${um.toLocaleString('ko-KR')}µm</span></p>
        <p><strong>${z.name}</strong> 굵기. ${z.note}</p><p class="small soft">${diff}. ${c < now ? '지금보다 진하고 쓴맛 쪽으로 가요.' : c > now ? '지금보다 가볍고 신맛 쪽으로 가요.' : ''}</p>
        ${c === now ? `<p class="small soft">${b ? `${esc(josa(b.name, '은', '는'))} 이 분쇄도로 내려요.` : '다음 잔은 이 분쇄도로 내려요.'}</p>` : `<button type="button" class="btn main" data-dial-save>다음 잔부터 분쇄도 ${c}</button>`}`;
    }
    function otherView() {
      const hit = other.value === '' ? null : other.key === 'um' ? G.fromMicron(other.value) : G.convert(other.key, other.value), g = G.grinder(other.key);
      if (other.value === '') return `<p class="small soft">${g ? `${g.min}부터 ${g.max}까지 넣을 수 있어요.` : '커피 가게나 레시피에 적힌 µm 값을 넣으세요.'}</p>`;
      if (!hit) return `<p class="small warn">${g ? `${g.name}의 ${g.unit}은 ${g.min}부터 ${g.max}까지예요.` : '0보다 큰 숫자를 넣어 주세요.'}</p>`;
      return `<p>xBloom <strong>${hit.click}</strong>단계${g ? `, 약 ${hit.um}µm` : `가 가장 가까워요 (약 ${G.toMicron(hit.click)}µm)`}</p>
        ${hit.out ? `<p class="small warn">xBloom이 갈 수 있는 굵기보다 ${hit.out === 'fine' ? '가늘어서 가장 가는' : '굵어서 가장 굵은'} 단계로 골랐어요.</p>` : ''}
        <button type="button" class="btn subtle" data-dial-to="${hit.click}">위 눈금을 ${josa(String(hit.click), '으로', '로')} 옮기기</button>`;
    }
    const sameView = () => G.GRINDERS.map(g => { const v = G.settingFor(g.key, dial.click); return `<li><span>${g.name}</span><strong>${v === null ? '범위 밖' : `${v}${g.unit === '클릭' ? '클릭' : ''}`}</strong></li>`; }).join('');
    function dialMarks() {
      const b = activeBean(), mine = brews.filter(x => x.slug === dial.slug && x.grind && x.taste !== null && !hidden(x) && x.beanId === (b ? b.id : '')).slice(0, 5);
      const next = b && J.nextStep(brews.filter(x => !hidden(x)), b.id, dial.slug, original(findRecipe(dial.slug)));
      return mine.length ? `<section class="block stack"><h2>${b ? `${esc(josa(b.name, '으로', '로'))} 내린 잔` : '이 레시피로 내린 잔'}</h2><ul class="grind-same">${mine.map(x => `<li><span>분쇄도 ${x.grind} (약 ${G.toMicron(x.grind)}µm)</span><strong>${J.tasteLabel(x.taste)}</strong></li>`).join('')}</ul>
        ${next && next.how !== 'far' ? `<button type="button" class="btn subtle" data-dial-to="${next.grind}">맛 기록이 고른 ${next.grind} 보기</button>` : ''}</section>` : '';
    }
    function grindPage() {
      const { base } = dialNow(), g = G.grinder(other.key);
      return `<header class="band plain"><div class="in"><a class="back" href="#${esc(base.slug)}">${esc(base.title)}</a><div class="top-bar"><h1 tabindex="-1">분쇄 가이드</h1><a class="chip" href="#flavor">향미 노트</a></div></div></header><div class="in hub-grid"><div class="hub-2col"><div class="stack">
        <section class="block stack" id="dial">
          <div class="editorial-banner"><img src="img/grind-dial.jpg" alt="가는 입자부터 굵은 입자까지 분쇄 굵기 비교" width="960" height="540"></div>
          <div><label for="dial-slug">레시피</label><select id="dial-slug">${ctx.recipes().map(r => `<option value="${esc(r.slug)}" ${r.slug === base.slug ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select></div>
          <div id="dial-out" class="stack" aria-live="polite">${dialView()}</div>
          <input type="range" id="dial-click" min="${G.MIN}" max="${G.MAX}" step="1" value="${dial.click}" aria-label="분쇄도 단계">
          <p class="supply-key" aria-hidden="true"><span>가늘게 1</span><span>80 굵게</span></p>
          <div class="btn-row dial-steps">${[-3, -1, 1, 3].map(n => `<button type="button" class="btn subtle" data-dial-step="${n}" aria-label="${Math.abs(n)}단계 ${n < 0 ? '가늘게' : '굵게'}">${signed(n)}</button>`).join('')}</div>
          <p class="small soft">한 단계는 약 ${Math.round(G.STEP)}µm예요. 시거나 묽으면 2~3단계 가늘게, 쓰거나 떫으면 2~3단계 굵게 해 보세요.</p></section>
        ${dialMarks()}</div><div class="stack">
        <section class="block stack"><h2>µm나 다른 그라인더 값 바꾸기</h2>
          <div class="form-row-2"><div><label for="other-key">기준</label><select id="other-key"><option value="um" ${g ? '' : 'selected'}>굵기 (µm)</option>${G.GRINDERS.map(x => `<option value="${x.key}" ${x.key === other.key ? 'selected' : ''}>${x.name}</option>`).join('')}</select></div>
          <div><label for="other-value">${g ? g.unit : 'µm'}</label><input class="field" id="other-value" type="number" inputmode="decimal" step="${g ? g.step : 1}" min="${g ? g.min : 1}" value="${esc(other.value)}" placeholder="예: ${g ? g.start : 800}"></div></div>
          <div id="other-out" class="stack" aria-live="polite">${otherView()}</div></section>
        <section class="block stack"><h2>같은 굵기의 다른 그라인더</h2><ul class="grind-same" id="same-out">${sameView()}</ul></section>
        <section class="block stack"><h2>굵기별 쓰임</h2><ul class="grind-same">${G.ZONES.map(z => `<li><span>${z.name}</span><strong>${z.from}~${z.to}<small>${G.toMicron(z.from)}~${G.toMicron(z.to)}µm</small></strong></li>`).join('')}</ul>
          <p class="small soft">µm와 다른 그라인더 값은 어림이에요. 원두, 볶은 정도, 날의 영점에 따라 달라지고 자료마다 드립 범위도 달라요. 시작점으로 쓰고 맛으로 맞춰 주세요.</p></section></div></div></div>`;
    }
    function moveDial(click) {
      dial.click = Math.min(G.MAX, Math.max(G.MIN, click));
      document.getElementById('dial-click').value = dial.click;
      document.getElementById('dial-out').innerHTML = dialView(); document.getElementById('same-out').innerHTML = sameView();
    }

    // ---- 커뮤니티 레시피 ----
    const comm = { rows: null, error: '', query: '', busy: '', beanId: '', fail: '' };
    const commBean = () => beanOf(comm.beanId) || activeBean();
    async function openCommunity() {
      if (comm.rows || comm.loading) return;
      comm.loading = true; comm.error = '';
      try { comm.rows = await C.load(); } catch (e) { comm.error = e.message; }
      comm.loading = false;
      if (ctx.route().name === 'community') render();
    }
    const commRow = r => {
      const have = ctx.recipes().find(x => x.shareUrl === r.url);
      const sub = [r.why && r.why.length ? r.why.join(' · ') : [r.origins.join(', '), r.process, r.roast].filter(Boolean).join(' · '), r.author, r.likes ? `좋아요 ${r.likes.toLocaleString('ko-KR')}` : ''].filter(Boolean).map(esc).join(' · ');
      return `<li class="comm-item"><div class="comm-info"><strong>${esc(r.name)}</strong>${sub ? `<p class="small soft">${sub}</p>` : ''}
        <div class="meta"><span>${r.dose}g</span><span>${r.water}ml</span><span>분쇄 ${r.grind}</span><span>${r.pours}회 붓기</span>${r.pod ? '<span class="badge shared">xPod</span>' : ''}</div></div>
        ${have ? `<a class="btn sm subtle" href="#${esc(have.slug)}">열기</a>` : `<button type="button" class="btn sm subtle" data-comm-take="${r.id}" ${comm.busy ? 'disabled' : ''}>${comm.busy === r.id ? '가져오는 중' : '가져오기'}</button>`}</li>`;
    };
    function commFound() {
      const found = C.search(comm.rows, comm.query);
      return !comm.query.trim() ? '' : found.length ? `<p class="small soft">${found.length}개를 찾았어요.${found.length > 20 ? ' 좋아요가 많은 20개예요.' : ''}</p><ul class="rebuy">${found.slice(0, 20).map(commRow).join('')}</ul>` : `<p class="small soft">‘${esc(comm.query.trim())}’에 맞는 레시피가 없어요.</p>`;
    }
    function communityPage() {
      const b = commBean(), top = comm.rows && b ? C.similar(comm.rows, b) : [];
      const outside = `<a class="link small" href="${C.SITE}" ${ext}>xBloom 커뮤니티 열기 ↗</a>`;
      const near = !b ? `<div class="stack"><p class="soft">원두를 등록하면 산지와 가공이 가까운 레시피를 자동으로 골라 드려요.</p><div class="btn-row"><a class="btn subtle sm" href="#beans">원두 등록하기</a></div></div>`
        : `<h2>${esc(b.name)}에 가까운 레시피</h2>${C.wanted(b).origins.length || b.process === '블렌드' ? '' : '<p class="small soft">원두 이름에서 산지를 알 수 없어 가공과 배전도로만 골랐어요. 이름에 산지를 넣으면 더 정확해요.</p>'}
          ${top.length ? `<ul class="rebuy">${top.map(commRow).join('')}</ul>` : '<p class="small soft">가까운 레시피가 없어요. 아래에서 직접 찾아보세요.</p>'}`;
      return `<header class="band plain"><div class="in"><a class="back" href="#beans">원두</a><h1 tabindex="-1">커뮤니티 레시피</h1><p class="soft">xBloom 커뮤니티에 올라온 Studio용 레시피예요. 가져온 레시피는 내 레시피에 더해지고 계정에는 등록하지 않아요.</p></div></header>
        <div class="in page stack">${comm.error ? `<section class="block stack"><p class="warn" role="alert">${esc(comm.error)}</p><p class="small soft">커뮤니티에서 공유 링크를 복사해 <a class="link" href="#ai?tab=import">가져오기</a>에 붙여 넣어도 돼요.</p><div class="btn-row"><button type="button" class="btn main" data-comm-retry>다시 시도</button></div>${outside}</section>`
          : !comm.rows ? '<p role="status">커뮤니티 목록을 불러오고 있어요</p>'
          : `${comm.fail ? `<p class="warn" role="alert">${esc(comm.fail)}</p>` : ''}<section class="block stack">${near}</section>
            <section class="block stack"><div class="title"><h2>직접 찾기</h2>${outside}</div><input class="field" id="comm-q" type="search" autocomplete="off" aria-label="커뮤니티 레시피 찾기" placeholder="산지, 가공, 로스터리 이름" value="${esc(comm.query)}"><div id="comm-found">${commFound()}</div></section>`}</div>`;
    }
    async function takeShared(id) {
      const row = comm.rows.find(r => r.id === id), b = commBean();
      if (!row || comm.busy) return;
      comm.busy = id; comm.fail = ''; render();
      try {
        const r = await root.BrewAccount.importSharedLink(row.url);
        ctx.addRecipe(r); ctx.choose(r.slug);
        // 아직 레시피를 고르지 않은 원두에만 적어 둔다. 이미 고른 것은 바꾸지 않는다.
        if (b && !b.pick && C.similar(comm.rows, b).some(x => x.id === id)) patchBean(b.id, { pick: { slug: r.slug, why: '커뮤니티에서 고른 레시피예요' } });
        comm.busy = ''; notify(`${josa(r.title, '을', '를')} 가져왔어요`);
        if (ctx.route().name === 'community') location.hash = `#${r.slug}`;
      } catch (e) { comm.busy = ''; comm.fail = `가져오지 못했어요. ${e.message}`; if (ctx.route().name === 'community') { render(); scrollTo(0, 0); } }
    }

    // ---- XBRW++ 와 주고받기 ----
    let xbrwPick = { bean: null, slug: '' };
    function xbrwOpen(r, shareUrl) {
      const href = J.xbrwLink(r, shareUrl, activeBean());
      return href ? `<a class="btn subtle" href="${esc(href)}" data-xbrw-open>XBRW++로 열기</a><p class="small soft">XBRW++ 앱이 있을 때 열려요. xBloom에 올라간 처음 값으로 열리고, 머신은 한 번에 한 앱에만 연결돼요.</p>` : '';
    }
    function xbrwBox() {
      const now = xbrwPick.bean === null ? (activeBean() || {}).id || '' : xbrwPick.bean;
      return `<section class="block" id="xbrw"><details><summary>XBRW++ 기록 가져오기</summary><div class="stack"><p class="small soft">XBRW++에서 추출 기록을 데이터(JSON)로 내보내 파일 앱에 저장한 뒤 여기에서 골라 주세요. 고른 원두의 남은 양도 그만큼 줄어요.</p>
        <label for="xbrw-bean">어떤 원두였나요?</label><select id="xbrw-bean"><option value="">원두 고르지 않음</option>${beans.map(b => `<option value="${esc(b.id)}" ${b.id === now ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
        <label for="xbrw-recipe">어떤 레시피였나요?</label><select id="xbrw-recipe"><option value="">이름이 같은 레시피</option>${ctx.recipes().map(r => `<option value="${esc(r.slug)}" ${r.slug === xbrwPick.slug ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select>
        <label for="xbrw-file">XBRW++ 파일</label><input type="file" id="xbrw-file" multiple><p id="xbrw-err" class="warn" role="alert"></p></div></details></section>`;
    }
    async function takeXbrw(files) {
      const bean = beanOf(document.getElementById('xbrw-bean').value), slug = document.getElementById('xbrw-recipe').value, errors = [];
      let added = 0, known = 0, first = '';
      for (const f of files) {
        try {
          const brew = J.fromXbrw(await f.text(), { recipes: ctx.recipes(), slug, bean });
          if (brews.some(x => x.id === brew.id)) { known++; continue; }
          brews = [brew, ...brews].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); added++; first = first || brew.id;
          if (bean) { const { left } = beanOf(bean.id); brews = brews.map(x => x === brew ? { ...x, took: Math.min(left, brew.dose) } : x); beans = beans.map(b => b.id === bean.id ? { ...b, left: Math.max(0, Math.round((left - brew.dose) * 10) / 10) } : b); }
        } catch (e) { errors.push(files.length > 1 ? `${f.name}: ${e.message}` : e.message); }
      }
      if (added) { save(); openBrew = first; render(); }
      notify(added ? `${added}잔을 가져왔어요. 맛을 남겨 보세요` : known ? '이미 가져온 기록이에요' : '가져온 기록이 없어요');
      if (errors.length) { const err = document.getElementById('xbrw-err'); if (err) { err.textContent = errors.join(' '); err.closest('details').open = true; } }
    }

    // ---- 보관과 되돌리기 ----
    const backupText = shots => J.exportText({ beans, brews, duels, at: nowIso(), shots, extras: { ...ctx.extras(), versions, settings: { ...ctx.extras().settings, ship: prefs.ship, active: prefs.active } } });
    const ownShots = () => S.every().filter(s => beanOf(s.beanId));
    // 아이폰의 앱 안 브라우저는 내려받기가 안 되어 공유창으로 저장한다. 안드로이드와 컴퓨터는 바로 내려받는다.
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const backupFile = () => new File([backupText(ownShots())], `brew-${new Date().toLocaleDateString('sv')}.txt`, { type: 'text/plain' });
    const canSend = Boolean(navigator.canShare && navigator.canShare({ files: [new File(['1'], 'brew.txt', { type: 'text/plain' })] }));
    let incoming = null; // 고른 백업 파일 { raw, info }. 누르기 전에는 아무것도 바꾸지 않는다
    const infoText = i => [`원두 ${i.beans}개`, `기록 ${i.brews}개`, `가져온 레시피 ${i.recipes}개`, `캡처 ${i.shots}장`].join(', ');
    function incomingBox() {
      if (!incoming) return '';
      const { info } = incoming, has = beans.length || brews.length;
      return `<div class="ask stack" id="incoming" role="status"><p><strong>${info.at ? `${esc(when(info.at))}에 만든 백업이에요` : '백업을 읽었어요'}</strong></p><p class="small">${infoText({ ...info, shots: info.shots.length })}</p>
        <button type="button" class="btn main" data-restore="add">${has ? '없는 것만 더하기' : '이 브라우저로 가져오기'}</button>
        ${has ? `<p class="small soft">지금 있는 원두와 기록은 그대로 두고, 여기에 없는 것만 더해요.</p>
        <button type="button" class="btn" data-restore="replace">백업 내용으로 통째로 바꾸기</button><p class="small soft">지금 여기 있는 원두 ${beans.length}개와 기록 ${brews.length}개 대신 백업 내용을 써요. 바꾼 뒤에도 바로 되돌릴 수 있어요.</p>` : ''}
        <button type="button" class="link small" data-restore="cancel">그만두기</button></div>`;
    }
    const lastBackup = () => Math.max(backup.at, backup.sent);
    // 백업 화면으로 가는 칸. 기록과 계정 화면에 둔다.
    const backupCard = () => `<section class="block card-action"><a class="card-action-btn" href="#backup"><span><strong>백업</strong><small class="soft">${lastBackup() ? `${esc(when(new Date(lastBackup()).toISOString()))}에 보관했어요` : '원두와 기록 저장하기, 불러오기'}</small></span><span aria-hidden="true">›</span></a></section>`;
    const backupAsk = () => backup.asked ? `<div class="ask" role="status"><p><strong>백업 파일이 저장됐나요?</strong></p><div class="btn-row"><button type="button" class="btn main sm" data-backup-done="yes">네, 저장됐어요</button><button type="button" class="btn subtle sm" data-backup-done="no">아니요</button></div></div>` : '';

    // ---- 자동 백업 ----
    // 이 브라우저 안에는 날마다 저절로 한 벌을 남긴다. 밖으로는 아이폰 단축어가 이 화면을 열 때 보낸다.
    let daily = [], sending = 0, stuck = false, sent = false;
    const today = () => new Date().toLocaleDateString('sv');
    async function keepDaily() {
      if (!beans.length && !brews.length) return; // 비어 있는 화면이 지난 백업을 밀어내지 않게 한다
      try { await B.keep({ day: today(), at: nowIso(), beans: beans.length, brews: brews.length, text: backupText() }); await loadDaily(); } catch { /* 저장 공간을 못 쓰는 브라우저 */ }
    }
    async function loadDaily() { daily = await B.days(); const box = document.getElementById('daily'); if (box) box.innerHTML = dailyList(); }
    const dailyList = () => daily.length ? `<ul class="rebuy">${daily.map(d => `<li><div><strong>${esc(when(d.at))}</strong><p class="small soft">원두 ${d.beans}개, 기록 ${d.brews}개</p></div><div class="shop-links"><button type="button" class="btn sm" data-daily="${esc(d.day)}">불러오기</button></div></li>`).join('')}</ul>` : '<p class="small soft">원두나 기록이 생기면 여기에 날마다 한 벌씩 쌓여요.</p>';
    const autoUrl = () => { const page = `${location.origin}${location.pathname}#backup?auto=1`; return root.BrewBLE.detectEnvironment().isBluefy ? root.BrewBLE.buildBluefyUrl(page) : page; };
    // 단축어 앱을 열어 백업을 넘긴다. 앱을 떠나면 머신 연결이 끊길 수 있어 추출이나 예약 중에는 열지 않는다.
    async function sendShortcut() {
      if (running() || ble.getState().schedule) { notify('추출이나 예약이 끝난 뒤에 보관해 주세요'); return; }
      const a = document.createElement('a');
      a.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SAVER)}&input=text&text=${encodeURIComponent(await B.pack(backupText()))}`;
      sending = Date.now(); stuck = false; a.click();
      setTimeout(() => { if (sending && document.visibilityState === 'visible') { stuck = true; if (ctx.route().name === 'backup') { render(); document.getElementById('auto').scrollIntoView({ block: 'start' }); } } }, 2000);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (sending && Date.now() - sending < 60000) { sending = 0; stuck = false; sent = true; setBackup({ sent: Date.now() }); }
        keepDaily();
      } else if (sent) { sent = false; if (ctx.route().name === 'backup' && !incoming) render(); }
    });
    function autoBox() {
      const steps = `<details ${backup.sent ? '' : 'open'}><summary>아이폰 단축어 준비하기 (처음 한 번)</summary><div class="stack">
          <h3>1. 저장하는 단축어 만들기</h3><ol class="stack small">
          <li>1. 단축어 앱에서 +를 누르고 이름을 <strong>${SAVER}</strong>으로 바꿔요.</li>
          <li>2. ‘이름 설정’ 동작을 넣어요. 대상은 ‘단축어 입력’, 이름은 ‘현재 날짜’로 골라요.</li>
          <li>3. ‘파일 저장’ 동작을 넣고 ‘저장할 위치 묻기’를 끈 뒤 iCloud Drive 폴더를 골라요.</li>
          <li>4. ‘알림 보기’ 동작을 넣어요. 저장이 끝나면 알림이 와요.</li></ol>
          <div class="btn-row"><button type="button" class="btn subtle" data-copy-text="${SAVER}">단축어 이름 복사</button><button type="button" class="btn subtle" data-backup-icloud>한 번 해 보기</button></div>
          <h3>2. 날마다 저절로 열기</h3><ol class="stack small">
          <li>1. 단축어 앱의 자동화에서 +를 누르고 ‘하루 중 시간’을 골라요.</li>
          <li>2. 오후 1시처럼 폰을 자주 보는 때로 정하고 ‘매일’과 ‘즉시 실행’을 골라요.</li>
          <li>3. 새 자동화에 ‘URL 열기’ 동작을 넣고 아래에서 복사한 주소를 붙여 넣어요.</li></ol>
          <button type="button" class="btn subtle" data-copy-text="${esc(autoUrl())}">자동 백업 주소 복사</button>
          <p class="small soft">그 시각에 이 화면이 잠깐 열렸다가 단축어로 넘어가요. 폰이 잠겨 있으면 화면을 열 수 없어요. 예약 추출을 걸어 두는 시간은 피해 주세요.</p></div></details>`;
      return `<section class="block stack" id="auto"><h2>하루 한 번 자동 백업</h2>
        ${stuck ? `<div class="ask stack" role="status"><p><strong>단축어가 열리지 않았어요</strong></p><p class="small">아래를 한 번 눌러 주세요. 그래도 안 열리면 ‘${SAVER}’ 단축어가 있는지 확인해 주세요.</p><button type="button" class="btn main" data-backup-icloud>지금 iCloud에 보관하기</button></div>` : ''}
        ${iphone ? `<h3>iCloud에 보관</h3><p class="small soft">${backup.sent ? `${esc(when(new Date(backup.sent).toISOString()))}에 단축어로 보냈어요. 저장됐는지는 파일 앱에서 볼 수 있어요.` : '단축어를 한 번 준비해 두면 날마다 iCloud Drive에 파일이 남아요.'} 상품 캡처는 빠져요.</p>
        ${backup.sent && !stuck ? '<button type="button" class="btn subtle" data-backup-icloud>지금 iCloud에 보관하기</button>' : ''}${steps}` : ''}
        <h3>이 브라우저에 보관</h3><p class="small soft">준비 없이 저절로 남아요. 홈페이지를 연 날마다 한 벌, 최근 7벌까지예요. 잘못 지웠을 때 되돌릴 수 있지만, 브라우저 기록을 지우거나 폰을 잃어버리면 함께 사라져요.</p>
        <div id="daily">${dailyList()}</div></section>`;
    }
    function backupPage() {
      const undo = read(UNDO), n = ownShots().length;
      return `<header class="band plain"><div class="in"><a class="back" href="#journal">추출 기록</a><h1 tabindex="-1">백업</h1></div></header><div class="in hub-grid"><div class="hub-2col"><div class="stack">
        <section class="block stack" id="backup"><h2>지금 저장하기</h2>
        <p>${backup.at ? `${esc(when(new Date(backup.at).toISOString()))}에 파일로 보관했어요.` : '아직 파일로 보관한 적이 없어요.'}</p>
        <p class="small soft">지금 ${infoText({ beans: beans.length, brews: brews.length, recipes: ctx.extras().recipes.length, shots: n })}과 설정이 이 브라우저에 있어요. xBloom 로그인은 백업에 담지 않아요.</p>
        ${backupAsk()}
        <div class="btn-row"><button type="button" class="btn ${backup.asked || stuck || incoming ? 'subtle' : 'main'}" data-backup-file>전체 백업 파일 저장</button>${canSend && !iphone ? '<button type="button" class="btn subtle" data-backup-send>다른 앱으로 보내기</button>' : ''}</div>
        <p class="small soft">${iphone ? '공유창에서 ‘파일에 저장’을 고르면 iCloud Drive에 둘 수 있고, 카카오톡이나 메일로 다른 기기에 보낼 수도 있어요.' : '받은 파일을 드라이브나 메일로 옮기면 다른 기기에서도 읽을 수 있어요.'}</p></section>
        <section class="block stack"><h2>백업 불러오기</h2><p class="small soft">아이폰, 안드로이드, 컴퓨터 어디서든 이 홈페이지를 열고 백업 파일을 고르세요. Safari와 Bluefy도 저장 공간이 따로라서 이렇게 옮겨요.</p>
        <label class="btn subtle file-pick" for="journal-file">백업 파일 고르기<input type="file" id="journal-file"></label>
        <p id="journal-err" class="warn" role="alert"></p>${incomingBox()}
        ${undo ? `<div class="ask"><p class="small">${esc(when(undo.at))}에 백업 내용으로 바꿨어요. 되돌리면 그 뒤에 남긴 기록은 사라져요.</p><button type="button" class="btn subtle sm" data-restore="undo">바꾸기 전으로 되돌리기</button></div>` : ''}
        <details><summary>글로 복사해서 옮기기</summary><div class="stack"><p class="small soft">파일을 주고받기 어려울 때 써요. 상품 캡처는 빠져요.</p>
          <button type="button" class="btn subtle" data-journal-copy>모두 복사</button>
          <label for="journal-in">복사한 기록</label><textarea id="journal-in" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
          <button type="button" class="btn" data-journal-merge>읽기</button></div></details></section></div>
        <div class="stack">${ctx.server() ? `<section class="block stack" id="server">${serverBox()}</section>` : ''}${autoBox()}</div></div></div>`;
    }
    // ---- 서버 저장 ----
    const SERVER = {
      off: () => '원두, 추출 기록, 맛 대결, 내 레시피를 토스 서버에 모아요. 켠 기기끼리 같은 기록을 봐요.', wait: () => '곧 맞춰 볼게요.', busy: () => '맞추는 중이에요.', ok: at => `${esc(when(new Date(at).toISOString()))}에 맞췄어요.`,
      away: () => '서버에 연결하지 못했어요. 이 기기에서 Tailscale이 켜져 있는지 봐 주세요. 기록은 이 브라우저에 있고, 연결되면 저절로 올라가요.',
      login: () => '이 기기의 Tailscale 계정은 받지 않아요.', full: () => '이 브라우저의 저장 공간이 모자라 받지 못했어요.', error: () => '서버가 답하지 못했어요. 잠시 뒤 다시 맞춰 주세요.',
    };
    function serverBox() {
      const s = ctx.server();
      if (!s) return '';
      const { state, at } = s.view(), bad = ['away', 'login', 'full', 'error'].includes(state);
      return `<h2>서버에 저장</h2><p role="status" class="${bad ? 'warn' : ''}">${SERVER[state](at)}</p>${bad && at ? `<p class="small soft">마지막으로 ${SERVER.ok(at)}</p>` : ''}
        ${state === 'off' ? '<button type="button" class="btn subtle" data-server="start">이 기기에서 켜기</button>'
          : `<div class="btn-row"><button type="button" class="btn subtle" data-server="run" ${state === 'busy' ? 'disabled' : ''}>지금 맞추기</button><button type="button" class="btn subtle" data-server="stop">끄기</button></div>`}
        <p class="small soft">내 Tailscale 기기에서만 열려요. 상품 캡처, 화면 설정, xBloom 로그인은 보내지 않아요.${state === 'off' ? ' 처음 켤 때 서버에 같은 기록이 있으면 서버 것을 써요.' : ' 꺼도 이 브라우저와 서버의 기록은 그대로 남아요.'}</p>`;
    }
    const serverPaint = () => { const box = document.getElementById('server'); if (box) box.innerHTML = serverBox(); };
    // 파일이나 붙여 넣은 글을 읽어 내용만 보여 준다.
    async function openBackup(text) {
      try { const raw = await B.unpack(text); incoming = { raw, info: J.readBackup(raw) }; render(); document.getElementById('incoming').scrollIntoView({ block: 'center' }); }
      catch (e) { incoming = null; document.getElementById('incoming')?.remove(); document.getElementById('journal-err').textContent = e.message; }
    }
    // 바꾸기 전의 저장값을 글자 그대로 남긴다. 로그인 토큰은 건드리지 않으니 담지 않는다. 캡처는 지우지 않아 되돌릴 것이 없다.
    const ownKeys = () => ctx.ownKeys().filter(k => k !== UNDO);
    function saveUndo() {
      write(UNDO, null);
      const at = nowIso();
      write(UNDO, { at, data: Object.fromEntries(ownKeys().map(k => [k, localStorage.getItem(k)])) });
      return (read(UNDO) || {}).at === at;
    }
    function undoRestore() {
      const undo = read(UNDO);
      if (!undo || !undo.data) return;
      for (const k of ownKeys()) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(undo.data)) if (v !== null) localStorage.setItem(k, v);
      localStorage.removeItem(UNDO); location.reload();
    }
    async function restore(replace) {
      const { raw, info } = incoming;
      if (replace && !saveUndo()) { notify('되돌릴 자리를 만들지 못해 바꾸지 않았어요. 저장 공간을 확인해 주세요'); return; }
      if (replace) {
        beans = []; brews = []; duels = []; versions = {}; revealed = null; form = null; dial = null; openBrew = '';
        setDuel(null); setReading(''); write(PENDING, null); setPrefs({ active: '' });
      }
      const empty = !beans.length && !brews.length, out = J.merge({ beans, brews, duels }, raw, nowIso()), more = ctx.restore(raw, empty, versions, replace);
      beans = out.beans; brews = out.brews; duels = out.duels; versions = more.versions; save(replace);
      const s = more.settings; // 설정은 아직 아무 기록도 없는 브라우저이거나 통째로 바꿀 때만 옮긴다
      if (empty && [1, 2, 3, 4, 5, 7].includes(s.ship)) setPrefs({ ship: s.ship });
      if (empty && beanOf(s.active)) setPrefs({ active: s.active });
      if (!activeBean()) useNewest();
      incoming = null;
      const kept = (read(BREWS) || []).length === brews.length && (read(BEANS) || []).length === beans.length;
      const shots = await S.take(info.shots, beans.map(b => b.id));
      render();
      notify(!kept ? '이 브라우저의 저장 공간이 모자라 다 저장하지 못했어요. 화면을 닫으면 사라질 수 있어요'
        : `원두 ${out.addedBeans}개, 기록 ${out.addedBrews}개, 레시피 ${more.addedRecipes}개, 캡처 ${shots.added}장을 ${replace ? '가져와 바꿨어요' : '더했어요'}${more.skipped ? `. 읽지 못한 레시피 ${more.skipped}개는 뺐어요` : ''}${shots.failed ? `. 캡처 ${shots.failed}장은 저장하지 못했어요` : ''}`);
    }

    function journalPage() {
      return `<header class="band plain"><div class="in"><a class="back" href="#">레시피</a><h1 tabindex="-1">추출 기록</h1>${brews.length ? '' : '<p class="soft">추출이 끝나면 물줄기와 맛이 여기에 저절로 쌓여요. 맛을 남길수록 다음 분쇄도를 더 좁혀 드려요.</p>'}
          <div class="quick-3 four" style="margin-top:12px"><a class="btn subtle sm" href="#monthly">한 달 결산</a><a class="btn subtle sm" href="#history">평생 기록</a><a class="btn subtle sm" href="#duel">${duel ? '맛 대결 이어하기' : '맛 대결'}</a><a class="btn subtle sm" href="#grind">분쇄 가이드</a></div></div></header>
        <div class="in hub-grid">${unsureBox()}<div class="hub-2col"><section class="block brews">${brews.length ? `<ul>${brews.slice(0, 60).map(brewRow).join('')}</ul>` : `<p>아직 기록이 없어요.</p><div class="btn-row" style="margin-top:12px"><a class="btn main" href="#">첫 잔 내리러 가기</a></div>`}</section>
        <div class="stack">${logBox()}${grindMap()}
        ${xbrwBox()}
        ${backupCard()}</div></div></div>`;
    }

    // ---- 원두 ----
    function supplyHero(s) {
      const again = J.rank(beans, brews).find(x => x.bean.url && x.good + x.again > 0);
      const head = { none: '지금 마시는 원두를 등록해 주세요', empty: '마실 원두가 떨어졌어요', now: '오늘 주문하는 게 좋아요', soon: `${day(s.orderBy)}까지 주문하세요`, ok: `${day(s.orderBy)}쯤 주문하면 돼요` }[s.key];
      const body = s.key === 'none' ? '남은 양을 추출할 때마다 세고, 떨어지기 전에 언제 주문할지 알려 드려요.'
        : s.key === 'empty' ? `지금 주문해도 배송과 쉬는 기간을 더하면 ${s.lead}일 뒤부터 맛있게 마실 수 있어요.`
        : `${Math.round(s.left)}g, ${s.cups}잔이 남아 ${day(s.runsOut)}쯤 떨어져요. 새 원두가 오고 쉬는 ${s.lead}일을 미리 뺐어요.`;
      const span = Math.max(1, s.runsOut - Date.now()), at = Math.max(0, Math.min(100, (s.orderBy - Date.now()) / span * 100));
      if (s.key === 'none') return `<section class="supply none editorial-empty"><img src="img/bean-bag.jpg" alt="스페셜티 원두 봉투와 원두" width="840" height="630"><div class="stack"><h2>${head}</h2><p>${body}</p><div class="btn-row"><button type="button" class="btn main" data-bean-form="new">원두 등록하기</button></div></div></section>`;
      return `<section class="supply ${s.key}"><h2>${head}</h2><p>${body}</p>
        ${['now', 'soon', 'ok'].includes(s.key) ? `<div class="supply-line" aria-hidden="true"><i style="left:${at}%"></i></div><p class="supply-key" aria-hidden="true"><span>오늘</span><span>${day(s.runsOut)}</span></p>` : ''}
        <p class="small soft">${s.guessed ? '하루 한 잔으로 어림했어요. 세 잔을 기록하면 실제 속도로 세요.' : `하루 평균 ${Math.round(s.perDay)}g을 쓰고 있어요.`} 맛있을 때 다 마시려면 ${s.pack}g 봉투가 알맞아요.</p>
        <div class="btn-row">${s.key !== 'ok' ? (again ? `<a class="btn main" href="${esc(again.bean.url)}" ${ext} data-buy="${esc(again.bean.shop)}" data-buy-name="${esc(again.bean.name)}">${esc(again.bean.name)} 다시 사기</a>` : '<button type="button" class="btn main" data-goto="next">새 원두 고르기</button>') : ''}
        <button type="button" class="btn subtle" data-bean-form="new">새 봉투 등록</button></div></section>`;
    }

    function bag(b) {
      const f = J.freshness(b, Date.now()), on = activeBean() === b, price = J.cupPrice(b);
      const pct = b.grams ? Math.round(Math.min(100, Math.max(0, b.left / b.grams * 100))) : 0;
      const fresh = { unknown: '볶은 날을 넣으면 마시기 좋은 때를 알려 드려요', resting: `볶은 지 ${f.age}일, ${f.wait}일 더 쉬면 좋아요`, best: `볶은 지 ${f.age}일, 지금이 좋을 때예요`, late: `볶은 지 ${f.age}일, 서둘러 드세요`, faded: `볶은 지 ${f.age}일, 향이 많이 줄었을 거예요` }[f.key];
      const grinds = Object.entries(b.grinds).map(([slug, g]) => { const r = findRecipe(slug); return r ? `${esc(r.title)} ${g}` : ''; }).filter(Boolean);
      return `<li class="bag${on ? ' on' : ''}"><div class="bag-fill" aria-hidden="true"><i style="height:${pct}%"></i><span>${pct}%</span></div>
        <div class="stack"><div><h3><a href="#flavor?bean=${b.id}">${esc(b.name)}</a></h3><p class="small soft">${[b.shop, b.roast, b.process].filter(Boolean).map(esc).join(' · ')}</p></div>
        <p><strong>${Math.round(b.left)}g</strong>, ${cupsLeft(b)}잔 남음${price ? `, 한 잔 ${won(price)}` : ''}</p>
        <p class="small ${f.key === 'late' || f.key === 'faded' ? 'warn' : 'soft'}">${fresh}</p>
        ${flavorCard(b)}
        ${gradeRow(b)}
        ${b.pick && findRecipe(b.pick.slug) ? `<p class="small">고른 레시피: <a class="link" href="#${esc(b.pick.slug)}">${esc(findRecipe(b.pick.slug).title)}</a></p>` : ''}
        ${grinds.length ? `<p class="small">맞춘 분쇄도: ${grinds.join(', ')}</p>` : ''}
        ${form || reading === b.id ? '' : shotStrip(b, 'bag')}
        <div class="btn-row">${on ? '<span class="chip ok">지금 쓰는 원두</span>' : b.left > 0 ? `<button type="button" class="chip" data-use-bean="${b.id}">이 원두로 바꾸기</button>` : ''}
        <button type="button" class="chip" data-bean-form="${b.id}">고치기</button><button type="button" class="chip" data-bean-ai="${b.id}">${b.pick ? '레시피 다시 고르기' : '맞는 레시피 찾기'}</button><a class="chip" href="#community?bean=${b.id}">커뮤니티 레시피</a></div></div></li>`;
    }

    function beanForm() {
      if (!form) return '';
      const f = form, opt = (v, cur) => `<option ${v === cur ? 'selected' : ''}>${v}</option>`, isNew = !beanOf(f.id);
      return `<section class="block" id="bean-form-box"><form id="bean-form" class="form-grid"><h2>${isNew ? '새 봉투 등록' : '봉투 고치기'}</h2>${fixing ? '<p class="small soft">등록하면 그 잔의 원두가 바뀌고 추출 기록으로 돌아가요.</p>' : ''}
        ${isNew ? `<details class="scan" ${f.scan ? 'open' : ''}><summary>봉투 사진으로 채우기</summary><div class="stack">
          <p class="small soft">봉투를 찍은 뒤 AI에 사진과 요청을 함께 보내고, 받은 답을 복사해 오세요. 아이폰 사진 앱에서 봉투 글자를 길게 눌러 복사한 글도 읽어요.</p>
          ${ctx.askButtons('bag')}
          <button type="button" class="btn" data-bag-paste>복사한 답 붙여 넣기</button>
          <label for="bag-text">직접 붙여 넣기</label><textarea id="bag-text" spellcheck="false">${esc(bagText)}</textarea><button type="button" class="btn subtle" data-bag-read>이 글로 채우기</button>
          <p id="bag-err" class="small warn" role="alert"></p></div></details>` : ''}
        <div><label for="bf-name">원두 이름</label><input class="field" id="bf-name" required maxlength="60" value="${esc(f.name || '')}" placeholder="예: 에티오피아 예가체프"></div>
        <div><label for="bf-url">상품 주소 (AI가 읽고 맞는 레시피를 골라요)</label><input class="field" id="bf-url" type="url" placeholder="https://" value="${esc(f.url || '')}"></div>
        <div class="form-row-2"><div><label for="bf-grams">용량 (g)</label><input class="field" id="bf-grams" type="number" inputmode="numeric" min="10" max="5000" required value="${f.grams || 200}"></div>
          <div><label for="${isNew ? 'bf-roasted' : 'bf-left'}">${isNew ? '볶은 날' : '남은 양 (g)'}</label>${isNew ? `<input class="field" id="bf-roasted" type="date" value="${esc(f.roastedOn || '')}">` : `<input class="field" id="bf-left" type="number" inputmode="decimal" step="0.1" min="0" max="5000" value="${f.left}">`}</div></div>
        <div class="form-row-2"><div><label for="bf-roast">배전도</label><select id="bf-roast">${J.ROASTS.map(v => opt(v, f.roast)).join('')}</select></div>
          <div><label for="bf-process">가공</label><select id="bf-process">${J.PROCESSES.map(v => opt(v, f.process)).join('')}</select></div></div>
        <details id="bf-flavor" ${f.about && (f.about.notes || f.about.desc) || f.flavor ? 'open' : ''}><summary>설명과 컵 노트</summary><div class="form-grid">
          <div><label for="bf-desc">설명</label><textarea id="bf-desc" rows="3" maxlength="240" placeholder="예: 고소하고 달콤한 데일리 블렌드">${esc(f.about ? f.about.desc || '' : '')}</textarea></div>
          <div><label for="bf-notes">컵 노트 (쉼표로 나눠 주세요)</label><input class="field" id="bf-notes" maxlength="120" value="${esc(f.about ? f.about.notes : '')}" placeholder="예: 밀크 초콜릿, 말린 과일"></div>
          <div class="form-row-2">${[['bf-body', '바디', f.about && f.about.body], ['bf-acidity', '산미', f.about && f.about.acidity]].map(([id, name, v]) => `<div><label for="${id}">${name}</label><select id="${id}"><option value="">모름</option>${[...new Set([...(v ? [v] : []), '1/4', '2/4', '3/4', '4/4'])].map(x => `<option value="${x}" ${x === v ? 'selected' : ''}>${x.replace('/', '칸 / ')}칸</option>`).join('')}</select></div>`).join('')}</div></div></details>
        <details ${f.price || f.shop ? 'open' : ''}><summary>산 곳과 가격</summary><div class="form-grid">
          <div><label for="bf-shop">판매처</label><input class="field" id="bf-shop" list="bf-shops" maxlength="40" value="${esc(f.shop || '')}"><datalist id="bf-shops">${root.BrewShops.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
          <div><label for="bf-price">낸 돈 (배송비 포함, 원)</label><input class="field" id="bf-price" type="number" inputmode="numeric" min="0" max="1000000" value="${f.price || ''}"></div>
          ${isNew ? '' : `<div><label for="bf-roasted">볶은 날</label><input class="field" id="bf-roasted" type="date" value="${esc(f.roastedOn || '')}"></div>`}</div></details>
        <div class="btn-row"><button type="submit" class="btn main">${isNew ? '등록하기' : '저장하기'}</button><button type="button" class="btn subtle" data-bean-cancel>취소</button></div>
        ${isNew ? '' : `<button type="button" class="link warn small" data-bean-delete="${f.id}">이 봉투 지우기</button>`}</form></section>`;
    }

    // ---- 원두에 맞는 레시피: 먼저 가진 레시피에서 어림하고, 상품 페이지는 AI가 읽은 답을 받아 고른다 ----
    const setReading = id => { reading = id; answer = null; readText = ''; write(READING, id); };
    const askText = kind => kind === 'bag' ? J.bagPrompt() : kind === 'buy' ? buyText() : AI.buildReadPrompt(beanOf(reading), ctx.recipes(), S.of(reading).length > 0);
    const askFiles = kind => kind === 'read' ? S.files(reading) : [];

    // 상품 화면 캡처. 원두 칸과 레시피 고르는 칸에 같이 나오므로 어디서 펼쳤는지도 기억한다.
    function shotStrip(b, where) {
      const shots = S.of(b.id), big = shots.find(s => openShot === `${where}:${s.id}`);
      return `<div class="shots">${shots.length ? `<ul>${shots.map((s, i) => `<li><button type="button" data-shot="${where}:${s.id}" aria-expanded="${s === big}" aria-label="상품 화면 ${i + 1} 크게 보기"><img src="${s.url}" alt=""></button></li>`).join('')}</ul>` : ''}
        ${big ? `<div class="stack"><img class="shot-big" src="${big.url}" alt="저장한 상품 화면"><button type="button" class="link warn small" data-shot-delete="${big.id}">이 캡처 지우기</button></div>` : ''}
        ${shots.length < S.LIMIT ? `<label class="btn subtle">${shots.length ? '캡처 더 저장하기' : '상품 화면 캡처 저장하기'}<input type="file" accept="image/*" multiple data-shot-add="${b.id}"></label>` : ''}</div>`;
    }
    async function addShots(input) {
      const id = input.dataset.shotAdd, files = [...input.files];
      if (!files.length) return;
      notify('캡처를 저장하고 있어요');
      const r = await S.add(id, files);
      render();
      notify(r.failed ? `캡처 ${r.failed}장을 저장하지 못했어요. 저장 공간과 파일을 확인해 주세요` : `캡처 ${r.added}장을 저장했어요${r.over ? `. 원두마다 ${S.LIMIT}장까지라 ${r.over}장은 뺐어요` : ''}`);
    }
    S.load().then(n => { if (n && ['beans', 'backup'].includes(ctx.route().name) && !form) render(); }).catch(() => {});

    const spec = r => `원두 ${r.config.dose}g, 물 ${r.water}ml, 분쇄도 ${r.config.grinderSize}, ${r.config.pourList.length}번 나눠 붓기`;
    function readBox() {
      const b = beanOf(reading);
      if (!b || form) return '';
      if (answer) {
        const r = answer.recipe || findRecipe(answer.slug), got = J.parseBag(JSON.stringify(answer.bean), [], Date.now()), about = J.makeAbout({ ...answer.bean, from: answer.from });
        const facts = [about && about.desc, about && about.origin, got.roast, got.process, about && about.notes, about && about.body && `바디 ${about.body}`, about && about.acidity && `산미 ${about.acidity}`].filter(Boolean).join(', ');
        const source = { page: '상품 페이지를 읽었어요', photo: '보낸 상품 화면을 읽었어요', search: '상품 화면이 아니라 검색으로 찾은 정보예요', none: '상품 화면을 읽지 못해 직접 적은 배전도와 가공으로만 골랐어요' }[answer.from];
        const read = ['page', 'photo'].includes(answer.from);
        return `<section class="block stack" id="read-box"><h2>${answer.recipe ? '새 레시피를 만들었어요' : `${esc(josa(r.title, '이', '가'))} 잘 맞아요`}</h2>
          ${answer.recipe ? `<p><strong>${esc(r.title)}</strong></p>` : ''}<p class="small">${esc(spec(answer.grind ? { ...r, config: { ...r.config, grinderSize: answer.grind } } : r))}</p>
          ${answer.why ? `<p>${esc(answer.why)}</p>` : ''}<p class="small ${read ? 'soft' : 'warn'}">${source}${facts && answer.from !== 'none' ? `: ${esc(facts)}` : ''}${read ? '' : '. 상품 화면을 캡처해 다시 물으면 더 정확해요'}</p>
          <div class="btn-row"><button type="button" class="btn main" data-read-take>${answer.recipe ? '저장하고 이 레시피로 정하기' : '이 레시피로 정하기'}</button><button type="button" class="btn subtle" data-read-again>다시 읽기</button></div></section>`;
      }
      const f = J.fit(b, ctx.recipes(), brews), r = f.slug && findRecipe(f.slug);
      const why = f.how === 'liked' ? '이 원두로 내려 딱 좋았던 레시피예요.' : f.how === 'near' ? `${b.roast} ${b.process}에는 ${Math.round(f.want)}°C쯤이 알맞은데, 이 레시피가 평균 ${f.heat}°C로 가장 가까워요.` : `${b.roast} ${b.process}에는 ${Math.round(f.want)}°C쯤이 알맞은데, 가진 레시피는 모두 온도가 멀어요. AI로 새 레시피를 만들어 보세요.`;
      return `<section class="block stack" id="read-box"><h2>${r ? `${esc(b.name)}에는 ${esc(r.title)}` : `${esc(b.name)}에 맞는 레시피가 없어요`}</h2>
        <p>${why}</p>${r ? `<p class="small soft">${esc(spec(r))}</p><button type="button" class="btn" data-read-near="${esc(r.slug)}">이 레시피로 정하기</button>` : ''}
        <h3>${AI.needsPhoto(b.url) ? '상품 화면을 보내고 더 정확히 고르기' : b.url ? '상품 페이지를 읽고 더 정확히 고르기' : '원두를 찾아보고 더 정확히 고르기'}</h3>
        ${AI.needsPhoto(b.url) ? `<p class="small">네이버 상품은 AI가 직접 열 수 없어요. 화면을 캡처해 함께 보내 주세요.</p>
        <ol class="read-steps small"><li><a class="link" href="${esc(b.url)}" ${ext}>상품 페이지</a>를 열어 배전도, 컵 노트, 추출법이 보이게 한두 장 캡처해요.</li><li>캡처를 여기에 저장하고, 질문과 함께 AI에 보내요.</li><li>받은 답을 복사해 돌아와 붙여 넣어요.</li></ol>`
          : `<p class="small soft">AI에 질문을 보낸 뒤, 받은 답을 복사해 돌아오세요. 페이지가 열리지 않으면 상품 화면을 캡처해 함께 보내도 돼요.${b.url ? '' : ' 원두에 상품 주소를 넣으면 그 페이지를 읽어요.'}</p>`}
        ${shotStrip(b, 'read')}
        ${ctx.askButtons('read')}
        <details><summary>질문 글 보기</summary><pre class="code-box">${esc(askText('read'))}</pre></details>
        <button type="button" class="btn" data-read-paste>복사한 답 붙여 넣기</button>
        <details ${readText ? 'open' : ''}><summary>직접 붙여 넣기</summary><div class="stack"><textarea id="read-text" aria-label="AI가 준 답" spellcheck="false">${esc(readText)}</textarea><button type="button" class="btn subtle" data-read-parse>이 답으로 고르기</button></div></details>
        <p id="read-err" class="small warn" role="alert"></p><button type="button" class="link small" data-read-close>닫기</button></section>`;
    }
    function takeAnswer(raw) {
      try { answer = AI.parseBeanAnswer(raw, ctx.recipes(), c => root.BrewBLE.buildRecipeFrames(c)); } catch (err) { document.getElementById('read-err').textContent = err.message; return; }
      render(); showRead();
    }
    const showRead = () => { const n = document.getElementById('read-box'); if (n) n.scrollIntoView({ block: 'start' }); };
    function choose(slug, why, next = {}) {
      const b = beanOf(reading);
      patchBean(b.id, { ...next, pick: { slug, why } }); setReading('');
      if (!activeBean() || activeBean().id === b.id) ctx.choose(slug);
      notify(`${b.name}에 맞는 레시피를 정했어요`); location.hash = `#${slug}`;
    }

    // ---- 내 입맛과 다음에 살 원두 ----
    const ROAST_WORD = { '라이트': '라이트 로스팅', '미디엄-라이트': '미디엄 라이트 로스팅', '미디엄': '미디엄 로스팅', '미디엄-다크': '미디엄 다크 로스팅', '다크': '다크 로스팅' };
    const seen = () => brews.filter(b => !hidden(b)), taste = () => T.profile(beans, seen()), sip = g => `${g.name} ${g.rated}잔 중 ${g.good}잔`;
    // 직접 고르기 전에는 내 입맛에서 고른 방향을 쓴다.
    function wantNow() {
      if (find) return find;
      const d = T.direction(taste()), fav = J.favorite(beans, seen());
      return { roast: d && d.roast ? d.roast.name : fav ? fav.roast : '라이트', process: d && d.process ? d.process.name : fav ? fav.process : '워시드' };
    }
    const buyText = () => T.buyPrompt({ profile: taste(), had: J.rank(beans, seen()), want: wantNow(), shops: root.BrewShops, pack: supply().pack });
    function nearText(bean, p) {
      const n = T.likeness(bean, p), plus = n.plus.map(sip).join(', '), minus = n.minus.map(sip).join(', ');
      return { near: `내 입맛과 가까워요. ${plus}이 딱 좋았어요.`, far: `내 입맛과는 멀 수 있어요. 딱 좋았던 잔이 ${minus}이에요.`, mixed: `반반이에요. 좋았던 쪽은 ${plus}, 덜 맞은 쪽은 ${minus}이에요.`, even: '비슷한 원두가 좋을 때도, 아닐 때도 있었어요.', unknown: '' }[n.key];
    }
    function tasteBox() {
      const p = taste(), rows = T.sure(p), left = T.SURE - p.cups;
      if (!p.cups) return '';
      const mark = { like: '잘 맞아요', even: '반반이에요', less: '덜 맞아요' };
      return `<section class="block stack"><h2>내 입맛</h2>${rows.length ? `<p class="small soft">맛을 남긴 ${p.cups}잔을 모았어요. 세 잔이 안 되는 것은 아직 판단하지 않아요.</p>
        ${T.AXES.map(([k, name]) => { const list = p[k].filter(g => g.sure).slice(0, 5); return list.length ? `<div><p class="pick-label">${name}</p><ul class="grind-same">${list.map(g => `<li><span>${esc(g.name)}<small>${g.good ? `${g.rated}잔 중 ${g.good}잔이 딱 좋았어요` : `${g.rated}잔 중 딱 좋은 잔이 없었어요`}${g.grades.length ? `, 내 등급 ${[...new Set(g.grades)].join(', ')}` : ''}</small></span><strong>${mark[g.fit]}</strong></li>`).join('')}</ul></div>` : ''; }).join('')}
        <p class="small soft">맛은 분쇄도에 따라서도 달라져요. 잔이 쌓일수록 더 믿을 만해져요.</p><a class="link small" href="#beans">다음에 살 원두 보기</a>` : `<p>${left > 0 ? `맛을 ${left}잔 더 남기면` : '같은 산지나 가공의 원두로 세 잔이 모이면'} 어떤 산지와 가공, 배전도가 잘 맞는지 알려 드려요.</p>`}</section>`;
    }
    const saidOf = x => x.good ? `${x.rated}잔 중 ${x.good}잔이 딱 좋았어요` : x.again ? '또 마시고 싶다고 했어요' : `내 등급이 ${x.bean.grade}예요`;
    // 잔 하나가 점 하나, 칠한 점이 딱 좋았던 잔이다. 잔이 많으면 점 대신 막대로 그린다.
    const cupDots = (good, rated) => !rated ? '' : rated > 8 ? `<span class="cup-bar" aria-hidden="true"><i style="width:${Math.round(good / rated * 100)}%"></i></span>` : `<span class="cup-dots" aria-hidden="true">${'<i class="on"></i>'.repeat(good)}${'<i></i>'.repeat(rated - good)}</span>`;
    const proof = rows => rows.length ? `<ul class="proof">${rows.map(g => `<li><span>${esc(g.name)}</span>${cupDots(g.good, g.rated)}<small>${g.rated ? `${g.rated}잔 중 ${g.good}잔` : '처음이에요'}</small></li>`).join('')}</ul>` : '';
    // 이 원두의 산지, 가공, 배전도마다 내가 마신 잔. 적히지 않은 것은 넣지 않는다.
    function traitRows(bean, p) {
      const w = C.wanted(bean), names = { origin: w.origins, process: w.process ? [w.process] : [], roast: w.roast ? [w.roast] : [] };
      return T.AXES.flatMap(([k]) => names[k].map(name => p[k].find(g => g.name === name) || { name, rated: 0, good: 0 }));
    }
    // 위에서 점으로 이미 보인 것이라 원두마다는 짧게 적는다. 절반 넘게 좋았던 것만 색을 입힌다.
    const traitPills = rows => rows.length ? `<ul class="traits">${rows.map(g => `<li class="${g.fit === 'like' ? 'like' : ''}">${esc(g.name)} <small>${g.rated ? `${g.rated}잔 중 ${g.good}잔` : '처음'}</small></li>`).join('')}</ul>` : '';
    const fold = (key, title, body, sub = '') => `<details class="next-fold" ${folds.has(key) ? 'open' : ''}><summary data-fold="${key}"><span>${title}${sub ? `<small>${sub}</small>` : ''}</span></summary><div class="stack">${body}</div></details>`;
    const shopLink = (b, text, cls) => `<a class="btn ${cls}" href="${esc(b.url || naver(`${b.shop} ${b.name} 원두`))}" ${ext} data-buy="${esc(b.shop)}" data-buy-name="${esc(b.name)}">${b.url ? text : '네이버에서 찾기'}</a>`;

    // 다시 살 원두 하나를 먼저 보이고, 마셔 본 다른 원두는 접어 둔다.
    function againPart() {
      const x = T.rebuyPick(beans, seen()), rest = J.rank(beans, seen()).filter(y => y.cups > 0 && !(x && y.bean.id === x.bean.id)).slice(0, 5);
      if (!x && !rest.length) return '';
      const price = b => b.price ? `<p class="small soft">지난번 ${b.grams}g ${won(b.price)}${J.cupPrice(b) ? `, 한 잔 ${won(J.cupPrice(b))}` : ''}</p>` : '';
      const top = x ? `<div class="next-top"><p class="next-name"><a href="#flavor?bean=${x.bean.id}">${esc(x.bean.name)}</a> ${gradeTag(x.bean)}</p><p class="next-said">${x.good ? cupDots(x.good, x.rated) : ''}<span>${saidOf(x)}</span></p>${price(x.bean)}${shopLink(x.bean, '다시 사기', '')}</div>`
        : '<p class="small soft">다시 권할 만큼 딱 좋았던 원두는 아직 없어요.</p>';
      const rows = rest.map(({ bean: b, cups, rated, good, again }) => `<li><div><strong><a href="#flavor?bean=${b.id}">${esc(b.name)}</a></strong> ${gradeTag(b)}<p class="next-said small">${cupDots(good, rated)}<span>${rated ? good ? `${rated}잔 중 ${good}잔이 딱 좋았어요` : '딱 좋은 잔이 없었어요' : `${cups}잔을 마셨고 맛은 아직 남기지 않았어요`}${again ? '. 또 마시고 싶은 원두예요' : ''}</span></p>${J.cupPrice(b) ? `<p class="small soft">지난번 한 잔 ${won(J.cupPrice(b))}</p>` : ''}</div>${shopLink(b, '다시 사기', 'sm')}</li>`).join('');
      return `<div class="next-part"><h3>다시 산다면</h3>${top}${rest.length ? fold('drunk', `${x ? '다른 ' : ''}마셔 본 원두 ${rest.length}개`, `<ul class="rebuy">${rows}</ul>`) : ''}</div>`;
    }

    // AI가 찾아 준 원두. 내 입맛과 가까운 것부터 한 줄씩 보이고, 누르면 까닭이 열린다.
    const NEAR = { near: [0, '가까워요'], even: [1, '반반이에요'], mixed: [2, '반반이에요'], unknown: [3, '아직 몰라요'], far: [4, '멀 수 있어요'] };
    function pickList(p) {
      if (!picks.length) return '';
      const rows = picks.map((k, i) => ({ k, i, n: T.likeness(T.asBean(k), p) })).sort((a, b) => NEAR[a.n.key][0] - NEAR[b.n.key][0] || b.n.score - a.n.score || a.i - b.i);
      const keyOf = k => `${k.shop}|${k.name}`, shown = openPick === null ? keyOf(rows[0].k) : openPick;
      return `<div><p class="pick-label">AI가 찾아 준 원두 ${rows.length}가지</p><p class="small soft">내 입맛과 가까운 순서예요. 가격과 재고는 바뀔 수 있으니 판매처에서 확인하세요.</p>
        <ul class="finds">${rows.map(({ k, i, n }) => { const cup = J.cupPrice(k), notes = F.parse(k.notes); return `<li><details name="next-pick" ${shown === keyOf(k) ? 'open' : ''}><summary data-pick-open="${esc(keyOf(k))}"><span><strong>${esc(k.name)}</strong><small>${[esc(k.shop), cup ? `한 잔 ${won(cup)}` : ''].filter(Boolean).join(' · ')}</small></span><span class="badge ${n.key === 'near' ? 'cloud' : ''}">${NEAR[n.key][1]}</span></summary>
          <div class="stack">${traitPills(traitRows(T.asBean(k), p))}${notes.length ? `<ul class="notes" aria-label="컵 노트">${notes.map(x => `<li>${dot(x.family)}${esc(x.word)}</li>`).join('')}</ul>` : ''}${k.why ? `<p class="small">${esc(k.why)}</p>` : ''}${k.price ? `<p class="small soft">${k.grams ? `${k.grams}g ` : ''}${won(k.price)}</p>` : ''}
          <div class="find-go">${shopLink(k, '판매처에서 보기', '')}<button type="button" class="btn subtle" data-pick-drop="${i}">빼기</button></div></div></details></li>`; }).join('')}</ul></div>`;
    }

    // 새로 살 방향. 직접 고르면 그 방향이 이 자리와 AI 질문에 함께 쓰인다.
    function freshPart(p) {
      const d = T.direction(p), want = wantNow(), pack = supply().pack, got = d ? T.AXES.map(([k]) => d[k]).filter(Boolean) : [];
      const kind = find ? [want.process] : [d && d.origin, d && d.process].filter(Boolean).map(g => g.name), roast = find ? want.roast : d && d.roast ? d.roast.name : '';
      const title = [kind.join(' '), roast && ROAST_WORD[roast]].filter(Boolean).join(', '), query = find || !d ? `${ROAST_WORD[want.roast]} ${want.process} 원두 ${pack}g` : `${kind.join(' ')} ${roast ? `${ROAST_WORD[roast]} ` : ''}원두 ${pack}g`.trim();
      const go = `<a class="btn" href="${esc(naver(query))}" ${ext}>네이버에서 찾기</a>`, rows = find ? traitRows({ name: '', process: want.process, roast: want.roast }, p) : got;
      const open = brews.find(b => b.status === 'done' && b.taste === null && beanOf(b.beanId) && !hidden(b)), left = T.SURE - p.cups;
      const seg = (key, name, values) => `<div><p class="pick-label">${name}</p><div class="pick" role="group" aria-label="${name}">${values.map(v => `<button type="button" data-find="${key}" data-value="${v}" aria-pressed="${want[key] === v}">${v}</button>`).join('')}</div></div>`;
      const top = find || d ? `<div class="next-top"><p class="next-name">${esc(title)}</p><p class="small soft">${find ? '직접 고른 방향이에요. ' : ''}마신 잔 가운데 딱 좋았던 잔이에요.</p>${proof(rows)}${go}</div>`
        : `<div class="next-top">${left > 0 ? `<p class="next-name">맛을 ${left}잔 더 남기면 골라 드려요</p>` : '<p class="next-name">잘 맞는 쪽을 아직 찾지 못했어요</p>'}<p class="small soft">${left > 0 ? '어떤 산지와 가공, 배전도가 잘 맞는지 마신 잔에서 찾아요.' : '같은 산지나 가공으로 딱 좋은 잔이 더 모이면 방향을 골라 드려요.'}</p>${open ? `<a class="btn" href="#journal?open=${esc(open.id)}">최근 잔에 맛 남기기</a>` : ''}</div>`;
      return `<div class="next-part"><h3>새로 산다면</h3>${top}
        ${pickList(p)}
        ${fold('ask', picks.length ? 'AI에 다시 물어보기' : 'AI에 지금 파는 원두 물어보기', `<h4>1. 질문 보내기</h4><p class="small soft">내 입맛 요약, 마셔 본 원두 이름, 판매처 목록이 질문에 담겨요.</p>${ctx.askButtons('buy')}
          <details><summary>질문 글 보기</summary><pre class="code-box">${esc(buyText())}</pre></details>
          <h4>2. 받은 답을 복사해 돌아오기</h4><button type="button" class="btn" data-pick-paste>복사한 답 붙여 넣기</button>
          <label for="pick-text">직접 붙여 넣기</label><textarea id="pick-text" spellcheck="false">${esc(pickText)}</textarea><button type="button" class="btn subtle" data-pick-read>이 답으로 담기</button>
          <p id="pick-err" class="small warn" role="alert"></p>`, picks.length ? '' : p.cups ? '내 입맛에 맞춰 세 가지를 찾아 줘요' : '기록이 없어도 물어볼 수 있어요')}
        ${fold('find', '배전도와 가공 직접 고르기', `<p class="small soft">고른 방향은 AI에 물을 때도 함께 써요.</p>${seg('roast', '배전도', J.ROASTS)}${seg('process', '가공', J.PROCESSES)}${find ? '<button type="button" class="link small" data-find-reset>내 입맛에 맞춘 방향으로 되돌리기</button>' : d ? '' : go}`)}</div>`;
    }
    const nextBox = () => `<section class="block" id="next"><h2>다음에 살 원두</h2>${againPart()}${freshPart(taste())}</section>`;

    // 매주 두 번 쌓는 원두 목록. 입맛 기록이 있으면 가까운 것부터, 없으면 한 잔 값이 낮은 것부터 보인다.
    const STATE = { new: '새로 담음', down: '값 내림', up: '값 오름', gone: '품절' };
    function listBox() {
      if (!LIST || !LIST.beans.length) return '';
      const p = taste(), knows = T.sure(p).length > 0, how = listSort || (knows ? 'taste' : 'cheap'), like = new Map(LIST.beans.map(b => [b, T.likeness(T.asBean(b), p)]));
      const rows = W.order(LIST, how, b => { const n = like.get(b); return -NEAR[n.key][0] * 100 + n.score; }), shown = listAll ? rows : rows.slice(0, 5);
      const sorts = [...(knows ? [['taste', '내 입맛 순']] : []), ['cheap', '값 낮은 순'], ['fresh', '새로 담은 순']];
      const item = b => {
        const st = W.state(b, LIST), near = like.get(b).key === 'near', notes = F.parse(b.notes), last = b.was.at(-1), key = W.keyOf(b);
        const badge = st ? `<span class="badge ${st === 'down' || st === 'new' ? 'cloud' : ''}">${STATE[st]}</span>` : near ? '<span class="badge cloud">가까워요</span>' : '';
        return `<li><details name="bean-item" ${openItem === key ? 'open' : ''}><summary data-item-open="${esc(key)}"><span><strong>${esc(b.name)}</strong><small>${esc(b.shop)} · 한 잔 ${won(W.cup(b))}</small></span>${badge}</summary>
          <div class="stack">${knows ? traitPills(traitRows(T.asBean(b), p)) : ''}${notes.length ? `<ul class="notes" aria-label="컵 노트">${notes.map(x => `<li>${dot(x.family)}${esc(x.word)}</li>`).join('')}</ul>` : ''}
          <p>${b.packs.map(k => `${k.g}g ${won(k.won)}`).join(', ')}${b.roast ? `. ${ROAST_WORD[b.roast]}` : ''}</p>
          ${last ? `<p class="small">${W.md(last.on)}에 ${last.g}g이 ${won(last.from)}에서 ${won(last.to)}으로 바뀌었어요.</p>` : ''}
          <p class="small soft">${b.gone ? `${W.md(b.gone)}에 보니 품절이었어요.` : `${W.md(b.checked)}에 ${esc(b.source)}에서 본 값이에요. 배송비는 따로예요.`}</p>
          ${shopLink(b, '판매처에서 보기', '')}</div></details></li>`;
      };
      return `<section class="block stack" id="bean-list"><div><h2>원두 목록</h2><p class="small soft">매주 두 번 새 원두와 값을 찾아 쌓아요. 모두 ${rows.length}가지, ${W.md(LIST.updated)}에 고쳤어요.</p></div>
        <div class="pick" role="group" aria-label="목록 순서">${sorts.map(([k, name]) => `<button type="button" data-list-sort="${k}" aria-pressed="${how === k}">${name}</button>`).join('')}</div>
        <ul class="finds">${shown.map(item).join('')}</ul>
        ${rows.length > 5 ? `<button type="button" class="btn subtle" data-list-all aria-expanded="${listAll}">${listAll ? '접기' : `${rows.length}가지 모두 보기`}</button>` : ''}
        ${fold('log', '바뀐 기록', `<ul class="list-log">${LIST.log.slice(-12).reverse().map(l => `<li><span class="small soft">${W.md(l.on)}</span><span>${esc(l.text)}</span></li>`).join('')}</ul>`)}</section>`;
    }
    function takePicks(raw) {
      let got; try { got = T.parsePicks(raw); } catch (err) { document.getElementById('pick-err').textContent = err.message; return; }
      setPicks([...got, ...picks]); pickText = ''; openPick = null; folds.delete('ask'); notify(`살 만한 원두 ${got.length}가지를 담았어요`); render();
      document.getElementById('next').scrollIntoView({ block: 'start' });
    }

    function shopList() {
      const q = shopQuery.trim().toLowerCase();
      const bought = name => beans.filter(b => b.shop === name).length;
      const rows = root.BrewShops.filter(s => !q || `${s.name} ${s.note || ''}`.toLowerCase().includes(q)).map((s, i) => ({ ...s, i, n: bought(s.name) })).sort((a, b) => b.n - a.n || a.i - b.i);
      return rows.length ? rows.map(s => `<li><div><strong>${esc(s.name)}</strong>${s.n ? ` <span class="badge cloud">${s.n}번 샀어요</span>` : ''}${s.note ? `<p class="small soft">${esc(s.note)}</p>` : ''}</div>
        <div class="shop-links">${s.site ? `<a class="btn sm" href="${esc(s.site)}" ${ext} data-buy="${esc(s.name)}" aria-label="${esc(s.name)} 공식몰 (새 창)">공식몰</a>` : ''}
        ${s.naver ? `<a class="btn sm" href="${esc(s.naver)}" ${ext} data-buy="${esc(s.name)}" aria-label="${esc(s.name)} 네이버 스토어 (새 창)">네이버 스토어</a>` : ''}</div></li>`).join('')
        : `<li><p class="small soft">‘${esc(shopQuery.trim())}’에 맞는 판매처가 없어요.</p></li>`;
    }

    function beansPage() {
      const s = supply(), pending = read(PENDING), asks = pending && Date.now() - pending.at < 3 * J.DAY && !form;
      const sorted = [...beans].sort((a, b) => (b === activeBean()) - (a === activeBean()) || (b.left > 0) - (a.left > 0) || Date.parse(b.boughtAt) - Date.parse(a.boughtAt));
      const stock = sorted.filter(b => b.left > 0), gone = sorted.filter(b => !(b.left > 0));
      return `<header class="band plain"><div class="in"><div class="top-bar"><h1 tabindex="-1">원두</h1><div class="btn-row"><a class="chip" href="#backup">백업</a><a class="chip" href="#journal">추출 기록</a><a class="chip" href="#flavor">향미 노트</a></div></div></div></header><div class="in hub-grid">
        ${asks ? `<section class="ask"><p><strong>${esc(pending.name ? josa(pending.name, '을', '를') : pending.shop)}</strong>${pending.name ? '' : '에서 원두를'} 샀나요?</p><div class="btn-row"><button type="button" class="btn main sm" data-bought="yes">네, 봉투 등록</button><button type="button" class="btn subtle sm" data-bought="no">아니요</button></div></section>` : ''}
        ${readBox()}${supplyHero(s)}${beanForm()}
        <div class="hub-2col"><div class="stack">
          ${stock.length ? `<section><h2 class="sec">내 봉투</h2><ul class="bags">${stock.map(bag).join('')}</ul></section>` : ''}
          ${nextBox()}
          ${listBox()}
          ${gone.length ? `<section class="block card-details"><details><summary>다 마신 봉투 ${gone.length}개</summary><ul class="bags">${gone.map(bag).join('')}</ul></details></section>` : ''}</div>
        <section class="block"><div class="title"><h2>판매처</h2></div><input class="field" id="shop-q" type="search" placeholder="로스터리 이름 찾기" aria-label="로스터리 이름 찾기" value="${esc(shopQuery)}" style="margin-top:10px"><ul class="shop-list" id="shop-list">${shopList()}</ul>
          <label for="ship-days">주문하고 받기까지</label><select id="ship-days">${[1, 2, 3, 4, 5, 7].map(n => `<option value="${n}" ${prefs.ship === n ? 'selected' : ''}>${n}일</option>`).join('')}</select>
          <p class="small soft">결제는 각 판매처에서 해요. 가격과 재고는 판매처에서 확인해 주세요.</p></section></div></div>`;
    }

    // ---- 첫 화면에 보탤 것 ----
    // 지금 쓰는 원두, 그 노트, 이 레시피에 쓸 분쇄도를 한곳에 모은다. 남은 봉투가 여럿이면 여기서 바로 바꾼다.
    function beanBar(r, { pickable = true, pickLink = false } = {}) {
      const b = activeBean(), stock = beans.filter(x => x.left > 0), g = r.config.grinderSize;
      const name = x => `${x.grade ? `[${x.grade}] ` : ''}${esc(x.name)}, ${cupsLeft(x)}잔 남음`;
      const head = pickable && (stock.length > 1 || (stock.length && !b))
        ? `<select data-bean-pick aria-label="쓸 원두 고르기">${b ? '' : '<option value="">쓸 원두 고르기</option>'}${stock.map(x => `<option value="${esc(x.id)}" ${x === b ? 'selected' : ''}>${name(x)}</option>`).join('')}</select>`
        : b ? `<a class="bean-name" href="#flavor?bean=${b.id}"><strong>${name(b)}</strong></a>` : `<a class="bean-empty-link" href="#beans"><strong>${stock.length ? '쓸 원두 고르기' : '원두 등록하고 노트 보기'}</strong><span class="bean-pill">등록 ›</span></a>`;
      const notes = notesOf(b), picked = pickLink && b && b.pick && b.pick.slug !== r.slug && findRecipe(b.pick.slug);
      return `<div class="bean-bar"><div class="bean-bar-top">${head}${b ? `<a class="bean-pill" href="#flavor?bean=${b.id}">향미 보기</a>` : ''}</div>
        ${notes.length ? `<a class="bean-notes" href="#flavor?bean=${b.id}" aria-label="향미 노트 자세히 보기"><ul class="notes">${notes.map(n => `<li>${dot(n.family)}${esc(n.word)}</li>`).join('')}</ul></a>`
          : b ? `<a class="bean-sub-link small soft" href="#beans?read=${b.id}">아직 노트가 없어요 · 상품 정보 읽기 ›</a>` : ''}
        <a class="bean-grind" href="#grind?recipe=${esc(r.slug)}"><span class="small soft">분쇄도</span><strong>${g}</strong><span class="small soft">약 ${root.BrewGrind.toMicron(g)}µm</span><span class="bean-pill">바꾸기</span></a>
        ${tunedNote(r)}
        ${picked ? `<p class="small">이 원두에 고른 레시피는 <a class="link" href="#${esc(picked.slug)}">${esc(picked.title)}</a>예요.</p>` : ''}</div>`;
    }
    // 원두를 바꾸면 그 원두에 골라 둔 레시피도 함께 고른다. 레시피 상세 화면은 보던 레시피에 머문다.
    function useBean(id) {
      const b = beanOf(id);
      if (!b) return;
      setPrefs({ active: id });
      const r = b.pick && findRecipe(b.pick.slug);
      if (r) ctx.choose(r.slug);
      notify(`${josa(b.name, '으로', '로')} 바꿨어요${ctx.scheduled() ? '. 걸어 둔 예약은 그대로예요' : ''}`);
      render();
    }
    function todos(current) {
      const s = supply(), unrated = brews.find(b => !(quick && quick.id === b.id) && b.status === 'done' && b.taste === null && !hidden(b) && Date.now() - Date.parse(b.at) < J.DAY), out = [];
      if (unrated) out.push(`<li><a href="#journal?open=${unrated.id}"><strong>${esc(unrated.title)} 맛은 어땠나요?</strong><small>한 번만 눌러 주면 다음 분쇄도를 골라 드려요</small></a></li>`);
      if (['now', 'soon', 'empty'].includes(s.key)) out.push(`<li><a href="#beans"><strong>${s.key === 'empty' ? '원두가 떨어졌어요' : s.key === 'now' ? '오늘 원두를 주문하는 게 좋아요' : `${day(s.orderBy)}까지 원두를 주문하세요`}</strong><small>${s.key === 'empty' ? '다시 살 원두와 판매처를 모아 두었어요' : `${s.cups}잔 남았고 ${day(s.runsOut)}쯤 떨어져요`}</small></a></li>`);
      const mine = activeBean();
      if (read(UNSURE)) out.unshift('<li><a href="#journal"><strong>커피가 나왔나요?</strong><small>머신이 추출 값을 보내지 않아 기록하지 못했어요</small></a></li>');
      if (mine && !mine.pick) out.push(`<li><a href="#beans?read=${mine.id}"><strong>${esc(mine.name)}에 맞는 레시피를 골라 볼까요?</strong><small>${mine.url ? '상품 정보를 읽고 골라 드려요' : '가진 레시피에서 고르거나 새로 만들어요'}</small></a></li>`);
      if (J.backupDue({ beans, brews }, { ...backup, at: lastBackup() }, Date.now())) out.push('<li><a href="#backup"><strong>기록을 백업해 둘까요?</strong><small>일주일 넘게 백업하지 않았어요</small></a></li>');
      if (duel) out.push('<li><a href="#duel"><strong>맛 대결이 진행 중이에요</strong><small>마시고 투표하면 이름을 알려 드려요</small></a></li>');
      const pick = suggestion(current);
      if (pick) out.push(pick);
      return out;
    }
    function recent() {
      if (!brews.length) return '';
      return `<section class="block recent"><div class="title"><h2>최근에 내린 커피</h2><a class="see" href="#journal">모두 보기</a></div><ul>${brews.slice(0, 3).map(b => `<li data-tone="${esc(hidden(b) ? 'roast' : b.tone || 'roast')}"><a href="#journal?open=${b.id}"><span><strong><i class="dot" aria-hidden="true"></i>${esc(nameOf(b))}</strong><small>${esc(when(b.at))}</small></span><b class="t${b.taste === 0 ? ' good' : ''}">${verdict(b)}</b></a></li>`).join('')}</ul></section>`;
    }
    const tunedNote = r => {
      if (!r.tuned) return '';
      const parts = [r.tuned.grind !== r.config.grinderSize ? `분쇄도를 ${r.tuned.grind}에서 ${r.config.grinderSize}로` : '', r.tuned.water !== r.water && r.water ? `물을 ${r.tuned.water}ml에서 ${r.water}ml로` : ''].filter(Boolean).join(', ');
      return `<p class="tuned">${r.tuned.by === 'bean' ? `${esc(activeBean().name)}에 맞춰` : '기본으로 정한 버전이라'} ${parts} 바꿨어요. <button type="button" class="link small" data-untune="${esc(r.slug)}">되돌리기</button></p>`;
    };

    const FIELD = { name: ['bf-name', '이름'], shop: ['bf-shop', '판매처'], grams: ['bf-grams', '용량'], roastedOn: ['bf-roasted', '볶은 날'], roast: ['bf-roast', '배전도'], process: ['bf-process', '가공'], price: ['bf-price', '가격'] };
    // 읽은 칸만 채우고 저장은 사용자가 확인한 뒤에 한다.
    function fillBag(raw) {
      const got = J.parseBag(raw, root.BrewShops.map(x => x.name), Date.now()), keys = Object.keys(got), err = document.getElementById('bag-err');
      if (!keys.length) { err.textContent = '봉투 정보를 찾지 못했어요. 답을 처음부터 끝까지 복사했는지 확인해 주세요.'; return; }
      for (const k of keys) document.getElementById(FIELD[k][0]).value = got[k];
      if (got.shop || got.price) document.getElementById('bf-price').closest('details').open = true;
      const miss = Object.keys(FIELD).filter(k => !keys.includes(k) && k !== 'price').map(k => FIELD[k][1]);
      document.querySelector('.scan').open = false; bagText = '';
      notify(miss.length ? `${keys.length}칸을 채웠어요. ${miss.join(', ')}은 직접 확인해 주세요` : '봉투 정보를 모두 채웠어요. 맞는지 확인해 주세요');
      document.getElementById('bf-name').scrollIntoView({ block: 'center' });
    }

    // ---- 누름과 입력 ----
    async function click(e) {
      const hit = sel => e.target.closest(sel);
      let b;
      if (hit('[data-bag-paste]')) {
        try { fillBag(await navigator.clipboard.readText()); } catch { document.getElementById('bag-text').focus(); document.getElementById('bag-err').textContent = '브라우저가 붙여 넣기를 막았어요. 아래 칸을 길게 눌러 붙여 넣어 주세요.'; }
        return true;
      }
      if (hit('[data-bag-read]')) { fillBag(document.getElementById('bag-text').value); return true; }
      if ((b = hit('[data-month]'))) { monthKey = b.dataset.month; render(); return true; }
      if ((b = hit('[data-month-share]'))) {
        await shareText(monthText(b.dataset.monthShare)); return true;
      }
      if ((b = hit('[data-year]'))) { year = Number(b.dataset.year); render(); return true; }
      if (hit('[data-spots]')) { allSpots = !allSpots; render(); return true; }
      if ((b = hit('[data-year-share]'))) { await shareText(yearText(Number(b.dataset.yearShare))); return true; }
      if ((b = hit('[data-duel-brew]'))) {
        const i = Number(b.dataset.duelBrew), id = duel.id;
        if (await ctx.brew(cupSlug(i), `컵 ${i + 1}`) && duel && duel.id === id) setDuel({ ...duel, brewed: duel.brewed.map((v, k) => k === i ? true : v) });
        return true;
      }
      if ((b = hit('[data-duel-vote]'))) { const i = Number(b.dataset.duelVote); setDuel({ ...duel, votes: duel.votes.map((v, k) => k === i ? v + 1 : v) }); render(); notify(`컵 ${i + 1}에 한 표를 더했어요`); return true; }
      if (hit('[data-duel-end]')) {
        const v = duel.flip ? [duel.votes[1], duel.votes[0]] : duel.votes;
        const done = J.makeDuel({ ...duel, at: nowIso(), votes: v }, nowIso());
        duels = [done, ...duels].slice(0, 200); save(); revealed = { ...done, flip: duel.flip }; setDuel(null); render(); return true;
      }
      if (hit('[data-duel-cancel]')) { setDuel(null); notify('대결을 그만뒀어요. 전적에는 남지 않아요'); render(); return true; }
      if (hit('[data-duel-new]')) { revealed = null; render(); return true; }
      if ((b = hit('[data-taste]'))) {
        const id = b.dataset.brew, taste = Number(b.dataset.taste);
        brews = brews.map(x => x.id === id ? { ...x, ...(x.taste === taste ? { taste: null, strength: null } : { taste }) } : x); save(); render(); return true;
      }
      if ((b = hit('[data-strength]'))) {
        const id = b.dataset.brew, strength = Number(b.dataset.strength);
        brews = brews.map(x => x.id === id ? { ...x, strength: x.strength === strength ? null : strength } : x); save(); render(); return true;
      }
      if ((b = hit('[data-use-version],[data-default-version]'))) {
        const r = findRecipe(b.dataset.slug), n = Number(b.dataset.useVersion || b.dataset.defaultVersion), v = versionsOf(r.slug).list.find(x => x.n === n), bean = activeBean();
        if (b.dataset.defaultVersion || !bean) { setVersions({ ...versions, [r.slug]: { ...versionsOf(r.slug), def: v ? n : 1 } }); notify(`${versionWay(n)} 기본을 정했어요`); }
        else { useSet(r, v || original(r), '', bean); notify(`${josa(bean.name, '은', '는')} ${versionWay(n)} 내려요`); }
        render(); return true;
      }
      if ((b = hit('[data-felt]'))) {
        const w = b.dataset.felt, id = b.dataset.brew, more = b.closest('details');
        brews = brews.map(x => x.id === id ? { ...x, felt: (x.felt || []).includes(w) ? x.felt.filter(y => y !== w) : [...(x.felt || []), w].slice(0, 12) } : x);
        if (more && more.dataset.more) moreFelt = more.dataset.more;
        save(); render(); return true;
      }
      if ((b = hit('[data-flavor-edit]'))) { const bean = beanOf(b.dataset.flavorEdit); location.hash = '#beans'; setTimeout(() => { openForm({ ...bean, flavor: true }); document.getElementById('bf-notes').focus(); }, 60); return true; }
      if ((b = hit('[data-set-grind]'))) {
        const brew = brews.find(x => x.id === b.dataset.brew), bean = brew && beanOf(brew.beanId), r = brew && findRecipe(brew.slug), a = r && J.nextStep(brews, brew.beanId, brew.slug, original(r));
        if (bean && a) { const n = useSet(r, a, stepShort(a), bean); notify(`${josa(bean.name, '은', '는')} 다음 잔부터 ${versionWay(n)} 내려요`); render(); } return true;
      }
      if ((b = hit('[data-dial-step]'))) { moveDial(dial.click + Number(b.dataset.dialStep)); return true; }
      if ((b = hit('[data-dial-to]'))) { moveDial(Number(b.dataset.dialTo)); document.getElementById('dial').scrollIntoView({ block: 'start' }); return true; }
      if (hit('[data-dial-save]')) {
        // 분쇄도만 바꾸고 물은 지금 쓰는 비율을 그대로 둔다.
        const { base } = dialNow(), c = dial.click;
        useSet(base, { grind: c, ratio: usedSet(base).ratio }, '분쇄 가이드에서 정한 분쇄도');
        notify(`${base.title}, 다음 잔부터 분쇄도 ${josa(String(c), '으로', '로')} 내려요`); render(); return true;
      }
      if ((b = hit('[data-untune]'))) {
        const bean = activeBean(), slug = b.dataset.untune;
        if (bean && (bean.grinds[slug] || (bean.ratios || {})[slug])) { const { [slug]: _, ...grinds } = bean.grinds, { [slug]: __, ...ratios } = bean.ratios || {}; patchBean(bean.id, { grinds, ratios }); }
        else if (versions[slug]) setVersions({ ...versions, [slug]: { ...versions[slug], def: 1 } });
        dial = null; notify('되돌렸어요. 바꾼 값은 버전에 남아 있어요'); render(); return true;
      }
      if ((b = hit('[data-open-brew]'))) { openBrew = openBrew === b.dataset.openBrew ? '' : b.dataset.openBrew; pairWith = ''; moved = ''; render(); view(`[data-open-brew="${b.dataset.openBrew}"]`)?.focus({ preventScroll: true }); return true; }
      if ((b = hit('[data-again]'))) { brews = brews.map(x => x.id === b.dataset.again ? { ...x, again: !x.again } : x); save(); render(); return true; }
      if ((b = hit('[data-del-brew]'))) { brews = brews.filter(x => x.id !== b.dataset.delBrew); save(); notify('기록을 지웠어요. 원두의 남은 양은 그대로예요'); render(); return true; }
      if (hit('[data-live-end]') && live) { live.tracker.finish('done', Date.now()); end(); return true; }
      if (hit('[data-demo-stop]') && live) { clearInterval(live.timer); const slug = live.recipe.slug; live = null; location.hash = `#${slug}`; return true; }
      if ((b = hit('[data-demo]'))) { if (running()) { notify('지금 커피를 내리고 있어요. 끝난 뒤에 볼 수 있어요'); location.hash = '#live'; } else begin(ctx.shown(b.dataset.demo), { demo: true }); return true; }
      if (hit('[data-journal-copy]')) {
        notify(await ctx.copyNow(backupText()) ? `원두 ${beans.length}개, 기록 ${brews.length}개와 내 레시피를 복사했어요` : '브라우저가 복사를 막았어요. 주소창 옆 설정에서 허용해 주세요'); return true;
      }
      if (hit('[data-journal-merge]')) {
        openBackup(document.getElementById('journal-in').value); return true;
      }
      if ((b = hit('[data-comm-take]'))) { await takeShared(Number(b.dataset.commTake)); return true; }
      if (hit('[data-comm-retry]')) { openCommunity(); render(); return true; }
      if (hit('[data-xbrw-open]')) { if (running() || ble.getState().schedule) { e.preventDefault(); notify('추출이나 예약이 끝난 뒤에 열어 주세요'); } return true; }
      if (hit('[data-backup-icloud]')) { await sendShortcut(); return true; }
      if ((b = hit('[data-daily]'))) { const d = daily.find(x => x.day === b.dataset.daily); if (d) await openBackup(d.text); return true; }
      if ((b = hit('[data-server]'))) {
        const s = ctx.server(), what = b.dataset.server;
        if (what === 'stop') { s.stop(); notify('서버 저장을 멈췄어요'); } else await (what === 'start' ? s.start() : s.run());
        return true;
      }
      if (hit('[data-backup-file],[data-backup-send]')) {
        const file = backupFile(), at = Date.now();
        if (canSend && (iphone || hit('[data-backup-send]'))) {
          try { await navigator.share({ files: [file] }); setBackup({ asked: at }); render(); } catch (err) { if (err.name !== 'AbortError') notify('공유창을 열지 못했어요. ‘글로 복사해서 옮기기’를 써 주세요'); }
          return true;
        }
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        setBackup({ asked: at }); render(); return true;
      }
      if ((b = hit('[data-restore]'))) {
        const how = b.dataset.restore;
        if (how === 'cancel') { incoming = null; render(); return true; }
        if (running() || ble.getState().schedule) { notify('추출이나 예약이 끝난 뒤에 해 주세요'); return true; }
        if (how === 'undo') undoRestore(); else if (incoming) { b.disabled = true; await restore(how === 'replace'); }
        return true;
      }
      if ((b = hit('[data-quick-log]'))) { quickLog(b.dataset.quickLog, 'sure' in b.dataset); return true; }
      if ((b = hit('[data-quick]'))) { if (b.dataset.quick === 'undo') { quickUndo(); notify('기록을 되돌렸어요'); } else quick = null; render(); return true; }
      if ((b = hit('[data-unsure]'))) {
        const d = read(UNSURE), yes = b.dataset.unsure === 'yes'; write(UNSURE, null);
        if (d && yes) { const brew = record(d, { status: 'done', seconds: 0, cup: null, trace: null }); openBrew = brew.id; if (live && !live.demo && !live.brewId) live.brewId = brew.id; }
        notify(yes ? '기록했어요. 맛을 남겨 보세요' : '기록하지 않았어요'); render(); return true;
      }
      if ((b = hit('[data-backup-done]'))) {
        const yes = b.dataset.backupDone === 'yes';
        setBackup(yes ? { at: backup.asked, asked: 0 } : { asked: 0 }); render(); notify(yes ? '보관한 날을 적어 두었어요' : '‘전체 백업 파일 저장’을 다시 눌러 주세요'); return true;
      }
      if ((b = hit('[data-grade]'))) {
        const bean = beanOf(b.dataset.bean), grade = bean.grade === b.dataset.grade ? '' : b.dataset.grade;
        patchBean(bean.id, { grade }); notify(grade ? `${bean.name} 등급은 ${grade}예요` : '등급을 지웠어요'); render(); return true;
      }
      if ((b = hit('[data-use-bean]'))) { useBean(b.dataset.useBean); return true; }
      if ((b = hit('[data-bean-form]'))) { openForm(beanOf(b.dataset.beanForm) || {}); return true; }
      if (hit('[data-bean-cancel]')) { form = null; fixing = ''; render(); return true; }
      if ((b = hit('[data-shot]'))) { openShot = openShot === b.dataset.shot ? '' : b.dataset.shot; render(); return true; }
      if ((b = hit('[data-shot-delete]'))) {
        try { await S.drop([b.dataset.shotDelete]); openShot = ''; notify('캡처를 지웠어요'); } catch { notify('캡처를 지우지 못했어요'); }
        render(); return true;
      }
      if ((b = hit('[data-bean-delete]'))) { S.drop(S.of(b.dataset.beanDelete).map(s => s.id)).catch(() => {}); beans = beans.filter(x => x.id !== b.dataset.beanDelete); form = null; save(); notify('봉투를 지웠어요. 추출 기록은 남아 있어요'); render(); return true; }
      if ((b = hit('[data-bean-ai]'))) { setReading(b.dataset.beanAi); render(); showRead(); return true; }
      if (hit('[data-read-paste]')) {
        let raw; try { raw = await navigator.clipboard.readText(); } catch { document.getElementById('read-text').closest('details').open = true; document.getElementById('read-text').focus(); document.getElementById('read-err').textContent = '브라우저가 붙여 넣기를 막았어요. 위 칸을 길게 눌러 붙여 넣어 주세요.'; return true; }
        takeAnswer(raw); return true;
      }
      if (hit('[data-read-parse]')) { readText = document.getElementById('read-text').value; takeAnswer(readText); return true; }
      if ((b = hit('[data-read-near]'))) { choose(b.dataset.readNear, ''); return true; }
      if (hit('[data-read-again]')) { answer = null; readText = ''; render(); showRead(); return true; }
      if (hit('[data-read-close]')) { setReading(''); render(); return true; }
      if (hit('[data-read-take]')) {
        const old = beanOf(reading), got = answer.from === 'none' ? {} : J.parseBag(JSON.stringify(answer.bean), [], Date.now());
        if (answer.recipe) ctx.addRecipe(answer.recipe);
        choose(answer.slug, answer.why, { roast: got.roast || old.roast, process: got.process || old.process, about: J.mergeAbout(old.about, J.makeAbout({ ...answer.bean, from: answer.from })), grinds: answer.grind ? { ...old.grinds, [answer.slug]: answer.grind } : old.grinds });
        return true;
      }
      if ((b = hit('[data-buy]'))) { write(PENDING, { shop: b.dataset.buy, name: b.dataset.buyName || '', at: Date.now() }); return true; } // 링크는 그대로 열린다
      if ((b = hit('[data-bought]'))) {
        const p = read(PENDING) || {}; write(PENDING, null);
        if (b.dataset.bought === 'no') { render(); return true; }
        const same = x => x.name === p.name && x.shop === p.shop, old = p.name && beans.filter(same).at(-1), k = !old && p.name && picks.find(same), w = !old && !k && p.name && LIST && LIST.beans.find(same);
        if (k) setPicks(picks.filter(x => x !== k));
        openForm(old ? { ...old, id: '', left: undefined, roastedOn: '' } : k ? { ...k, grams: k.grams || undefined, about: J.makeAbout({ origin: k.origin, notes: k.notes, from: 'search' }) } : w ? { name: w.name, shop: w.shop, url: w.url, roast: w.roast, process: w.process, ...(w.packs.length === 1 ? { grams: w.packs[0].g, price: w.packs[0].won } : {}), about: J.makeAbout({ origin: w.origin, notes: w.notes, from: 'search' }) } : { shop: p.shop }); return true;
      }
      if (hit('[data-pick-paste]')) {
        folds.add('ask');
        let raw; try { raw = await navigator.clipboard.readText(); } catch { document.getElementById('pick-text').focus(); document.getElementById('pick-err').textContent = '브라우저가 붙여 넣기를 막았어요. 위 칸을 길게 눌러 붙여 넣어 주세요.'; return true; }
        takePicks(raw); return true;
      }
      if (hit('[data-pick-read]')) { folds.add('ask'); pickText = document.getElementById('pick-text').value; takePicks(pickText); return true; }
      if ((b = hit('[data-pick-drop]'))) { setPicks(picks.filter((_, i) => i !== Number(b.dataset.pickDrop))); notify('목록에서 뺐어요'); render(); return true; }
      if (hit('[data-find-reset]')) { find = null; render(); return true; }
      // 접고 펴는 것은 브라우저가 한다. 다시 그려도 그대로 있게 적어 두기만 한다.
      if ((b = hit('[data-fold]'))) { if (b.parentElement.open) folds.delete(b.dataset.fold); else folds.add(b.dataset.fold); return true; }
      if ((b = hit('[data-pick-open]'))) { openPick = b.parentElement.open ? '' : b.dataset.pickOpen; return true; }
      if ((b = hit('[data-item-open]'))) { openItem = b.parentElement.open ? '' : b.dataset.itemOpen; return true; }
      if ((b = hit('[data-list-sort]'))) { listSort = b.dataset.listSort; openItem = ''; render(); return true; }
      if (hit('[data-list-all]')) { listAll = !listAll; render(); if (!listAll) document.getElementById('bean-list').scrollIntoView({ block: 'start' }); return true; }
      if ((b = hit('[data-find]'))) { find = { ...wantNow(), [b.dataset.find]: b.dataset.value }; render(); return true; }
      if ((b = hit('[data-goto]'))) { document.getElementById(b.dataset.goto).scrollIntoView({ behavior: 'smooth', block: 'start' }); return true; }
      return false;
    }
    const view = sel => document.querySelector(`#view ${sel}`);
    function openForm(bean) { form = { ...bean }; render(); const box = document.getElementById('bean-form-box'); box.scrollIntoView({ block: 'start' }); document.getElementById('bf-name').focus({ preventScroll: true }); }
    function useNewest() { const b = beans.filter(x => x.left > 0).sort((x, y) => Date.parse(y.boughtAt) - Date.parse(x.boughtAt))[0]; setPrefs({ active: b ? b.id : '' }); }

    function submit(e) {
      if (e.target.id === 'duel-form') {
        e.preventDefault();
        const a = document.getElementById('duel-a').value, b = document.getElementById('duel-b').value;
        if (a === b) { notify('서로 다른 레시피를 골라 주세요'); return true; }
        setDuel({ id: newId(), a, b, aTitle: findRecipe(a).title, bTitle: findRecipe(b).title, flip: Math.random() < 0.5, brewed: [false, false], votes: [0, 0] });
        render(); return true;
      }
      if (e.target.id === 'log-form') {
        e.preventDefault();
        const at = new Date(document.getElementById('log-at').value), bean = beanOf(document.getElementById('log-bean').value), base = findRecipe(document.getElementById('log-recipe').value);
        if (!base || !(at.getTime() <= Date.now() + 60000)) { notify('지난 시각을 골라 주세요'); return true; }
        const brew = record(cupOf(base, bean, at.toISOString()), UNTIMED, document.getElementById('log-use').checked);
        openBrew = brew.id; notify('기록했어요. 맛을 남겨 보세요'); render(); return true;
      }
      if (e.target.id === 'quick-form') {
        e.preventDefault();
        const at = new Date(document.getElementById('quick-at').value), bean = beanOf(document.getElementById('quick-bean').value), base = findRecipe(document.getElementById('quick-recipe').value), old = brews.find(b => b.id === quick.id);
        if (!base || !old || !(at.getTime() <= Date.now() + 60000)) { notify('지난 시각을 골라 주세요'); return true; }
        quickUndo();
        const had = bean ? beanOf(bean.id).left : 0, brew = record(cupOf(base, bean, at.toISOString()), { ...UNTIMED, taste: old.taste, strength: old.strength });
        quick = { id: brew.id, beanId: brew.beanId, took: bean ? had - beanOf(bean.id).left : 0 };
        notify('바꿨어요'); render(); return true;
      }
      if (e.target.id !== 'bean-form') return false;
      e.preventDefault();
      const val = id => { const n = document.getElementById(id); return n ? n.value : undefined; }, old = beanOf(form.id);
      const was = (old || form).about || null, typed = { desc: val('bf-desc'), notes: val('bf-notes'), body: val('bf-body'), acidity: val('bf-acidity') };
      const same = Object.entries(typed).every(([k, v]) => v.trim() === ((was && was[k]) || ''));
      const next = J.makeBean({ ...(old || {}), about: same ? was : { ...(was || {}), ...typed, from: 'user' }, grinds: form.grinds, ratios: form.ratios, grade: old ? old.grade : (beans.find(b => b.grade && b.name === val('bf-name').trim() && b.shop === val('bf-shop').trim()) || {}).grade, name: val('bf-name'), grams: val('bf-grams'), left: old ? val('bf-left') : undefined, roastedOn: val('bf-roasted'), roast: val('bf-roast'), process: val('bf-process'), shop: val('bf-shop'), price: val('bf-price'), url: val('bf-url') }, newId(), nowIso());
      beans = old ? beans.map(b => b === old ? next : b) : [next, ...beans];
      save();
      // 아직 마시던 봉투가 있으면 새 봉투로 멋대로 바꾸지 않는다.
      if (!activeBean() && next.left > 0) setPrefs({ active: next.id });
      form = null;
      const read = !old || (next.url && next.url !== old.url); // 등록하거나 주소를 바꾸면 한 번은 레시피를 고르게 한다
      if (read) setReading(next.id);
      // 추출 기록에서 새 원두를 등록하러 왔으면 그 잔을 옮기고 기록으로 돌아간다.
      const wrong = !old && brews.find(x => x.id === fixing);
      fixing = '';
      if (wrong) { moveTo(wrong, beanOf(next.id)); location.hash = `#journal?open=${wrong.id}`; notify(`${next.name}의 잔으로 바꿨어요`); return true; }
      render(); if (read) showRead(); notify(old ? '봉투를 저장했어요' : `${josa(next.name, '을', '를')} 등록했어요`);
      return true;
    }
    function input(e) {
      if (e.target.id === 'dial-click') { moveDial(Number(e.target.value)); return; }
      if (e.target.id === 'other-value') { other.value = e.target.value; document.getElementById('other-out').innerHTML = otherView(); return; }
      if (e.target.id === 'comm-q') { comm.query = e.target.value; document.getElementById('comm-found').innerHTML = commFound(); }
      if (e.target.id === 'shop-q') { shopQuery = e.target.value; document.getElementById('shop-list').innerHTML = shopList(); }
    }
    function change(e) {
      if (e.target.matches('[data-brew-bean]')) {
        const id = e.target.dataset.brewBean, brew = brews.find(x => x.id === id), bean = beanOf(e.target.value);
        if (brew && e.target.value === 'new') { location.hash = '#beans'; setTimeout(() => { fixing = id; openForm({}); }, 60); return true; }
        if (!brew || (!bean && !beanOf(brew.beanId))) return true;
        moveTo(brew, bean); notify(bean ? `${bean.name}의 잔으로 바꿨어요` : '원두를 고르지 않은 잔으로 바꿨어요'); render();
        document.querySelector(`[data-brew-bean="${id}"]`)?.focus({ preventScroll: true }); return true;
      }
      if (e.target.matches('[data-bean-pick]')) { useBean(e.target.value); return true; }
      if (e.target.id === 'pair-with') { pairWith = e.target.value; render(); return true; }
      if (e.target.id === 'dial-slug') { dial = { slug: e.target.value, click: 0 }; render(); return true; }
      if (e.target.id === 'flavor-bean') { tasting = e.target.value; render(); return true; }
      if (e.target.id === 'other-key') { other = { key: e.target.value, value: '' }; render(); return true; }
      if (e.target.dataset.shotAdd) { addShots(e.target); return true; }
      if (e.target.id === 'xbrw-bean') { xbrwPick = { ...xbrwPick, bean: e.target.value }; return true; }
      if (e.target.id === 'xbrw-recipe') { xbrwPick = { ...xbrwPick, slug: e.target.value }; return true; }
      if (e.target.id === 'xbrw-file') { const files = [...e.target.files]; e.target.value = ''; if (files.length) takeXbrw(files); return true; }
      if (e.target.id === 'journal-file') { const f = e.target.files[0]; if (f) f.text().then(openBackup, () => notify('파일을 읽지 못했어요')); return true; }
      if (e.target.id === 'ship-days') { setPrefs({ ship: Number(e.target.value) }); render(); return true; } return false;
    }

    const running = () => Boolean(live && !live.demo && live.tracker.view(Date.now()).status === 'running');
    // 탭 제목. 내리는 중, 연습 중, 끝난 뒤를 나눠 말한다.
    const liveTitle = () => !live ? '추출 화면' : live.tracker.view(time()).status !== 'running' ? '추출 끝' : live.demo ? '연습 재생 중' : '추출 중';
    function enter({ name, params }) {
      if (name) quick = null;
      if (name === 'flavor' && beanOf(params.bean)) tasting = params.bean;
      if (name === 'grind' && findRecipe(params.recipe)) dial = { slug: params.recipe, click: 0 };
      if (name === 'journal' && params.open) openBrew = params.open;
      if (name !== 'journal') pairWith = '';
      if (name !== 'beans') { folds.clear(); openPick = null; openItem = ''; listAll = false; pickText = ''; }
      if (name === 'backup') {
        setBackup({ seen: Date.now() }); loadDaily().catch(() => {});
        // 새로고침이나 뒤로 가기로 다시 보내지 않게 주소부터 바꾼다.
        if (params.auto) { history.replaceState(null, '', '#backup'); if (beans.length || brews.length) setTimeout(sendShortcut, 300); else setTimeout(() => notify('이 브라우저에는 백업할 원두와 기록이 없어요'), 300); }
      } else { incoming = null; stuck = false; }
      if (name === 'community') { if (beanOf(params.bean)) comm.beanId = params.bean; comm.fail = ''; openCommunity(); }
      if (name !== 'beans') { form = null; fixing = ''; }
      if (name === 'beans' && beanOf(params.read)) { if (reading !== params.read) setReading(params.read); }
      if (name !== 'duel') revealed = null;
      if (name !== 'monthly') monthKey = '';
      if (name === 'history') loadPast(); else { past = null; year = null; allSpots = false; }
      if (name !== 'live' && live && live.demo) { clearInterval(live.timer); live = null; }
    }
    // 추출하던 화면이 꺼졌으면 쓴 원두와 잔은 남기고, 끝은 확인하지 못했다고 적는다.
    const draft = read(DRAFT);
    if (draft && draft.slug) { record(draft, { status: 'lost', seconds: 0, cup: null, trace: null }); write(DRAFT, null); }
    setTimeout(keepDaily, 1500);

    return {
      pages: { live: livePage, journal: journalPage, beans: beansPage, duel: duelPage, monthly: monthPage, history: historyPage, grind: grindPage, flavor: flavorPage, community: communityPage, backup: backupPage }, enter, after: () => { if (live && ctx.route().name === 'live') { const v = live.tracker.view(time()); if (v.status === 'running') paint(); else L.fill(document.querySelector('#live .server'), v.peak, live.recipe); } },
      click, submit, input, change, begin, running, liveTitle, stopped: () => { if (running()) { live.tracker.finish('stopped', Date.now()); end(); } },
      askFiles, askText, picks: () => picks, setPicks, catchUp, serverPaint, tuned, versionBox, tryTaste, xbrwOpen, beanBar, backupCard, todos, recent, quickBox, brews: () => brews, beans: () => beans, overhead: () => J.overhead(brews),
    };
  }
  root.BrewScreens = { create };
})(globalThis);
