// xBloom 계정 연동. 이 브라우저가 xBloom 서버와 직접 통신한다.
// 비밀번호는 로그인 요청에만 쓰고, 로그인 정보는 페이지가 열려 있는 동안 메모리에만 둔다. 어디에도 저장하지 않는다.
// 요청 형식은 비공식 xBloom Recipe CLI(xbloom_client.py)와 같고, 판정 규칙은 register.py 와 같다.
(function (root) {
  const BASE = 'https://client-api.xbloom.com/';
  const MODULUS = 'b82c5e34199ef649d84cca5efae4afe2e2763908f707cf643520a58a67d4bbf7198aec6f295216d57f81192ef9cd175fbd22f385414295e59ed934dbe2a92a67aa5f6d013fbcf89fc77b447ba5c8abbd54b181daf68bd57f0bf826a80119e6a553cd19dddee59d1682b33dd101c4fd08a68ac9d5505b0aff74c8148e855c4ef9';
  const FIELDS = { dose: '원두량', grandWater: '비율', grinderSize: '분쇄도', rpm: 'RPM', cupType: '컵', isEnableBypassWater: '가수' };
  const POUR_FIELDS = { volume: '물량', temperature: '온도', flowRate: '유속', pattern: '패턴', pausing: 'Pause', isEnableVibrationBefore: '전 진동', isEnableVibrationAfter: '후 진동' };
  const PAGE = 100;

  class Rejected extends Error {} // 서버가 분명히 거절함

  // RSA 1024 PKCS#1 v1.5, 117바이트씩. WebCrypto에 이 방식의 암호화가 없어 직접 계산한다.
  function encrypt(text, modulus = MODULUS) {
    const n = BigInt('0x' + modulus), data = new TextEncoder().encode(text), out = [];
    for (let at = 0; at < data.length; at += 117) {
      const block = data.subarray(at, at + 117), padded = new Uint8Array(128);
      padded[1] = 2;
      const pad = padded.subarray(2, 127 - block.length);
      crypto.getRandomValues(pad);
      for (let i = 0; i < pad.length; i++) while (pad[i] === 0) crypto.getRandomValues(pad.subarray(i, i + 1));
      padded.set(block, 128 - block.length);
      let m = 0n;
      for (const b of padded) m = (m << 8n) | BigInt(b);
      let c = m;
      for (let i = 0; i < 16; i++) c = c * c % n; // 지수 65537 = 2^16 + 1
      c = c * m % n;
      out.push(...c.toString(16).padStart(256, '0').match(/../g).map(h => parseInt(h, 16)));
    }
    return btoa(out.map(b => String.fromCharCode(b)).join(''));
  }

  // CLI는 이 값들을 실수로 보낸다(16 → 16.0). 서버가 받던 모양을 그대로 유지한다.
  const serialize = form => JSON.stringify(form).replace(/("(?:dose|grandWater|grinderSize|bypassTemp|bypassVolume)":)(\d+)(?=[,}])/g, '$1$2.0');

  async function post(endpoint, form, secret = true) {
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 20000);
    try {
      const res = await fetch(BASE + endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, credentials: 'omit', cache: 'no-store',
        body: secret ? encrypt(serialize(form)) : JSON.stringify(form), signal: abort.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.result !== 'success') throw new Rejected(String((data && data.info) || '사유 없음').slice(0, 200));
      return data;
    } finally { clearTimeout(timer); }
  }

  const common = { interfaceVersion: 20240918, skey: 'testskey', phoneType: 'Android', clientType: 2, languageType: 1 };
  const signed = s => ({ ...common, memberId: s.memberId, token: s.token });

  async function login(email, password) {
    const data = await post('tMemberLogin.thtml', { ...common, email, password, jpushId: '' });
    const memberId = Number(data.member && data.member.tableId);
    if (!memberId) throw new Error('회원 정보가 없는 응답');
    return { memberId, token: data.token || '' };
  }

  async function readList(session) {
    const rows = [], seen = new Set();
    for (let page = 1; page <= 10; page++) {
      const { list } = await post('tuMyTeaRecipeCreated.tuhtml', { ...signed(session), pageNumber: page, countPerPage: PAGE, adaptedModel: 1 });
      if (!Array.isArray(list)) throw new Error('목록 형식이 다름');
      const fresh = list.filter(r => !seen.has(r.tableId));
      fresh.forEach(r => seen.add(r.tableId));
      rows.push(...fresh);
      if (list.length < PAGE) return { rows, complete: true };
      if (!fresh.length) break;
    }
    return { rows, complete: false };
  }

  const create = (session, c) => post('tuRecipeAdd.tuhtml', {
    ...signed(session), theName: c.theName, dose: c.dose, grandWater: c.grandWater, grinderSize: c.grinderSize, rpm: c.rpm,
    cupType: c.cupType, adaptedModel: c.adaptedModel, isEnableBypassWater: c.isEnableBypassWater, isSetGrinderSize: c.isSetGrinderSize,
    theColor: '#C9D5B8', theSubsetId: 0, bypassTemp: 85, bypassVolume: c.bypassVolume, subSetType: 2, appPlace: [4],
    createTimeStamp: Date.now(), isShortcuts: 2, pourDataJSONStr: JSON.stringify(c.pourList),
  });

  const fetchShared = async link => (await post('RecipeDetail.html', { tableIdOfRSA: new URL(link).searchParams.get('id'), interfaceVersion: 19700101, skey: 'testskey' }, false)).recipeVo;

  const num = v => v === null || v === undefined || v === '' ? NaN : Number(v);
  const same = (a, b) => Math.abs(num(a) - num(b)) < .005;
  const show = v => Number.isFinite(num(v)) ? String(+num(v).toFixed(4)) : '없음';

  function differences(config, saved) {
    const found = Object.entries(FIELDS).filter(([k]) => !same(config[k], saved[k])).map(([k, label]) => `${label} ${show(config[k])} → 저장값 ${show(saved[k])}`);
    const pours = saved.pourList || [];
    if (pours.length !== config.pourList.length) return [...found, `푸어 ${config.pourList.length}개 → 저장값 ${pours.length}개`];
    config.pourList.forEach((want, i) => {
      for (const [k, label] of Object.entries(POUR_FIELDS)) if (!same(want[k], pours[i][k])) found.push(`${i + 1}차 ${label} ${show(want[k])} → 저장값 ${show(pours[i][k])}`);
    });
    if (!found.length) {
      const total = saved.dose * saved.grandWater, poured = pours.reduce((s, p) => s + Number(p.volume), 0);
      if (Math.abs(total - poured) >= .005) found.push(`레시피 총량 ${show(total)}ml / 푸어 합계 ${show(poured)}ml`);
    }
    return found;
  }

  async function inspect(row, config) {
    const link = root.Brew.officialUrl(row.shareRecipeLink || '');
    let note = '공식 링크가 아직 없어요. xBloom 앱의 공유 메뉴에서 만들 수 있어요';
    if (link) {
      try {
        const shared = await fetchShared(link);
        if (shared) {
          const diff = differences(config, shared);
          return diff.length ? { status: 'mismatch', url: '', detail: diff.join(' · ') } : { status: 'matched', url: link, detail: '' };
        }
      } catch { /* 아래에서 목록의 값으로 비교한다 */ }
      note = '공유 링크 조회 실패. 잠시 뒤 다시 확인하면 링크를 받을 수 있어요';
    }
    if (!(row.pourList || []).length) return { status: 'unreadable', url: '', detail: '목록에 푸어 값이 없어 비교하지 못했어요' };
    const diff = differences(config, row);
    return diff.length ? { status: 'mismatch', url: '', detail: diff.join(' · ') } : { status: 'matched', url: '', detail: note };
  }

  // 계정에 이미 있는 항목만 판정한다. 없으면 absent, 목록을 다 읽지 못했으면 unreadable.
  async function judge(list, config) {
    const found = list.rows.filter(r => r.theName === config.theName);
    if (found.length > 1) return { status: 'duplicate', url: '', detail: `계정에 같은 이름이 ${found.length}개 있어 자동으로 고르지 않았어요. 앱에서 하나만 남겨 주세요` };
    if (found.length) return inspect(found[0], config);
    if (!list.complete) return { status: 'unreadable', url: '', detail: '계정의 레시피 목록을 끝까지 읽지 못해 같은 이름이 있는지 알 수 없어요' };
    return { status: 'absent', url: '', detail: '' };
  }

  const sleep = s => new Promise(done => setTimeout(done, s * 1000));

  async function register(session, config, wait = sleep) {
    const before = await judge(await readList(session), config);
    if (before.status !== 'absent') return before;
    try { await create(session, config); } catch (e) {
      if (e instanceof Rejected) return { status: 'failed', url: '', detail: `서버가 저장을 거절했어요 (${e.message})` };
      // 응답만 끊겼을 수 있으므로 목록에서 확인한다
    }
    for (const s of [0, 2, 4, 8]) {
      await wait(s);
      try {
        const now = await judge(await readList(session), config);
        if (now.status !== 'absent') return now.status === 'matched' ? { ...now, status: 'created' } : now;
      } catch { /* 다음 차례에 다시 읽는다 */ }
    }
    return { status: 'pending', url: '', detail: '저장 요청은 보냈지만 목록에 아직 없어요. 앱에서 확인한 뒤 다시 시도해 주세요' };
  }

  // ---- 화면 ----
  let session = null; // 새로고침하거나 닫으면 사라진다

  function h(tag, props, ...kids) {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(k => k !== null && k !== undefined && k !== ''));
    return n;
  }

  // 옵션: recipes 원장, first 먼저 보여 줄 slug, save(report) 결과를 홈페이지 저장소에 반영
  function mount(box, { recipes, first, save }) {
    const ordered = [...recipes].sort((a, b) => (b.slug === first) - (a.slug === first));
    const results = new Map();
    let others = [], busy = '', message = '';

    function record(recipe, r) {
      results.set(recipe.slug, r);
      if (r.status !== 'absent') save({ format: 'jh-brew-links', version: 2, results: [{ slug: recipe.slug, fingerprint: recipe.fingerprint, ...r }] });
    }

    async function run(label, work) {
      if (busy) return;
      busy = label; message = ''; draw();
      try { await work(); } catch (e) {
        if (e instanceof Rejected) { session = null; message = `xBloom이 요청을 받지 않았어요. 다시 로그인해 주세요. (${e.message})`; }
        else message = 'xBloom 서버와 통신하지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
      }
      busy = ''; draw();
    }

    const refresh = async () => {
      const list = await readList(session);
      const names = new Set(recipes.map(r => r.config.theName));
      others = list.rows.filter(r => !names.has(r.theName));
      for (const r of ordered) { record(r, await judge(list, r.config)); draw(); }
    };

    const add = targets => run('등록하는 중', async () => {
      for (const r of targets) { busy = `${r.title} 등록하는 중`; draw(); record(r, await register(session, r.config)); }
    });

    function loginForm() {
      const email = h('input', { type: 'email', id: 'xb-email', name: 'username', autocomplete: 'username', required: true, className: 'field' });
      const password = h('input', { type: 'password', id: 'xb-password', name: 'password', autocomplete: 'current-password', required: true, className: 'field' });
      const alertBox = h('p', { className: 'warn', role: 'alert' }, message);
      const form = h('form', { noValidate: true },
        h('label', { htmlFor: 'xb-email' }, 'xBloom 이메일'), email,
        h('label', { htmlFor: 'xb-password' }, 'xBloom 비밀번호'), password,
        alertBox,
        h('button', { className: 'btn main', disabled: Boolean(busy) }, busy || '로그인하고 계정 확인'),
        h('p', { className: 'small soft note' }, '이 기기에서 xBloom 서버로 바로 로그인해요. 비밀번호와 로그인 정보는 저장하지 않아 페이지를 닫으면 사라져요. xBloom 공식 페이지는 아니에요.'));
      form.onsubmit = e => {
        e.preventDefault();
        if (busy) return;
        const id = email.value.trim(), secret = password.value;
        if (!id || !secret) {
          message = 'xBloom 이메일과 비밀번호를 모두 입력해 주세요.';
          alertBox.textContent = message;
          (!id ? email : password).focus();
          return;
        }
        password.value = '';
        run('확인하는 중', async () => {
          try { session = await login(id, secret); } catch (error) {
            if (error instanceof Rejected) { message = `로그인하지 못했어요. 이메일과 비밀번호를 확인해 주세요. (${error.message})`; return; }
            throw error;
          }
          await refresh();
        });
      };
      return form;
    }

    function row(r) {
      const got = results.get(r.slug), card = h('li', { className: 'card' }, h('strong', {}, r.title));
      if (!got) { card.append(h('p', { className: 'soft' }, busy ? '확인하는 중' : '확인 전')); return card; }
      const good = ['created', 'matched'].includes(got.status);
      card.append(h('p', { className: good ? '' : got.status === 'absent' ? 'soft' : 'warn' }, got.status === 'absent' ? '계정에 아직 없어요' : root.Brew.LABELS[got.status]));
      if (got.detail) card.append(h('p', { className: 'small soft' }, got.detail));
      if (got.url) card.append(h('a', { className: 'btn main', href: got.url, target: '_blank', rel: 'noopener' }, 'xBloom에서 열기'));
      if (got.status === 'absent') card.append(h('button', { className: r.slug === first ? 'btn main' : 'btn', type: 'button', disabled: Boolean(busy), onclick: () => add([r]) }, '내 계정에 등록'));
      return card;
    }

    function draw() {
      if (!session) { box.replaceChildren(loginForm()); return; }
      const absent = ordered.filter(r => (results.get(r.slug) || {}).status === 'absent');
      const linked = [...results.values()].filter(r => ['created', 'matched'].includes(r.status)).length;
      box.replaceChildren(
        h('p', { role: 'status' }, busy || `6종 중 ${linked}종이 계정에 맞게 저장돼 있어요.`),
        h('p', { className: 'warn', role: 'alert' }, message),
        absent.length > 1 && !busy ? h('button', { className: first ? 'btn' : 'btn main', type: 'button', onclick: () => add(absent) }, `없는 ${absent.length}종 모두 등록`) : '',
        h('ul', { style: 'margin-top:16px' }, ...ordered.map(row)),
        others.length ? h('details', {}, h('summary', {}, `계정의 다른 레시피 ${others.length}개`), h('ul', { className: 'files' }, ...others.map(o => {
          const url = root.Brew.officialUrl(o.shareRecipeLink || '');
          return h('li', {}, h('span', {}, String(o.theName || '이름 없음')), url ? h('a', { href: url, target: '_blank', rel: 'noopener' }, '열기') : h('span', { className: 'soft' }, '링크 없음'));
        }))) : '',
        h('button', { className: 'btn', type: 'button', disabled: Boolean(busy), onclick: () => run('확인하는 중', refresh) }, '계정 다시 확인'),
        h('button', { className: 'link', type: 'button', disabled: Boolean(busy), onclick: () => { session = null; results.clear(); others = []; message = ''; draw(); } }, '로그아웃'));
    }

    draw();
    if (session) run('확인하는 중', refresh);
  }

  root.BrewAccount = { encrypt, serialize, login, readList, judge, register, differences, mount };
})(globalThis);
