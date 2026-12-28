// 머신 화면(#machine). 머신을 차례로 시험하는 점검과, 청소할 때를 알려 주는 셈. 레시피 화면의 ‘머신 A·B·C에 넣기’도 여기 있다.
// 위쪽의 순수 함수는 tests/machine.test.js 로 검사하고, 화면은 app.js 가 BrewMachine.create(ctx)로 만든다.
(function (root) {
  const DAY = 86400000, BAGS = 4, BAG = 200;
  const MONTHS = [2, 3, 4, 6];
  // 점검에 쓰는 온수. 원두와 분쇄 없이 60°C로 나온다. grinderSize 0 이면 ble.js 가 분쇄하지 않는 명령을 만든다.
  const water = ml => ({ dose: 15, grinderSize: 0, rpm: 80, isEnableBypassWater: 2, bypassVolume: 0, pourList: [{ volume: ml, temperature: 60, flowRate: 3.2, pattern: 1, pausing: 0, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 }] });
  // 앞의 것이 되어야 뒤가 열린다. 비상 정지가 확인되기 전에는 예약과 커피 추출을 시험하지 않는다.
  const STEPS = [
    { id: 'connect', name: '머신 연결', after: [] },
    { id: 'tare', name: '저울 영점', after: ['connect'] },
    { id: 'water', name: '온수 50ml', after: ['connect'] },
    { id: 'stop', name: '비상 정지', after: ['water'] },
    { id: 'schedule', name: '예약', after: ['stop'] },
    { id: 'brew', name: '커피 한 잔', after: ['stop'] },
  ];
  const passed = (results, id) => Boolean(results[id] && results[id].ok);
  const isOpen = (results, id) => STEPS.find(s => s.id === id).after.every(x => passed(results, x));
  const nextOpen = results => (STEPS.find(s => !passed(results, s.id) && isOpen(results, s.id)) || {}).id || '';

  // 온수 시험을 지켜본다. rows 는 [[밀리초, 나온 물]]. 'flowing' | 'enough' | 'still' | 'none'
  function flowOf(rows, target, now) {
    const seen = rows.filter(r => r[1] !== null), last = seen.at(-1);
    if (!last || last[1] < 1) return 'none';
    if (last[1] >= target * 0.85) return 'enough';
    const grew = seen.filter((r, i) => i && r[1] > seen[i - 1][1] + 0.5).at(-1) || seen[0];
    return now - grew[0] >= 6000 ? 'still' : 'flowing';
  }
  // 정지를 누른 뒤 더 나온 물
  function poured(rows, stoppedAt) {
    const before = rows.filter(r => r[0] <= stoppedAt && r[1] !== null).at(-1), last = rows.filter(r => r[1] !== null).at(-1);
    return last ? Math.max(0, Math.round((last[1] - (before ? before[1] : 0)) * 10) / 10) : null;
  }

  function report(results, env, at) {
    return ['머신 점검 결과', at, env, ...STEPS.map((s, i) => { const r = results[s.id]; return `${i + 1}. ${s.name}: ${!r ? '아직 안 함' : r.ok ? '됨' : '안 됨'}${r && r.note ? ` (${r.note})` : ''}`; })].filter(Boolean).join('\n');
  }

  function makeCare(input) {
    const v = input && typeof input === 'object' ? input : {}, date = x => Number.isFinite(x) && x > 0 && x <= Date.now() + DAY ? x : 0;
    return { grinder: date(v.grinder), scale: date(v.scale), months: MONTHS.includes(v.months) ? v.months : 3 };
  }
  // 머신에 넣은 레시피. 머신의 값을 읽어 올 수는 없어 이 홈페이지에서 넣은 것만 적는다.
  function makeSlots(input) {
    const v = input && typeof input === 'object' ? input : {}, out = {};
    for (const k of root.BrewBLE.SLOTS) {
      const x = v[k];
      if (x && typeof x === 'object' && typeof x.title === 'string' && [x.grind, x.water, x.at].every(Number.isFinite)) out[k] = { title: x.title.slice(0, 80), grind: x.grind, water: x.water, at: x.at };
    }
    return out;
  }
  const addMonths = (ts, n) => { const d = new Date(ts), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d.getTime(); };
  // 청소한 적을 적지 않았으면 첫 기록부터 센다. 세정제는 공식 안내대로 원두 4봉마다이고, 한 봉은 내 봉투들의 가운데 크기로 본다.
  function careState(brews, beans, care, now) {
    const first = brews.length ? Math.min(...brews.map(b => Date.parse(b.at))) : 0;
    const sizes = beans.map(b => b.grams).filter(g => g > 0).sort((a, b) => a - b), bag = sizes[Math.floor(sizes.length / 2)] || BAG;
    const ground = Math.round(brews.filter(b => Date.parse(b.at) > care.grinder).reduce((n, b) => n + (b.dose || 0), 0)), limit = bag * BAGS;
    const from = care.scale || first, due = from ? addMonths(from, care.months) : 0;
    return { grinder: { ground, limit, due: ground >= limit, known: care.grinder > 0 }, scale: { from, due, over: Boolean(due) && now >= due, known: care.scale > 0 } };
  }

  function create(ctx) {
    const { read, write, esc, notify, render, ble, route } = ctx, KEY = 'brew-check', CARE = 'brew-care', SLOTS = 'brew-slots';
    let results = (v => v && typeof v === 'object' && !Array.isArray(v) ? v : {})(read(KEY)), care = makeCare(read(CARE)), was = null;
    let run = null, picked = ''; // 진행 중인 시험 { id, phase: 'busy' | 'ask', text, stop, codes }
    let slots = makeSlots(read(SLOTS)), asking = null, unfolded = ''; // asking 은 넣기 전에 묻는 중 { key, slug, busy }, unfolded 는 펼쳐 둔 레시피
    const day = ts => new Date(ts).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
    const shown = () => route().name === 'machine';
    const paint = () => { if (shown()) render(); };
    const say = text => { if (!run) return; run.text = text; const el = document.getElementById('check-live'); if (el) el.textContent = text; };
    const finish = (id, ok, note = '') => {
      const codes = run && run.codes.size ? `상태 ${[...run.codes].map(c => `0x${c.toString(16).toUpperCase().padStart(2, '0')}`).join(' ')}` : '';
      results = { ...results, [id]: { ok, note: [note, codes].filter(Boolean).join(', '), at: Date.now() } };
      write(KEY, results); run = null; picked = '';
      paint(); notify(ok ? `${STEPS.find(s => s.id === id).name}, 잘 돼요` : '안 된 것으로 적었어요. 아래에서 다시 해 볼 수 있어요');
    };
    const ask = (text, note) => { run = { ...run, phase: 'ask', text, note }; paint(); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    ble.subscribe(({ telemetry: t }) => { if (run && t && Number.isFinite(t.stateCode)) run.codes.add(t.stateCode); });

    // 나온 물을 지켜본다. done 이 값을 주면 끝난다.
    async function watch(target, limit, done) {
      const rows = [], since = Date.now(), mine = run;
      while (Date.now() - since < limit && run === mine) {
        const s = ble.getState(), now = Date.now();
        if (!s.connected) throw new Error('시험하는 중에 머신 연결이 끊겼어요');
        if (s.telemetry && s.telemetry.supplyIssue) throw new Error(s.telemetry.supplyIssue);
        rows.push([now, s.telemetry ? s.telemetry.waterGrams : null]);
        const got = done(rows, now, flowOf(rows, target, now));
        if (got) return got;
        await wait(250);
      }
      return { key: 'timeout', rows };
    }
    const ml = rows => { const r = rows.filter(x => x[1] !== null).at(-1); return r ? Math.round(r[1]) : null; };

    const tests = {
      async connect() {
        say('머신을 찾고 있어요');
        if (!ble.getState().connected) await ble.connect();
        const t = await ble.queryStatus();
        const fw = ble.getState().firmware, version = fw ? `머신 버전 ${fw}${root.BrewBLE.isCustomFirmware(fw) ? ', 비공식(bleUI)' : ''}` : '';
        if (t && Number.isFinite(t.stateCode)) finish('connect', true, [t.stateLabel, version].filter(Boolean).join(', '));
        else finish('connect', false, ['연결은 됐지만 머신이 상태를 보내지 않음', version].filter(Boolean).join(', '));
      },
      async tare() {
        say('영점을 맞추고 있어요');
        const grams = () => (ble.getState().telemetry || {}).weightGrams, was = grams();
        await ble.tare(); await wait(1500);
        const g = grams(), note = Number.isFinite(g) ? `저울 ${Number.isFinite(was) ? `${was}g에서 ` : ''}${g}g` : '저울 값이 오지 않음';
        // 처음부터 0이었으면 영점이 된 것인지 알 수 없어 사람에게 묻는다.
        if (was > 5 && Math.abs(g) <= 1) finish('tare', true, note); else ask('머신 화면의 저울이 0이 됐나요?', note);
      },
      async water() {
        run.stop = true; say('온수를 준비하고 있어요'); paint();
        const { confirmed } = await ble.sendHotWater(60, 50);
        say('물이 나오는지 보고 있어요');
        const got = await watch(50, 60000, (rows, now, flow) => { if (flow === 'flowing') say(`${ml(rows)}ml 나왔어요`); return flow === 'enough' || flow === 'still' ? { key: flow, rows } : null; });
        if (ble.getState().abortRequested) return finish('water', false, '중간에 멈춤');
        if (got.key === 'enough') finish('water', true, `${ml(got.rows)}ml`);
        else ask('따뜻한 물이 50ml쯤 나왔나요?', `${confirmed ? '시작 확인' : '시작 답 없음'}, ${ml(got.rows) === null ? '물 값이 오지 않음' : `잰 물 ${ml(got.rows)}ml`}`);
      },
      async stop() {
        run.stop = true; say('온수를 준비하고 있어요. 물이 나오면 ‘비상 정지’를 누르세요'); paint();
        try { await ble.sendHotWater(60, 150); } catch (err) {
          const s = ble.getState();
          if (!s.abortRequested || !s.connected) throw err;
          if (!(s.telemetry && s.telemetry.waterGrams >= 1)) { run = null; paint(); notify('물이 나오기 전에 멈췄어요. 물이 나온 뒤에 눌러 주세요'); return; }
        }
        say('물이 나오면 바로 ‘비상 정지’를 누르세요');
        let at = 0;
        const got = await watch(150, 90000, (rows, now, flow) => {
          if (!at && ble.getState().abortRequested) { at = now; say('물이 멈추는지 보고 있어요'); }
          if (at) return now - at >= 4000 ? { key: 'stopped', rows } : null;
          return flow === 'enough' ? { key: 'missed', rows } : null;
        });
        if (got.key !== 'stopped') { run = null; paint(); notify('비상 정지를 누르지 않아 끝까지 나왔어요. 서버를 비우고 다시 해 주세요'); return; }
        const more = poured(got.rows, at);
        ask('누르자마자 물이 멈췄나요?', more === null ? '물 값이 오지 않음' : `누른 뒤 ${more}ml 더 나옴`);
      },
      async schedule() {
        const target = Date.now() + 60000, id = {}, d = new Date(target);
        run.token = id; run.booked = true;
        const mine = () => run && run.token === id;
        paint();
        const timer = setInterval(() => { if (!mine() || run.started) clearInterval(timer); else if (Date.now() < target) say(`${Math.ceil((target - Date.now()) / 1000)}초 뒤에 저절로 온수가 나와요. 이 화면을 켜 두세요`); }, 500);
        const over = await new Promise(done => {
          const drop = setInterval(() => { if (!mine() || !ble.getState().schedule) { clearInterval(drop); setTimeout(() => done({ type: 'gone' }), 500); } }, 500);
          ble.armSchedule({ slug: '', title: '점검용 온수 50ml', config: water(50), ice: 0, time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, repeat: 'once', targetTs: target }, {
            onEvent(type, item, info) { if (type !== 'precheck') { clearInterval(drop); done({ type, ...info }); } },
          });
        });
        clearInterval(timer);
        if (!mine()) return;
        run.started = true; run.booked = false; run.stop = true;
        if (over.type === 'gone') { run = null; paint(); notify('예약 시험을 그만뒀어요'); return; }
        if (over.type !== 'started') return finish('schedule', false, over.error || '예약이 시작되지 않음');
        say('시작했어요. 물이 나오는지 보고 있어요'); paint();
        const got = await watch(50, 60000, (rows, now, flow) => flow === 'enough' || flow === 'still' ? { key: flow, rows } : null);
        if (ble.getState().abortRequested) return finish('schedule', false, '중간에 멈춤');
        if (got.key === 'enough') finish('schedule', true, `${ml(got.rows)}ml`);
        else ask('1분 뒤에 저절로 온수가 나왔나요?', over.confirmed ? '시작 확인' : '시작 답 없음');
      },
    };

    async function start(id) {
      if (run) return;
      if (ctx.running()) { notify('지금 커피를 내리고 있어요. 끝난 뒤에 해 주세요'); return; }
      if (ble.getState().schedule) { notify('걸어 둔 예약이 있어요. 예약이 끝나거나 취소한 뒤에 해 주세요'); return; }
      if (!isOpen(results, id)) return;
      if (id === 'brew') { write('brew-check-cup', Date.now()); if (!await ctx.brew(ctx.current())) paint(); return; }
      run = { id, phase: 'busy', text: '준비하고 있어요', codes: new Set() };
      const mine = run; paint();
      try {
        // 끊겼으면 다시 잇는다. 아이폰은 누른 바로 뒤에만 기기를 고르게 해 준다.
        if (id !== 'connect' && !ble.getState().connected) await ble.connect();
        await tests[id]();
      } catch (err) {
        if (run !== mine) return;
        // 기기를 고르지 않고 닫은 것은 고장이 아니다
        if (/cancel|취소/i.test(`${err && err.name} ${err && err.message}`)) { run = null; paint(); return; }
        finish(id, false, (err && err.message) || '알 수 없는 문제');
      }
    }
    // 커피 한 잔은 평소처럼 내리고, 남은 기록을 보고 판단한다.
    function cup() {
      const since = read('brew-check-cup');
      if (!since || ctx.running()) return;
      const b = ctx.brews().find(x => Date.parse(x.at) >= since - 60000);
      if (!b) return;
      write('brew-check-cup', null);
      results = { ...results, brew: { ok: b.status === 'done', note: b.status === 'done' && !b.seconds ? '머신 값이 오지 않아 직접 확인함' : b.status === 'done' ? `${b.seconds}초, 컵 ${b.cup === null ? '무게 없음' : `${b.cup}g`}` : b.status === 'stopped' ? '중간에 멈춤' : '끝을 확인하지 못함', at: Date.now() } };
      write(KEY, results);
    }

    const HOW = {
      connect: ['공식 xBloom 앱을 완전히 닫고 머신 전원을 켜 주세요.', '연결하고 확인하기'],
      tare: ['빈 서버를 머신 저울에 올려 주세요.', '영점 맞추기'],
      water: ['원두를 비우고, 300ml 넘게 담기는 빈 서버를 놓아 주세요. 60°C 물이 나와요.', '온수 50ml 내리기'],
      stop: ['빈 서버를 놓아 주세요. 온수가 나오기 시작하면 바로 ‘비상 정지’를 누르세요.', '온수 내리고 멈춰 보기'],
      schedule: ['빈 서버를 놓아 주세요. 1분 뒤에 온수 50ml가 저절로 나오는지 봐요.', '1분 뒤로 예약하기'],
      brew: ['물, 원두, 새 필터, 서버를 준비해 주세요. 지금 고른 레시피로 진짜 한 잔을 내려요.', '한 잔 내리기'],
    };
    function stepRow(s, i, now) {
      const r = results[s.id], open = now === s.id, busy = run && run.id === s.id;
      const state = busy ? '<span class="chip water">시험 중</span>' : r ? `<span class="chip ${r.ok ? 'ok' : 'warn'}">${r.ok ? '됨' : '안 됨'}</span>` : '';
      const redo = !open && !run && isOpen(results, s.id) ? `<button type="button" class="btn sm" data-check-pick="${s.id}">${r ? '다시' : '하기'}</button>` : '';
      return `<li><div><strong>${i + 1}. ${s.name}</strong>${r && r.note && !busy ? `<p class="small soft">${esc(r.note)}</p>` : ''}</div><div class="shop-links">${state}${redo}</div></li>`;
    }
    function checkBox() {
      cup();
      const now = run ? run.id : picked || nextOpen(results), n = STEPS.filter(s => passed(results, s.id)).length, done = n === STEPS.length;
      const busy = run && run.phase === 'busy', asking = run && run.phase === 'ask';
      const act = !now ? '' : busy ? `<div class="ask stack" role="status"><p><strong id="check-live">${esc(run.text)}</strong></p></div>${run.stop ? '<button type="button" class="btn danger" data-ble-stop>비상 정지</button>' : ''}${run.booked ? '<button type="button" class="btn subtle" data-sched-cancel>예약 시험 그만두기</button>' : ''}`
        : asking ? `<div class="ask stack" role="status"><p><strong>${esc(run.text)}</strong></p><div class="btn-row"><button type="button" class="btn main" data-check-answer="yes">네</button><button type="button" class="btn subtle" data-check-answer="no">아니요</button></div></div>${run.stop ? '<button type="button" class="btn danger" data-ble-stop>비상 정지</button>' : ''}`
        : `<h3>${STEPS.find(s => s.id === now).name}</h3><p>${HOW[now][0]}</p><button type="button" class="btn main" data-check-run="${now}">${HOW[now][1]}</button>`;
      return `<section class="block stack" id="check"><h2>머신 점검</h2>
        <p class="small soft">${done ? '모두 잘 돼요. 머신을 고치거나 앱을 바꾼 뒤에 다시 해 보세요.' : '한 단계씩 눌러 홈페이지가 머신을 제대로 움직이는지 봐요. 머신 옆에서 해 주세요.'}</p>
        ${act}<ul class="rebuy">${STEPS.map((s, i) => stepRow(s, i, now)).join('')}</ul>
        ${Object.keys(results).length && !run ? '<div class="btn-row"><button type="button" class="btn subtle" data-check-copy>결과 복사</button><button type="button" class="btn subtle" data-check-reset>처음부터 다시</button></div>' : ''}</section>`;
    }

    const state = () => careState(ctx.brews(), ctx.beans(), care, Date.now());
    function careBox() {
      const { grinder: g, scale: s } = state(), ext = 'target="_blank" rel="noopener noreferrer"';
      return `<section class="block stack" id="care"><h2>청소</h2>
        <div class="stack"><h3>그라인더</h3><p>${g.due ? '<strong>청소할 때가 됐어요.</strong> ' : ''}${g.known ? `${esc(day(care.grinder))}에 청소한 뒤로` : '기록을 남기기 시작한 뒤로'} 원두 ${g.ground.toLocaleString('ko-KR')}g을 갈았어요.</p>
          <p class="small soft">xBloom은 세정제를 원두 ${BAGS}봉마다 쓰라고 해요. 내 봉투 크기로 ${g.limit.toLocaleString('ko-KR')}g쯤에 알려 드려요. <a href="https://tbdxsupport.zendesk.com/hc/en-us/articles/50109166495899-xBloom-Grinder-Cleaning-Tablets-User-Guide" ${ext}>청소 방법</a></p>
          <button type="button" class="btn ${g.due ? 'main' : 'subtle'}" data-care="grinder">그라인더 청소했어요</button></div>
        <div class="stack"><h3>석회 제거</h3><p>${s.over ? '<strong>석회를 제거할 때가 됐어요.</strong> ' : ''}${s.known ? `${esc(day(care.scale))}에 했어요.` : '아직 적은 날이 없어요.'}${s.due && !s.over ? ` 다음은 ${esc(day(s.due))}쯤이에요.` : ''}</p>
          <label for="care-months">알려 줄 간격</label><select id="care-months">${MONTHS.map(m => `<option value="${m}" ${m === care.months ? 'selected' : ''}>${m}개월마다</option>`).join('')}</select>
          <p class="small soft">xBloom은 보통 3~6개월마다, 물이 세면 더 자주 하라고 해요. <a href="https://xbloom.com/blogs/news/descaling-your-coffee-machine-why-its-essential-for-your-daily-brew" ${ext}>석회 제거 방법</a></p>
          <button type="button" class="btn ${s.over && !g.due ? 'main' : 'subtle'}" data-care="scale">석회 제거했어요</button></div>
        ${was ? '<button type="button" class="link small" data-care="undo">방금 적은 것 되돌리기</button>' : ''}
        <p class="small soft">홈페이지 기록에 있는 잔만 세요. 다른 앱으로 내린 잔은 첫 화면의 ‘방금 내렸어요’로 남겨 주세요.</p></section>`;
    }
    // ---- 레시피 화면의 ‘머신 A·B·C에 넣기’. r 은 지금 화면에 보이는 값(맞춘 분쇄도와 배율)이다 ----
    function slotBox(r) {
      const ask = asking && asking.slug === r.slug ? asking : null, old = ask && slots[ask.key];
      const act = !ask ? `<div class="btn-row slot-keys">${root.BrewBLE.SLOTS.map(k => `<button type="button" class="btn subtle sm" data-slot-pick="${k}" data-slug="${esc(r.slug)}">${k}에 넣기</button>`).join('')}</div>`
        : `<div class="ask stack" role="status"><p><strong>${ask.busy ? `머신 ${ask.key}에 넣고 있어요` : `머신 ${ask.key}에 있던 레시피는 지워져요. 바꿀까요?`}</strong></p>
          <p class="small">${old ? `지금은 ${esc(old.title)}, ` : ''}새로 넣을 값은 분쇄도 ${r.config.grinderSize}, 물 ${r.water}ml예요.</p>
          ${ask.busy ? '' : `<div class="btn-row"><button type="button" class="btn sm" data-slot-save="${ask.key}" data-slug="${esc(r.slug)}">${ask.key}에 넣기</button><button type="button" class="btn subtle sm" data-slot-close>그만두기</button></div>`}</div>`;
      const has = root.BrewBLE.SLOTS.filter(k => slots[k]);
      return `<section class="block card-details" id="slots"><details ${unfolded === r.slug ? 'open' : ''}><summary>머신 A·B·C에 넣어 두기</summary><div class="stack">
        <p class="small soft">머신의 A, B, C에 넣어 두면 폰 없이 머신에서 골라 내려요. 원두는 ${r.config.dose}g을 담아 주세요.</p>
        ${act}
        ${has.length ? `<ul class="rebuy">${has.map(k => `<li><div><strong>${k}. ${esc(slots[k].title)}</strong><p class="small soft">분쇄도 ${slots[k].grind}, 물 ${slots[k].water}ml, ${esc(day(slots[k].at))}에 넣음</p></div></li>`).join('')}</ul>` : ''}
        <p class="small soft">다른 앱에서 바꾼 것은 여기에 나오지 않아요. 머신에서 내린 잔은 첫 화면의 ‘방금 내렸어요’로 남겨 주세요.</p></div></details></section>`;
    }
    async function putSlot(key, slug) {
      const r = ctx.shown(slug);
      if (!r || (asking && asking.busy)) return;
      if (ctx.running() || run) { notify('지금 머신을 쓰고 있어요. 끝난 뒤에 해 주세요'); return; }
      asking = { key, slug, busy: true }; render();
      try {
        if (!ble.getState().connected) await ble.connect();
        await ble.saveSlot(r.config, key);
        slots = makeSlots({ ...slots, [key]: { title: r.title, grind: r.config.grinderSize, water: r.water, at: Date.now() } });
        write(SLOTS, slots); notify(`머신 ${key}에 넣었어요. 머신에서 값을 한 번 확인해 주세요`);
      } catch (err) { notify((err && err.message) || '머신에 넣지 못했어요'); }
      asking = null; render();
    }
    const page = () => `<header class="band plain"><div class="in"><a class="back" href="#kiosk">거치</a><h1 tabindex="-1">머신 점검과 청소</h1></div></header><div class="in hub-grid"><div class="hub-2col">${checkBox()}${careBox()}</div></div>`;

    const setCare = next => { care = makeCare(next); write(CARE, care); };
    async function click(e) {
      const hit = sel => e.target.closest(sel); let b;
      if ((b = hit('[data-slot-pick]'))) { asking = { key: b.dataset.slotPick, slug: b.dataset.slug, busy: false }; unfolded = b.dataset.slug; render(); return true; }
      if ((b = hit('[data-slot-save]'))) { await putSlot(b.dataset.slotSave, b.dataset.slug); return true; }
      if (hit('[data-slot-close]')) { asking = null; render(); return true; }
      if ((b = hit('[data-check-pick]'))) { picked = b.dataset.checkPick; render(); document.getElementById('check').scrollIntoView({ block: 'start' }); return true; }
      if ((b = hit('[data-check-run]'))) { await start(b.dataset.checkRun); return true; }
      if ((b = hit('[data-check-answer]'))) { if (run) finish(run.id, b.dataset.checkAnswer === 'yes', run.note); return true; }
      if (hit('[data-check-copy]')) { notify(await ctx.copyNow(report(results, ctx.env(), new Date().toLocaleString('ko-KR'))) ? '점검 결과를 복사했어요' : '브라우저가 복사를 막았어요'); return true; }
      if (hit('[data-check-reset]')) { results = {}; picked = ''; write(KEY, results); render(); return true; }
      if ((b = hit('[data-care]'))) {
        const what = b.dataset.care;
        if (what === 'undo') { if (was) setCare(was); was = null; } else { was = care; setCare({ ...care, [what]: Date.now() }); }
        render(); notify(what === 'undo' ? '되돌렸어요' : '오늘 날짜로 적었어요'); return true;
      }
      return false;
    }
    function change(e) {
      if (e.target.id !== 'care-months') return false;
      setCare({ ...care, months: Number(e.target.value) }); render(); return true;
    }
    function todos() {
      const { grinder, scale } = state();
      return [grinder.due ? ['그라인더를 청소할 때예요', `지난 청소 뒤로 원두 ${grinder.ground.toLocaleString('ko-KR')}g을 갈았어요`] : null, scale.over ? ['석회를 제거할 때예요', scale.known ? `${day(care.scale)}에 하고 ${care.months}개월이 지났어요` : `기록을 시작한 지 ${care.months}개월이 지났어요`] : null]
        .filter(Boolean).map(([t, s]) => `<li><a href="#machine"><strong>${t}</strong><small>${s}</small></a></li>`);
    }
    return { page, slotBox, click, change, todos, care: () => care, setCare, leave: () => { picked = ''; was = null; unfolded = ''; if (asking && !asking.busy) asking = null; } };
  }

  root.BrewMachine = { STEPS, water, isOpen, nextOpen, flowOf, poured, report, makeCare, careState, makeSlots, create };
})(globalThis);
