// 실시간 추출(#live), 추출 기록(#journal), 원두(#beans) 화면과 그 저장값.
// app.js 가 BrewScreens.create(ctx)로 만들고, 화면을 그릴 때와 눌렀을 때 불러 준다.
(function (root) {
  const J = root.BrewJournal, L = root.BrewLive;
  const BEANS = 'brew-beans', BREWS = 'brew-journal', PREFS = 'brew-bean-prefs', PENDING = 'brew-pending-buy', DRAFT = 'brew-live';
  const naver = q => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`;
  const won = n => `${n.toLocaleString('ko-KR')}원`;
  const day = ts => new Date(ts).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
  const ext = 'target="_blank" rel="noopener noreferrer"';

  // 원두 이름 뒤의 조사. 받침을 알 수 없는 글자(영문 등)는 받침이 없는 것으로 본다.
  function josa(name, withFinal, without) {
    const code = name.charCodeAt(name.length - 1) - 0xAC00, final = code >= 0 && code < 11172 ? code % 28 : 0;
    return name + (final && !(withFinal === '으로' && final === 8) ? withFinal : without);
  }

  function create(ctx) {
    const { read, write, esc, clock, notify, render, findRecipe, toneOf, total, addLog, ble } = ctx;
    const nowIso = () => new Date().toISOString();
    const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const list = key => Array.isArray(read(key)) ? read(key) : [];
    let beans = list(BEANS).filter(b => b && b.id), brews = list(BREWS).filter(b => b && b.id);
    let prefs = { active: '', ship: 3, ...(read(PREFS) || {}) };
    let live = null, form = null, openBrew = '', shopQuery = '', find = null;

    const save = () => { brews = J.trim(brews); write(BEANS, beans); write(BREWS, brews); };
    const setPrefs = next => { prefs = { ...prefs, ...next }; write(PREFS, prefs); };
    const beanOf = id => beans.find(b => b.id === id);
    const activeBean = () => { const b = beanOf(prefs.active); return b && b.left > 0 ? b : null; };
    const patchBean = (id, next) => { beans = beans.map(b => b.id === id ? { ...b, ...next } : b); save(); };
    const cupsLeft = (b, dose = 15) => Math.floor(b.left / dose);
    const supply = () => J.supply(beans, brews, Date.now(), { shipDays: prefs.ship });

    // 지금 쓰는 원두에 맞춰 둔 분쇄도가 있으면 레시피에 얹는다. 원본 레시피는 그대로다.
    function tuned(r) {
      const b = r && activeBean(), g = b && b.grinds[r.slug];
      return g && g !== r.config.grinderSize ? { ...r, tunedFrom: r.config.grinderSize, config: { ...r.config, grinderSize: g } } : r;
    }

    // ---- 실시간 추출 ----
    function begin(recipe, { demo = false } = {}) {
      if (live) clearInterval(live.timer);
      const bean = demo ? null : activeBean(), startedAt = demo ? 0 : Date.now();
      live = { recipe, demo, bean, startedAt, clock: demo ? 0 : null, brewId: '', tracker: L.createTracker({ pours: recipe.config.pourList, dose: recipe.config.dose, startedAt }) };
      if (!demo) {
        write(DRAFT, { slug: recipe.slug, title: recipe.title, tone: toneOf(recipe), dose: recipe.config.dose, grind: recipe.config.grinderSize, water: recipe.water, planned: Math.round(total(recipe)), beanId: bean ? bean.id : '', beanName: bean ? bean.name : '', at: new Date(startedAt).toISOString() });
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

    function record(draft, result) {
      const brew = J.makeBrew({ ...draft, id: newId(), taste: null, again: false, ...result });
      brews = [brew, ...brews];
      const bean = beanOf(brew.beanId);
      if (bean) beans = beans.map(b => b === bean ? { ...b, left: Math.max(0, Math.round((b.left - brew.dose) * 10) / 10) } : b);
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
        // 물이 한 방울도 없고 분쇄도 확인되지 않았으면 내린 잔이 아니다.
        if (draft && !(v.status === 'lost' && v.flowing === 0)) {
          live.brewId = record(draft, { status: v.status, seconds: Math.round(v.elapsed), cup: v.peak > 0 ? Math.round(v.peak) : null, trace: v.trace.length > 2 ? v.trace : null }).id;
          addLog(v.status === 'done' ? 'brew' : 'stop', `${draft.title} ${v.status === 'done' ? '추출 완료' : v.status === 'stopped' ? '추출 중단' : '끝을 확인하지 못함'} (${clock(v.elapsed)})`);
        }
      }
      if (ctx.route().name === 'live') render(); else if (live.brewId) notify(`${live.recipe.title} 추출이 끝났어요. 맛을 남겨 주세요`);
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
      const v = live.tracker.view(time()), st = ble.getState(), [head, sub] = words(v);
      const set = (id, text) => { const n = document.getElementById(id); if (n && n.textContent !== text) n.textContent = text; };
      const lost = !live.demo && !st.connected;
      set('live-head', head);
      set('live-sub', lost ? '연결이 끊겨 값을 받지 못하고 있어요. 머신은 계속 내리고 있을 수 있어요' : sub);
      set('live-cup', String(Math.round(v.cup || 0))); set('live-water', `${Math.round(v.water || 0)} / ${v.target}ml`); set('live-time', clock(v.elapsed));
      L.fill(box.querySelector('.server'), v.cup || 0, live.recipe);
      if (box.dataset.points !== String(v.trace.length)) { box.dataset.points = v.trace.length; box.querySelector('.versus-box').innerHTML = L.chart(live.recipe.config.pourList, v.trace); }
      for (const li of box.querySelectorAll('[data-step]')) {
        const i = Number(li.dataset.step), mark = v.phase !== 'prep' && (i < v.index || v.phase === 'drain') ? 'past' : i === v.index && v.phase !== 'prep' ? 'now' : '';
        if (li.className !== mark) li.className = mark;
      }
    }

    const tasteRow = (brew, name = 'taste') => `<div class="tastes" role="group" aria-label="맛">${J.TASTES.map(t => `<button type="button" data-${name}="${t.value}" data-brew="${brew.id}" aria-pressed="${brew.taste === t.value}">${t.label}</button>`).join('')}</div>`;

    function advice(brew) {
      if (brew.taste === null) return '';
      const a = J.nextGrind(brews, brew.beanId, brew.slug), bean = beanOf(brew.beanId), set = bean && bean.grinds[brew.slug];
      if (!a) return '';
      const why = {
        keep: `분쇄도 ${a.grind}가 이 원두에 맞아요.`,
        back: `맛이 좋았던 분쇄도 ${a.grind}로 돌아가 보세요.`,
        between: `${a.hi}에서는 시고 ${a.lo}에서는 썼어요. 그 사이인 ${a.grind}로 내려 보세요.`,
        step: `다음 잔은 분쇄도를 ${a.from}에서 ${a.grind}로 ${a.grind < a.from ? '더 가늘게' : '더 굵게'} 해 보세요.`,
        limit: '분쇄도만으로는 더 맞추기 어려워요. 물 온도와 쉬는 시간을 바꿔 보세요.',
      }[a.how];
      const base = findRecipe(brew.slug), now = set || (base && base.config.grinderSize);
      const act = a.how === 'limit' ? (base ? `<a class="btn" href="#ai?dial=${esc(brew.slug)}">온도와 시간 조정하기</a>` : '')
        : !bean ? '<p class="small soft">원두를 등록해 두면 원두마다 맞는 분쇄도를 기억해요. <a href="#beans">원두 등록하기</a></p>'
        : now === a.grind ? `<p class="small soft">다음에도 분쇄도 ${a.grind}로 내려요.</p>`
        : `<button type="button" class="btn main" data-set-grind="${a.grind}" data-brew="${brew.id}">다음 잔부터 분쇄도 ${a.grind}</button>`;
      return `<div class="advice" role="status"><p>${why}</p>${act}</div>`;
    }

    function livePage() {
      if (!live) return `<div class="in page"><header class="band plain"><h1 tabindex="-1">지금 내리는 커피가 없어요</h1></header><p class="soft">추출을 시작하면 컵이 차는 모습과 물줄기가 여기에 보여요.</p>
        <div class="btn-row" style="margin-top:16px"><a class="btn main" href="#">레시피 고르기</a><a class="btn subtle" href="#journal">지난 기록 보기</a></div></div>`;
      const r = live.recipe, v = live.tracker.view(time()), done = v.status !== 'running', brew = brews.find(b => b.id === live.brewId);
      const title = live.demo ? '연습 재생이 끝났어요' : v.status === 'done' ? '다 내렸어요. 맛은 어때요?' : v.status === 'stopped' ? '추출이 중간에 멈췄어요' : '끝을 확인하지 못했어요';
      const [head, sub] = done ? [title, `${r.title}, ${clock(v.elapsed)} 걸렸어요`] : words(v);
      return `<div class="live-field" id="live" data-tone="${toneOf(r)}"><div class="in live-grid">
        <div class="live-cup">${L.server(r, { live: true })}<p class="live-num"><strong id="live-cup">${Math.round((done ? v.peak : v.cup) || 0)}</strong><span>g</span></p></div>
        <div class="live-side">
          ${live.demo ? '<p class="demo-note">12배속 연습 재생이에요. 머신은 움직이지 않고 기록도 남지 않아요.</p>' : ''}
          <div ${done ? '' : 'aria-live="polite"'}><h1 tabindex="-1" id="live-head">${esc(head)}</h1></div><p class="soft" id="live-sub">${esc(sub)}</p>
          ${brew ? `${tasteRow(brew)}${advice(brew)}` : ''}
          <div class="versus-box">${L.chart(r.config.pourList, v.trace)}</div>
          <p class="versus-key"><span class="k-plan">계획</span><span class="k-water">부은 물 <b id="live-water">${Math.round(v.water || 0)} / ${v.target}ml</b></span><span class="k-cup">컵</span><span class="k-time" id="live-time">${clock(v.elapsed)}</span></p>
          <ol class="steps">${r.config.pourList.map((p, i) => `<li data-step="${i}" class="${done ? 'past' : ''}"><b>${p.volume}ml</b><span>${p.temperature}°C${p.pausing ? `, ${p.pausing}초 쉬기` : ''}</span></li>`).join('')}</ol>
          <div class="btn-row">${done
            ? `<a class="btn subtle" href="#">레시피로 돌아가기</a>${live.demo ? '' : '<a class="btn subtle" href="#journal">기록 보기</a>'}`
            : live.demo ? '<button type="button" class="btn subtle" data-demo-stop>연습 그만 보기</button>'
            : '<button type="button" class="btn danger" data-ble-stop>비상 정지</button><button type="button" class="btn subtle" data-live-end>추출이 끝났어요</button>'}</div>
        </div></div></div>`;
    }

    // ---- 추출 기록 ----
    const when = iso => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const verdict = b => b.taste !== null ? J.tasteLabel(b.taste) : b.status === 'done' ? '맛 남기기' : b.status === 'stopped' ? '중단' : '끝 확인 못 함';

    function brewRow(b) {
      const r = findRecipe(b.slug), open = openBrew === b.id;
      return `<li class="brew" data-tone="${esc(b.tone || 'roast')}"><button type="button" class="brew-head" data-open-brew="${b.id}" aria-expanded="${open}">
          <span><strong><i class="dot" aria-hidden="true"></i>${esc(b.title)}</strong><small>${esc(when(b.at))}${b.beanName ? `, ${esc(b.beanName)}` : ''}</small></span>
          <span class="brew-side"><b class="t${b.taste === null ? '' : b.taste < 0 ? ' sour' : b.taste > 0 ? ' bitter' : ' good'}">${verdict(b)}</b><small>분쇄도 ${b.grind}</small></span></button>
        ${open ? `<div class="brew-body stack">${r && b.trace ? `<div class="versus-box">${L.chart(r.config.pourList, b.trace)}</div><p class="versus-key"><span class="k-plan">계획</span><span class="k-water">부은 물</span><span class="k-cup">컵</span></p>` : ''}
          <p class="small soft">원두 ${b.dose}g, 물 ${b.water}ml${b.cup ? `, 컵 ${b.cup}g` : ''}, ${clock(b.seconds)}</p>
          ${tasteRow(b)}${advice(b)}
          <div class="btn-row"><button type="button" class="chip" data-again="${b.id}" aria-pressed="${b.again}">${b.again ? '또 마실 원두로 골랐어요' : '이 원두 또 마실래요'}</button>
          <button type="button" class="link small" data-del-brew="${b.id}">기록 지우기</button></div></div>` : ''}</li>`;
    }

    // 같은 원두와 레시피로 내린 잔을 분쇄도 줄 위에 놓는다. 왼쪽이 가늘고 쓰기 쉽고, 오른쪽이 굵고 시기 쉽다.
    function grindMap() {
      const groups = new Map();
      for (const b of brews) if (b.taste !== null && b.grind) { const k = `${b.beanId}|${b.slug}`; groups.set(k, [...(groups.get(k) || []), b]); }
      const rows = [...groups.values()].slice(0, 4).map(g => {
        const all = g.map(b => b.grind), a = J.nextGrind(brews, g[0].beanId, g[0].slug), lo = Math.max(1, Math.min(...all, a.grind) - 3), hi = Math.min(80, Math.max(...all, a.grind) + 3);
        const x = v => ((v - lo) / (hi - lo) * 100).toFixed(1), stack = {};
        return `<li><p><strong>${esc(g[0].beanName || '원두 미등록')}</strong> <span class="soft">${esc(g[0].title)}</span></p>
          <div class="grind-line" role="img" aria-label="분쇄도 ${all.join(', ')}로 내렸고 다음은 ${a.grind}">
            ${g.map(b => { const n = stack[b.grind] = (stack[b.grind] || 0) + 1; return `<i class="${b.taste < 0 ? 'sour' : b.taste > 0 ? 'bitter' : 'good'}" style="left:${x(b.grind)}%;bottom:${n * 13 - 7}px"></i>`; }).join('')}
            <b style="left:${x(a.grind)}%">${a.grind}</b></div></li>`;
      });
      return rows.length ? `<section class="block"><h2>분쇄도 맛 지도</h2><p class="small soft">왼쪽이 가늘고 오른쪽이 굵어요. 숫자는 다음에 내릴 분쇄도예요.</p><ul class="grind-map">${rows.join('')}</ul>
        <p class="versus-key"><span class="k-good">딱 좋았어요</span><span class="k-sour">시었어요</span><span class="k-bitter">썼어요</span></p></section>` : '';
    }

    function journalPage() {
      return `<header class="band plain"><div class="in"><a class="back" href="#">레시피</a><h1 tabindex="-1">추출 기록</h1>${brews.length ? '' : '<p class="soft">추출이 끝나면 물줄기와 맛이 여기에 저절로 쌓여요. 맛을 남길수록 다음 분쇄도를 더 좁혀 드려요.</p>'}</div></header>
        <div class="in hub-grid"><div class="hub-2col"><section class="block brews">${brews.length ? `<ul>${brews.slice(0, 60).map(brewRow).join('')}</ul>` : `<p>아직 기록이 없어요.</p><div class="btn-row" style="margin-top:12px"><a class="btn main" href="#">첫 잔 내리러 가기</a></div>`}</section>
        <div class="stack">${grindMap()}
        <section class="block"><details><summary>다른 브라우저로 기록 옮기기</summary><div class="stack"><p class="small soft">Safari와 Bluefy는 저장 공간이 따로예요. 한쪽에서 모두 복사해 다른 쪽에 붙여 넣으면 원두와 기록이 합쳐져요. 이미 있는 기록은 지우지 않아요.</p>
          <button type="button" class="btn subtle" data-journal-copy>원두와 기록 모두 복사</button>
          <label for="journal-in">복사한 기록</label><textarea id="journal-in" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea><p id="journal-err" class="warn" role="alert"></p>
          <button type="button" class="btn" data-journal-merge>여기에 합치기</button></div></details></section></div></div></div>`;
    }

    // ---- 원두 ----
    function supplyHero(s) {
      const again = J.rank(beans, brews).find(x => x.bean.url && x.good + x.again > 0);
      const head = { none: '지금 마시는 원두를 등록해 주세요', empty: '마실 원두가 떨어졌어요', now: '오늘 주문하는 게 좋아요', soon: `${day(s.orderBy)}까지 주문하세요`, ok: `${day(s.orderBy)}쯤 주문하면 돼요` }[s.key];
      const body = s.key === 'none' ? '남은 양을 추출할 때마다 세고, 떨어지기 전에 언제 주문할지 알려 드려요.'
        : s.key === 'empty' ? `지금 주문해도 배송과 쉬는 기간을 더하면 ${s.lead}일 뒤부터 맛있게 마실 수 있어요.`
        : `${Math.round(s.left)}g, ${s.cups}잔이 남아 ${day(s.runsOut)}쯤 떨어져요. 새 원두가 오고 쉬는 ${s.lead}일을 미리 뺐어요.`;
      const span = Math.max(1, s.runsOut - Date.now()), at = Math.max(0, Math.min(100, (s.orderBy - Date.now()) / span * 100));
      return `<section class="supply ${s.key}"><h2>${head}</h2><p>${body}</p>
        ${['now', 'soon', 'ok'].includes(s.key) ? `<div class="supply-line" aria-hidden="true"><i style="left:${at}%"></i></div><p class="supply-key" aria-hidden="true"><span>오늘</span><span>${day(s.runsOut)}</span></p>` : ''}
        ${s.key === 'none' ? '<button type="button" class="btn main" data-bean-form="new">원두 등록하기</button>' : `<p class="small soft">${s.guessed ? '하루 한 잔으로 어림했어요. 세 잔을 기록하면 실제 속도로 세요.' : `하루 평균 ${Math.round(s.perDay)}g을 쓰고 있어요.`} 맛있을 때 다 마시려면 ${s.pack}g 봉투가 알맞아요.</p>
        <div class="btn-row">${s.key !== 'ok' ? (again ? `<a class="btn main" href="${esc(again.bean.url)}" ${ext} data-buy="${esc(again.bean.shop)}" data-buy-name="${esc(again.bean.name)}">${esc(again.bean.name)} 다시 사기</a>` : '<button type="button" class="btn main" data-goto="find">새 원두 고르기</button>') : ''}
        <button type="button" class="btn subtle" data-bean-form="new">새 봉투 등록</button></div>`}</section>`;
    }

    function bag(b) {
      const f = J.freshness(b, Date.now()), on = activeBean() === b, price = J.cupPrice(b);
      const fresh = { unknown: '볶은 날을 넣으면 마시기 좋은 때를 알려 드려요', resting: `볶은 지 ${f.age}일, ${f.wait}일 더 쉬면 좋아요`, best: `볶은 지 ${f.age}일, 지금이 좋을 때예요`, late: `볶은 지 ${f.age}일, 서둘러 드세요`, faded: `볶은 지 ${f.age}일, 향이 많이 줄었을 거예요` }[f.key];
      const grinds = Object.entries(b.grinds).map(([slug, g]) => { const r = findRecipe(slug); return r ? `${esc(r.title)} ${g}` : ''; }).filter(Boolean);
      return `<li class="bag${on ? ' on' : ''}"><div class="bag-fill" aria-hidden="true"><i style="height:${b.grams ? Math.min(100, b.left / b.grams * 100) : 0}%"></i></div>
        <div class="stack"><div><h3>${esc(b.name)}</h3><p class="small soft">${[b.shop, b.roast, b.process].filter(Boolean).map(esc).join(', ')}</p></div>
        <p><strong>${Math.round(b.left)}g</strong>, ${cupsLeft(b)}잔 남음${price ? `, 한 잔 ${won(price)}` : ''}</p>
        <p class="small ${f.key === 'late' || f.key === 'faded' ? 'warn' : 'soft'}">${fresh}</p>
        ${grinds.length ? `<p class="small">맞춘 분쇄도: ${grinds.join(', ')}</p>` : ''}
        <div class="btn-row">${on ? '<span class="chip ok">지금 쓰는 원두</span>' : b.left > 0 ? `<button type="button" class="chip" data-use-bean="${b.id}">이 원두로 바꾸기</button>` : ''}
        <button type="button" class="chip" data-bean-form="${b.id}">고치기</button><button type="button" class="chip" data-bean-ai="${b.id}">AI 레시피</button></div></div></li>`;
    }

    function beanForm() {
      if (!form) return '';
      const f = form, opt = (v, cur) => `<option ${v === cur ? 'selected' : ''}>${v}</option>`, isNew = !beanOf(f.id);
      return `<section class="block" id="bean-form-box"><form id="bean-form" class="form-grid"><h2>${isNew ? '새 봉투 등록' : '봉투 고치기'}</h2>
        <div><label for="bf-name">원두 이름</label><input class="field" id="bf-name" required maxlength="60" value="${esc(f.name || '')}" placeholder="예: 에티오피아 예가체프"></div>
        <div class="form-row-2"><div><label for="bf-grams">용량 (g)</label><input class="field" id="bf-grams" type="number" inputmode="numeric" min="10" max="5000" required value="${f.grams || 200}"></div>
          <div><label for="${isNew ? 'bf-roasted' : 'bf-left'}">${isNew ? '볶은 날' : '남은 양 (g)'}</label>${isNew ? `<input class="field" id="bf-roasted" type="date" value="${esc(f.roastedOn || '')}">` : `<input class="field" id="bf-left" type="number" inputmode="decimal" step="0.1" min="0" max="5000" value="${f.left}">`}</div></div>
        <div class="form-row-2"><div><label for="bf-roast">배전도</label><select id="bf-roast">${J.ROASTS.map(v => opt(v, f.roast)).join('')}</select></div>
          <div><label for="bf-process">가공</label><select id="bf-process">${J.PROCESSES.map(v => opt(v, f.process)).join('')}</select></div></div>
        <details ${f.price || f.url || f.shop ? 'open' : ''}><summary>산 곳과 가격</summary><div class="form-grid">
          <div><label for="bf-shop">판매처</label><input class="field" id="bf-shop" list="bf-shops" maxlength="40" value="${esc(f.shop || '')}"><datalist id="bf-shops">${root.BrewShops.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
          <div><label for="bf-price">낸 돈 (배송비 포함, 원)</label><input class="field" id="bf-price" type="number" inputmode="numeric" min="0" max="1000000" value="${f.price || ''}"></div>
          <div><label for="bf-url">상품 주소 (다음에 바로 다시 살 때 써요)</label><input class="field" id="bf-url" type="url" placeholder="https://" value="${esc(f.url || '')}"></div>
          ${isNew ? '' : `<div><label for="bf-roasted">볶은 날</label><input class="field" id="bf-roasted" type="date" value="${esc(f.roastedOn || '')}"></div>`}</div></details>
        <div class="btn-row"><button type="submit" class="btn main">${isNew ? '등록하기' : '저장하기'}</button><button type="button" class="btn subtle" data-bean-cancel>취소</button></div>
        ${isNew ? '' : `<button type="button" class="link warn small" data-bean-delete="${f.id}">이 봉투 지우기</button>`}</form></section>`;
    }

    function rebuy() {
      const rows = J.rank(beans, brews).filter(x => x.cups > 0).slice(0, 5);
      return rows.length ? `<section class="block"><h2>마셔 본 원두</h2><p class="small soft">맛이 좋았던 순서예요.</p><ul class="rebuy">${rows.map(({ bean: b, cups, rated, good, again }) => {
        const price = J.cupPrice(b);
        return `<li><div><strong>${esc(b.name)}</strong><p class="small soft">${good ? `${cups}잔 중 ${good}잔이 딱 좋았어요` : rated ? `${cups}잔을 마셨고 아직 딱 맞은 잔은 없어요` : `${cups}잔을 마셨고 맛은 아직 남기지 않았어요`}${again ? '. 또 마시고 싶은 원두예요' : ''}</p>${b.price ? `<p class="small">지난번 ${b.grams}g ${won(b.price)}, 한 잔 ${won(price)}</p>` : ''}</div>
          <a class="btn sm" href="${esc(b.url || naver(`${b.shop} ${b.name} 원두`))}" ${ext} data-buy="${esc(b.shop)}" data-buy-name="${esc(b.name)}">${b.url ? '다시 사기' : '네이버에서 찾기'}</a></li>`;
      }).join('')}</ul></section>` : '';
    }

    function finder() {
      const fav = J.favorite(beans, brews);
      if (!find) find = { roast: fav ? fav.roast : '라이트', process: fav ? fav.process : '워시드' };
      const seg = (key, values) => `<div class="pick" role="group">${values.map(v => `<button type="button" data-find="${key}" data-value="${v}" aria-pressed="${find[key] === v}">${v}</button>`).join('')}</div>`;
      const word = { '라이트': '라이트 로스팅', '미디엄-라이트': '미디엄 라이트 로스팅', '미디엄': '미디엄 로스팅', '미디엄-다크': '미디엄 다크 로스팅', '다크': '다크 로스팅' }[find.roast];
      const query = `${word} ${find.process} 원두 ${supply().pack}g`;
      return `<section class="block stack" id="find"><h2>새 원두 찾기</h2>
        <p class="small soft">${fav ? `지금까지 ${fav.roast} ${fav.process}가 가장 잘 맞았어요(${fav.cups}잔). 그래서 먼저 골라 두었어요.` : '맛을 두 잔 넘게 남기면 잘 맞은 배전도와 가공을 먼저 골라 드려요.'}</p>
        <div><p class="pick-label">배전도</p>${seg('roast', J.ROASTS)}</div><div><p class="pick-label">가공</p>${seg('process', J.PROCESSES)}</div>
        <a class="btn" href="${esc(naver(query))}" ${ext}>네이버에서 ‘${esc(query)}’ 찾기</a></section>`;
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
      return `<header class="band plain"><div class="in"><h1 tabindex="-1">원두</h1></div></header><div class="in hub-grid">
        ${asks ? `<section class="ask"><p><strong>${esc(pending.name ? josa(pending.name, '을', '를') : pending.shop)}</strong>${pending.name ? '' : '에서 원두를'} 샀나요?</p><div class="btn-row"><button type="button" class="btn main sm" data-bought="yes">네, 봉투 등록</button><button type="button" class="btn subtle sm" data-bought="no">아니요</button></div></section>` : ''}
        ${supplyHero(s)}${beanForm()}
        <div class="hub-2col"><div class="stack">
          ${stock.length ? `<section><h2 class="sec">내 봉투</h2><ul class="bags">${stock.map(bag).join('')}</ul></section>` : ''}
          ${rebuy()}${finder()}
          ${gone.length ? `<section class="block"><details><summary>다 마신 봉투 ${gone.length}개</summary><ul class="bags">${gone.map(bag).join('')}</ul></details></section>` : ''}</div>
        <section class="block"><div class="title"><h2>판매처</h2></div><input class="field" id="shop-q" type="search" placeholder="로스터리 이름 찾기" aria-label="로스터리 이름 찾기" value="${esc(shopQuery)}" style="margin-top:10px"><ul class="shop-list" id="shop-list">${shopList()}</ul>
          <label for="ship-days">주문하고 받기까지</label><select id="ship-days">${[1, 2, 3, 4, 5, 7].map(n => `<option value="${n}" ${prefs.ship === n ? 'selected' : ''}>${n}일</option>`).join('')}</select>
          <p class="small soft">결제는 각 판매처에서 해요. 가격과 재고는 판매처에서 확인해 주세요.</p></section></div></div>`;
    }

    // ---- 첫 화면에 보탤 것 ----
    function beanLine() {
      const b = activeBean();
      if (!b) return `<a class="bean-line" href="#beans">${beans.length ? '지금 쓸 원두 고르기' : '원두를 등록하고 남은 잔 세기'}</a>`;
      return `<a class="bean-line" href="#beans">${esc(b.name)}, ${cupsLeft(b)}잔 남음</a>`;
    }
    function todos() {
      const s = supply(), unrated = brews.find(b => b.status === 'done' && b.taste === null && Date.now() - Date.parse(b.at) < J.DAY), out = [];
      if (unrated) out.push(`<li><a href="#journal?open=${unrated.id}"><strong>${esc(unrated.title)} 맛은 어땠나요?</strong><small>한 번만 눌러 주면 다음 분쇄도를 골라 드려요</small></a></li>`);
      if (['now', 'soon', 'empty'].includes(s.key)) out.push(`<li><a href="#beans"><strong>${s.key === 'empty' ? '원두가 떨어졌어요' : s.key === 'now' ? '오늘 원두를 주문하는 게 좋아요' : `${day(s.orderBy)}까지 원두를 주문하세요`}</strong><small>${s.key === 'empty' ? '다시 살 원두와 판매처를 모아 두었어요' : `${s.cups}잔 남았고 ${day(s.runsOut)}쯤 떨어져요`}</small></a></li>`);
      return out;
    }
    function recent() {
      if (!brews.length) return '';
      return `<section class="block recent"><div class="title"><h2>최근에 내린 커피</h2><a class="see" href="#journal">모두 보기</a></div><ul>${brews.slice(0, 3).map(b => `<li data-tone="${esc(b.tone || 'roast')}"><a href="#journal?open=${b.id}"><span><strong><i class="dot" aria-hidden="true"></i>${esc(b.title)}</strong><small>${esc(when(b.at))}</small></span><b class="t${b.taste === 0 ? ' good' : ''}">${verdict(b)}</b></a></li>`).join('')}</ul></section>`;
    }
    const tunedNote = r => r.tunedFrom ? `<p class="tuned">${esc(activeBean().name)}에 맞춰 분쇄도를 ${r.tunedFrom}에서 ${r.config.grinderSize}로 바꿨어요. <button type="button" class="link small" data-untune="${esc(r.slug)}">되돌리기</button></p>` : '';

    // ---- 누름과 입력 ----
    async function click(e) {
      const hit = sel => e.target.closest(sel);
      let b;
      if ((b = hit('[data-taste]'))) {
        const id = b.dataset.brew, taste = Number(b.dataset.taste);
        brews = brews.map(x => x.id === id ? { ...x, taste: x.taste === taste ? null : taste } : x); save(); render(); return true;
      }
      if ((b = hit('[data-set-grind]'))) {
        const brew = brews.find(x => x.id === b.dataset.brew), bean = brew && beanOf(brew.beanId), g = Number(b.dataset.setGrind);
        if (bean) { patchBean(bean.id, { grinds: { ...bean.grinds, [brew.slug]: g } }); notify(`${josa(bean.name, '은', '는')} 다음 잔부터 분쇄도 ${g}로 내려요`); render(); } return true;
      }
      if ((b = hit('[data-untune]'))) {
        const bean = activeBean(); if (bean) { const { [b.dataset.untune]: _, ...grinds } = bean.grinds; patchBean(bean.id, { grinds }); notify('레시피의 원래 분쇄도로 되돌렸어요'); render(); } return true;
      }
      if ((b = hit('[data-open-brew]'))) { openBrew = openBrew === b.dataset.openBrew ? '' : b.dataset.openBrew; render(); view(`[data-open-brew="${b.dataset.openBrew}"]`)?.focus({ preventScroll: true }); return true; }
      if ((b = hit('[data-again]'))) { brews = brews.map(x => x.id === b.dataset.again ? { ...x, again: !x.again } : x); save(); render(); return true; }
      if ((b = hit('[data-del-brew]'))) { brews = brews.filter(x => x.id !== b.dataset.delBrew); save(); notify('기록을 지웠어요. 원두의 남은 양은 그대로예요'); render(); return true; }
      if (hit('[data-live-end]') && live) { live.tracker.finish('done', Date.now()); end(); return true; }
      if (hit('[data-demo-stop]') && live) { clearInterval(live.timer); const slug = live.recipe.slug; live = null; location.hash = `#${slug}`; return true; }
      if ((b = hit('[data-demo]'))) { if (running()) { notify('지금 커피를 내리고 있어요. 끝난 뒤에 볼 수 있어요'); location.hash = '#live'; } else begin(tuned(findRecipe(b.dataset.demo)), { demo: true }); return true; }
      if (hit('[data-journal-copy]')) {
        try { await navigator.clipboard.writeText(J.exportText({ beans, brews })); notify(`원두 ${beans.length}개와 기록 ${brews.length}개를 복사했어요`); } catch { notify('브라우저가 복사를 막았어요. 주소창 옆 설정에서 허용해 주세요'); } return true;
      }
      if (hit('[data-journal-merge]')) {
        try { const out = J.merge({ beans, brews }, document.getElementById('journal-in').value, nowIso()); beans = out.beans; brews = out.brews; save(); if (!activeBean()) useNewest(); notify(`원두 ${out.addedBeans}개와 기록 ${out.addedBrews}개를 더했어요`); render(); }
        catch (err) { document.getElementById('journal-err').textContent = err.message; } return true;
      }
      if ((b = hit('[data-use-bean]'))) { setPrefs({ active: b.dataset.useBean }); notify(`${josa(beanOf(b.dataset.useBean).name, '으로', '로')} 바꿨어요`); render(); return true; }
      if ((b = hit('[data-bean-form]'))) { openForm(beanOf(b.dataset.beanForm) || {}); return true; }
      if (hit('[data-bean-cancel]')) { form = null; render(); return true; }
      if ((b = hit('[data-bean-delete]'))) { beans = beans.filter(x => x.id !== b.dataset.beanDelete); form = null; save(); notify('봉투를 지웠어요. 추출 기록은 남아 있어요'); render(); return true; }
      if ((b = hit('[data-bean-ai]'))) { const x = beanOf(b.dataset.beanAi); ctx.askAi({ bean: `${x.shop} ${x.name}`.trim(), roast: x.roast, process: x.process }); return true; }
      if ((b = hit('[data-buy]'))) { write(PENDING, { shop: b.dataset.buy, name: b.dataset.buyName || '', at: Date.now() }); return true; } // 링크는 그대로 열린다
      if ((b = hit('[data-bought]'))) {
        const p = read(PENDING) || {}; write(PENDING, null);
        if (b.dataset.bought === 'no') { render(); return true; }
        const old = p.name && beans.filter(x => x.name === p.name && x.shop === p.shop).at(-1);
        openForm(old ? { ...old, id: '', left: undefined, roastedOn: '' } : { shop: p.shop }); return true;
      }
      if ((b = hit('[data-find]'))) { find = { ...find, [b.dataset.find]: b.dataset.value }; render(); return true; }
      if ((b = hit('[data-goto]'))) { document.getElementById(b.dataset.goto).scrollIntoView({ behavior: 'smooth', block: 'start' }); return true; }
      return false;
    }
    const view = sel => document.querySelector(`#view ${sel}`);
    function openForm(bean) { form = { ...bean }; render(); const box = document.getElementById('bean-form-box'); box.scrollIntoView({ block: 'start' }); document.getElementById('bf-name').focus({ preventScroll: true }); }
    function useNewest() { const b = beans.filter(x => x.left > 0).sort((x, y) => Date.parse(y.boughtAt) - Date.parse(x.boughtAt))[0]; setPrefs({ active: b ? b.id : '' }); }

    function submit(e) {
      if (e.target.id !== 'bean-form') return false;
      e.preventDefault();
      const val = id => { const n = document.getElementById(id); return n ? n.value : undefined; }, old = beanOf(form.id);
      const next = J.makeBean({ ...(old || {}), grinds: form.grinds, name: val('bf-name'), grams: val('bf-grams'), left: old ? val('bf-left') : undefined, roastedOn: val('bf-roasted'), roast: val('bf-roast'), process: val('bf-process'), shop: val('bf-shop'), price: val('bf-price'), url: val('bf-url') }, newId(), nowIso());
      beans = old ? beans.map(b => b === old ? next : b) : [next, ...beans];
      save();
      // 아직 마시던 봉투가 있으면 새 봉투로 멋대로 바꾸지 않는다.
      if (!activeBean() && next.left > 0) setPrefs({ active: next.id });
      form = null; render(); notify(old ? '봉투를 저장했어요' : `${josa(next.name, '을', '를')} 등록했어요`);
      return true;
    }
    function input(e) { if (e.target.id === 'shop-q') { shopQuery = e.target.value; document.getElementById('shop-list').innerHTML = shopList(); } }
    function change(e) { if (e.target.id === 'ship-days') { setPrefs({ ship: Number(e.target.value) }); render(); return true; } return false; }

    const running = () => Boolean(live && !live.demo && live.tracker.view(Date.now()).status === 'running');
    function enter({ name, params }) {
      if (name === 'journal' && params.open) openBrew = params.open;
      if (name !== 'beans') form = null;
      if (name !== 'live' && live && live.demo) { clearInterval(live.timer); live = null; }
    }
    // 추출하던 화면이 꺼졌으면 쓴 원두와 잔은 남기고, 끝은 확인하지 못했다고 적는다.
    const draft = read(DRAFT);
    if (draft && draft.slug) { record(draft, { status: 'lost', seconds: 0, cup: null, trace: null }); write(DRAFT, null); }

    return {
      pages: { live: livePage, journal: journalPage, beans: beansPage }, enter, after: () => { if (live && ctx.route().name === 'live') { const v = live.tracker.view(time()); if (v.status === 'running') paint(); else L.fill(document.querySelector('#live .server'), v.peak, live.recipe); } },
      click, submit, input, change, begin, running, stopped: () => { if (running()) { live.tracker.finish('stopped', Date.now()); end(); } },
      tuned, tunedNote, beanLine, todos, recent, overhead: () => J.overhead(brews),
    };
  }
  root.BrewScreens = { create };
})(globalThis);
