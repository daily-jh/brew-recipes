{
  const { colab, zip, recipes } = JSON.parse(document.getElementById('data').textContent);
  const { LABELS, stateOf, plainLink, migrate, importText, timeline } = Brew;
  const view = document.getElementById('view');
  const preview = document.documentElement.hasAttribute('data-preview');
  const KEY = 'brew-links-v2', LEGACY = 'brew-links', BREWED = 'brew-extracted';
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
  let report = null; // 방금 연결한 결과

  const state = r => stateOf(r, links[r.slug]);
  const seconds = s => s < 60 ? `${Math.round(s)}초` : `${Math.floor(Math.round(s) / 60)}분 ${Math.round(s) % 60}초`;
  const bar = r => {
    const steps = timeline(r.config.pourList), total = steps.at(-1).end;
    return `<div class="bar" aria-hidden="true">${steps.map(s => `<i style="width:${s.pour / total * 100}%"></i><b style="width:${s.pause / total * 100}%"></b>`).join('')}</div>`;
  };
  const stateLabel = r => `<span class="state ${state(r)}">${STATE[state(r)]}</span>`;

  function list() {
    return `<h1 tabindex="-1">지훈의 브루 레시피</h1>
      <p class="soft">xBloom Studio와 Omni 드리퍼 기준이에요.</p>
      <ul>${recipes.map(r => `<li><a class="card" href="#${r.slug}">
        <div class="row"><span>${esc(r.tag)}</span>${stateLabel(r)}</div>
        <strong>${esc(r.title)}</strong>${bar(r)}
        <div class="row"><span>${r.config.dose}g · ${r.water}ml · 분쇄도 ${r.config.grinderSize}</span></div></a></li>`).join('')}</ul>
      <p class="small soft">막대의 진한 부분은 붓는 시간, 옅은 부분은 쉬는 시간이에요.</p>
      <a class="btn" href="https://claude.ai/artifact/NKQzASmYVfzgHmti58Q7F8" target="_blank" rel="noopener">내 원두로 AI 레시피 만들기</a>
      <h2>내 xBloom 계정</h2>
      <a class="btn" href="#account">계정 연동</a>
      <details><summary>고급 메뉴</summary><ul class="files"><li><span>계정 연동이 안 될 때</span><a href="${esc(colab)}" target="_blank" rel="noopener">Colab으로 등록</a></li>
        <li><span>Colab 결과나 공유 링크</span><a href="#connect">결과 연결</a></li></ul>${preview
        ? '<p class="soft">미리보기에서는 파일을 내려받을 수 없어요. 배포한 홈페이지에서 쓸 수 있어요.</p>'
        : `<ul class="files">${recipes.map(r => `<li><span>${esc(r.title)}</span><a href="configs/${r.slug}.json" download>JSON</a></li>`).join('')}
          <li><span>PC용 등록 도구와 설정</span><a href="${encodeURIComponent(zip)}" download>ZIP</a></li></ul>`}</details>`;
  }

  function action(r) {
    const s = state(r), rec = links[r.slug] || {}, detail = rec.result && rec.result.detail;
    const open = main => `<a class="btn ${main}" href="${esc(rec.url)}" target="_blank" rel="noopener">${main ? 'xBloom에서 열기' : '이전 링크 열기'}</a>`;
    const register = `<a class="btn main" href="#account-${r.slug}">${s === 'none' ? '내 계정에 등록' : '계정에서 다시 확인'}</a>`;
    const steps = '<p class="small soft note">xBloom에 로그인해 계정에 있는지 먼저 확인하고, 없을 때만 새로 만들어요.</p>';
    if (s === 'verified') return open('main') + '<p class="small soft note">계정에 저장된 값이 이 레시피와 일치해요.</p>';
    if (s === 'unverified') return open('main') + `<p class="small soft note">링크는 연결됐지만 저장된 값은 아직 비교하지 않았어요. <a href="#account-${r.slug}">계정에서 값 확인하기</a></p>`;
    if (s === 'saved') return `<a class="btn main" href="#connect">공유 링크 연결</a><p class="small soft note">계정에 값이 맞게 저장됐어요. xBloom 앱의 내 레시피에서 바로 추출할 수 있고, 공유 메뉴의 링크를 여기에 연결할 수도 있어요.${detail ? ' ' + esc(detail) : ''}</p>`;
    if (s === 'recheck') return register + `<p class="small warn note">연결된 링크가 지금 설정과 같은지 알 수 없어요.${r.original ? ` ${r.original.water}ml 원본 링크일 수 있어요.` : ''}</p>${steps}${open('')}`;
    if (s === 'problem') return register + `<p class="small warn note"><b>${LABELS[rec.result.status]}</b>${detail ? `<br>${esc(detail)}` : ''}</p>${steps}`;
    return register + steps;
  }

  function pours(r) {
    const steps = timeline(r.config.pourList);
    return `<h2>푸어 순서</h2>${bar(r)}<ol>${r.config.pourList.map((p, i) => {
      const shake = [p.isEnableVibrationBefore === 1 && '전', p.isEnableVibrationAfter === 1 && '후'].filter(Boolean);
      return `<li class="pour"><span class="soft">${i + 1}차</span><b>${p.volume}ml</b><span class="soft small">예상 ${seconds(steps[i].start)}</span>
        <span>${p.temperature}°C · ${p.flowRate.toFixed(1)}ml/s · ${PATTERN[p.pattern]}<br><span class="soft">${p.pausing ? `붓고 나서 ${p.pausing}초 쉬기` : '쉬는 시간 없음'}${shake.length ? ` · 푸어 ${shake.join('·')} 진동` : ''}</span></span></li>`;
    }).join('')}</ol><p class="small soft">시작 시각은 물량과 유속으로 계산한 예상이에요. 분쇄, 가열, 마지막 배수는 빠져 있어요. 총 ${seconds(steps.at(-1).end)}.</p>`;
  }

  function detail(r) {
    const c = r.config, done = brewed[r.slug] === r.fingerprint;
    return `<a class="link" href="#">목록</a>
      <div class="row"><span>${esc(r.tag)}</span>${stateLabel(r)}</div>
      <h1 tabindex="-1">${esc(r.title)}</h1>
      <div class="facts"><div><b>${c.dose}g</b><span class="small soft">원두</span></div><div><b>${r.water}ml</b><span class="small soft">추출수</span></div>
        <div><b>${c.grinderSize}</b><span class="small soft">분쇄도</span></div><div><b>${c.rpm}</b><span class="small soft">RPM</span></div></div>
      ${action(r)}${r.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}${pours(r)}
      ${r.original ? `<details><summary>${r.original.water}ml 원본과 달라진 점</summary><p>${esc(r.original.reason)}</p>
        <p>원본 푸어: ${r.original.config.pourList.map(p => p.volume).join(' · ')}ml<br>조정안 푸어: ${c.pourList.map(p => p.volume).join(' · ')}ml</p>
        ${preview ? '' : `<a class="link" href="configs/${r.slug}-original.json" download>원본 JSON</a>`}</details>` : ''}
      <details><summary>예약 추출</summary><p class="small soft">집 PC에서 예약 프로그램을 켜 두고, 같은 와이파이에서 쓸 수 있어요.</p><div id="schedule"></div></details>
      <h2>기록</h2><label class="check"><input type="checkbox" id="brewed" ${done ? 'checked' : ''}>머신에서 추출까지 확인했어요</label>
      ${preview ? '' : '<button class="link" id="share">레시피 페이지 공유</button>'}`;
  }

  const OUTCOME = {
    verified: '연결 완료 · 값 일치', unverified: '연결됨 · 설정 미검증', recheck: '재확인 필요 · 어느 버전의 링크인지 알 수 없어요',
    saved: '계정에 저장됨 · 공식 링크 없음', kept: '이미 검증된 링크를 유지했어요', outdated: '예전 설정의 결과라 연결하지 않았어요. 새 Colab에서 다시 확인해 주세요',
    invalid: '공식 xBloom 링크나 결과가 아니라 건너뛰었어요', unknown: '이 홈페이지에 없는 레시피예요',
  };

  function connect() {
    const rows = report && report.map(i => {
      const r = recipes.find(x => x.slug === i.slug), s = r && state(r);
      const text = i.outcome === 'problem' ? LABELS[i.result.status] : OUTCOME[i.outcome];
      return `<li class="card"><strong>${esc(r ? r.title : i.slug)}</strong><p>${esc(text)}${i.result && i.result.detail && i.outcome !== 'verified' ? `<br><span class="small soft">${esc(i.result.detail)}</span>` : ''}</p>
        ${s === 'verified' || s === 'unverified' ? `<a class="btn main" href="${esc(links[r.slug].url)}" target="_blank" rel="noopener">xBloom에서 열기</a>` : r ? `<a class="btn" href="#${r.slug}">다음 할 일 보기</a>` : ''}</li>`;
    }).join('');
    return `<a class="link" href="#">목록</a><h1 tabindex="-1">${report ? '연결 결과' : '결과 연결'}</h1>
      ${report ? `<ul>${rows}</ul><h2>다른 결과 연결</h2>` : '<p class="soft">Colab에서 복사한 등록 결과를 붙여 넣으세요.</p>'}
      <label for="code">등록 결과</label><textarea id="code" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="여기를 길게 눌러 붙여넣기"></textarea>
      <p id="error" class="warn" role="alert"></p><button class="btn main" id="apply">연결하기</button>
      <h2>파일이 있다면</h2><label for="file">links.json 선택</label><input type="file" id="file" accept=".json,application/json">
      <h2>앱에서 복사한 링크 한 개</h2><label for="which">레시피</label>
      <select id="which" class="btn">${recipes.map(r => `<option value="${r.slug}">${esc(r.title)}</option>`).join('')}</select>
      <p></p><label for="url">공유 링크</label><textarea id="url" style="min-height:60px" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
      <button class="btn" id="one">이 링크 연결</button>
      <p class="small soft note">${canStore ? '연결한 링크는 이 브라우저에만 저장돼요. Safari가 오래 쓰지 않은 저장값을 지울 수 있으니, 사라지면 등록 결과를 다시 연결하세요.' : '이 브라우저가 저장을 막고 있어 페이지를 닫으면 링크가 사라져요.'}</p>`;
  }

  const account = first => `<a class="link" href="${first ? '#' + first.slug : '#'}">${first ? esc(first.title) : '목록'}</a><h1 tabindex="-1">내 xBloom 계정</h1><div id="account"></div>`;
  function save(result) { links = importText(recipes, links, JSON.stringify(result), now()).store; write(KEY, links); }

  const route = () => { let h = ''; try { h = decodeURIComponent(location.hash.slice(1)); } catch {} return h.split(/[/=]/).filter(Boolean).at(-1) || ''; };

  function render() {
    const name = route(), r = recipes.find(x => x.slug === name);
    const linking = /^account(?:-(.+))?$/.exec(name), first = linking && recipes.find(x => x.slug === linking[1]);
    view.innerHTML = linking ? account(first) : r ? detail(r) : name === 'connect' ? connect() : list();
    if (linking) BrewAccount.mount(document.getElementById('account'), { recipes, first: first && first.slug, save });
    if (r) brewSchedule(document.getElementById('schedule'), { title: r.title, config: r.config, ice: r.ice || 0 });
    document.getElementById('bean-shops').hidden = Boolean(r || linking) || name === 'connect';
    document.title = r ? `${r.title} · 지훈의 브루 레시피` : '지훈의 브루 레시피';
  }

  const fail = message => { const e = document.getElementById('error'); e.textContent = message; e.scrollIntoView({ block: 'center' }); };
  function finish(store, items) {
    links = store; report = items; write(KEY, links); render(); scrollTo(0, 0); view.querySelector('h1').focus();
  }
  function apply(text) {
    try { const out = importText(recipes, links, text, now()); finish(out.store, out.items); } catch (e) { fail(e.message); }
  }

  view.addEventListener('click', async e => {
    if (e.target.id === 'apply') apply(document.getElementById('code').value);
    if (e.target.id === 'one') {
      const store = { ...links }, item = plainLink(recipes, store, document.getElementById('which').value, document.getElementById('url').value, now());
      item.outcome === 'invalid' ? fail('share-h5.xbloom.com으로 시작하는 공식 공유 링크를 넣어 주세요.') : finish(store, [item]);
    }
    if (e.target.id === 'share') {
      try {
        if (navigator.share) await navigator.share({ title: document.title, url: location.href });
        else { await navigator.clipboard.writeText(location.href); e.target.textContent = '페이지 주소를 복사했어요'; }
      } catch (error) { if (error.name !== 'AbortError') e.target.textContent = '공유하지 못했어요. 주소창의 주소를 복사해 주세요'; }
    }
  });
  view.addEventListener('change', async e => {
    if (e.target.id === 'file' && e.target.files[0]) apply(await e.target.files[0].text());
    if (e.target.id === 'brewed') {
      const r = recipes.find(x => x.slug === route());
      if (e.target.checked) brewed[r.slug] = r.fingerprint; else delete brewed[r.slug];
      write(BREWED, brewed);
    }
  });
  addEventListener('hashchange', () => { if (route() !== 'connect') report = null; render(); scrollTo(0, 0); view.querySelector('h1').focus(); });
  render();
}
