// 추출 기록과 내 원두의 계산. 화면도 저장소도 모르는 순수 함수라 Node 테스트에서 그대로 돈다.
//   원두 bean  { id, name, shop, url, price, grams, left, roast, process, roastedOn, boughtAt, grinds: { 레시피: 분쇄도 } }
//   기록 brew  { id, at, slug, title, tone, beanId, beanName, dose, grind, water, cup, seconds, planned, status, taste, again, trace: [[초, 물, 컵]] }
(function (root) {
  const DAY = 86400000;
  // 볶은 뒤 쉬는 날. 로스터 안내의 범위(라이트 5~12일, 미디엄 3~10일, 다크 1~5일) 가운데쯤이다.
  const REST = { '라이트': 7, '미디엄-라이트': 6, '미디엄': 5, '미디엄-다크': 4, '다크': 3 };
  const ROASTS = Object.keys(REST);
  const PROCESSES = ['워시드', '내추럴', '허니', '무산소 발효', '디카페인', '블렌드'];
  const BEST_UNTIL = 28, FADED = 42; // 볶은 뒤 4주까지 좋고, 6주쯤이면 향이 눈에 띄게 준다
  const PACKS = [100, 200, 250, 500, 1000];
  const KEEP_BREWS = 300, KEEP_TRACES = 40;
  const TASTES = [
    { value: -2, label: '많이 시어요' }, { value: -1, label: '조금 시어요' }, { value: 0, label: '딱 좋아요' },
    { value: 1, label: '조금 써요' }, { value: 2, label: '많이 써요' },
  ];
  const tasteLabel = v => (TASTES.find(t => t.value === v) || {}).label || '';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const restDays = roast => REST[roast] || 5;
  const dayStart = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // 'YYYY-MM-DD' 를 이 기기의 날짜로 읽는다. new Date(글자)는 UTC라 하루가 밀릴 수 있다.
  const fromDate = text => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null; };

  function freshness(bean, now) {
    const roasted = fromDate(bean.roastedOn);
    if (roasted === null) return { key: 'unknown', age: null };
    const age = Math.round((dayStart(now) - roasted) / DAY), rest = restDays(bean.roast);
    if (age < rest) return { key: 'resting', age, wait: rest - age };
    if (age <= BEST_UNTIL) return { key: 'best', age, until: BEST_UNTIL - age };
    return { key: age <= FADED ? 'late' : 'faded', age };
  }

  // 최근 2주에 하루 몇 g을 썼는지. 기록이 3번보다 적으면 하루 한 잔으로 본다.
  function pace(brews, now, cup = 15) {
    const recent = brews.filter(b => now - Date.parse(b.at) < 14 * DAY);
    if (recent.length < 3) return { perDay: cup, guessed: true };
    const first = Math.min(...recent.map(b => Date.parse(b.at)));
    const days = clamp(Math.round((dayStart(now) - dayStart(first)) / DAY) + 1, 3, 14);
    return { perDay: recent.reduce((n, b) => n + b.dose, 0) / days, guessed: false };
  }

  // 새 봉투는 배송되는 동안에도 쉰다. 그래서 둘을 더하지 않고 긴 쪽에 볶는 하루만 얹는다.
  function supply(beans, brews, now, { shipDays = 3, cup = 15 } = {}) {
    const open = beans.filter(b => b.left > 0);
    const left = open.reduce((n, b) => n + b.left, 0), { perDay, guessed } = pace(brews, now, cup);
    const latest = [...beans].sort((a, b) => Date.parse(b.boughtAt) - Date.parse(a.boughtAt))[0];
    const lead = 1 + Math.max(shipDays, restDays(latest && latest.roast));
    const runsOut = dayStart(now) + Math.floor(left / perDay) * DAY, orderBy = runsOut - lead * DAY;
    const wait = Math.round((orderBy - dayStart(now)) / DAY);
    const key = !beans.length ? 'none' : left < cup ? 'empty' : wait <= 0 ? 'now' : wait <= 3 ? 'soon' : 'ok';
    // 맛있는 기간 안에 다 마실 수 있는 가장 큰 봉투
    const drinkable = perDay * (BEST_UNTIL - restDays(latest && latest.roast));
    const pack = [...PACKS].reverse().find(g => g <= drinkable) || PACKS[0];
    return { key, left, cups: Math.floor(left / cup), perDay, guessed, runsOut, orderBy, wait, lead, pack };
  }

  const cupPrice = (bean, dose = 15) => bean.price > 0 && bean.grams > 0 ? Math.round(bean.price / bean.grams * dose) : null;

  // 원두마다 몇 잔을 마셨고 얼마나 맞았는지. 다시 살 순서가 된다.
  function rank(beans, brews) {
    const groups = new Map();
    for (const b of beans) {
      const key = `${b.shop}|${b.name}`.toLowerCase(), g = groups.get(key) || { bean: b, ids: [], times: 0 };
      g.ids.push(b.id); g.times++;
      if (Date.parse(b.boughtAt) >= Date.parse(g.bean.boughtAt)) g.bean = b;
      groups.set(key, g);
    }
    return [...groups.values()].map(g => {
      const mine = brews.filter(b => g.ids.includes(b.beanId)), rated = mine.filter(b => b.taste !== null && b.taste !== undefined);
      const good = rated.filter(b => b.taste === 0).length, again = mine.filter(b => b.again).length;
      // 한두 잔의 우연이 앞서지 않게 가상의 두 잔(한 잔 만족)을 섞는다.
      return { ...g, cups: mine.length, rated: rated.length, good, again, score: (good + again + 1) / (rated.length + again + 2) + (g.times - 1) * 0.1 };
    }).sort((a, b) => b.score - a.score || Date.parse(b.bean.boughtAt) - Date.parse(a.bean.boughtAt));
  }

  // 만족한 잔이 가장 많은 배전도와 가공. 만족한 잔이 두 잔은 있어야 말한다.
  function favorite(beans, brews) {
    const count = new Map();
    for (const b of brews) {
      const bean = beans.find(x => x.id === b.beanId);
      if (bean && (b.taste === 0 || b.again)) { const k = `${bean.roast}|${bean.process}`; count.set(k, (count.get(k) || 0) + 1); }
    }
    const top = [...count].sort((a, b) => b[1] - a[1])[0];
    if (!top || top[1] < 2) return null;
    const [roast, process] = top[0].split('|');
    return { roast, process, cups: top[1] };
  }

  // 같은 원두와 레시피의 평가로 다음 분쇄도를 고른다. 시면 가늘게(숫자를 작게), 쓰면 굵게.
  // 신 값과 쓴 값이 둘 다 있으면 그 사이를 반으로 좁힌다.
  function nextGrind(brews, beanId, slug) {
    const seen = brews.filter(b => b.beanId === beanId && b.slug === slug && b.grind && b.taste !== null && b.taste !== undefined)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const last = seen.at(-1);
    if (!last) return null;
    const from = last.grind, base = { from, taste: last.taste, tries: seen.length };
    if (last.taste === 0) return { ...base, grind: from, how: 'keep' };
    const good = seen.filter(b => b.taste === 0).at(-1);
    if (good && good.grind !== from) return { ...base, grind: good.grind, how: 'back' };
    const sour = seen.filter(b => b.taste < 0).map(b => b.grind), bitter = seen.filter(b => b.taste > 0).map(b => b.grind);
    const hi = Math.min(...sour), lo = Math.max(...bitter);
    if (sour.length && bitter.length && lo < hi) {
      if (hi - lo > 1) return { ...base, grind: Math.round((lo + hi) / 2), how: 'between', lo, hi };
      return { ...base, grind: from, how: 'limit', lo, hi }; // 분쇄도로는 더 좁힐 수 없다
    }
    const step = (Math.abs(last.taste) === 2 ? 5 : 3) * Math.sign(last.taste), grind = clamp(from + step, 1, 80);
    return { ...base, grind, how: grind === from ? 'limit' : 'step' };
  }

  // 계획에는 분쇄, 가열, 마지막 배수가 빠져 있다. 끝까지 잰 기록의 가운데 값으로 채운다.
  const DEFAULT_LEAD = 90;
  function overhead(brews) {
    const gaps = brews.filter(b => b.status === 'done' && b.seconds > 0 && b.planned > 0).slice(0, 9).map(b => b.seconds - b.planned).sort((a, b) => a - b);
    if (gaps.length < 2) return { seconds: DEFAULT_LEAD, measured: 0 };
    const mid = gaps.length >> 1;
    return { seconds: Math.round(clamp(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2, 0, 600)), measured: gaps.length };
  }

  // 완성 시각에서 거꾸로 센 시작 시각. 반복 예약이 분 단위라 시작은 분으로 내린다.
  const SEND_SECONDS = 10; // 레시피를 보내고 준비를 확인하는 시간
  function startFor(finishTs, planned, extra) { return Math.floor((finishTs - (planned + extra + SEND_SECONDS) * 1000) / 60000) * 60000; }

  function trim(brews) {
    return brews.slice(0, KEEP_BREWS).map((b, i) => i < KEEP_TRACES || !b.trace ? b : { ...b, trace: null });
  }

  const num = (v, lo, hi) => Number.isFinite(Number(v)) && v !== '' && v !== null ? clamp(Number(v), lo, hi) : 0;
  const text = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);
  const link = v => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href.slice(0, 500) : ''; } catch { return ''; } };
  const isoOr = (v, or) => Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : or;

  function makeBean(input, id, at) {
    const grams = num(input.grams, 0, 5000);
    const grinds = {};
    for (const [k, v] of Object.entries(input.grinds && typeof input.grinds === 'object' ? input.grinds : {})) if (num(v, 1, 80)) grinds[text(k, 80)] = Math.round(num(v, 1, 80));
    return {
      id: text(input.id, 40) || id, name: text(input.name, 60), shop: text(input.shop, 40), url: link(input.url),
      price: Math.round(num(input.price, 0, 1000000)), grams, left: input.left === undefined ? grams : num(input.left, 0, 5000),
      roast: ROASTS.includes(input.roast) ? input.roast : '라이트', process: PROCESSES.includes(input.process) ? input.process : '워시드',
      roastedOn: fromDate(input.roastedOn) === null ? '' : input.roastedOn, boughtAt: isoOr(input.boughtAt, at), grinds,
    };
  }

  function makeBrew(b) {
    const taste = TASTES.some(t => t.value === b.taste) ? b.taste : null;
    const trace = Array.isArray(b.trace) ? b.trace.filter(p => Array.isArray(p) && p.length === 3 && p.every(v => v === null || Number.isFinite(v))).slice(0, 200) : null;
    return {
      id: text(b.id, 40), at: isoOr(b.at, new Date(0).toISOString()), slug: text(b.slug, 80), title: text(b.title, 80), tone: text(b.tone, 12),
      beanId: text(b.beanId, 40), beanName: text(b.beanName, 60), dose: num(b.dose, 0, 40), grind: num(b.grind, 0, 80), water: num(b.water, 0, 2000),
      cup: b.cup === null || b.cup === undefined ? null : num(b.cup, 0, 2000), seconds: num(b.seconds, 0, 7200), planned: num(b.planned, 0, 7200),
      status: ['done', 'stopped', 'lost'].includes(b.status) ? b.status : 'lost', taste, again: b.again === true, trace,
    };
  }

  // Safari와 Bluefy는 저장 공간이 서로 다르다. 옮길 때 쓰는 글자이고, 합칠 때 있던 것은 지우지 않는다.
  const exportText = data => JSON.stringify({ format: 'jh-brew-journal', version: 1, beans: data.beans, brews: data.brews });
  function merge(data, raw, at) {
    let input;
    try { input = JSON.parse(String(raw).trim()); } catch { throw new Error('기록을 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요.'); }
    if (!input || input.format !== 'jh-brew-journal' || !Array.isArray(input.beans) || !Array.isArray(input.brews)) throw new Error('브루 기록 형식이 아니에요. 기록 화면의 ‘모두 복사’로 복사한 글을 넣어 주세요.');
    const knownBeans = new Set(data.beans.map(b => b.id)), knownBrews = new Set(data.brews.map(b => b.id));
    const newBeans = input.beans.filter(b => b && b.id && b.name && !knownBeans.has(b.id)).map(b => makeBean(b, b.id, at));
    const newBrews = input.brews.filter(b => b && b.id && b.slug && !knownBrews.has(b.id)).map(makeBrew);
    // 이미 있는 봉투에 저쪽 기기의 잔이 더해지면 그만큼 남은 양도 준다.
    const beans = data.beans.map(b => ({ ...b, left: Math.max(0, Math.round((b.left - newBrews.filter(x => x.beanId === b.id).reduce((n, x) => n + x.dose, 0)) * 10) / 10) }));
    return {
      beans: [...beans, ...newBeans], brews: trim([...data.brews, ...newBrews].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))),
      addedBeans: newBeans.length, addedBrews: newBrews.length,
    };
  }

  root.BrewJournal = {
    DAY, ROASTS, PROCESSES, TASTES, tasteLabel, restDays, freshness, pace, supply, cupPrice, rank, favorite, nextGrind,
    overhead, startFor, trim, makeBean, makeBrew, exportText, merge,
  };
})(globalThis);
