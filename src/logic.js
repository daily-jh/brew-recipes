// 화면과 무관한 규칙: 링크 형식, 저장값 이관, 결과 파일 해석, 상태 판정.
(function (root) {
  const GOOD = ['created', 'matched'];
  const LABELS = {
    created: '신규 저장 · 값 일치', matched: '기존 값 일치', mismatch: '값 확인 필요', duplicate: '같은 이름이 여러 개',
    pending: '저장 확인 중', unreadable: '저장된 값 조회 실패', failed: '등록 실패',
  };

  function officialUrl(text) {
    try {
      const u = new URL(String(text).trim());
      const ok = u.protocol === 'https:' && u.host === 'share-h5.xbloom.com' && u.pathname === '/' && !u.username && !u.password && u.searchParams.get('id');
      return ok ? u.href : '';
    } catch { return ''; }
  }

  // 상태: verified(값 일치) unverified(형식만 확인) recheck(설정이 바뀜) saved(저장됨, 링크 없음) problem none
  function stateOf(recipe, record) {
    if (!record) return 'none';
    const bad = record.result && record.fingerprint === recipe.fingerprint && !GOOD.includes(record.result.status);
    if (record.url) {
      if (record.verified) return record.fingerprint === recipe.fingerprint ? 'verified' : 'recheck';
      if (bad) return 'problem';
      // 설정이 바뀐 적 있는 레시피는 어느 버전의 링크인지 URL만으로 알 수 없다.
      return recipe.original ? 'recheck' : 'unverified';
    }
    if (bad) return 'problem';
    return record.result && record.fingerprint === recipe.fingerprint ? 'saved' : 'none';
  }

  function plainLink(recipes, store, slug, value, at) {
    const recipe = recipes.find(r => r.slug === slug);
    if (!recipe) return { slug, outcome: 'unknown' };
    const url = officialUrl(value);
    if (!url) return { slug, outcome: 'invalid' };
    const old = store[slug];
    if (old && old.verified && old.fingerprint === recipe.fingerprint) return { slug, outcome: 'kept' };
    store[slug] = { url, verified: false, fingerprint: null, result: null, at };
    return { slug, outcome: stateOf(recipe, store[slug]) };
  }

  // 예전 저장소 {slug: url}. 원래 값은 지우지 않고 새 저장소로 옮겨 읽기만 한다.
  function migrate(recipes, legacy, at) {
    const store = {};
    if (legacy && typeof legacy === 'object') for (const [slug, url] of Object.entries(legacy)) plainLink(recipes, store, slug, url, at);
    return store;
  }

  function applyResult(recipes, store, r, at) {
    const slug = String(r && r.slug);
    const recipe = recipes.find(x => x.slug === slug);
    if (!recipe) return { slug, outcome: 'unknown' };
    if (r.fingerprint !== recipe.fingerprint) return { slug, outcome: 'outdated' };
    if (!Object.hasOwn(LABELS, r.status)) return { slug, outcome: 'invalid' };
    const old = store[slug], url = officialUrl(r.url), good = GOOD.includes(r.status);
    const result = { status: r.status, detail: String(r.detail || '').slice(0, 600) };
    const held = old && old.verified && old.fingerprint === recipe.fingerprint;
    if (good && url) store[slug] = { url, verified: true, fingerprint: recipe.fingerprint, result, at };
    else if (held && r.status !== 'mismatch') return { slug, outcome: 'kept', result }; // 일시적 조회 실패로 검증된 링크를 버리지 않는다
    else store[slug] = { url: old ? old.url : '', verified: false, fingerprint: recipe.fingerprint, result, at };
    return { slug, outcome: stateOf(recipe, store[slug]), result };
  }

  // 결과 코드, 결과 파일, 예전 links.json 을 읽는다. 원본 store 는 바꾸지 않는다.
  function importText(recipes, store, text, at) {
    let data;
    try { data = JSON.parse(String(text).trim()); } catch { throw new Error('결과를 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('등록 결과 형식이 아니에요.');
    const next = { ...store };
    let items;
    if (data.format === 'jh-brew-links') {
      if (data.version !== 2 || !Array.isArray(data.results)) throw new Error('지원하지 않는 결과 버전이에요.');
      items = data.results.map(r => applyResult(recipes, next, r, at));
    } else {
      items = Object.entries(data).map(([slug, url]) => plainLink(recipes, next, slug, url, at));
    }
    if (!items.some(i => !['unknown', 'invalid'].includes(i.outcome))) throw new Error('이 홈페이지의 레시피와 맞는 항목이 없어요.');
    return { store: next, items };
  }

  function timeline(pours) {
    let t = 0;
    return pours.map(p => {
      const start = t, pour = p.volume / p.flowRate;
      t += pour + p.pausing;
      return { start, pour, pause: p.pausing, end: t };
    });
  }

  root.Brew = { LABELS, officialUrl, stateOf, plainLink, migrate, importText, timeline };
})(globalThis);
