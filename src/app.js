{
  const { colab, zip, recipes: coreRecipes } = JSON.parse(document.getElementById('data').textContent);
  const { LABELS, stateOf, plainLink, migrate, importText, timeline } = Brew;
  const BLE = window.BrewBLE;
  const AI = window.BrewAI, J = window.BrewJournal;
  const ble = BLE.controller;
  const view = document.getElementById('view');
  const nightOverlay = document.getElementById('night-overlay');
  const preview = document.documentElement.hasAttribute('data-preview');

  const KEY = 'brew-links-v2', LEGACY = 'brew-links', BREWED = 'brew-extracted', LAST = 'brew-last';
  const SKIN_KEY = 'brew-skin-v2', PINS_KEY = 'brew-kiosk-pins', LOG_KEY = 'brew-ble-log', CUSTOM_KEY = 'brew-custom-recipes', SCHED_KEY = 'brew-schedule';
  const REPEAT = { once: '1회 예약', daily: '매일 반복', weekdays: '평일 반복' };
  const whenText = ts => new Date(ts).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const PATTERN = { 1: '중앙', 2: '원형', 3: '나선' };
  const STATE = {
    none: '등록 전', verified: '연결됨 · 값 일치', unverified: '연결됨 · 설정 미검증',
    recheck: '재확인 필요', saved: '계정에 저장됨', problem: '확인 필요',
  };
  const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const nowIso = () => new Date().toISOString();

  let canStore = true;
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  let server = null; // 서버 저장(sync.js). 켜 두었으면 기록이 바뀌면 알린다
  const put = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { canStore = false; } };
  const write = (key, value) => { put(key, value); if (server) server.touched(key); };

  let links = read(KEY);
  if (!links || typeof links !== 'object') { links = migrate(coreRecipes, read(LEGACY), nowIso()); write(KEY, links); }
  let brewed = read(BREWED) || {};
  let customRecipes = Array.isArray(read(CUSTOM_KEY)) ? read(CUSTOM_KEY) : [], customBase = customRecipes;
  // 다른 탭에서 저장한 레시피를 지우지 않게 합친 뒤 저장한다
  function saveCustom(fresh = false) {
    if (!fresh) customRecipes = BrewJournal.sync(customBase, customRecipes, read(CUSTOM_KEY), 'slug');
    customBase = customRecipes; write(CUSTOM_KEY, customRecipes);
  }
  const allRecipes = () => [...coreRecipes, ...customRecipes];
  const findRecipe = slug => allRecipes().find(x => x.slug === slug);
  const isCustom = r => Boolean(r && r.source);

  let last = read(LAST);
  const SKINS = ['coffee', 'studio', 'forest', 'oled'];
  let skin = SKINS.includes(read(SKIN_KEY)) ? read(SKIN_KEY) : 'studio';
  // 레시피마다 커피 색 하나. 원장의 tone 이 없으면(가져온 레시피) 이름으로 고른다.
  const TONES = ['roast', 'cold', 'cherry', 'caramel', 'leaf', 'berry'];
  const toneOf = r => TONES.includes(r && r.tone) ? r.tone : TONES[[...String(r && r.slug || '')].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length];
  let pins = Array.isArray(read(PINS_KEY)) && read(PINS_KEY).length === 3 ? read(PINS_KEY) : coreRecipes.slice(0, 3).map(r => r.slug);
  let bleLog = Array.isArray(read(LOG_KEY)) ? read(LOG_KEY) : [];
  let report = null;
  let compareSlug = '';
  let detailScale = 1;
  let homeQuery = '';
  let listFilter = 'all';
  let schedMode = 'iphone';
  let schedSlug = findRecipe(last)?.slug || coreRecipes[0].slug;
  let schedTime = '07:00';
  let schedRepeat = 'once';
  let schedDays = 0;
  let schedMore = false, schedEdit = false; // 펼친 칸은 다시 그려도 펼쳐 둔다
  let schedGoal = 'start'; // 'finish'면 고른 시각에 커피가 다 내려져 있도록 거꾸로 센다
  let hotTemp = 92;
  let hotVol = 150;
  let nightMode = false;
  let bleState = ble.getState();

  // AI 스튜디오 상태
  let aiTab = 'create';
  let aiBean = { bean: '', roast: '라이트', process: '워시드', style: 'HOT', dose: 15, goal: '단맛과 밸런스' };
  let aiPreviewRecipe = null;
  let dialSlug = coreRecipes[0].slug;
  let dialTaste = 'sour';
  let dialResult = null;
  let shareImporting = false;
  let shareImportMsg = '';

  // 신맛, 쓴맛, 농도는 기록 화면과 같은 계산으로 한 가지만 바꾼다. 단맛은 온도를 바꾸는 일이라 새 레시피로 남긴다.
  function dialIn() {
    const r = findRecipe(dialSlug) || coreRecipes[0];
    return dialTaste === 'sweet' ? { ...AI.dialInRecipe(r, 'sweet'), fresh: true } : screens.tryTaste(r.slug, dialTaste);
  }
  async function saveDial() {
    const { recipe } = dialResult;
    if (dialResult.fresh) { upsertCustomRecipes(recipe); notify(`‘${recipe.title}’ 레시피를 저장했어요`); }
    else notify(`다음 잔부터 ${dialResult.apply()} 내려요`);
    last = recipe.slug; write(LAST, last);
    return recipe.slug;
  }

  function addLog(kind, text) {
    bleLog = [{ at: nowIso(), kind, text }, ...bleLog].slice(0, 12);
    write(LOG_KEY, bleLog);
  }

  function upsertCustomRecipes(items) {
    const list = Array.isArray(items) ? items : [items];
    const map = new Map(customRecipes.map(r => [r.slug, r]));
    for (const item of list) {
      if (!item || !item.slug) continue;
      map.set(item.slug, item);
    }
    customRecipes = [...map.values()];
    saveCustom();
    return list.length;
  }

  function removeCustomRecipe(slug) {
    customRecipes = customRecipes.filter(r => r.slug !== slug);
    saveCustom();
    if (last === slug) { last = coreRecipes[0].slug; write(LAST, last); }
  }

  function applySkin(nextSkin) {
    const photo = document.getElementById('hero-visual');
    if (photo) photo.src = nextSkin === 'oled' ? 'img/oled-kiosk.jpg' : 'img/studio-hero.jpg';
    skin = SKINS.includes(nextSkin) ? nextSkin : 'studio';
    document.documentElement.dataset.skin = skin;
    write(SKIN_KEY, skin);
    for (const btn of document.querySelectorAll('[data-set-skin]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.setSkin === skin));
    }
  }
  applySkin(skin);

  const state = r => isCustom(r) ? (r.shareUrl ? 'verified' : 'saved') : stateOf(r, links[r.slug]);
  const seconds = s => s < 60 ? `${Math.round(s)}초` : `${Math.floor(Math.round(s) / 60)}분 ${Math.round(s) % 60}초`;
  const clock = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const total = r => timeline(r.config.pourList).at(-1).end;
  const stateLabel = r => isCustom(r)
    ? `<span class="badge ${esc(r.source)}">${r.source === 'ai' ? 'AI 레시피' : r.source === 'shared' ? '공유 레시피' : '내 xBloom'}</span>`
    : `<span class="state ${state(r)}">${STATE[state(r)]}</span>`;
  const linked = r => isCustom(r) ? Boolean(r.shareUrl) : ['verified', 'unverified'].includes(state(r));

  function scaleRecipe(r, factor) {
    if (factor === 1) return r;
    // 머신은 원두량을 정수(g)로만 받는다. 화면과 머신 값이 같도록 처음부터 정수로 맞춘다.
    const dose = Math.max(1, Math.round(r.config.dose * factor));
    const pourList = r.config.pourList.map(p => ({ ...p, volume: Math.max(10, Math.round(p.volume * factor)) }));
    const water = pourList.reduce((n, p) => n + p.volume, 0);
    const ice = r.ice ? Math.round(r.ice * factor) : 0;
    return { ...r, water, ice, config: { ...r.config, dose, grandWater: Math.round((water / dose) * 10) / 10, pourList } };
  }

  // 지금 화면에 보이는 값. 레시피 화면에서는 고른 배율까지 넣는다. 추출, 미리 보기, 머신에 넣기가 같은 값을 쓴다.
  function shown(slug) {
    const r = screens.tuned(findRecipe(slug));
    return r && parseRoute().name === slug ? scaleRecipe(r, detailScale) : r;
  }

  function linePoints(r, time, water) {
    const x = t => (t / time * 100).toFixed(2), y = v => (100 - v / water * 100).toFixed(2);
    let sum = 0;
    const pts = [[x(0), y(0)]];
    for (const [i, s] of timeline(r.config.pourList).entries()) {
      sum += r.config.pourList[i].volume;
      pts.push([x(s.start + s.pour), y(sum)], [x(s.end), y(sum)]);
    }
    return pts.join(' ');
  }

  function flow(r, time, water, cmp, showGrid = false) {
    const x = t => (t / time * 100).toFixed(2), y = v => (100 - v / water * 100).toFixed(2);
    let sum = 0;
    const line = [[x(0), y(0)]], areas = timeline(r.config.pourList).map((s, i) => {
      const p = r.config.pourList[i];
      const from = sum; sum += p.volume;
      const top = [[x(s.start), y(from)], [x(s.start + s.pour), y(sum)], [x(s.end), y(sum)]];
      line.push(top[1], top[2]);
      const info = `${i + 1}차 · ${clock(s.start)} · ${p.volume}ml · ${p.temperature}°C · ${p.flowRate.toFixed(1)}ml/s · ${PATTERN[p.pattern]}`;
      return `<path data-pour="${i}" data-info="${esc(info)}" d="M${x(s.start)} 100L${top.join('L')}L${x(s.end)} 100z"/>`;
    });
    const grid = showGrid ? '<line class="grid" x1="0" y1="25" x2="100" y2="25"/><line class="grid" x1="0" y1="50" x2="100" y2="50"/><line class="grid" x1="0" y1="75" x2="100" y2="75"/>' : '';
    const cmpLine = cmp ? `<polyline class="cmp" points="${linePoints(cmp, time, water)}"/>` : '';
    return `<svg class="flow" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${grid}${areas.join('')}${cmpLine}<polyline points="${line.join(' ')}"/></svg>`;
  }

  function curve(r, cmp = null) {
    const steps = timeline(r.config.pourList);
    const end = cmp ? Math.max(total(r), total(cmp)) : total(r);
    const maxW = cmp ? Math.max(r.water, cmp.water) : r.water;
    const lastIdx = steps.length - 1;
    let sum = 0;
    const labels = steps.map((s, i) => {
      sum += r.config.pourList[i].volume;
      const left = !cmp && i === lastIdx ? 100 : (s.start + s.pour) / end * 100;
      const alignEnd = (!cmp && i === lastIdx) || left > 82;
      return `<b class="${alignEnd ? 'end' : ''}" style="left:${left}%;top:calc(22px + (100% - 50px) * ${1 - sum / maxW})">${r.config.pourList[i].volume}ml</b>
        <small style="left:${s.start / end * 100}%">${clock(s.start)}</small>`;
    });
    return `<div class="curve" aria-hidden="true">${flow(r, end, maxW, cmp, true)}${labels.join('')}</div>
      ${cmp ? `<div class="cmp-legend"><span><i></i>${esc(r.title)} (${r.water}ml · ${clock(total(r))})</span><span><i class="cmp"></i>${esc(cmp.title)} (${cmp.water}ml · ${clock(total(cmp))})</span></div>` : ''}`;
  }

  function compareControl(r) {
    const others = allRecipes().filter(x => x.slug !== r.slug);
    return `<div class="curve-bar"><span class="pour-readout" data-pour-readout>누적 추출수 · 구간에 올리면 상세 표시</span>
      <select class="compare-select" data-compare aria-label="비교할 레시피 선택">
        <option value="">비교 안 함</option>
        ${others.map(o => `<option value="${o.slug}" ${compareSlug === o.slug ? 'selected' : ''}>비교: ${esc(o.title)}</option>`).join('')}
      </select></div>`;
  }

  const facts = (r, grind = true) => `<dl class="facts">${[['원두', `${r.config.dose}g`], ['추출수', `${r.water}ml`], ...(r.ice ? [['얼음', `${r.ice}g`]] : []), ...(grind ? [['분쇄도', r.config.grinderSize]] : []), ['RPM', r.config.rpm], ['시간', clock(total(r))]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const openLink = (r, kind = 'main') => {
    const href = isCustom(r) ? r.shareUrl : links[r.slug].url;
    return `<a class="btn ${kind}" href="${esc(href)}" target="_blank" rel="noopener">${kind ? 'xBloom에서 열기' : '이전 링크 열기'}</a>`;
  };
  const next = (r, kind = 'main') => {
    if (isCustom(r)) return r.shareUrl ? openLink(r, kind) : `<a class="btn subtle" href="#ai">AI로 조정하기</a>`;
    return linked(r) ? openLink(r, kind)
      : state(r) === 'saved' ? `<a class="btn ${kind}" href="#connect">공유 링크 연결</a>`
      : `<a class="btn ${kind}" href="#account-${r.slug}">${state(r) === 'none' ? '내 계정에 등록' : '계정에서 다시 확인'}</a>`;
  };

  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const destinations = [
    { name: 'AI 스튜디오', href: '#ai', words: '인공지능 ai claude chatgpt gemini 맛 조정 프롬프트 json', icon: '<path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 15.5v5M16 18h5"/>' },
    { name: '예약 추출', href: '#schedule', words: '시간 알람 아침 아이폰 bluefy 단축어 스케줄 자연어', icon: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.8 1.8M5 4l3-2M19 4l-3-2"/>' },
    { name: '거치 모드', href: '#kiosk', words: '키오스크 대시보드 저울 온수 비상 정지 시계 태블릿', icon: '<rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="M8 21h8M12 18v3"/>' },
    { name: '계정 · 공유', href: '#account', words: '로그인 등록 공유 링크 가져오기 xbloom 클라우드', icon: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5"/>' },
    { name: '추출 기록', href: '#journal', words: '맛 평가 분쇄도 지도 물줄기 일지', icon: '<path d="M6 3.5h12v17H6zM9 8h6M9 12h6M9 16h3"/>' },
    { name: '백업', href: '#backup', words: '저장 복원 되돌리기 옮기기 자동 백업 icloud 단축어 파일 다른 기기', icon: '<path d="M12 4v10M8 10.5l4 4 4-4M5 16.5V20h14v-3.5"/>' },
    { name: '머신 점검과 청소', href: '#machine', words: '머신 테스트 시험 연결 비상 정지 온수 예약 확인 그라인더 세정제 석회 디스케일', icon: '<path d="M5 4h14v4H5zM7 8v12h10V8M10 13l1.6 1.8L14.5 11"/>' },
    { name: '분쇄 가이드', href: '#grind', words: '분쇄도 굵기 마이크론 um µm 클릭 단계 코만단테 comandante c40 ek43 오드 ode 그라인더 환산', icon: '<path d="M7 3.5h10l-2 6H9zM9 9.5v4h6v-4M7 20.5h10l-1.5-7h-7z"/>' },
    { name: '향미 노트', href: '#flavor', words: '맛 향 컵 노트 테이스팅 공부 산미 바디 단맛 플레이버 휠', icon: '<path d="M12 20c-4-2.5-7-5.5-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5c0 4-3 7-7 9.5z"/>' },
    { name: '맛 대결', href: '#duel', words: '비교 블라인드 투표 승패 전적', icon: '<path d="M4 7h7v9a3.5 3.5 0 0 1-7 0zM13 7h7v9a3.5 3.5 0 0 1-7 0z"/>' },
    { name: '한 달 결산', href: '#monthly', words: '통계 가격 지출 달력 월간', icon: '<path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4"/>' },
    { name: '평생 기록', href: '#history', words: '연말 결산 올해 작년 통계 잘 맞던 분쇄도 옛 기록', icon: '<path d="M4 20V11h4v9M10 20V4h4v16M16 20v-6h4v6"/>' },
    { name: '원두', href: '#beans', words: '구매 주문 재고 남은 양 로스터리 판매처 네이버 스토어 쇼핑', icon: '<path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8"/>' },
    { name: '커뮤니티 레시피', href: '#community', words: 'xbloom 추천 공유 산지 가공 찾기', icon: '<circle cx="9" cy="9" r="3.2"/><path d="M3 19c.8-3.4 3-4.8 6-4.8s5.2 1.4 6 4.8M15.5 6.2a3 3 0 0 1 0 5.6M17.5 14.6c2 .6 3.1 2 3.5 4.4"/>' },
    { name: '결과 연결', href: '#connect', words: 'colab 코랩 공유 링크 붙여 넣기 json zip 내려받기', icon: '<path d="M8 5H6v15h12V5h-2M9 3.5h6v3H9zM9 13l2 2 4-4"/>' },
  ];
  // 다른 자리에 입구가 없는 기능들
  const shortcuts = ['#journal', '#duel', '#monthly', '#beans'].map(h => destinations.find(d => d.href === h));
  const out = href => /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : '';
  const naver = q => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`;

  const plain = v => String(v).toLowerCase().replace(/\s+/g, '');
  const getIndex = () => [
    ...allRecipes().map(r => ({
      name: r.title, note: `${r.config.dose}g · ${r.water}ml · 분쇄도 ${r.config.grinderSize}`, href: `#${r.slug}`, kind: isCustom(r) ? (r.source === 'ai' ? 'AI' : '내 계정') : '레시피', internal: true, slug: r.slug,
      words: [r.tag, r.config.theName, `원두 ${r.config.dose}g`, `물 ${r.water}ml`, `분쇄도 ${r.config.grinderSize}`, `rpm ${r.config.rpm}`, r.ice ? `얼음 ${r.ice}g 아이스` : '핫 뜨거운', ...r.config.pourList.map(p => `${p.temperature}도 ${p.temperature}°c`)].join(' '),
    })),
    ...destinations.map(s => ({ ...s, note: '', kind: '바로가기', internal: s.href.startsWith('#') })),
    ...(window.BrewShops || []).map(s => ({ name: s.name, note: s.note || '', href: s.naver || s.site, kind: s.naver ? '네이버 스토어' : '공식몰', internal: false, words: '원두 구매 로스터리' })),
  ].map(i => ({ ...i, text: plain(`${i.name} ${i.note} ${i.words} ${i.kind}`) }));

  function search(q) {
    homeQuery = q;
    const box = document.getElementById('found');
    const clearBtn = document.getElementById('q-clear');
    if (clearBtn) clearBtn.hidden = !q.trim();
    if (!box) return;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    box.hidden = !words.length;
    if (!words.length) { box.innerHTML = ''; return; }
    const hits = getIndex().filter(i => words.every(w => i.text.includes(w))).slice(0, 8);
    box.innerHTML = `<p class="sr" role="status">${hits.length}개 찾음</p><ul>${hits.map(i => `<li><a href="${esc(i.href)}"${out(i.href)} data-hit-internal="${i.internal ? '1' : '0'}"><span><strong>${esc(i.name)}</strong>${i.note ? `<small>${esc(i.note)}</small>` : ''}</span><small>${esc(i.kind)}</small></a></li>`).join('')}
      <li><a href="${esc(naver(`${q.trim()} 원두`))}" target="_blank" rel="noopener"><span>네이버에서 ‘${esc(q.trim())} 원두’ 찾기</span><small>외부 검색 ↗</small></a></li></ul>`;
  }

  const more = (href, text) => `<a class="see" href="${href}">${text}</a>`;

  function bleBadgeHtml() {
    if (bleState.connected) {
      const st = bleState.telemetry;
      const w = st && st.weightGrams !== null ? ` · ${st.weightGrams.toFixed(1)}g` : '';
      const cls = st && st.supplyIssue ? 'warn' : 'ok';
      return `<a href="#kiosk" class="chip ${cls}"><span class="dot"></span>${esc(st ? st.stateLabel : 'BLE 연결됨')}${esc(w)}</a>`;
    }
    if (bleState.schedule) {
      return `<a href="#schedule" class="chip water"><span class="dot"></span>예약 ${esc(bleState.schedule.time)}</a>`;
    }
    return `<button type="button" class="chip" data-ble-connect><span class="dot"></span>머신 연결</button>`;
  }

  function skinSwitcher(extraClass = '') {
    return `<div class="seg ${extraClass}" role="group" aria-label="디자인 스킨" data-skin-group>
      <button type="button" class="seg-btn" data-set-skin="studio" aria-pressed="${skin === 'studio'}">스튜디오</button>
      <button type="button" class="seg-btn" data-set-skin="forest" aria-pressed="${skin === 'forest'}">포레스트</button>
      <button type="button" class="seg-btn" data-set-skin="oled" aria-pressed="${skin === 'oled'}">OLED</button>
      <button type="button" class="seg-btn" data-set-skin="coffee" aria-pressed="${skin === 'coffee'}">커피</button>
    </div>`;
  }

  function list() {
    const recipes = allRecipes();
    const r = screens.tuned(findRecipe(last) || recipes[0]);
    const cmp = compareSlug && compareSlug !== r.slug ? findRecipe(compareSlug) : null;
    const count = coreRecipes.filter(linked).length;
    const maxTime = Math.max(...recipes.map(total));
    const maxWater = Math.max(...recipes.map(x => x.water));
    const words = homeQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const filteredRecipes = recipes.filter(x => {
      if (listFilter === 'core' && isCustom(x)) return false;
      if (listFilter === 'custom' && !isCustom(x)) return false;
      if (!words.length) return true;
      return words.every(w => plain(`${x.title} ${x.tag} ${x.config.theName} ${x.config.dose}g ${x.water}ml ${x.config.grinderSize}`).includes(w));
    });
    const heroImg = skin === 'oled' ? 'img/oled-kiosk.jpg' : 'img/studio-hero.jpg';
    const sched = bleState.schedule;
    const todos = [...(screens.running() ? ['<li><a href="#live"><strong>지금 커피를 내리고 있어요</strong><small>컵이 차는 모습 보기</small></a></li>'] : []), ...screens.todos(r.slug), ...machine.todos()];

    return `<div class="in portal">
      <header class="top-bar">
        <div class="top-bar-left"><h1 tabindex="-1">지훈의 브루 레시피</h1></div>
        <div class="top-bar-right">
          <span id="ble-status-chip">${bleBadgeHtml()}</span>
          <a class="hq-link" href="https://daily-jh.github.io/jh-hq/" target="_blank" rel="noopener">비서실 ↗</a>
        </div>
      </header>

      <section class="search-wrap" aria-label="레시피 검색 및 빠른 전환">
        <form id="search" role="search">
          <input id="q" type="search" enterkeyhint="search" autocomplete="off" value="${esc(homeQuery)}" aria-label="레시피, 원두, 분쇄도, 로스터리 검색" placeholder="레시피, 원두, 분쇄도 검색">
          <button type="button" id="q-clear" aria-label="검색어 지우기" ${homeQuery ? '' : 'hidden'}>×</button>
          <button type="submit" aria-label="검색">${icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>')}</button>
          <div id="found" hidden></div>
        </form>
        <div class="recipe-rail" aria-label="레시피 빠른 선택">
          ${recipes.map(x => `<button type="button" class="rail-pill" data-pick="${x.slug}" data-tone="${toneOf(x)}" aria-pressed="${x.slug === r.slug}"><i class="dot" aria-hidden="true"></i>${esc(x.title)}</button>`).join('')}
          <a class="rail-pill muted" href="#journal">추출 기록</a>
        </div>
      </section>

      ${todos.length ? `<section class="todos" aria-label="오늘 챙길 것"><ul>${todos.join('')}</ul></section>` : ''}

      <section class="hero-card" data-tone="${toneOf(r)}" aria-label="고른 레시피">
        <div class="hero-main">
          <div class="hero-head">
            <div class="hero-title-group">
              <h2>${esc(r.title)}</h2>
              <div class="hero-tags"><span class="hero-tag">${esc(r.tag)}</span></div>
            </div>
            ${more('#' + r.slug, '자세히')}
          </div>
          ${screens.beanBar(r)}
          ${facts(r, false)}
          ${compareControl(r)}
          ${curve(r, cmp)}
          <button type="button" class="btn main" data-ble-brew="${r.slug}">바로 추출</button>
          ${screens.quickBox(r)}
          <div class="sub-actions">
            <a href="#schedule?recipe=${r.slug}">예약 추출</a>
            <a href="#ai?dial=${r.slug}">AI 맛 조정</a>
            <button type="button" data-demo="${r.slug}">추출 미리 보기</button>
            ${!isCustom(r) ? (linked(r) ? `<a href="${esc(links[r.slug].url)}" target="_blank" rel="noopener">xBloom 앱 ↗</a>` : `<a href="#account-${r.slug}">계정 등록</a>`) : ''}
          </div>
        </div>
        <div class="hero-media">
          <img id="hero-visual" src="${heroImg}" alt="xBloom Studio 스튜디오 사진" width="960" height="720">
          <div class="hero-caption">
            <div>
              <strong>${bleState.connected ? esc(bleState.deviceName || 'xBloom Studio') : 'xBloom Studio'}</strong>
              <small id="hero-sched-text">${sched ? `${esc(sched.time)} · ${esc(sched.title)} 예약됨` : bleState.connected ? '블루투스 연결됨 · 바로 추출 가능' : '아이폰 Bluefy로 바로 추출 · 예약'}</small>
            </div>
            <a class="chip" href="#kiosk">거치</a>
          </div>
        </div>
      </section>

      <section class="block all">
        <div class="title">
          <h2>레시피 ${filteredRecipes.length}종</h2>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <div class="seg" role="tablist" aria-label="레시피 분류">
              <button type="button" class="seg-btn" data-list-filter="all" aria-pressed="${listFilter === 'all'}">전체 ${recipes.length}</button>
              <button type="button" class="seg-btn" data-list-filter="core" aria-pressed="${listFilter === 'core'}">기본 ${coreRecipes.length}</button>
              <button type="button" class="seg-btn" data-list-filter="custom" aria-pressed="${listFilter === 'custom'}">내 계정·AI ${customRecipes.length}</button>
            </div>
            <a class="see" href="#ai?tab=import">+ 가져오기</a>
          </div>
        </div>
        ${filteredRecipes.length
          ? `<ul>${filteredRecipes.map(x => `<li><button type="button" class="recipe" data-pick="${x.slug}" data-tone="${toneOf(x)}" aria-pressed="${x.slug === r.slug}"><span><strong><i class="dot" aria-hidden="true"></i>${esc(x.title)}${isCustom(x) ? ` <span class="badge ${esc(x.source)}">${x.source === 'ai' ? 'AI' : x.source === 'shared' ? '공유' : '클라우드'}</span>` : ''}</strong>
            <span class="meta"><span>${x.config.dose}g</span><span>${x.water}ml</span><span>분쇄 ${x.config.grinderSize}</span>${!isCustom(x) ? `<span class="state ${state(x)}">${linked(x) ? '연결됨' : STATE[state(x)]}</span>` : ''}</span></span>${flow(x, maxTime, maxWater)}</button></li>`).join('')}</ul>`
          : `<p class="small soft" style="padding:18px 0">${listFilter === 'custom' && !homeQuery ? '아직 가져온 계정·AI 레시피가 없어요. <a href="#ai?tab=import">공유 링크나 AI 결과 바로 가져오기</a>' : `‘${esc(homeQuery)}’에 맞는 레시피가 없어요. <button type="button" class="link" id="reset-filter">전체 레시피 보기</button>`}</p>`}
      </section>

      <div class="side">
        ${screens.recent()}
        <div class="block order">${pours(r)}</div>
        <section class="block mine">
          <div class="title"><h2>내 xBloom</h2>${more('#account', BrewAccount.getSession() ? '로그인 유지 중' : '관리')}</div>
          <p class="small soft" style="margin-top:4px"><b>${count}</b> / ${coreRecipes.length}종 앱 연동됨</p>
          <div class="meter" aria-hidden="true">${coreRecipes.map((_, i) => `<i class="${i < count ? 'on' : ''}"></i>`).join('')}</div>
        </section>
      </div>
    </div>`;
  }

  const sheet = document.getElementById('recipe-sheet');
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 닫을 때도 올라올 때와 같은 길로 내려간다. 뒤로 가기·Esc·바깥 누르기·손잡이 끌기 모두 여기로 모인다.
  function closeSheet(viaBack = false) {
    if (!sheet.open || sheet.dataset.phase === 'closing') return;
    if (!viaBack && history.state && history.state.sheet) { history.back(); return; }
    if (calm()) { sheet.close(); return; }
    sheet.dataset.phase = 'closing';
    let done = false;
    const finish = () => { if (done) return; done = true; sheet.close(); delete sheet.dataset.phase; sheet.style.transform = ''; };
    sheet.addEventListener('animationend', finish, { once: true });
    setTimeout(finish, 320); // 움직임이 돌지 않는 브라우저에서도 닫히게
  }
  function openSheet() {
    delete sheet.dataset.phase; sheet.style.transform = '';
    sheet.showModal();
    if (!(history.state && history.state.sheet)) history.pushState({ sheet: true }, '');
  }
  sheet.addEventListener('click', event => {
    if (event.target.closest('[data-dismiss]') || event.target === sheet) { event.preventDefault(); closeSheet(); }
    else if (event.target.closest('a')) { if (history.state && history.state.sheet) history.replaceState(null, ''); sheet.close(); }
  });
  sheet.addEventListener('cancel', event => { event.preventDefault(); closeSheet(); });
  addEventListener('popstate', () => { if (sheet.open) closeSheet(true); });
  {
    let startY = null, dy = 0;
    sheet.addEventListener('pointerdown', e => { if (e.target.closest('.grabber') || (sheet.scrollTop === 0 && e.target.closest('.sheet-head'))) { startY = e.clientY; dy = 0; sheet.setPointerCapture(e.pointerId); } });
    sheet.addEventListener('pointermove', e => { if (startY === null) return; dy = Math.max(0, e.clientY - startY); sheet.style.transform = `translateY(${dy}px)`; });
    const end = () => { if (startY === null) return; startY = null; if (dy > 90) closeSheet(); else sheet.style.transform = ''; };
    sheet.addEventListener('pointerup', end); sheet.addEventListener('pointercancel', end);
  }
  let noticeTimer;
  function notify(message) {
    const notice = document.getElementById('notice');
    notice.textContent = message;
    clearTimeout(noticeTimer);
    if (!message.endsWith('…')) noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4200); // 진행 중 안내는 결과가 나올 때까지 둔다
  }

  function pick(slug) {
    last = slug; write(LAST, slug); render();
    const btn = view.querySelector(`[data-pick="${slug}"]`);
    if (btn) btn.focus({ preventScroll: true });
    if (matchMedia('(max-width:859px)').matches) {
      const recipe = screens.tuned(findRecipe(slug));
      if (!recipe) return;
      sheet.dataset.tone = toneOf(recipe);
      sheet.querySelector('.sheet-body').innerHTML = `<div class="sheet-head"><h2 id="sheet-title"><i class="dot" aria-hidden="true"></i>${esc(recipe.title)}</h2><p class="soft">${esc(recipe.tag)}</p></div>${screens.beanBar(recipe, { pickable: false })}${facts(recipe, false)}${curve(recipe)}
        <div class="btn-row"><button type="button" class="btn main" data-ble-brew="${slug}">바로 추출</button><a class="btn subtle" href="#schedule?recipe=${slug}">예약</a></div>
        ${next(recipe, 'subtle')}${more('#' + slug, '레시피 자세히 보기')}`;
      openSheet();
    } else {
      const hero = view.querySelector('.hero-card');
      if (hero) hero.scrollIntoView({ block: 'nearest' });
    }
  }

  function action(r) {
    if (isCustom(r)) {
      return `${r.shareUrl ? openLink(r, 'subtle') : ''}<p class="small soft">${r.source === 'ai' ? 'AI 스튜디오에서 생성해 이 기기에 저장한 레시피예요.' : '내 xBloom 계정 또는 공유 링크에서 가져온 레시피예요.'}</p>
        <button type="button" class="link warn" data-delete-custom="${r.slug}">이 레시피 목록에서 삭제</button>`;
    }
    const s = state(r), rec = links[r.slug] || {}, detailText = rec.result && rec.result.detail;
    const how = '<p class="small soft">xBloom에 로그인해 계정에 있는지 먼저 확인하고, 없을 때만 새로 만들어요.</p>';
    if (s === 'verified') return next(r, 'subtle') + '<p class="small soft">계정에 저장된 값이 이 레시피와 일치해요.</p>';
    if (s === 'unverified') return next(r, 'subtle') + `<p class="small soft">링크는 연결됐지만 저장된 값은 아직 비교하지 않았어요. <a href="#account-${r.slug}">계정에서 값 확인하기</a></p>`;
    if (s === 'saved') return next(r, 'subtle') + `<p class="small soft">계정에 값이 맞게 저장됐어요. xBloom 앱의 내 레시피에서 바로 추출할 수 있어요.${detailText ? ' ' + esc(detailText) : ''}</p>`;
    if (s === 'recheck') return `<p class="warn">연결된 링크가 지금 설정과 같은지 알 수 없어요.${r.original ? ` ${r.original.water}ml 원본 링크일 수 있어요.` : ''}</p>${next(r, 'subtle')}${openLink(r, 'subtle')}${how}`;
    if (s === 'problem') return `<p class="warn"><b>${LABELS[rec.result.status]}</b>${detailText ? `<br>${esc(detailText)}` : ''}</p>${next(r, 'subtle')}${how}`;
    return next(r, 'subtle') + how;
  }

  function pours(r) {
    const steps = timeline(r.config.pourList);
    return `<section><h2>푸어 순서</h2><ol class="pours">${r.config.pourList.map((p, i) => {
      const shake = [p.isEnableVibrationBefore === 1 && '전', p.isEnableVibrationAfter === 1 && '후'].filter(Boolean);
      return `<li class="pour" data-pour="${i}"><span class="no">${i + 1}차<small>${clock(steps[i].start)}</small></span><strong>${p.volume}ml</strong>
        <div class="rest"><div class="meta"><span>${p.temperature}°C</span><span>${p.flowRate.toFixed(1)}ml/s</span><span>${PATTERN[p.pattern]}</span>${shake.length ? `<span>푸어 ${shake.join('·')} 진동</span>` : ''}</div>
        ${seconds(steps[i].pour)} 붓고 ${p.pausing ? `${p.pausing}초 쉬기` : '끝'}</div></li>`;
    }).join('')}</ol><p class="small soft">시각은 물량과 유속으로 계산한 예상이에요. 분쇄, 가열, 마지막 배수는 빠져 있어요.</p></section>`;
  }

  function detail(baseRecipe) {
    const r = scaleRecipe(screens.tuned(baseRecipe), detailScale);
    const done = brewed[baseRecipe.slug] === baseRecipe.fingerprint;
    const cmp = compareSlug && compareSlug !== baseRecipe.slug ? findRecipe(compareSlug) : null;
    return `<header class="band" data-tone="${toneOf(baseRecipe)}"><div class="in"><a class="back" href="#">레시피 대시보드</a>
        <div class="detail"><div><h1 tabindex="-1">${esc(baseRecipe.title)}</h1><p>${esc(baseRecipe.tag)}${detailScale !== 1 ? ` · ×${detailScale} 배율 적용` : ''}</p>${facts(r)}</div>
        <div>${compareControl(baseRecipe)}${curve(r, cmp)}</div></div></div></header>
      <div class="in body">
        <div class="do">
          <div class="block stack">
            ${screens.beanBar(r, { pickLink: true })}
            <button type="button" class="btn main" data-ble-brew="${baseRecipe.slug}">바로 추출</button>
            <div class="btn-row">
              <a class="btn subtle" href="#schedule?recipe=${baseRecipe.slug}">예약</a>
              <button type="button" class="btn subtle" data-demo="${baseRecipe.slug}">추출 미리 보기</button>
            </div>
            <div class="scaler">
              <span class="small soft">용량 스케일러</span>
              <div class="seg" role="group" aria-label="레시피 배율">
                ${[0.75, 1, 1.25].map(f => `<button type="button" class="seg-btn" data-scale="${f}" aria-pressed="${detailScale === f}">×${f}</button>`).join('')}
              </div>
            </div>
            <div class="sub-actions"><a href="#ai?dial=${baseRecipe.slug}">AI 맛 피드백으로 미세조정 →</a></div>
          </div>
          <div class="block stack">
            ${state(baseRecipe) === 'none' ? '' : stateLabel(baseRecipe)}
            ${action(baseRecipe)}
            ${linked(baseRecipe) ? screens.xbrwOpen(baseRecipe, isCustom(baseRecipe) ? baseRecipe.shareUrl : links[baseRecipe.slug].url) : ''}
            ${(baseRecipe.notes || []).map(n => `<p class="note">${esc(n)}</p>`).join('')}
          </div>
          ${machine.slotBox(r)}
        </div>
        ${screens.versionBox(baseRecipe)}
        <div class="block">
          ${pours(r)}
          <div style="margin-top:20px">
            <label class="check"><input type="checkbox" id="brewed" ${done ? 'checked' : ''}>머신에서 추출까지 확인했어요</label>
            ${baseRecipe.original ? `<details><summary>${baseRecipe.original.water}ml 원본과 달라진 점</summary><div class="stack"><p>${esc(baseRecipe.original.reason)}</p>
              <p>원본 푸어 ${baseRecipe.original.config.pourList.map(p => p.volume).join(', ')}ml<br>조정안 푸어 ${baseRecipe.config.pourList.map(p => p.volume).join(', ')}ml</p>
              ${preview ? '' : `<a class="link" href="configs/${baseRecipe.slug}-original.json" download>원본 JSON</a>`}</div></details>` : ''}
            ${preview ? '' : '<button type="button" class="link" id="share">레시피 페이지 공유</button>'}
          </div>
        </div>
      </div>`;
  }

  // 주소에 붙은 값은 화면을 옮길 때 한 번만 읽는다. 다시 그릴 때마다 읽으면 사용자가 고른 값이 되돌아간다.
  function readParams() {
    const { name, params } = parseRoute();
    screens.enter({ name, params });
    if (name !== 'machine') machine.leave();
    if (name === 'ai') {
      if (['create', 'import', 'dialin'].includes(params.tab)) aiTab = params.tab;
      if (findRecipe(params.dial)) { aiTab = 'dialin'; dialSlug = params.dial; dialResult = dialIn(); }
    }
    if (name === 'schedule' && findRecipe(params.recipe)) schedSlug = params.recipe;
    else if (name === 'schedule' && params.auto === '1' && findRecipe(last)) schedSlug = last;
  }

  // ---- AI에 묻기. 아이폰은 진짜 링크를 직접 눌렀을 때만 AI 앱을 연다. window.open 으로는 열리지 않는다 ----
  const askText = kind => kind === 'bean' ? AI.buildBeanPrompt(aiBean) : screens.askText(kind);
  const askFiles = kind => kind === 'bean' ? [] : screens.askFiles(kind);
  const canSend = files => { try { return Boolean(files.length && navigator.canShare && navigator.canShare({ files })); } catch { return false; } };
  function askButtons(kind) {
    const files = askFiles(kind), send = canSend(files);
    return `${send ? `<button type="button" class="btn main" data-ask-share="${kind}">캡처 ${files.length}장과 질문 함께 보내기</button>
      <p class="small soft">공유창에서 Claude, ChatGPT, Gemini 중 하나를 고르세요. 질문이 비어 있으면 붙여 넣으세요.</p>` : ''}
      <p class="small soft">${send ? '질문만 보내려면 아래에서 앱을 고르세요. ' : files.length ? '캡처는 AI 화면에서 직접 붙여 주세요. ' : ''}누르면 AI 앱이 열리고 질문이 채워져요. 비어 있으면 붙여 넣으세요. 질문은 늘 함께 복사돼요.</p>
      <div class="ai-app-row">${AI.APPS.map(a => `<a class="btn subtle" href="${a.url}" rel="noopener" data-ask-app="${a.key}" data-ask="${kind}">${a.name}</a>`).join('')}</div>
      <div class="btn-row">${navigator.share && !send ? `<button type="button" class="btn subtle" data-ask-share="${kind}">공유로 앱에 보내기</button>` : ''}<button type="button" class="btn subtle" data-ask-copy="${kind}">질문만 복사</button></div>`;
  }
  // 앱으로 넘어가기 전에 끝나야 해서 먼저 바로 끝나는 방식으로 복사한다.
  function copyNow(text) {
    const box = document.createElement('textarea'), was = document.activeElement;
    box.value = text; box.readOnly = true; box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    (document.querySelector('dialog[open]') || document.body).append(box);
    box.select(); box.setSelectionRange(0, text.length);
    let done = false;
    try { done = document.execCommand('copy'); } catch {}
    box.remove(); if (was && was.focus) was.focus({ preventScroll: true });
    if (done) return Promise.resolve(true);
    return navigator.clipboard ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
  }
  function openAi(a) {
    const text = askText(a.dataset.ask), { app, href, filled } = AI.askLink(a.dataset.askApp, text);
    a.href = href;
    // 아이폰의 새 탭은 앱으로 넘기지 않는다. 다만 추출이나 예약이 걸려 있으면 이 화면을 떠나지 않게 새 탭으로 연다.
    a.target = BLE.detectEnvironment().isIOS && !bleState.schedule && !bleState.uploading && !screens.running() ? '' : '_blank';
    copyNow(text).then(ok => notify(!ok ? '복사가 막혔어요. ‘질문만 복사’를 눌러 주세요' : filled ? `${app.name}에 질문을 채웠어요. 비어 있으면 붙여 넣으세요` : `질문을 복사했어요. ${app.name}에 붙여 넣으세요`));
  }

  function aiStudioPage() {
    const recipes = allRecipes();
    const promptText = AI.buildBeanPrompt(aiBean);
    const dialBase = findRecipe(dialSlug) || recipes[0];
    if (aiTab === 'dialin') dialResult = dialIn();

    return `<header class="band plain"><div class="in">
        <div class="top-bar"><h1 tabindex="-1">AI 스튜디오</h1>${skinSwitcher('mobile-skin')}</div>
        <p class="soft">Claude · ChatGPT · Gemini와 원클릭으로 연결해 새 레시피를 만들고, AI 응답이나 xBloom 공유 링크를 대시보드에 바로 가져오세요.</p>
      </div></header>
      <div class="in hub-grid">
        <div class="seg full" role="tablist" aria-label="AI 기능 선택">
          <button type="button" class="seg-btn" data-ai-tab="create" aria-pressed="${aiTab === 'create'}">원두로 만들기</button>
          <button type="button" class="seg-btn" data-ai-tab="import" aria-pressed="${aiTab === 'import'}">가져오기</button>
          <button type="button" class="seg-btn" data-ai-tab="dialin" aria-pressed="${aiTab === 'dialin'}">맛 조정</button>
        </div>

        ${aiTab === 'create' ? `
          <div class="hub-2col">
            <section class="block stack">
              <div class="title"><h2>내 원두로 xBloom 레시피 만들기</h2></div>
              <form id="ai-bean-form" class="form-grid">
                <div><label for="ai-bean-name">원두 / 로스터리 이름</label><input class="field" id="ai-bean-name" placeholder="예: 모모스 에티오피아 게이샤" value="${esc(aiBean.bean)}"></div>
                <div class="form-row-3">
                  <div><label for="ai-roast">배전도</label><select id="ai-roast">${['라이트', '미디엄-라이트', '미디엄', '미디엄-다크'].map(v => `<option ${aiBean.roast === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
                  <div><label for="ai-process">가공 방식</label><select id="ai-process">${['워시드', '내추럴', '허니', '무산소 발효', '디카페인'].map(v => `<option ${aiBean.process === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
                  <div><label for="ai-style">추출 방식</label><select id="ai-style"><option value="HOT" ${aiBean.style === 'HOT' ? 'selected' : ''}>HOT</option><option value="ICE" ${aiBean.style === 'ICE' ? 'selected' : ''}>ICE</option></select></div>
                </div>
                <div class="form-row-2">
                  <div><label for="ai-dose">원두량 (g)</label><input class="field" id="ai-dose" type="number" min="10" max="20" step="0.5" value="${aiBean.dose}"></div>
                  <div><label for="ai-goal">원하는 컵 노트</label><input class="field" id="ai-goal" placeholder="예: 달콤하고 클린한 마무리" value="${esc(aiBean.goal)}"></div>
                </div>
              </form>
              ${askButtons('bean')}
              <p class="small soft">받은 답을 복사해 <strong>가져오기</strong>에 붙여 넣으면 바로 추출할 수 있어요. 원두 목록까지 Claude에서 관리하려면 <a class="link" href="${esc(AI.CLAUDE_ARTIFACT)}">내 원두 레시피 페이지</a>를 여세요.</p>
            </section>
            <section class="block stack">
              <div class="title"><h2>생성된 AI 프롬프트 미리보기</h2></div>
              <pre class="code-box" id="ai-prompt-preview">${esc(promptText)}</pre>
            </section>
          </div>
        ` : aiTab === 'import' ? `
          <div class="hub-2col">
            <section class="block stack">
              <div class="title"><h2>xBloom 공유 링크로 바로 가져오기</h2><span class="badge shared">로그인 불필요</span></div>
              <p class="small soft">xBloom 앱이나 다른 사람에게 받은 <code>share-h5.xbloom.com/?id=...</code> 주소를 넣으면 서버에서 레시피 상세 값을 바로 불러와 대시보드에 추가합니다.</p>
              <form id="share-import-form" class="form-grid">
                <div><label for="share-import-url">공유 링크</label><input class="field" id="share-import-url" placeholder="https://share-h5.xbloom.com/?id=..." autocapitalize="off" autocomplete="off"></div>
                <button type="submit" class="btn main" ${shareImporting ? 'disabled' : ''}>${shareImporting ? '레시피 불러오는 중…' : '공유 레시피 불러오기'}</button>
                <div class="btn-row">
                  <a class="btn subtle" href="#account">내 계정 불러오기</a>
                  <a class="btn subtle" href="#community">커뮤니티 찾기</a>
                </div>
                <p id="share-import-status" class="small ${shareImportMsg.includes('실패') || shareImportMsg.includes('형식') ? 'warn' : 'soft'}" role="alert">${esc(shareImportMsg)}</p>
              </form>
            </section>

            <section class="block stack">
              <div class="title"><h2>AI 응답(JSON) 바로 붙여넣기</h2><span class="badge ai">Claude · GPT · Gemini</span></div>
              <p class="small soft">AI가 만들어 준 JSON 코드블록이나 <code>xBloom-bleUI</code> 레시피 JSON을 그대로 붙여 넣으세요. 마크다운 설명이 섞여 있어도 자동으로 JSON만 추출합니다.</p>
              <button type="button" class="btn main" id="ai-paste-clip">클립보드에서 바로 가져오기</button>
              <label for="ai-json-input">또는 직접 붙여넣기</label>
              <textarea id="ai-json-input" placeholder='{"title":"에티오피아 게이샤","config":{...}}'></textarea>
              <div class="btn-row">
                <button type="button" class="btn subtle" id="ai-parse-btn">미리보기 확인</button>
              </div>
              <p id="ai-import-err" class="small warn" role="alert"></p>
            </section>
          </div>

          ${aiPreviewRecipe ? `<section class="block stack" aria-label="가져온 레시피 미리보기">
            <div class="title"><h2>미리보기: ${esc(aiPreviewRecipe.title)}</h2><span class="badge ${esc(aiPreviewRecipe.source)}">${esc(aiPreviewRecipe.tag)}</span></div>
            ${facts(aiPreviewRecipe)}
            ${curve(aiPreviewRecipe)}
            <div class="btn-row">
              <button type="button" class="btn main" id="ai-save-preview">대시보드에 저장</button>
              <button type="button" class="btn subtle" id="ai-save-brew">저장 후 바로 추출</button>
              <button type="button" class="btn subtle" id="ai-save-schedule">저장 후 예약 설정</button>
            </div>
          </section>` : ''}
        ` : `
          <div class="hub-2col">
            <section class="block stack">
              <div class="title"><h2>방금 내린 커피 맛 피드백</h2><span class="badge ai">즉시 계산</span></div>
              <div>
                <label for="dial-recipe">조정할 레시피</label>
                <select id="dial-recipe">${recipes.map(x => `<option value="${x.slug}" ${x.slug === dialBase.slug ? 'selected' : ''}>${esc(x.title)} (${x.config.dose}g / ${x.water}ml / 분쇄 ${x.config.grinderSize})</option>`).join('')}</select>
              </div>
              <div>
                <label>어떤 맛이 아쉬웠나요?</label>
                <div class="taste-grid">
                  ${AI.TASTES.map(t => `<button type="button" class="taste-btn" data-dial-taste="${t.key}" aria-pressed="${dialTaste === t.key}"><strong>${esc(t.label)}</strong><small>${esc(t.summary)}</small></button>`).join('')}
                </div>
              </div>
              <div class="btn-row">
                <button type="button" class="btn subtle" id="ai-copy-consult">Claude · GPT 정밀 상담 프롬프트 복사</button>
              </div>
            </section>

            ${dialResult ? `<section class="block stack">
              <div class="title"><h2>${dialResult.stop ? '지금 값' : '다음 잔'}: ${esc(dialResult.recipe.title)}</h2></div>
              <p class="note">${esc(dialResult.reason)}</p>
              ${facts(dialResult.recipe)}
              ${curve(dialResult.recipe, dialBase)}
              <div class="btn-row">
                ${dialResult.stop ? '<a class="btn main" href="#community">다른 레시피 찾기</a>' : ''}
                ${dialResult.stop ? '' : `<button type="button" class="btn main" id="dial-save-btn">${dialResult.fresh ? '새 레시피로 저장' : '이 버전으로 정하기'}</button>
                <button type="button" class="btn subtle" id="dial-brew-btn">저장 후 바로 추출</button>`}
              </div>
            </section>` : ''}
          </div>
        `}
      </div>`;
  }

  const schedRecipe = () => screens.tuned(findRecipe(schedSlug) || coreRecipes[0]);
  function schedPlan() {
    const opts = { days: schedDays, weekdays: schedRepeat === 'weekdays' };
    if (schedGoal !== 'finish') { const ts = BLE.nextScheduleTimestamp(schedTime, new Date(), opts); return ts && { ts }; }
    const need = total(schedRecipe()), extra = screens.overhead();
    // 지금부터 내려도 늦는 시각은 다음 날로 넘긴다.
    const finish = BLE.nextScheduleTimestamp(schedTime, new Date(Date.now() + (need + extra.seconds + 100) * 1000), opts);
    return finish && { ts: BrewJournal.startFor(finish, need, extra.seconds), finish, extra };
  }
  const hhmm = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  function schedWhen() {
    const p = schedPlan();
    if (!p) return '시각을 골라 주세요';
    if (!p.finish) return `${whenText(p.ts)}에 추출을 시작해요`;
    return `${whenText(p.finish)}쯤 다 내려지도록 ${hhmm(p.ts)}에 시작해요. 분쇄와 가열, 남은 물이 내려가는 시간은 ${p.extra.measured ? `지난 ${p.extra.measured}잔을 잰 값(${seconds(p.extra.seconds)})이에요` : '아직 90초로 어림했어요. 두 잔을 끝까지 기록하면 잰 값으로 바꿔요'}.`;
  }

  function schedulePage(params) {
    const recipes = allRecipes();
    const r = schedRecipe();
    const env = BLE.detectEnvironment();
    const active = bleState.schedule;
    const baseUrl = location.origin === 'null' ? 'https://daily-jh.github.io/brew-recipes/' : `${location.origin}${location.pathname}`;
    // 레시피를 넣지 않아 마지막에 고른 레시피로 열린다. 레시피를 바꿔도 단축어를 다시 만들지 않는다.
    const bluefyHref = BLE.buildBluefyUrl(`${baseUrl}#schedule?auto=1`);
    const bluefyCurrent = BLE.buildBluefyUrl(location.href);
    const log = bleLog.length ? `<ul class="log-list">${bleLog.map(item => `<li><span><strong>${esc(item.text)}</strong></span><small class="soft">${esc(new Date(item.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))}</small></li>`).join('')}</ul><button type="button" class="link small" id="clear-log">기록 지우기</button>`
      : '<p class="small soft">예약을 걸거나 추출하면 시간과 결과가 여기에 남아요.</p>';
    const quick = [['30', '30분 뒤'], ['60', '1시간 뒤'], ['07:00', '아침 7시'], ['08:00', '아침 8시']];

    const form = `<form id="iphone-sched-form" class="form-grid">
        <div><label for="sched-recipe">레시피</label>
          <select id="sched-recipe">${recipes.map(x => `<option value="${x.slug}" ${x.slug === r.slug ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select>${screens.beanBar(r)}</div>
        <div><label for="sched-time">${schedGoal === 'finish' ? '다 내려질 시각' : '시작할 시각'}</label>
          <input class="field sched-time" id="sched-time" type="time" required value="${esc(schedTime)}">
          <div class="pick grid-4" style="margin-top:8px">${quick.map(([v, name]) => `<button type="button" data-sched-quick="${v}">${name}</button>`).join('')}</div></div>
        <p id="sched-when" class="note">${esc(schedWhen())}</p>
        <details data-sched-more ${schedMore ? 'open' : ''}><summary>반복, 날짜, 완성 시각</summary><div class="form-grid">
          <div class="pick" role="group" aria-label="고른 시각의 뜻">
            <button type="button" data-sched-goal="start" aria-pressed="${schedGoal === 'start'}">이때 시작</button>
            <button type="button" data-sched-goal="finish" aria-pressed="${schedGoal === 'finish'}">이때 완성</button></div>
          <div class="form-row-2">
            <div><label for="sched-repeat">반복</label><select id="sched-repeat"><option value="once" ${schedRepeat === 'once' ? 'selected' : ''}>한 번만</option><option value="daily" ${schedRepeat === 'daily' ? 'selected' : ''}>매일</option><option value="weekdays" ${schedRepeat === 'weekdays' ? 'selected' : ''}>평일</option></select></div>
            <div><label for="sched-days">날짜</label><select id="sched-days">${['가장 빠른 때', '내일', '모레'].map((t, i) => `<option value="${i}" ${schedDays === i ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
          <p class="small soft">반복 예약도 추출할 때마다 준비 확인을 다시 받아요.</p></div></details>
        <label class="check"><input type="checkbox" required> <span>물, 원두 ${r.config.dose}g, 필터, 서버${r.ice ? `, 얼음 ${r.ice}g을` : '를'} 준비했어요</span></label>
        <button type="submit" class="btn main">${env.hasWebBluetooth && !bleState.connected ? '머신 연결하고 예약하기' : '예약하기'}</button>
        <p class="small soft">충전기에 꽂고 Bluefy를 켜 두세요. 아이폰 설정의 디스플레이 및 밝기에서 자동 잠금을 ‘안 함’으로 해 두면 화면이 꺼지지 않아요.</p>
      </form>
      <details><summary>말로 예약하기</summary><form id="nl-sched-form" class="nl-bar">
        <input class="field" id="nl-sched-input" aria-label="예약할 내용" placeholder="예: 내일 아침 7시 VIA HOT">
        <button type="submit" class="btn subtle sm">채우기</button></form></details>`;

    const running = active && `<section class="countdown-hero" aria-label="진행 중인 예약">
        <span class="small" style="color:var(--band-soft)">${active.phase === 'precheck' ? '연결을 점검하고 있어요' : active.phase === 'starting' ? '추출을 시작하고 있어요' : '예약됐어요'}</span>
        <strong class="countdown-clock" id="sched-countdown">${BLE.formatCountdown(active.targetTs - Date.now())}</strong>
        <p><strong>${esc(active.title)}</strong>, ${esc(whenText(active.targetTs))}${active.repeat === 'once' ? '' : ` (${REPEAT[active.repeat]})`}</p>
        ${active.ready ? '' : `<p><b>준비 확인이 필요해요.</b> 물, 새 필터, 원두${active.ice ? `, 얼음 ${active.ice}g을` : '를'} 채우고 눌러 주세요. 확인이 없으면 추출하지 않아요.</p>
        <button type="button" class="btn main" style="background:var(--band-water);border-color:var(--band-water);color:#0b1a20" data-sched-ready>준비를 마쳤어요</button>`}
        <p class="small" style="color:var(--band-soft)">그때까지 Bluefy를 켜 두세요. 다른 앱으로 넘어가면 추출하지 못할 수 있어요.</p>
        <div class="btn-row">
          <button type="button" class="btn main" style="background:#fff;border-color:#fff;color:#111" data-open-night>어두운 시계 화면</button>
          <button type="button" class="btn danger" data-sched-cancel>예약 취소</button>
        </div>
      </section>`;

    const main = schedMode === 'iphone' ? `${running || ''}
        <section class="block stack">${active ? `<details data-sched-edit ${schedEdit ? 'open' : ''}><summary>다른 시각으로 바꾸기</summary>${form}</details>` : form}</section>`
      : schedMode === 'shortcut' ? `<section class="block stack">
          <h2>아이폰을 꺼 두고 자고 싶을 때</h2>
          <p>아침 그 시각에 추출 화면이 저절로 열려요. 버튼 한 번만 누르면 내리기 시작해요.</p>
          <a class="btn main" href="shortcuts://" data-shortcut="${esc(bluefyHref)}">주소 복사하고 단축어 열기</a>
          <ol class="read-steps">
            <li>단축어 앱에서 <strong>자동화</strong>, <strong>+</strong>, <strong>특정 시간</strong>을 차례로 누르고 시각을 정해요.</li>
            <li><strong>즉시 실행</strong>을 고르고 <strong>URL 열기</strong>를 넣어요.</li>
            <li>복사된 주소를 붙여 넣고 저장해요.</li></ol>
          <p class="small soft">처음 한 번만 하면 돼요. 레시피는 이 홈페이지에서 마지막에 고른 것으로 열려요. 아이폰이 잠겨 있으면 잠금을 풀어야 열려요.</p>
          <div class="sub-actions"><button type="button" data-copy-text="${esc(bluefyHref)}">주소만 다시 복사</button><a href="${esc(bluefyHref)}">지금 열어 보기</a></div>
        </section>`
      : `<section class="block stack">
          <h2>PC로 예약하기</h2>
          <p class="small soft">머신 옆에 PC가 켜져 있으면 bleUI 2.5.0의 예약을 쓸 수 있어요. 아이폰과 PC가 같은 와이파이에 있어야 해요.</p>
          <div><label for="bleui-recipe">레시피</label>
            <select id="bleui-recipe">${coreRecipes.map(x => `<option value="${x.slug}" ${x.slug === r.slug ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div>
          <div id="schedule-legacy-mount" class="stack"></div>
        </section>`;

    return `<header class="band plain"><div class="in">
        <div class="top-bar"><h1 tabindex="-1">예약 추출</h1>${skinSwitcher('mobile-skin')}</div>
      </div></header>
      <div class="in hub-grid">
        ${params.auto === '1' ? `<section class="countdown-hero" role="region" aria-label="바로 추출">
          <span class="small" style="color:var(--band-soft)">커피 내릴 시간이에요</span>
          <h2 style="font-size:24px">${esc(r.title)}</h2>
          <p class="small" style="color:var(--band-soft)">물, 원두 ${r.config.dose}g, 필터, 서버${r.ice ? `, 얼음 ${r.ice}g을` : '를'} 확인하고 눌러 주세요.</p>
          <button type="button" class="btn main" style="background:var(--band-water);border-color:var(--band-water);color:#0b1a20" data-ble-brew="${r.slug}">연결하고 추출 시작</button>
        </section>` : ''}

        ${env.hasWebBluetooth && !bleState.connected && !bleState.lastError ? '' : `<section class="status-banner" aria-label="블루투스 연결 상태">
          <div class="status-banner-info"><span id="sched-ble-chip">${bleBadgeHtml()}</span>
            ${bleState.lastError || !env.hasWebBluetooth ? `<p class="small soft">${esc(bleState.lastError || env.hint)}</p>` : ''}</div>
          <div class="status-banner-actions">
            ${env.isSafari ? `<a class="btn main sm" href="${esc(bluefyCurrent)}">Bluefy에서 열기</a>` : ''}
            ${env.hasWebBluetooth ? (bleState.connected ? '<button type="button" class="btn subtle sm" data-ble-query>새로고침</button><button type="button" class="btn danger sm" data-ble-stop>비상 정지</button>'
              : `<button type="button" class="btn subtle sm" data-ble-connect>${bleState.connecting ? '연결 중…' : '머신 연결'}</button>`) : ''}
          </div>
        </section>`}

        <div class="seg full" role="group" aria-label="예약 방식">
          <button type="button" class="seg-btn" data-sched-mode="iphone" aria-pressed="${schedMode === 'iphone'}">켜 두고 자동으로</button>
          <button type="button" class="seg-btn" data-sched-mode="shortcut" aria-pressed="${schedMode === 'shortcut'}">꺼 두고 한 번 누르기</button>
        </div>

        <div class="hub-2col"><div class="stack">${main}</div>
          <aside class="stack"><section class="block card-details"><details><summary>최근 실행 기록${bleLog.length ? ` ${bleLog.length}개` : ''}</summary><div class="stack">${log}</div></details></section>
            ${schedMode === 'bleui' ? '' : '<section class="block card-action"><button type="button" class="card-action-btn" data-sched-mode="bleui"><span><strong>PC로 예약하기</strong><small class="soft">bleUI 2.5.0 연동</small></span><span aria-hidden="true">›</span></button></section>'}</aside>
        </div>
      </div>`;
  }

  function kioskPage() {
    const recipes = allRecipes();
    const pinnedRecipes = pins.map(slug => findRecipe(slug) || recipes[0]);
    const st = bleState.telemetry;
    const weight = st && st.weightGrams !== null ? `${st.weightGrams.toFixed(1)} g` : '--.- g';
    const sched = bleState.schedule;
    const nowStr = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

    return `<div class="in hub-grid">
      <section class="kiosk-hero" aria-label="거치식 대시보드 헤더">
        <img src="img/oled-kiosk.jpg" alt="야간 거치 스튜디오 배경" width="1080" height="608">
        <div class="kiosk-top">
          <div>
            <h1 tabindex="-1" style="font-size:18px;font-weight:700;color:#b7c9c1">xBloom 거치식 대시보드 v2</h1>
            <div class="kiosk-time" id="kiosk-clock">${esc(nowStr)}</div>
          </div>
          <div class="status-banner-actions">
            ${bleState.connected
              ? `<span class="chip ok"><span class="dot"></span><span data-live="state">${esc(st ? st.stateLabel : '연결됨')}</span></span>`
              : `<button type="button" class="btn main sm" data-ble-connect>${bleState.connecting ? '연결 중…' : 'BLE 연결'}</button>`}
            <button type="button" class="btn subtle sm" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.22)" data-open-night>야간 시계 화면</button>
            <button type="button" class="btn danger sm" data-ble-stop>비상 정지</button>
          </div>
        </div>
        <div class="kiosk-metrics">
          <div class="scale-box">
            <div><span class="small" style="color:#a9b8b2;display:block">실시간 저울</span><strong id="kiosk-weight">${esc(weight)}</strong></div>
            <button type="button" class="btn sm subtle" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.2)" data-ble-tare>영점</button>
          </div>
          <div class="scale-box">
            <div><span class="small" style="color:#a9b8b2;display:block">다음 예약</span><strong>${sched ? esc(`${sched.time} · ${sched.title}`) : '예약 없음'}</strong></div>
            <a class="btn sm subtle" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.2)" href="#schedule">${sched ? '관리' : '예약 설정'}</a>
          </div>
        </div>
      </section>

      <section class="block">
        <div class="title"><h2>빠른 추출 3슬롯</h2><span class="small soft">기본 · 계정 · AI 레시피 자유 고정</span></div>
        <div class="pin-grid">
          ${pinnedRecipes.map((r, idx) => `<article class="pin-card">
            <header>
              <span class="small soft">슬롯 ${idx + 1}</span>
              <select class="compare-select" data-pin-slot="${idx}" aria-label="슬롯 ${idx + 1} 레시피 변경">
                ${recipes.map(opt => `<option value="${opt.slug}" ${opt.slug === r.slug ? 'selected' : ''}>${esc(opt.title)}</option>`).join('')}
              </select>
            </header>
            <div><strong>${esc(r.title)}</strong><p class="small soft">${r.config.dose}g · ${r.water}ml · 분쇄도 ${r.config.grinderSize}</p></div>
            <button type="button" class="btn main" data-ble-brew="${r.slug}">바로 추출</button>
          </article>`).join('')}
        </div>
      </section>

      <div class="hub-2col">
        <section class="block stack">
          <div class="title"><h2>온수 추출</h2><span class="small soft">분쇄 없이 40–95°C</span></div>
          <div>
            <label for="hot-temp">물 온도: <strong id="hot-temp-val">${hotTemp}°C</strong></label>
            <input id="hot-temp" type="range" min="40" max="95" step="1" value="${hotTemp}" style="width:100%;accent-color:var(--green)">
            <div class="water-presets" style="margin-top:8px">
              ${[75, 85, 90, 93, 95].map(t => `<button type="button" class="preset-btn" data-hot-temp="${t}" aria-pressed="${hotTemp === t}">${t}°C</button>`).join('')}
            </div>
          </div>
          <div>
            <label>물량: <strong id="hot-vol-val">${hotVol}ml</strong></label>
            <div class="water-presets">
              ${[50, 100, 150, 200, 300].map(v => `<button type="button" class="preset-btn" data-hot-vol="${v}" aria-pressed="${hotVol === v}">${v}ml</button>`).join('')}
            </div>
          </div>
          <button type="button" class="btn main" id="run-hot-water">온수 ${hotVol}ml (${hotTemp}°C) 추출</button>
        </section>

        <section class="block stack">
          <div class="title"><h2>거치 모드 화면 스킨</h2></div>
          <p class="small soft">낮에는 스튜디오·커피·포레스트, 취침 중 아이폰 충전 거치 시에는 OLED 스킨과 야간 시계 화면을 권장합니다.</p>
          ${skinSwitcher()}
          <button type="button" class="btn subtle" data-open-night>야간 OLED 시계 대기 화면 켜기</button>
        </section>
        <section class="block card-action"><a class="card-action-btn" href="#machine"><span><strong>머신 점검과 청소</strong><small class="soft">연결, 비상 정지, 예약이 되는지 차례로 시험하기</small></span><span aria-hidden="true">›</span></a></section>
      </div>
    </div>`;
  }

  const OUTCOME = {
    verified: '연결 완료 · 값 일치', unverified: '연결됨 · 설정 미검증', recheck: '재확인 필요 · 어느 버전의 링크인지 알 수 없어요',
    saved: '계정에 저장됨 · 공식 링크 없음', kept: '이미 검증된 링크를 유지했어요', outdated: '예전 설정의 결과라 연결하지 않았어요. 새 Colab에서 다시 확인해 주세요',
    invalid: '공식 xBloom 링크나 결과가 아니라 건너뛰었어요', unknown: '이 홈페이지에 없는 레시피예요',
  };

  function connect() {
    const rows = report && report.map(i => {
      const r = coreRecipes.find(x => x.slug === i.slug);
      const text = i.outcome === 'problem' ? LABELS[i.result.status] : OUTCOME[i.outcome];
      return `<li><strong>${esc(r ? r.title : i.slug)}</strong>
        ${!r ? '' : linked(r) ? `<a class="btn main" href="${esc(links[r.slug].url)}" target="_blank" rel="noopener">xBloom에서 열기</a>` : `<a class="btn" href="#${r.slug}">다음 할 일 보기</a>`}
        <p class="small soft">${esc(text)}${i.result && i.result.detail && i.outcome !== 'verified' ? `<br>${esc(i.result.detail)}` : ''}</p></li>`;
    }).join('');
    return `<header class="band plain"><div class="in"><a class="back" href="#account">연결</a><h1 tabindex="-1">${report ? '연결 결과' : '결과 연결'}</h1>${report ? '' : '<p>계정 연동이 안 될 때 Colab으로 등록하거나, 이미 가진 링크를 연결해요.</p>'}</div></header><div class="in page">
      ${report ? `<ul class="rows">${rows}</ul><h2 style="margin-bottom:16px">다른 결과 연결</h2>` : ''}
      <div class="block"><ol class="seq"><li class="stack"><h2>Colab에서 등록</h2><p class="soft">xBloom 계정으로 로그인해 ${coreRecipes.length}종을 한 번에 저장해요. 비밀번호는 Colab에서만 입력하세요. 이미 있는 레시피는 새로 만들지 않아요.</p>
        <a class="btn subtle" href="${esc(colab)}" target="_blank" rel="noopener">${coreRecipes.length}종 등록</a></li>
      <li class="stack"><h2>결과 붙여 넣기</h2><p class="soft">Colab에서 ‘결과 복사’를 누르고 돌아와 붙여 넣으세요.</p>
        <button type="button" class="btn main" id="paste">복사한 결과 붙여 넣기</button><p id="error" class="warn" role="alert"></p>
        <details id="manual"><summary>직접 붙여 넣기</summary><div class="stack"><label for="code">등록 결과</label><textarea id="code" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="여기를 길게 눌러 붙여넣기"></textarea>
        <button type="button" class="btn" id="apply">연결하기</button></div></details></li></ol></div>
      ${report ? '' : `<div class="block" style="margin-top:16px"><h2>지금 상태</h2><ul class="rows">${coreRecipes.map(r => `<li><a class="to" href="#${r.slug}">${esc(r.title)}</a>${stateLabel(r)}</li>`).join('')}</ul></div>`}
      <div class="block" style="margin-top:16px"><h2>다른 방법</h2>
      <details><summary>앱에서 복사한 링크 한 개 연결</summary><div class="stack"><div><label for="which">레시피</label>
        <select id="which">${coreRecipes.map(r => `<option value="${r.slug}">${esc(r.title)}</option>`).join('')}</select></div>
        <div><label for="url">공유 링크</label><textarea id="url" style="min-height:76px" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea></div>
        <p id="error-one" class="warn" role="alert"></p><button type="button" class="btn" id="one">이 링크 연결</button></div></details>
      <details><summary>결과 파일로 연결</summary><div><label for="file">links.json 선택</label><input type="file" id="file" accept=".json,application/json"><p id="error-file" class="warn" role="alert"></p></div></details>
      <details><summary>설정 파일 내려받기</summary>${preview
        ? '<p class="soft">미리보기에서는 파일을 내려받을 수 없어요. 배포한 홈페이지에서 쓸 수 있어요.</p>'
        : `<ul class="rows" style="margin:0">${coreRecipes.map(r => `<li><span>${esc(r.title)}</span><a class="link" href="configs/${r.slug}.json" download aria-label="${esc(r.title)} JSON 내려받기">JSON</a></li>`).join('')}
          <li><span>PC용 등록 도구와 설정</span><a class="link" href="${encodeURIComponent(zip)}" download>ZIP</a></li></ul>`}</details></div>
      <p class="small soft" style="margin-top:16px">${canStore ? '연결한 링크는 이 브라우저에만 저장돼요. Safari가 오래 쓰지 않은 저장값을 지울 수 있으니, 사라지면 등록 결과를 다시 연결하세요.' : '이 브라우저가 저장을 막고 있어 페이지를 닫으면 링크가 사라져요.'}</p></div>`;
  }

  const account = first => `<header class="band plain"><div class="in">${first ? `<a class="back" href="#${first.slug}">${esc(first.title)}</a>` : ''}<div class="top-bar"><h1 tabindex="-1">내 xBloom 계정</h1>${skinSwitcher('mobile-skin')}</div>
      <p class="soft">공유 링크로 레시피를 바로 가져오거나, xBloom 계정에 로그인해 내 계정의 다른 레시피까지 한 번에 대시보드로 불러올 수 있어요.</p></div></header>
    <div class="in page stack">
      ${screens.backupCard()}
      <section class="block stack" aria-label="공유 링크 빠른 가져오기">
        <div class="title"><h2>공유 링크로 레시피 바로 가져오기</h2><span class="badge shared">로그인 불필요</span></div>
        <form id="share-import-form" class="nl-bar">
          <input class="field" id="share-import-url" placeholder="https://share-h5.xbloom.com/?id=..." autocapitalize="off" autocomplete="off">
          <button type="submit" class="btn subtle sm" ${shareImporting ? 'disabled' : ''}>${shareImporting ? '불러오는 중…' : '바로 가져오기'}</button>
        </form>
        <p id="share-import-status" class="small ${shareImportMsg.includes('실패') || shareImportMsg.includes('형식') ? 'warn' : 'soft'}" role="alert">${esc(shareImportMsg)}</p>
      </section>
      <div class="block"><div id="account"></div></div>
      <section class="block card-action"><a class="card-action-btn" href="#connect"><span><strong>Colab 결과나 공유 링크로 연결</strong><small class="soft">로그인 없이 JSON 결과 파일 · 공유 링크 등록</small></span><span aria-hidden="true">›</span></a></section>
    </div>`;

  function save(result) { links = importText(coreRecipes, links, JSON.stringify(result), nowIso()).store; write(KEY, links); }

  function parseRoute() {
    let raw = '';
    try { raw = decodeURIComponent(location.hash.slice(1)); } catch {}
    const [pathPart, queryPart = ''] = raw.split('?');
    const params = {};
    if (queryPart) {
      for (const [k, v] of new URLSearchParams(queryPart).entries()) params[k] = v;
    }
    let name = pathPart.split(/[/=]/).filter(Boolean).at(-1) || '';
    if (name === 'journal' && params.backup) name = 'backup'; // 백업이 기록 화면 안에 있을 때의 주소
    return { name, params };
  }

  function renderNight() {
    nightOverlay.hidden = !nightMode;
    if (!nightMode) return;
    // 한 번만 만들고 글자만 바꾼다. 매초 다시 만들면 비상 정지를 누르는 순간 버튼이 사라질 수 있다.
    if (!nightOverlay.firstChild) {
      nightOverlay.innerHTML = `<div class="night-inner">
        <div class="night-date"></div><div class="night-clock"></div>
        <div class="night-status"><span id="night-ble"></span><strong id="night-sched"></strong><span id="night-left"></span></div>
        <div class="night-actions">
          <button type="button" class="btn subtle" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.2)" data-close-night>대시보드로 돌아가기</button>
          <button type="button" class="btn danger" id="night-stop" data-ble-stop>비상 정지</button>
        </div></div>`;
    }
    const now = new Date(), sched = bleState.schedule;
    const set = (selector, text) => { const n = nightOverlay.querySelector(selector); if (n.textContent !== text) n.textContent = text; };
    set('.night-date', now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }));
    set('.night-clock', now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }));
    set('#night-ble', bleState.connected ? `BLE 연결됨 · ${bleState.telemetry ? bleState.telemetry.stateLabel : '대기 중'}` : 'BLE 미연결 (추출 전 연결 필요)');
    set('#night-sched', sched ? `${sched.time} · ${sched.title}` : '');
    set('#night-left', !sched ? '활성 예약 없음 · 시계 대기 중' : sched.ready ? `남은 시간 ${BLE.formatCountdown(sched.targetTs - Date.now())}` : '준비 확인이 필요해요. 예약 화면에서 확인해 주세요');
    document.getElementById('night-stop').hidden = !bleState.connected;
    const driftX = ((now.getMinutes() % 5) - 2) * 4, driftY = ((now.getMinutes() % 3) - 1) * 4;
    nightOverlay.firstElementChild.style.transform = `translate(${driftX}px,${driftY}px)`;
  }

  function render() {
    const { name, params } = parseRoute();
    const r = findRecipe(name);
    const linking = /^account(?:-(.+))?$/.exec(name), first = linking && coreRecipes.find(x => x.slug === linking[1]);
    if (r && last !== r.slug) { last = r.slug; detailScale = 1; write(LAST, last); }

    if (linking) {
      view.innerHTML = account(first);
      BrewAccount.mount(document.getElementById('account'), {
        recipes: coreRecipes,
        first: first && first.slug,
        save,
        onImportRecipes(items) {
          const n = upsertCustomRecipes(items);
          notify(`내 계정의 레시피 ${n}종을 대시보드에 추가했어요`);
        },
      });
    } else if (r) {
      view.innerHTML = detail(r);
    } else if (name === 'ai') {
      view.innerHTML = aiStudioPage();
    } else if (name === 'schedule') {
      view.innerHTML = schedulePage(params);
      const legacyMount = document.getElementById('schedule-legacy-mount');
      if (legacyMount && window.brewSchedule) {
        const targetR = coreRecipes.find(x => x.slug === schedSlug) || coreRecipes[0];
        window.brewSchedule(legacyMount, { slug: targetR.slug, fingerprint: targetR.fingerprint, title: targetR.title, config: targetR.config, ice: targetR.ice || 0 });
      }
    } else if (name === 'kiosk') {
      view.innerHTML = kioskPage();
    } else if (name === 'machine') {
      view.innerHTML = machine.page();
    } else if (name === 'connect') {
      view.innerHTML = connect();
    } else if (name === 'beans') {
      view.innerHTML = screens.pages.beans();
    } else if (['live', 'journal', 'duel', 'monthly', 'history', 'grind', 'flavor', 'community', 'backup'].includes(name)) {
      view.innerHTML = screens.pages[name]();
    } else {
      view.innerHTML = list();
      // 고른 레시피 단추가 옆으로 밀려 안 보이면 그 줄만 옆으로 옮겨 보이게 한다(화면은 위아래로 움직이지 않는다).
      const pill = view.querySelector('.rail-pill[aria-pressed="true"]'), rail = pill && pill.parentElement;
      if (rail && rail.scrollWidth > rail.clientWidth) {
        const a = pill.getBoundingClientRect(), b = rail.getBoundingClientRect();
        if (a.left < b.left || a.right > b.right) rail.scrollLeft += (a.left - b.left) - (b.width - a.width) / 2;
      }
    }

    const tab = linking || name === 'connect' ? 'connect'
      : name === 'beans' || name === 'flavor' || name === 'community' ? 'beans'
      : name === 'ai' ? 'ai'
      : name === 'schedule' ? 'schedule'
      : name === 'kiosk' || name === 'machine' ? 'kiosk'
      : 'recipes';
    for (const a of document.querySelectorAll('[data-tab]')) {
      a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    }
    document.title = r ? `${r.title} · 지훈의 브루 레시피`
      : name === 'ai' ? 'AI 스튜디오 · 지훈의 브루 레시피'
      : name === 'schedule' ? '예약 추출 · 지훈의 브루 레시피'
      : name === 'kiosk' ? '거치 대시보드 · 지훈의 브루 레시피'
      : name === 'machine' ? '머신 점검과 청소 · 지훈의 브루 레시피'
      : name === 'live' ? `${screens.liveTitle()} · 지훈의 브루 레시피`
      : name === 'duel' ? '맛 대결 · 지훈의 브루 레시피'
      : name === 'flavor' ? '향미 노트 · 지훈의 브루 레시피'
      : name === 'grind' ? '분쇄 가이드 · 지훈의 브루 레시피'
      : name === 'monthly' ? '한 달 결산 · 지훈의 브루 레시피'
      : name === 'history' ? '평생 기록 · 지훈의 브루 레시피'
      : name === 'journal' ? '추출 기록 · 지훈의 브루 레시피'
      : name === 'backup' ? '백업 · 지훈의 브루 레시피'
      : name === 'community' ? '커뮤니티 레시피 · 지훈의 브루 레시피'
      : name === 'beans' ? '원두 · 지훈의 브루 레시피'
      : linking ? '내 xBloom 계정 · 지훈의 브루 레시피'
      : name === 'connect' ? '결과 연결 · 지훈의 브루 레시피'
      : '지훈의 브루 레시피';
    screens.after();
    renderNight();
  }

  setInterval(() => {
    const kc = document.getElementById('kiosk-clock');
    if (kc) kc.textContent = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const sc = document.getElementById('sched-countdown');
    if (sc && bleState.schedule) sc.textContent = BLE.formatCountdown(bleState.schedule.targetTs - Date.now());
    if (nightMode) renderNight();
  }, 1000);

  ble.subscribe(snap => {
    const prevConn = bleState.connected;
    const schedKey = s => s && `${s.phase} ${s.ready} ${s.targetTs}`;
    const prevSched = schedKey(bleState.schedule);
    bleState = snap;
    // 저울 값은 1초에 여러 번 온다. 바뀐 글자만 고쳐야 누르던 버튼이 사라지지 않는다.
    const badge = bleBadgeHtml();
    for (const id of ['ble-status-chip', 'sched-ble-chip']) {
      const chip = document.getElementById(id);
      if (chip && chip.dataset.html !== badge) { chip.innerHTML = badge; chip.dataset.html = badge; }
    }
    const t = snap.telemetry, grams = t && t.weightGrams !== null ? t.weightGrams.toFixed(1) : null;
    const live = { state: t ? t.stateLabel : snap.connected ? '연결됨' : '확인 전', weight: grams === null ? '--' : `${grams}g` };
    for (const el of document.querySelectorAll('[data-live]')) el.textContent = live[el.dataset.live];
    const kw = document.getElementById('kiosk-weight');
    if (kw) kw.textContent = grams === null ? '--.- g' : `${grams} g`;
    if (nightMode) renderNight();
    if (prevConn !== snap.connected || prevSched !== schedKey(snap.schedule)) {
      const { name } = parseRoute();
      if (name === 'schedule' || name === 'kiosk') render();
    }
  });

  const fail = (message, id = 'error') => { const e = document.getElementById(id); if (e) { e.textContent = message; e.scrollIntoView({ block: 'center' }); } };
  const paint = () => { readParams(); render(); scrollTo(0, 0); const h1 = view.querySelector('h1'); if (h1) h1.focus({ preventScroll: true }); };
  // 화면을 바꿀 때 앱처럼 짧게 이어 준다. 지원하지 않는 브라우저와 움직임 줄이기에서는 바로 바꾼다.
  const show = () => document.startViewTransition && !calm() ? document.startViewTransition(paint) : paint();
  function finish(store, items) { links = store; report = items; write(KEY, links); show(); }
  function apply(text, id) {
    try { const outRes = importText(coreRecipes, links, text, nowIso()); finish(outRes.store, outRes.items); } catch (e) { fail(e.message, id); }
  }
  async function paste() {
    let text;
    try { text = await navigator.clipboard.readText(); } catch {
      document.getElementById('manual').open = true;
      document.getElementById('code').focus();
      return fail('브라우저가 붙여 넣기를 허용하지 않았어요. 아래 칸을 길게 눌러 붙여 넣어 주세요.');
    }
    if (text.trim()) apply(text); else fail('복사한 내용이 없어요. Colab에서 ‘결과 복사’를 먼저 눌러 주세요.');
  }

  function mark(e) {
    const hit = e.target.closest('.curve [data-pour], .pour');
    if (!hit) return;
    for (const n of view.querySelectorAll('.curve [data-pour], .pour')) n.classList.toggle('on', n.dataset.pour === hit.dataset.pour);
    const info = hit.dataset.info || view.querySelector(`.curve [data-pour="${hit.dataset.pour}"]`)?.dataset.info;
    const readout = view.querySelector('[data-pour-readout]');
    if (info && readout) readout.textContent = info;
  }
  view.addEventListener('pointerover', mark);
  // 주소는 누르는 순간에 바로 채워야 한다. 기다리는 일이 있는 처리와 섞으면 링크가 먼저 열린다.
  document.addEventListener('click', e => { const a = e.target.closest('[data-ask-app]'); if (a) openAi(a); });
  document.addEventListener('click', e => {
    const d = e.target.closest('summary')?.parentElement; if (!d) return;
    if ('schedMore' in d.dataset) schedMore = !d.open;
    if ('schedEdit' in d.dataset) schedEdit = !d.open;
  });
  // 단축어 앱도 진짜 링크로만 열린다. 넘어가기 전에 주소를 복사해 둔다.
  document.addEventListener('click', e => { const a = e.target.closest('[data-shortcut]'); if (a) copyNow(a.dataset.shortcut).then(ok => notify(ok ? '주소를 복사했어요. 단축어 앱에 붙여 넣어 주세요' : '복사가 막혔어요. ‘주소만 다시 복사’를 눌러 주세요')); });

  async function handleBleConnect() {
    try {
      const dev = await ble.connect();
      addLog('connect', `${dev} 연결됨`);
      notify(`${dev}에 연결했어요`);
      render();
    } catch (err) {
      notify(err.message || '블루투스 연결에 실패했어요');
      render();
    }
  }

  const UNCONFIRMED = '시작 명령은 보냈지만 머신의 답이 없어요. 머신을 확인해 주세요';

  // blind 는 맛 대결에서 이름 대신 쓰는 말('컵 1')이다. 이름이 화면, 알림, 실행 기록 어디에도 나오지 않게 한다.
  async function handleBleBrew(slug, blind = '') {
    const target = shown(slug);
    if (!target) return false;
    if (screens.running()) { location.hash = '#live'; notify('이미 커피를 내리고 있어요'); return false; }
    const title = blind || target.title;
    try {
      if (!bleState.connected) await ble.connect();
      notify(`${title} 레시피를 머신으로 보내고 있어요…`);
      const { confirmed } = await ble.sendBrew(target.config);
      addLog('brew', `${title} 추출 ${confirmed ? '시작' : '명령 전송, 시작 여부 미확인'}${blind ? '' : ` (${target.water}ml)`}`);
      notify(confirmed ? `${title} 추출을 시작했어요` : UNCONFIRMED);
      screens.begin(target, { blind });
      return true;
    } catch (err) {
      addLog('error', `${title} 실패: ${err.message}`);
      notify(err.message || '추출 시작에 실패했어요');
      return false;
    }
  }

  document.addEventListener('click', async e => {
    const skinBtn = e.target.closest('[data-set-skin]');
    if (skinBtn) { applySkin(skinBtn.dataset.setSkin); notify(`${skinBtn.textContent} 스킨으로 바꿨어요`); return; }
    if (e.target.closest('[data-ble-connect]')) { await handleBleConnect(); return; }
    if (e.target.closest('[data-ble-stop]')) {
      try { await ble.emergencyStop(); addLog('stop', '비상 정지 명령 전송'); notify('비상 정지 명령을 보냈어요'); screens.stopped(); }
      catch (err) { addLog('error', '비상 정지 명령 전달 실패'); notify(err.message || '정지 명령을 보내지 못했어요'); }
      return;
    }
    if (e.target.closest('[data-ble-tare]')) {
      try { await ble.tare(); notify('저울 영점을 맞췄어요'); } catch (err) { notify(err.message); }
      return;
    }
    if (e.target.closest('[data-ble-query]')) {
      try { await ble.queryStatus(); notify('머신 상태를 다시 확인했어요'); } catch (err) { notify(err.message); }
      return;
    }
    const brewBtn = e.target.closest('[data-ble-brew]');
    if (brewBtn) { if (sheet.open) sheet.close(); await handleBleBrew(brewBtn.dataset.bleBrew); return; }
    if (e.target.closest('[data-open-night]')) { nightMode = true; ble.keepAwake(true); renderNight(); return; }
    if (e.target.closest('[data-close-night]')) { nightMode = false; if (!bleState.schedule) ble.keepAwake(false); renderNight(); return; }
    if (e.target.closest('[data-sched-cancel]')) { const stopping = ble.stopSchedule(); addLog('cancel', '예약 추출 취소됨'); notify('예약을 취소했어요'); render(); try { await stopping; } catch (err) { notify(err.message); } return; }
    if (e.target.closest('[data-sched-ready]')) { ble.confirmReady(); addLog('schedule', '준비 확인함'); notify('준비를 확인했어요. 예약한 시각에 추출해요'); render(); return; }
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      try { await navigator.clipboard.writeText(copyBtn.dataset.copyText); notify('복사했어요'); }
      catch { notify('주소를 길게 눌러 직접 복사해 주세요'); }
      return;
    }
    const foundBox = document.getElementById('found');
    if (foundBox && !foundBox.hidden && !e.target.closest('#search')) foundBox.hidden = true;
  });

  view.addEventListener('click', async e => {
    mark(e);
    if (await screens.click(e) || await machine.click(e)) return;
    const row = e.target.closest('[data-pick]');
    if (row) { pick(row.dataset.pick); return; }
    const filterBtn = e.target.closest('[data-list-filter]');
    if (filterBtn) { listFilter = filterBtn.dataset.listFilter; render(); return; }
    const scaleBtn = e.target.closest('[data-scale]');
    if (scaleBtn) { detailScale = Number(scaleBtn.dataset.scale); render(); return; }
    const goalBtn = e.target.closest('[data-sched-goal]');
    if (goalBtn) { schedGoal = goalBtn.dataset.schedGoal; schedMore = true; render(); return; }
    const quickBtn = e.target.closest('[data-sched-quick]');
    if (quickBtn) {
      const v = quickBtn.dataset.schedQuick;
      schedTime = v.includes(':') ? v : hhmm(Date.now() + Number(v) * 60000); schedDays = 0;
      document.getElementById('sched-time').value = schedTime; document.getElementById('sched-days').value = '0';
      document.getElementById('sched-when').textContent = schedWhen(); return;
    }
    const modeBtn = e.target.closest('[data-sched-mode]');
    if (modeBtn) { schedMode = modeBtn.dataset.schedMode; render(); return; }
    const aiTabBtn = e.target.closest('[data-ai-tab]');
    if (aiTabBtn) { aiTab = aiTabBtn.dataset.aiTab; render(); return; }
    const dialTasteBtn = e.target.closest('[data-dial-taste]');
    if (dialTasteBtn) {
      dialTaste = dialTasteBtn.dataset.dialTaste;
      dialResult = dialIn();
      render();
      return;
    }
    if (e.target.closest('[data-ask-app]')) return; // 아래의 따로 둔 처리에서 한다
    const askShare = e.target.closest('[data-ask-share]');
    if (askShare) {
      const text = askText(askShare.dataset.askShare), files = askFiles(askShare.dataset.askShare);
      copyNow(text); // 사진을 받으면 글을 버리는 앱이 있어 붙여 넣을 수 있게 둔다
      try { await navigator.share(canSend(files) ? { text, files } : { text }); }
      catch (err) { if (err.name !== 'AbortError') notify('보내지 못했어요. 요청을 복사해 붙여 넣어 주세요'); }
      return;
    }
    const askCopy = e.target.closest('[data-ask-copy]');
    if (askCopy) { notify(await copyNow(askText(askCopy.dataset.askCopy)) ? '요청을 복사했어요. AI 앱에 붙여 넣어 주세요' : '복사가 막혔어요. 요청 글을 길게 눌러 복사해 주세요'); return; }
    if (e.target.id === 'ai-paste-clip') {
      try {
        const text = await navigator.clipboard.readText();
        aiPreviewRecipe = AI.parseRecipeInput(text, { source: 'ai' });
        notify(`‘${aiPreviewRecipe.title}’ 레시피를 읽었어요`);
        render();
      } catch (err) {
        fail(err.message || '클립보드에서 레시피 JSON을 읽지 못했어요.', 'ai-import-err');
      }
      return;
    }
    if (e.target.id === 'ai-parse-btn') {
      try {
        aiPreviewRecipe = AI.parseRecipeInput(document.getElementById('ai-json-input').value, { source: 'ai' });
        notify(`‘${aiPreviewRecipe.title}’ 미리보기를 불러왔어요`);
        render();
      } catch (err) {
        fail(err.message, 'ai-import-err');
      }
      return;
    }
    if (e.target.id === 'ai-save-preview' && aiPreviewRecipe) {
      upsertCustomRecipes(aiPreviewRecipe);
      last = aiPreviewRecipe.slug; write(LAST, last);
      notify(`‘${aiPreviewRecipe.title}’ 레시피를 대시보드에 저장했어요`);
      location.hash = '#' + aiPreviewRecipe.slug;
      return;
    }
    if (e.target.id === 'ai-save-brew' && aiPreviewRecipe) {
      const saved = aiPreviewRecipe;
      upsertCustomRecipes(saved);
      last = saved.slug; write(LAST, last);
      await handleBleBrew(saved.slug);
      return;
    }
    if (e.target.id === 'ai-save-schedule' && aiPreviewRecipe) {
      const saved = aiPreviewRecipe;
      upsertCustomRecipes(saved);
      location.hash = `#schedule?recipe=${encodeURIComponent(saved.slug)}`;
      return;
    }
    if (e.target.id === 'dial-save-btn' && dialResult) {
      location.hash = '#' + await saveDial();
      return;
    }
    if (e.target.id === 'dial-brew-btn' && dialResult) {
      await handleBleBrew(await saveDial());
      return;
    }
    if (e.target.id === 'ai-copy-consult') {
      const base = findRecipe(dialSlug) || coreRecipes[0];
      const tasteObj = AI.TASTES.find(t => t.key === dialTaste) || AI.TASTES[0];
      const txt = AI.buildConsultPrompt(base, tasteObj.label);
      try { await navigator.clipboard.writeText(txt); notify('AI 바리스타 상담 프롬프트를 복사했어요'); }
      catch { notify('클립보드 복사를 허용해 주세요'); }
      return;
    }
    const delBtn = e.target.closest('[data-delete-custom]');
    if (delBtn) {
      removeCustomRecipe(delBtn.dataset.deleteCustom);
      notify('가져온 레시피를 목록에서 삭제했어요');
      location.hash = '#';
      return;
    }
    const htBtn = e.target.closest('[data-hot-temp]');
    if (htBtn) { hotTemp = Number(htBtn.dataset.hotTemp); render(); return; }
    const hvBtn = e.target.closest('[data-hot-vol]');
    if (hvBtn) { hotVol = Number(hvBtn.dataset.hotVol); render(); return; }
    if (e.target.id === 'run-hot-water') {
      try {
        if (!bleState.connected) await ble.connect();
        notify('머신에 온수를 요청하고 있어요…');
        const { confirmed } = await ble.sendHotWater(hotTemp, hotVol);
        addLog('water', `온수 ${hotVol}ml (${hotTemp}°C) ${confirmed ? '추출 시작' : '명령 전송, 시작 여부 미확인'}`);
        notify(confirmed ? `온수 ${hotVol}ml (${hotTemp}°C) 추출을 시작했어요` : UNCONFIRMED);
      } catch (err) { notify(err.message || '온수 추출에 실패했어요'); }
      return;
    }
    if (e.target.id === 'q-clear' || e.target.id === 'reset-filter') {
      homeQuery = ''; listFilter = 'all';
      render();
      document.getElementById('q')?.focus();
      return;
    }
    if (e.target.id === 'clear-log') { bleLog = []; write(LOG_KEY, bleLog); render(); return; }
    if (e.target.id === 'paste') paste();
    if (e.target.id === 'apply') apply(document.getElementById('code').value);
    if (e.target.id === 'one') {
      const store = { ...links }, item = plainLink(coreRecipes, store, document.getElementById('which').value, document.getElementById('url').value, nowIso());
      item.outcome === 'invalid' ? fail('share-h5.xbloom.com으로 시작하는 공식 공유 링크를 넣어 주세요.', 'error-one') : finish(store, [item]);
    }
    if (e.target.id === 'share') {
      try {
        if (navigator.share) await navigator.share({ title: document.title, url: location.href });
        else { await navigator.clipboard.writeText(location.href); e.target.textContent = '페이지 주소를 복사했어요'; }
      } catch (error) { if (error.name !== 'AbortError') e.target.textContent = '공유하지 못했어요. 주소창의 주소를 복사해 주세요'; }
    }
  });

  view.addEventListener('input', e => {
    screens.input(e);
    if (e.target.id === 'q') search(e.target.value);
    if (e.target.id === 'hot-temp') {
      hotTemp = Number(e.target.value);
      const val = document.getElementById('hot-temp-val');
      if (val) val.textContent = `${hotTemp}°C`;
      const btn = document.getElementById('run-hot-water');
      if (btn) btn.textContent = `온수 ${hotVol}ml (${hotTemp}°C) 추출`;
    }
    if (['ai-bean-name', 'ai-dose', 'ai-goal'].includes(e.target.id)) {
      aiBean.bean = document.getElementById('ai-bean-name')?.value || '';
      aiBean.dose = Number(document.getElementById('ai-dose')?.value) || 15;
      aiBean.goal = document.getElementById('ai-goal')?.value || '';
      const pre = document.getElementById('ai-prompt-preview');
      if (pre) pre.textContent = AI.buildBeanPrompt(aiBean);
    }
  });

  view.addEventListener('submit', async e => {
    if (screens.submit(e)) return;
    if (e.target.id === 'search') {
      e.preventDefault();
      const q = document.getElementById('q').value.trim();
      const firstInternal = document.querySelector('#found a[data-hit-internal="1"]');
      if (firstInternal) { document.getElementById('found').hidden = true; firstInternal.click(); return; }
      homeQuery = q;
      render();
      const qEl = document.getElementById('q');
      if (qEl) { qEl.focus(); qEl.setSelectionRange(q.length, q.length); }
      return;
    }
    if (e.target.id === 'nl-sched-form') {
      e.preventDefault();
      const text = document.getElementById('nl-sched-input').value;
      const parsed = AI.parseNaturalSchedule(text, allRecipes());
      if (!parsed || !parsed.recipe) { notify('시간과 레시피를 알아듣지 못했어요. 예: 내일 오전 7시 VIA HOT'); return; }
      if (parsed.matchedExplicitly) schedSlug = parsed.recipe.slug;
      schedTime = parsed.time;
      schedRepeat = parsed.repeat;
      schedDays = parsed.days;
      schedMode = 'iphone'; schedMore = schedRepeat !== 'once' || schedDays > 0;
      schedGoal = /마시|마실|완성|다\s*내려/.test(text) ? 'finish' : 'start';
      const title = (findRecipe(schedSlug) || parsed.recipe).title;
      notify(parsed.matchedExplicitly ? `${whenText(schedPlan().ts)} · ${title} (${REPEAT[schedRepeat]})로 채웠어요` : `시각만 채웠어요. 레시피는 ${title} 그대로예요`);
      render();
      return;
    }
    if (e.target.id === 'share-import-form') {
      e.preventDefault();
      const rawUrl = document.getElementById('share-import-url').value.trim();
      shareImporting = true; shareImportMsg = ''; render();
      try {
        const imported = await BrewAccount.importSharedLink(rawUrl);
        upsertCustomRecipes(imported);
        aiPreviewRecipe = imported;
        last = imported.slug; write(LAST, last);
        shareImportMsg = `‘${imported.title}’ (${imported.water}ml) 레시피를 가져와 대시보드에 추가했어요.`;
        notify(`‘${imported.title}’ 공유 레시피를 가져왔어요`);
      } catch (err) {
        shareImportMsg = err.message || '공유 레시피 불러오기에 실패했어요.';
      } finally {
        shareImporting = false;
        render();
      }
      return;
    }
    if (e.target.id === 'iphone-sched-form') {
      e.preventDefault();
      schedSlug = document.getElementById('sched-recipe').value;
      schedTime = document.getElementById('sched-time').value;
      schedRepeat = document.getElementById('sched-repeat').value;
      schedDays = Number(document.getElementById('sched-days').value);
      const r = schedRecipe();
      const plan = schedPlan(), targetTs = plan && plan.ts, startTime = targetTs && hhmm(targetTs);
      if (!r || !targetTs) { notify('올바른 레시피와 시각을 선택해 주세요'); return; }
      if (targetTs - Date.now() < 35000) { notify('준비 점검을 위해 최소 1분 뒤 시각을 선택해 주세요'); return; }
      // 보낼 수 없는 레시피나 연결되지 않은 머신은 자기 전에 알려 준다.
      try {
        BLE.buildRecipeFrames(r.config);
        if (!bleState.connected) await ble.connect();
      } catch (err) { notify(`예약하지 않았어요. ${err.message}`); return; }
      ble.armSchedule({ slug: r.slug, title: r.title, config: r.config, ice: r.ice || 0, time: startTime, repeat: schedRepeat, targetTs }, {
        onEvent(type, item, info) {
          if (type === 'precheck') addLog(info.connected ? 'precheck' : 'error', info.connected ? `${item.title} T-30초 연결 점검` : `${item.title} T-30초 점검: 머신에 연결하지 못했어요`);
          if (type === 'started') { addLog('brew', `${item.time} ${item.title} 예약 추출 ${info.confirmed ? '시작' : '명령 전송, 시작 여부 미확인'}`); notify(info.confirmed ? `${item.title} 예약 추출을 시작했어요` : UNCONFIRMED); nightMode = false; screens.begin({ ...(findRecipe(item.slug) || r), config: item.config }); }
          if (type === 'skipped') { addLog('error', `${item.time} ${item.title} 건너뜀: ${info.error}`); notify(`예약을 건너뛰었어요. ${info.error}`); }
          if (type === 'failed') { addLog('error', `${item.time} ${item.title} 실패: ${info.error}`); notify(`예약 실패: ${info.error}`); }
          render();
        },
      });
      addLog('schedule', `${startTime} · ${r.title} 예약 등록`);
      nightMode = true;
      schedDays = 0; schedMore = schedEdit = false;
      notify(`${whenText(targetTs)} ${r.title} 예약을 시작했어요`);
      render();
    }
  });

  view.addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.target.closest('#search')) {
      homeQuery = '';
      const q = document.getElementById('q');
      q.value = '';
      search('');
      render();
      document.getElementById('q')?.focus();
    }
  });

  view.addEventListener('change', async e => {
    if (screens.change(e) || machine.change(e)) return;
    if (e.target.matches('[data-compare]')) { compareSlug = e.target.value; render(); return; }
    if (e.target.matches('[data-pin-slot]')) {
      const idx = Number(e.target.dataset.pinSlot);
      pins[idx] = e.target.value;
      write(PINS_KEY, pins);
      render();
      return;
    }
    if (['ai-roast', 'ai-process', 'ai-style'].includes(e.target.id)) {
      aiBean.roast = document.getElementById('ai-roast').value;
      aiBean.process = document.getElementById('ai-process').value;
      aiBean.style = document.getElementById('ai-style').value;
      const pre = document.getElementById('ai-prompt-preview');
      if (pre) pre.textContent = AI.buildBeanPrompt(aiBean);
      return;
    }
    if (e.target.id === 'dial-recipe') {
      dialSlug = e.target.value;
      dialResult = dialIn();
      render();
      return;
    }
    if (e.target.id === 'sched-recipe' || e.target.id === 'bleui-recipe') {
      schedSlug = last = e.target.value; write(LAST, last);
      render();
      return;
    }
    if (['sched-time', 'sched-repeat', 'sched-days'].includes(e.target.id)) {
      schedTime = document.getElementById('sched-time').value;
      schedRepeat = document.getElementById('sched-repeat').value;
      schedDays = Number(document.getElementById('sched-days').value);
      document.getElementById('sched-when').textContent = schedWhen();
      return;
    }
    if (e.target.id === 'file' && e.target.files[0]) apply(await e.target.files[0].text(), 'error-file');
    if (e.target.id === 'brewed') {
      const r = findRecipe(parseRoute().name);
      if (e.target.checked) brewed[r.slug] = r.fingerprint; else delete brewed[r.slug];
      write(BREWED, brewed);
      notify(canStore ? (e.target.checked ? '추출 확인을 저장했어요' : '추출 확인을 해제했어요') : '이 기기에 저장하지 못했어요');
    }
  });

  addEventListener('hashchange', () => {
    if (sheet.open) sheet.close();
    if (parseRoute().name !== 'connect') report = null;
    show();
  });

  const screens = BrewScreens.create({
    read, write, esc, clock, notify, render, findRecipe, toneOf, total, addLog, ble, route: parseRoute, recipes: allRecipes, brew: handleBleBrew, shown,
    addRecipe: upsertCustomRecipes, askButtons, copyNow,
    // 이 홈페이지가 적은 저장값의 이름. 로그인과 서버에 맞춘 표시는 바꾸거나 되돌리지 않으니 뺀다.
    server: () => server,
    ownKeys: () => Object.keys(localStorage).filter(k => k.startsWith('brew-') && k !== 'brew-xbloom-session' && !k.startsWith('brew-sync')),
    // 보관 파일에 담을 것. 로그인 토큰, 예약, 진행 중인 추출은 넣지 않는다.
    extras: () => ({ recipes: customRecipes, links, brewed, settings: { last, pins, skin, care: machine.care(), picks: screens.picks() } }),
    restore(raw, empty, versions, replace) {
      if (replace) { customRecipes = []; links = migrate(coreRecipes, null, nowIso()); brewed = {}; }
      const wasEmpty = empty && !customRecipes.length, out = J.mergeExtras({ recipes: customRecipes, links, brewed, versions }, raw, coreRecipes), s = out.settings;
      customRecipes = out.recipes; saveCustom(replace);
      links = out.links; write(KEY, links); brewed = out.brewed; write(BREWED, brewed);
      if (wasEmpty) {
        if (findRecipe(s.last)) { last = s.last; write(LAST, last); }
        if (Array.isArray(s.pins) && s.pins.length === 3 && s.pins.every(findRecipe)) { pins = s.pins; write(PINS_KEY, pins); }
        if (SKINS.includes(s.skin)) applySkin(s.skin);
        if (s.care) machine.setCare(s.care);
        if (s.picks) screens.setPicks(s.picks);
      }
      return out;
    },
    choose(slug) { last = schedSlug = slug; write(LAST, last); }, scheduled: () => Boolean(bleState.schedule),
  });

  const machine = BrewMachine.create({
    read, write, esc, notify, render, ble, copyNow, route: parseRoute, running: screens.running, brews: screens.brews, beans: screens.beans, brew: handleBleBrew, shown,
    current: () => (findRecipe(last) || coreRecipes[0]).slug,
    env: () => { const m = /OS (\d+[_.]\d+)/.exec(navigator.userAgent); return [BLE.detectEnvironment().isBluefy ? 'Bluefy' : '다른 브라우저', m ? `iOS ${m[1].replace('_', '.')}` : ''].filter(Boolean).join(', '); },
  });

  // 백업 화면에서 켠 기기만 서버와 맞춘다. 켜지 않았으면 아무 데도 보내지 않는다.
  if (!preview) {
    server = BrewSync.create({
      read, write: put, busy: screens.running, paint: screens.serverPaint,
      took() {
        customRecipes = BrewJournal.sync(customBase, customRecipes, read(CUSTOM_KEY), 'slug'); customBase = customRecipes;
        if (!findRecipe(last)) { last = coreRecipes[0].slug; write(LAST, last); }
        screens.catchUp(!/^account/.test(parseRoute().name)); // 로그인 화면은 다시 그리지 않는다
      },
    });
    server.run();
    addEventListener('online', server.run);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') server.run(); });
  }

  // 새로고침하면 연결과 예약이 함께 사라진다. 조용히 없어지지 않게 알린다.
  const lost = read(SCHED_KEY);
  if (lost && lost.title) {
    addLog('cancel', `${lost.time} ${lost.title} 예약이 화면을 다시 열어 풀렸어요`);
    notify(`${lost.time} ${lost.title} 예약이 풀렸어요. 다시 예약해 주세요`);
  }
  let keptSchedule = null;
  ble.subscribe(({ schedule }) => {
    if (schedule?.targetTs === keptSchedule) return;
    keptSchedule = schedule?.targetTs;
    write(SCHED_KEY, schedule ? { time: schedule.time, title: schedule.title } : null);
  });
  readParams();
  render();
}
