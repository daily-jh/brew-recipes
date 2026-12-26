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

  // 클라우드 / 공유 링크 recipeVo 를 홈페이지 표준 레시피 형식으로 변환
  function normalizeCloudRecipe(vo, meta = {}) {
    if (!vo || typeof vo !== 'object') throw new Error('레시피 정보를 읽지 못했어요.');
    let rawPours = vo.pourList;
    if ((!Array.isArray(rawPours) || !rawPours.length) && typeof vo.pourDataJSONStr === 'string') {
      try { rawPours = JSON.parse(vo.pourDataJSONStr); } catch { rawPours = []; }
    }
    if (!Array.isArray(rawPours) || !rawPours.length) {
      throw new Error('이 항목에는 푸어 단계 정보가 없어 가져올 수 없어요.');
    }
    const pourList = rawPours.map((p, i) => ({
      theName: p.theName || (i === 0 ? 'Bloom' : `Pour${i}`),
      volume: Math.max(5, Math.round(Number(p.volume) || 0)),
      temperature: Number(p.temperature) === 0 ? 0 : Math.round(Number(p.temperature) || 93),
      flowRate: Math.round((Number(p.flowRate) || 3.0) * 10) / 10,
      pattern: [1, 2, 3].includes(Number(p.pattern)) ? Number(p.pattern) : 3,
      pausing: Math.max(0, Math.round(Number(p.pausing) || 0)),
      isEnableVibrationBefore: Number(p.isEnableVibrationBefore) === 1 ? 1 : 2,
      isEnableVibrationAfter: Number(p.isEnableVibrationAfter) === 1 ? 1 : 2,
    }));
    const water = pourList.reduce((s, p) => s + p.volume, 0);
    const dose = Math.round((Number(vo.dose) || 15) * 10) / 10;
    const grandWater = Math.round((water / dose) * 100) / 100;
    const grinderSize = Math.round(Number(vo.grinderSize) || 60);
    const rpm = Math.round(Number(vo.rpm) || 80);
    const title = String(vo.theName || meta.title || '내 xBloom 레시피').trim();
    const shareUrl = root.Brew.officialUrl(vo.shareRecipeLink || meta.shareUrl || '');
    const idSeed = String(vo.tableId || meta.id || title).replace(/[^a-zA-Z0-9가-힣]/g, '').slice(0, 18);
    let hCode = 0;
    for (const ch of `${title}:${water}:${grinderSize}`) hCode = ((hCode << 5) - hCode + ch.charCodeAt(0)) | 0;
    const source = meta.source || (shareUrl ? 'shared' : 'cloud');
    const slug = `xb-${idSeed.toLowerCase() || 'cloud'}-${Math.abs(hCode).toString(36).slice(0, 5)}`;
    const bypassOn = Number(vo.isEnableBypassWater) === 1 && Number(vo.bypassVolume) > 0 ? 1 : 2;
    const bypassVol = bypassOn === 1 ? Math.round(Number(vo.bypassVolume) || 0) : 0;
    const bypassTempRaw = vo.bypassTemp ?? vo.bypassTemperature;
    const bypassTemperature = Number(bypassTempRaw) === 0 ? 0 : (bypassOn === 1 ? Math.round(Number(bypassTempRaw) || 85) : 0);

    return {
      slug,
      title,
      tag: source === 'shared' ? '공유 레시피' : '내 xBloom',
      water,
      notes: shareUrl ? ['xBloom 공유 링크에서 가져온 레시피예요.'] : ['내 xBloom 계정에서 가져온 레시피예요.'],
      source,
      ...(shareUrl ? { shareUrl } : {}),
      fingerprint: `xb-${slug}-${water}-${grinderSize}`,
      config: {
        theName: title,
        dose,
        grandWater,
        grinderSize,
        rpm,
        cupType: Number(vo.cupType) || 2,
        adaptedModel: Number(vo.adaptedModel) || 1,
        isEnableBypassWater: bypassOn,
        bypassVolume: bypassVol,
        ...(bypassOn === 1 ? { bypassTemperature } : {}),
        isSetGrinderSize: 1,
        pourList,
      },
    };
  }

  async function importSharedLink(rawLink) {
    const url = root.Brew.officialUrl(rawLink);
    if (!url) throw new Error('https://share-h5.xbloom.com/?id=... 형식의 공식 공유 링크를 넣어 주세요.');
    const vo = await fetchShared(url);
    if (!vo) throw new Error('공유 링크에서 레시피 상세 정보를 받지 못했어요.');
    return normalizeCloudRecipe(vo, { shareUrl: url, source: 'shared' });
  }

  // ---- 세션 저장 (비밀번호는 저장하지 않고 로그인 토큰만 유지) ----
  const SESSION_KEY = 'brew-xbloom-session';
  function loadSession(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      if (!storage) return null;
      const raw = JSON.parse(storage.getItem(SESSION_KEY));
      if (!raw || !Number(raw.memberId) || !raw.token) return null;
      return { memberId: Number(raw.memberId), token: String(raw.token), email: String(raw.email || '') };
    } catch { return null; }
  }
  function saveSession(s, persist = true, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    if (!storage) return;
    try {
      if (persist && s && Number(s.memberId) && s.token) {
        storage.setItem(SESSION_KEY, JSON.stringify({ memberId: Number(s.memberId), token: String(s.token), email: String(s.email || '') }));
      } else {
        storage.removeItem(SESSION_KEY);
      }
    } catch {}
  }
  function clearSession(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try { if (storage) storage.removeItem(SESSION_KEY); } catch {}
  }

  // ---- 화면 ----
  let session = loadSession();

  function h(tag, props, ...kids) {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(k => k !== null && k !== undefined && k !== ''));
    return n;
  }

  // 옵션: recipes 원장, first 먼저 보여 줄 slug, save(report), onImportRecipes(list)
  function mount(box, { recipes, first, save, onImportRecipes }) {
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
        if (e instanceof Rejected) { session = null; clearSession(); message = `세션이 만료되었거나 요청이 거절됐어요. 다시 로그인해 주세요. (${e.message})`; }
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

    async function resolveCloudRow(o) {
      const link = root.Brew.officialUrl(o.shareRecipeLink || '');
      let vo = o;
      if ((!(vo.pourList && vo.pourList.length) && !vo.pourDataJSONStr) && link) {
        vo = await fetchShared(link);
      }
      return normalizeCloudRecipe(vo, { shareUrl: link, source: link ? 'shared' : 'cloud', id: o.tableId });
    }

    const importCloudRows = rows => run('계정 레시피 가져오는 중', async () => {
      const imported = [];
      for (const o of rows) {
        try { imported.push(await resolveCloudRow(o)); } catch {}
      }
      if (!imported.length) { message = '가져올 수 있는 푸어 정보가 있는 레시피를 찾지 못했어요.'; return; }
      if (onImportRecipes) onImportRecipes(imported);
      message = `내 계정의 레시피 ${imported.length}종을 홈페이지에 가져왔어요.`;
    });

    function loginForm() {
      const email = h('input', { type: 'email', id: 'xb-email', name: 'username', autocomplete: 'username', required: true, className: 'field' });
      const password = h('input', { type: 'password', id: 'xb-password', name: 'password', autocomplete: 'current-password', required: true, className: 'field' });
      const remember = h('input', { type: 'checkbox', id: 'xb-remember', checked: true });
      const alertBox = h('p', { className: 'warn', role: 'alert' }, message);
      const form = h('form', { noValidate: true },
        h('label', { htmlFor: 'xb-email' }, 'xBloom 이메일'), email,
        h('label', { htmlFor: 'xb-password' }, 'xBloom 비밀번호'), password,
        h('label', { className: 'check', style: 'border-top:1px solid var(--line);margin-bottom:10px' }, remember, '로그인 상태 유지 (이 기기에서 재로그인 생략)'),
        alertBox,
        h('button', { className: 'btn main', disabled: Boolean(busy) }, busy || '로그인하고 계정 확인'),
        h('p', { className: 'small soft note' }, '비밀번호는 저장하지 않아요. 로그인 상태 유지를 켜면 세션 토큰만 이 브라우저에 보관해 새로고침해도 유지되며, 로그아웃하면 즉시 삭제돼요. xBloom 공식 페이지는 아니에요.'));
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
        const keep = remember.checked;
        password.value = '';
        run('확인하는 중', async () => {
          try {
            const logged = await login(id, secret);
            session = { ...logged, email: id };
            saveSession(session, keep);
          } catch (error) {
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
        h('p', { className: 'small soft', style: 'margin-bottom:6px' }, session.email ? `로그인 유지 중 · ${session.email}` : '로그인 상태 유지 중'),
        h('p', { role: 'status' }, busy || `기본 ${ordered.length}종 중 ${linked}종이 계정에 맞게 저장돼 있어요.`),
        h('p', { className: message.includes('가져왔어요') ? 'small' : 'warn', role: 'alert' }, message),
        absent.length > 1 && !busy ? h('button', { className: first ? 'btn' : 'btn main', type: 'button', onclick: () => add(absent) }, `없는 ${absent.length}종 모두 등록`) : '',
        others.length ? h('div', { className: 'stack', style: 'margin-top:16px' },
          h('div', { className: 'title' },
            h('h3', {}, `내 계정의 다른 레시피 ${others.length}개`),
            onImportRecipes ? h('button', { className: 'btn main sm', type: 'button', disabled: Boolean(busy), onclick: () => importCloudRows(others) }, '모두 대시보드로 가져오기') : ''),
          h('ul', { className: 'files' }, ...others.map(o => {
            const url = root.Brew.officialUrl(o.shareRecipeLink || '');
            return h('li', {},
              h('span', {}, String(o.theName || '이름 없음')),
              h('div', { style: 'display:flex;gap:8px;align-items:center' },
                onImportRecipes ? h('button', { className: 'btn subtle sm', type: 'button', disabled: Boolean(busy), onclick: () => importCloudRows([o]) }, '가져오기') : '',
                url ? h('a', { className: 'link small', href: url, target: '_blank', rel: 'noopener' }, '공유 링크') : ''));
          }))) : '',
        h('ul', { style: 'margin-top:16px' }, ...ordered.map(row)),
        h('button', { className: 'btn subtle', type: 'button', disabled: Boolean(busy), onclick: () => run('확인하는 중', refresh) }, '계정 다시 확인'),
        h('button', { className: 'link', type: 'button', disabled: Boolean(busy), onclick: () => { session = null; clearSession(); results.clear(); others = []; message = ''; draw(); } }, '로그아웃'));
    }

    draw();
    if (session) run('확인하는 중', refresh);
  }

  root.BrewAccount = {
    encrypt, serialize, login, readList, judge, register, differences,
    fetchShared, normalizeCloudRecipe, importSharedLink,
    loadSession, saveSession, clearSession, getSession: () => session, mount,
  };
})(globalThis);
