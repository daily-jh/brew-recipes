/* 레시피 상세 화면의 '예약 추출' 링크.
   사용법: brewSchedule(넣을_요소, { title, config, ice })
     title  화면 이름, config  recipes.json의 config, ice  서버에 담는 얼음 g (없으면 0)
   PC 주소는 이 브라우저에만 저장한다. 예약 프로그램은 같은 와이파이에서만 열린다. */
(function () {
  const KEY = 'brew-scheduler-url';
  const read = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const write = v => { try { localStorage.setItem(KEY, v); } catch { /* 저장 못 해도 이번에는 열린다 */ } };
  // 집 안 네트워크 주소만 받는다. 그 밖의 주소로 레시피를 보내지 않는다.
  function clean(text) {
    const t = String(text).trim();
    const m = /^(?:http:\/\/)?((?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3})(?::(\d{2,5}))?\/?$/.exec(t);
    if (!m || !m[1].split('.').every(part => String(Number(part)) === part && Number(part) <= 255)) return '';
    const port = Number(m[2] || 8765);
    return port > 0 && port <= 65535 ? `http://${m[1]}:${port}/` : '';
  }
  function encode(obj) {
    let s = '';
    for (const b of new TextEncoder().encode(JSON.stringify(obj))) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  window.brewSchedule = function (box, recipe) {
    const data = encode({ title: recipe.title, config: recipe.config, ice: recipe.ice || 0 });
    const setup = document.createElement('section');
    setup.className = 'stack';
    setup.innerHTML = `<h3>bleUI 예약 추출</h3>
      <p>집 PC에서 bleUI 2.5.0을 실행하고 머신을 연결하세요. 웹 화면을 닫아도 PC가 켜져 있으면 예약한 시간에 추출을 시작해요.</p>
      <details><summary>처음 연결하기</summary><div><a href="https://github.com/ennemate/xBloom-bleUI/releases/tag/v2.5.0" target="_blank" rel="noopener">bleUI 2.5.0 받기</a><p>PC에서 아래 파일을 받아 bleUI의 static 안에 넣으세요. 같은 와이파이에서 PC 주소를 입력하세요. 기본 포트는 8000입니다.</p><a href="brew-clock.html" download="brew-clock.html">예약 화면 파일 받기</a></div></details>
      <form class="stack"><label>bleUI PC 주소 <input required placeholder="192.168.0.10:8000" autocapitalize="off" autocomplete="off"></label><button class="btn main">예약 화면 열기</button><p role="status"></p></form>`;
    const form = setup.querySelector('form'), host = form.querySelector('input');
    try { host.value = localStorage.getItem('brew-bleui-host') || ''; } catch {}
    form.onsubmit = event => {
      event.preventDefault();
      const raw = host.value.trim();
      const addr = clean(/:\d+\/?$/.test(raw) ? raw : raw.replace(/\/$/, '') + ':8000');
      if (!addr) {
        form.querySelector('[role=status]').textContent = '집 안의 PC 주소와 포트를 확인하세요.';
        return;
      }
      try { localStorage.setItem('brew-bleui-host', new URL(addr).host); } catch {}
      location.assign(addr + 'brew-clock.html#' + encodeURIComponent(recipe.slug) + '/' + encodeURIComponent(recipe.fingerprint));
    };
    const legacy = document.createElement('details');
    legacy.innerHTML = '<summary>기존 예약 프로그램 연결</summary>';
    const legacyBody = document.createElement('div');
    legacy.append(legacyBody);
    box.replaceChildren(setup, legacy);
    const draw = editing => {
      legacyBody.replaceChildren();
      const url = clean(read());
      if (url && !editing) {
        const a = document.createElement('a');
        a.className = 'btn'; a.textContent = '이 레시피로 예약 추출'; a.href = url + '#add=' + data;
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'link'; b.textContent = 'PC 주소 바꾸기'; b.onclick = () => draw(true);
        legacyBody.append(a, b);
        return;
      }
      const f = document.createElement('form');
      const label = document.createElement('label');
      label.textContent = '예약 추출용 PC 주소';
      const input = document.createElement('input');
      input.placeholder = '192.168.0.10:8765'; input.value = url; input.autocapitalize = 'off'; input.autocomplete = 'off';
      input.style.cssText = 'display:block;width:100%;min-height:48px;margin-top:6px;padding:0 12px;font:16px inherit;border:1.5px solid currentColor;border-radius:12px;background:transparent;color:inherit';
      const msg = document.createElement('p');
      msg.setAttribute('role', 'status'); msg.textContent = 'PC의 브루 예약 창에 나온 주소를 한 번만 입력하세요.';
      const save = document.createElement('button');
      save.className = 'btn'; save.textContent = '주소 저장';
      label.append(input); f.append(label, msg, save);
      f.onsubmit = e => {
        e.preventDefault();
        const v = clean(input.value);
        if (!v) { msg.textContent = '192.168.0.10:8765 같은 집 안 주소를 입력해 주세요.'; return; }
        write(v); draw(false);
      };
      legacyBody.append(f);
    };
    draw(false);
  };
})();
