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
    return m ? `http://${m[1]}:${m[2] || 8765}/` : '';
  }
  function encode(obj) {
    let s = '';
    for (const b of new TextEncoder().encode(JSON.stringify(obj))) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  window.brewSchedule = function (box, recipe) {
    const data = encode({ title: recipe.title, config: recipe.config, ice: recipe.ice || 0 });
    const draw = editing => {
      box.replaceChildren();
      const url = clean(read());
      if (url && !editing) {
        const a = document.createElement('a');
        a.className = 'btn'; a.textContent = '이 레시피로 예약 추출'; a.href = url + '#add=' + data;
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'link'; b.textContent = 'PC 주소 바꾸기'; b.onclick = () => draw(true);
        box.append(a, b);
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
      box.append(f);
    };
    draw(false);
  };
})();
