{
  const { colab, zip, recipes } = JSON.parse(document.getElementById('data').textContent);
  const { LABELS, stateOf, plainLink, migrate, importText, timeline } = Brew;
  const view = document.getElementById('view');
  const preview = document.documentElement.hasAttribute('data-preview');
  const KEY = 'brew-links-v2', LEGACY = 'brew-links', BREWED = 'brew-extracted', LAST = 'brew-last';
  const PATTERN = { 1: '중앙', 2: '원형', 3: '나선' };
  const STATE = {
    none: '등록 전', verified: '연결됨 · 값 일치', unverified: '연결됨 · 설정 미검증',
    recheck: '재확인 필요', saved: '계정에 저장됨', problem: '확인 필요',
  };
  const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const now = () => new Date().toISOString();

  let canStore = true;
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { canStore = false; } };
  let links = read(KEY);
  if (!links || typeof links !== 'object') { links = migrate(recipes, read(LEGACY), now()); write(KEY, links); }
  let brewed = read(BREWED) || {};
  let last = read(LAST); // 마지막으로 고른 레시피
  let report = null; // 방금 연결한 결과

  const state = r => stateOf(r, links[r.slug]);
  const seconds = s => s < 60 ? `${Math.round(s)}초` : `${Math.floor(Math.round(s) / 60)}분 ${Math.round(s) % 60}초`;
  const clock = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const total = r => timeline(r.config.pourList).at(-1).end;
  const stateLabel = r => `<span class="state ${state(r)}">${STATE[state(r)]}</span>`;
  const linked = r => ['verified', 'unverified'].includes(state(r));
  const MAX_TIME = Math.max(...recipes.map(total)), MAX_WATER = Math.max(...recipes.map(r => r.water));

  // 시간에 따라 쌓이는 물량. 오르면 붓는 중, 평평하면 쉬는 중이다. 푸어마다 면을 나눠 하나씩 강조할 수 있다.
  function flow(r, time, water) {
    const x = t => (t / time * 100).toFixed(2), y = v => (100 - v / water * 100).toFixed(2);
    let sum = 0;
    const line = [[x(0), y(0)]], areas = timeline(r.config.pourList).map((s, i) => {
      const from = sum; sum += r.config.pourList[i].volume;
      const top = [[x(s.start), y(from)], [x(s.start + s.pour), y(sum)], [x(s.end), y(sum)]];
      line.push(top[1], top[2]);
      return `<path data-pour="${i}" d="M${x(s.start)} 100L${top.join('L')}L${x(s.end)} 100z"/>`;
    });
    return `<svg class="flow" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${areas.join('')}<polyline points="${line.join(' ')}"/></svg>`;
  }

  function curve(r) {
    const steps = timeline(r.config.pourList), end = total(r), last = steps.length - 1;
    let sum = 0;
    // 그래프는 위 26px, 아래 28px 여백 안에 그려진다(.curve).
    const labels = steps.map((s, i) => {
      sum += r.config.pourList[i].volume;
      const left = i === last ? 100 : (s.start + s.pour) / end * 100;
      return `<b class="${i === last ? 'end' : ''}" style="left:${left}%;top:calc(24px + (100% - 54px) * ${1 - sum / r.water})">${r.config.pourList[i].volume}ml</b>
        <small style="left:${s.start / end * 100}%">${clock(s.start)}</small>`;
    });
    return `<div class="curve" aria-hidden="true">${flow(r, end, r.water)}${labels.join('')}</div>`;
  }

  const facts = r => `<dl class="facts">${[['원두', `${r.config.dose}g`], ['추출수', `${r.water}ml`], ...(r.ice ? [['얼음', `${r.ice}g`]] : []), ['분쇄도', r.config.grinderSize], ['RPM', r.config.rpm], ['시간', clock(total(r))]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const openLink = (r, kind = 'main') => `<a class="btn ${kind}" href="${esc(links[r.slug].url)}" target="_blank" rel="noopener">${kind ? 'xBloom에서 열기' : '이전 링크 열기'}</a>`;
  // 지금 할 수 있는 동작 하나
  const next = r => linked(r) ? openLink(r)
    : state(r) === 'saved' ? '<a class="btn main" href="#connect">공유 링크 연결</a>'
    : `<a class="btn main" href="#account-${r.slug}">${state(r) === 'none' ? '내 계정에 등록' : '계정에서 다시 확인'}</a>`;

  const AI = 'https://claude.ai/artifact/NKQzASmYVfzgHmti58Q7F8';
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const destinations = [
    { name: '계정 연동', href: '#account', words: '로그인 등록 xbloom 앱 연결 비밀번호', icon: '<circle cx="12" cy="8.5" r="3.800"/><path d="M4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.5"/>' },
    { name: 'AI 레시피', href: AI, words: '내 원두로 만들기 추천 인공지능 claude', icon: '<path d="M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 15.500v5M16 18h5"/>' },
    { name: '예약 추출', href: '#schedule', words: '시간 알람 아침 pc 스케줄', icon: '<circle cx="12" cy="13" r="7.5"/><path d="M12 8.500V13l3 2M4 5l3-2M20 5l-3-2"/>' },
    { name: '원두 구매', href: '#beans', words: '로스터리 판매처 네이버 스토어 쇼핑', icon: '<path d="M5 8h14l-1 12H6zM9 8V6.500a3 3 0 0 1 6 0V8"/>' },
    { name: '결과 연결', href: '#connect', words: 'colab 코랩 공유 링크 붙여 넣기 json zip 내려받기', icon: '<path d="M8 5H6v15h12V5h-2M9 3.500h6v3H9zM9 13l2 2 4-4"/>' },
  ];
  const shortcuts = destinations.filter(s => !['#account', '#beans'].includes(s.href));
  const out = href => /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : '';
  const naver = q => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`;

  // 검색: 띄어 쓴 낱말이 모두 들어 있는 항목만 보여 준다.
  const plain = v => String(v).toLowerCase().replace(/\s+/g, '');
  const INDEX = [
    ...recipes.map(r => ({ name: r.title, note: `${r.config.dose}g ${r.water}ml, 분쇄도 ${r.config.grinderSize}`, href: `#${r.slug}`, kind: '레시피',
      words: [r.tag, r.config.theName, `원두 ${r.config.dose}g`, `물 ${r.water}ml`, `분쇄도 ${r.config.grinderSize}`, `rpm ${r.config.rpm}`, r.ice ? `얼음 ${r.ice}g 아이스` : '핫 뜨거운', ...r.config.pourList.map(p => `${p.temperature}도 ${p.temperature}°c`)].join(' ') })),
    ...destinations.map(s => ({ ...s, note: '', kind: '바로가기' })),
    ...(window.BrewShops || []).map(s => ({ name: s.name, note: s.note || '', href: s.url, kind: s.kind, words: `원두 구매 로스터리 ${s.url.split('/')[3] || ''}` })),
  ].map(i => ({ ...i, text: plain(`${i.name} ${i.note} ${i.words} ${i.kind}`) }));

  function search(q) {
    const box = document.getElementById('found'), words = q.toLowerCase().split(/\s+/).filter(Boolean);
    box.hidden = !words.length;
    if (!words.length) { box.innerHTML = ''; return; }
    const hits = INDEX.filter(i => words.every(w => i.text.includes(w))).slice(0, 8);
    box.innerHTML = `<p class="sr" role="status">${hits.length}개 찾음</p><ul>${hits.map(i => `<li><a href="${esc(i.href)}"${out(i.href)}><span><strong>${esc(i.name)}</strong>${i.note ? `<small>${esc(i.note)}</small>` : ''}</span><small>${i.kind}</small></a></li>`).join('')}
      <li><a href="${esc(naver(`${q.trim()} 원두`))}" target="_blank" rel="noopener"><span>네이버에서 ‘${esc(q.trim())} 원두’ 찾기</span></a></li></ul>`;
  }

  const more = (href, text) => `<a class="see" href="${href}">${text}</a>`;

  function list() {
    const r = recipes.find(x => x.slug === last) || recipes[0], count = recipes.filter(linked).length, shops = window.BrewShops || [];
    return `<div class="in portal"><header class="find"><div class="home-heading"><h1 tabindex="-1">지훈의 브루 레시피</h1><a href="https://daily-jh.github.io/jh-hq/">비서실 ↗</a></div>
        <form id="search" role="search"><input id="q" type="search" enterkeyhint="search" autocomplete="off" aria-label="레시피, 원두, 로스터리 검색" placeholder="레시피, 원두, 로스터리 검색">
          <button aria-label="검색">${icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.500 15.500L21 21"/>')}</button><div id="found" hidden></div></form>
        <nav class="quick" aria-label="바로가기">${shortcuts.map(s => `<a href="${s.href}"${out(s.href)}><i>${icon(s.icon)}</i>${s.name}</a>`).join('')}</nav></header>
      <section class="block pickup" aria-label="고른 레시피"><div class="title"><h2>${esc(r.title)}</h2>${more('#' + r.slug, '자세히')}</div><p>${esc(r.tag)}</p>${facts(r)}${curve(r)}${next(r)}</section>
      <section class="block all"><div class="title"><h2>레시피</h2><span class="small soft">그래프는 시간에 따라 쌓이는 물</span></div>
        <ul>${recipes.map(x => `<li><button type="button" class="recipe" data-pick="${x.slug}" aria-pressed="${x === r}"><span><strong>${esc(x.title)}</strong>
        <span class="meta"><span>${x.config.dose}g</span><span>${x.water}ml</span><span class="state ${state(x)}">${linked(x) ? '연결됨' : STATE[state(x)]}</span></span></span>${flow(x, MAX_TIME, MAX_WATER)}</button></li>`).join('')}</ul></section>
      <section class="block mine"><div class="title"><h2>내 xBloom</h2>${more('#account', '계정')}</div>
        <p><b>${count}</b> / ${recipes.length}종 앱에서 바로 열기</p><div class="meter" aria-hidden="true">${recipes.map((_, i) => `<i class="${i < count ? 'on' : ''}"></i>`).join('')}</div>
        ${count < recipes.length ? '<a class="btn" href="#account">로그인하고 확인</a>' : ''}</section>
      <div class="block order">${pours(r)}</div>
      ${shops.length ? `<section class="block shops"><div class="title"><h2>원두 구매</h2>${more('#beans', '모두 보기')}</div>
        <ul>${shops.slice(0, 9).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a></li>`).join('')}</ul></section>` : ''}</div>`;
  }

  const sheet = document.getElementById('recipe-sheet');
  sheet.addEventListener('click', event => {
    if (event.target.closest('[data-dismiss], a') || event.target === sheet) sheet.close();
  });
  let noticeTimer;
  function notify(message) {
    const notice = document.getElementById('notice');
    notice.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4000);
  }

  function pick(slug) {
    last = slug; write(LAST, slug); render();
    view.querySelector(`[data-pick="${slug}"]`).focus({ preventScroll: true });
    if (matchMedia('(max-width:799px)').matches) {
      const recipe = recipes.find(item => item.slug === slug);
      sheet.querySelector('.sheet-body').innerHTML = `<h2 id="sheet-title">${esc(recipe.title)}</h2><p>${esc(recipe.tag)}</p>${facts(recipe)}${curve(recipe)}${next(recipe)}${more('#' + slug, '레시피 자세히')}`;
      sheet.showModal();
    } else {
      view.querySelector('.pickup').scrollIntoView({block:'nearest'});
    }
  }

  function action(r) {
    const s = state(r), rec = links[r.slug] || {}, detail = rec.result && rec.result.detail;
    const how = '<p class="small soft">xBloom에 로그인해 계정에 있는지 먼저 확인하고, 없을 때만 새로 만들어요.</p>';
    if (s === 'verified') return next(r) + '<p class="small soft">계정에 저장된 값이 이 레시피와 일치해요.</p>';
    if (s === 'unverified') return next(r) + `<p class="small soft">링크는 연결됐지만 저장된 값은 아직 비교하지 않았어요. <a href="#account-${r.slug}">계정에서 값 확인하기</a></p>`;
    if (s === 'saved') return next(r) + `<p class="small soft">계정에 값이 맞게 저장됐어요. xBloom 앱의 내 레시피에서 바로 추출할 수 있고, 공유 메뉴의 링크를 여기에 연결할 수도 있어요.${detail ? ' ' + esc(detail) : ''}</p>`;
    if (s === 'recheck') return `<p class="warn">연결된 링크가 지금 설정과 같은지 알 수 없어요.${r.original ? ` ${r.original.water}ml 원본 링크일 수 있어요.` : ''}</p>${next(r)}${openLink(r, '')}${how}`;
    if (s === 'problem') return `<p class="warn"><b>${LABELS[rec.result.status]}</b>${detail ? `<br>${esc(detail)}` : ''}</p>${next(r)}${how}`;
    return next(r) + how;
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

  function detail(r) {
    const c = r.config, done = brewed[r.slug] === r.fingerprint;
    return `<header class="band"><div class="in"><a class="back" href="#">레시피</a><div class="detail"><div><h1 tabindex="-1">${esc(r.title)}</h1><p>${esc(r.tag)}</p>${facts(r)}</div>${curve(r)}</div></div></header>
      <div class="in body"><div class="do">${state(r) === 'none' ? '' : stateLabel(r)}${action(r)}${r.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}</div>
      <div>${pours(r)}<div style="margin-top:24px"><label class="check"><input type="checkbox" id="brewed" ${done ? 'checked' : ''}>머신에서 추출까지 확인했어요</label>
      <details id="plan"><summary>예약 추출</summary><div><p class="small soft">집 PC에서 예약 프로그램을 켜 두고, 같은 와이파이에서 쓸 수 있어요.</p><div id="schedule" class="stack"></div></div></details>
      ${r.original ? `<details><summary>${r.original.water}ml 원본과 달라진 점</summary><div class="stack"><p>${esc(r.original.reason)}</p>
        <p>원본 푸어 ${r.original.config.pourList.map(p => p.volume).join(', ')}ml<br>조정안 푸어 ${c.pourList.map(p => p.volume).join(', ')}ml</p>
        ${preview ? '' : `<a class="link" href="configs/${r.slug}-original.json" download>원본 JSON</a>`}</div></details>` : ''}
      ${preview ? '' : '<button class="link" id="share">레시피 페이지 공유</button>'}</div></div></div>`;
  }

  function beans() {
    return `<header class="band plain"><div class="in"><h1 tabindex="-1">원두</h1></div></header>
      <div class="in"><section class="ai stack"><h2>가지고 있는 원두로 레시피 만들기</h2><p class="soft">구매한 원두를 담아 두면 AI가 xBloom 레시피를 만들어요. Claude에서 열려요.</p>
      <a class="btn main" href="${AI}" target="_blank" rel="noopener">AI 레시피 만들기</a></section></div>`;
  }

  const OUTCOME = {
    verified: '연결 완료 · 값 일치', unverified: '연결됨 · 설정 미검증', recheck: '재확인 필요 · 어느 버전의 링크인지 알 수 없어요',
    saved: '계정에 저장됨 · 공식 링크 없음', kept: '이미 검증된 링크를 유지했어요', outdated: '예전 설정의 결과라 연결하지 않았어요. 새 Colab에서 다시 확인해 주세요',
    invalid: '공식 xBloom 링크나 결과가 아니라 건너뛰었어요', unknown: '이 홈페이지에 없는 레시피예요',
  };

  function connect() {
    const rows = report && report.map(i => {
      const r = recipes.find(x => x.slug === i.slug);
      const text = i.outcome === 'problem' ? LABELS[i.result.status] : OUTCOME[i.outcome];
      return `<li><strong>${esc(r ? r.title : i.slug)}</strong>
        ${!r ? '' : linked(r) ? `<a class="btn main" href="${esc(links[r.slug].url)}" target="_blank" rel="noopener">xBloom에서 열기</a>` : `<a class="btn" href="#${r.slug}">다음 할 일 보기</a>`}
        <p class="small soft">${esc(text)}${i.result && i.result.detail && i.outcome !== 'verified' ? `<br>${esc(i.result.detail)}` : ''}</p></li>`;
    }).join('');
    return `<header class="band plain"><div class="in"><a class="back" href="#account">연결</a><h1 tabindex="-1">${report ? '연결 결과' : '결과 연결'}</h1>${report ? '' : '<p>계정 연동이 안 될 때 Colab으로 등록하거나, 이미 가진 링크를 연결해요.</p>'}</div></header><div class="in page">
      ${report ? `<ul class="rows">${rows}</ul><h2 style="margin-bottom:16px">다른 결과 연결</h2>` : ''}
      <ol class="seq"><li class="stack"><h2>Colab에서 등록</h2><p class="soft">xBloom 계정으로 로그인해 ${recipes.length}종을 한 번에 저장해요. 비밀번호는 Colab에서만 입력하세요. 이미 있는 레시피는 새로 만들지 않아요.</p>
        <a class="btn" href="${esc(colab)}" target="_blank" rel="noopener">${recipes.length}종 등록</a></li>
      <li class="stack"><h2>결과 붙여 넣기</h2><p class="soft">Colab에서 ‘결과 복사’를 누르고 돌아와 붙여 넣으세요.</p>
        <button class="btn" id="paste">복사한 결과 붙여 넣기</button><p id="error" class="warn" role="alert"></p>
        <details id="manual"><summary>직접 붙여 넣기</summary><div class="stack"><label for="code">등록 결과</label><textarea id="code" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="여기를 길게 눌러 붙여넣기"></textarea>
        <button class="btn" id="apply">연결하기</button></div></details></li></ol>
      ${report ? '' : `<h2>지금 상태</h2><ul class="rows">${recipes.map(r => `<li><a class="to" href="#${r.slug}">${esc(r.title)}</a>${stateLabel(r)}</li>`).join('')}</ul>`}
      <h2>다른 방법</h2>
      <details><summary>앱에서 복사한 링크 한 개 연결</summary><div class="stack"><div><label for="which">레시피</label>
        <select id="which">${recipes.map(r => `<option value="${r.slug}">${esc(r.title)}</option>`).join('')}</select></div>
        <div><label for="url">공유 링크</label><textarea id="url" style="min-height:76px" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea></div>
        <p id="error-one" class="warn" role="alert"></p><button class="btn" id="one">이 링크 연결</button></div></details>
      <details><summary>결과 파일로 연결</summary><div><label for="file">links.json 선택</label><input type="file" id="file" accept=".json,application/json"><p id="error-file" class="warn" role="alert"></p></div></details>
      <details><summary>설정 파일 내려받기</summary>${preview
        ? '<p class="soft">미리보기에서는 파일을 내려받을 수 없어요. 배포한 홈페이지에서 쓸 수 있어요.</p>'
        : `<ul class="rows" style="margin:0">${recipes.map(r => `<li><span>${esc(r.title)}</span><a class="link" href="configs/${r.slug}.json" download aria-label="${esc(r.title)} JSON 내려받기">JSON</a></li>`).join('')}
          <li><span>PC용 등록 도구와 설정</span><a class="link" href="${encodeURIComponent(zip)}" download>ZIP</a></li></ul>`}</details>
      <p class="small soft" style="margin-top:20px">${canStore ? '연결한 링크는 이 브라우저에만 저장돼요. Safari가 오래 쓰지 않은 저장값을 지울 수 있으니, 사라지면 등록 결과를 다시 연결하세요.' : '이 브라우저가 저장을 막고 있어 페이지를 닫으면 링크가 사라져요.'}</p></div>`;
  }

  const account = first => `<header class="band plain"><div class="in">${first ? `<a class="back" href="#${first.slug}">${esc(first.title)}</a>` : ''}<h1 tabindex="-1">내 xBloom 계정</h1></div></header>
    <div class="in page"><div id="account"></div><p class="small more"><a class="link" href="#connect">Colab 결과나 공유 링크로 연결</a></p></div>`;
  function save(result) { links = importText(recipes, links, JSON.stringify(result), now()).store; write(KEY, links); }

  const route = () => { let h = ''; try { h = decodeURIComponent(location.hash.slice(1)); } catch {} return h.split(/[/=]/).filter(Boolean).at(-1) || ''; };

  function render() {
    let name = route();
    const plan = name === 'schedule'; // 고른 레시피의 예약 칸을 바로 연다
    if (plan) name = (recipes.find(x => x.slug === last) || recipes[0]).slug;
    const r = recipes.find(x => x.slug === name);
    const linking = /^account(?:-(.+))?$/.exec(name), first = linking && recipes.find(x => x.slug === linking[1]);
    if (r && last !== r.slug) { last = r.slug; write(LAST, last); }
    view.innerHTML = linking ? account(first) : r ? detail(r) : name === 'connect' ? connect() : name === 'beans' ? beans() : list();
    if (linking) BrewAccount.mount(document.getElementById('account'), { recipes, first: first && first.slug, save });
    if (r) brewSchedule(document.getElementById('schedule'), { slug: r.slug, fingerprint: r.fingerprint, title: r.title, config: r.config, ice: r.ice || 0 });
    if (plan) document.getElementById('plan').open = true;
    document.getElementById('bean-shops').hidden = name !== 'beans';
    const tab = linking || name === 'connect' ? 'connect' : name === 'beans' ? 'beans' : 'recipes';
    for (const a of document.querySelectorAll('[data-tab]')) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    document.title = r ? `${r.title} · 지훈의 브루 레시피` : '지훈의 브루 레시피';
  }

  const fail = (message, id = 'error') => { const e = document.getElementById(id); e.textContent = message; e.scrollIntoView({ block: 'center' }); };
  const show = () => { render(); scrollTo(0, 0); view.querySelector('h1').focus({ preventScroll: true }); if (route() === 'schedule') document.getElementById('plan').scrollIntoView({ block: 'center' }); };
  function finish(store, items) { links = store; report = items; write(KEY, links); show(); }
  function apply(text, id) {
    try { const out = importText(recipes, links, text, now()); finish(out.store, out.items); } catch (e) { fail(e.message, id); }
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
  // 그래프의 면과 푸어 줄을 함께 강조한다.
  function mark(e) {
    const hit = e.target.closest('.curve [data-pour], .pour');
    if (!hit) return;
    for (const n of view.querySelectorAll('.curve [data-pour], .pour')) n.classList.toggle('on', n.dataset.pour === hit.dataset.pour);
  }
  view.addEventListener('pointerover', mark);

  view.addEventListener('click', async e => {
    mark(e);
    const row = e.target.closest('[data-pick]');
    if (row) pick(row.dataset.pick);
    if (e.target.id === 'paste') paste();
    if (e.target.id === 'apply') apply(document.getElementById('code').value);
    if (e.target.id === 'one') {
      const store = { ...links }, item = plainLink(recipes, store, document.getElementById('which').value, document.getElementById('url').value, now());
      item.outcome === 'invalid' ? fail('share-h5.xbloom.com으로 시작하는 공식 공유 링크를 넣어 주세요.', 'error-one') : finish(store, [item]);
    }
    if (e.target.id === 'share') {
      try {
        if (navigator.share) await navigator.share({ title: document.title, url: location.href });
        else { await navigator.clipboard.writeText(location.href); e.target.textContent = '페이지 주소를 복사했어요'; }
      } catch (error) { if (error.name !== 'AbortError') e.target.textContent = '공유하지 못했어요. 주소창의 주소를 복사해 주세요'; }
    }
  });
  view.addEventListener('input', e => { if (e.target.id === 'q') search(e.target.value); });
  view.addEventListener('submit', e => {
    if (e.target.id !== 'search') return;
    e.preventDefault();
    const first = document.querySelector('#found a');
    if (first) first.click(); else document.getElementById('q').focus();
  });
  view.addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.target.closest('#search')) { const q = document.getElementById('q'); q.value = ''; search(''); q.focus(); }
  });
  view.addEventListener('change', async e => {
    if (e.target.id === 'file' && e.target.files[0]) apply(await e.target.files[0].text(), 'error-file');
    if (e.target.id === 'brewed') {
      const r = recipes.find(x => x.slug === route());
      if (e.target.checked) brewed[r.slug] = r.fingerprint; else delete brewed[r.slug];
      write(BREWED, brewed);
      notify(canStore ? (e.target.checked ? '추출 확인을 저장했어요' : '추출 확인을 해제했어요') : '이 기기에 저장하지 못했어요');
    }
  });
  addEventListener('hashchange', () => {
    if (sheet.open) sheet.close();
    if (route() !== 'connect') report = null;
    show();
  });
  render();
  if (route() === 'schedule') document.getElementById('plan').scrollIntoView({ block: 'center' });
}
