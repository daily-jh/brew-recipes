// 추출 기록과 내 원두의 계산. 화면도 저장소도 모르는 순수 함수라 Node 테스트에서 그대로 돈다.
//   원두 bean  { id, name, shop, url, price, grams, left, roast, process, roastedOn, boughtAt, grinds: { 레시피: 분쇄도 }, about, pick, grade }  grade 는 내가 매긴 'SSS' | 'S' | 'A' | 'B' | ''
//     about { from: 'page' | 'photo' | 'search' | 'user', desc, origin, notes, body, acidity }  상품 페이지나 캡처에서 읽거나 직접 적은 것. 세기는 '2/4'처럼 판매처의 칸 수 그대로    pick { slug, why }  이 원두에 고른 레시피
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
  const STRENGTHS = [{ value: -1, label: '연해요' }, { value: 0, label: '알맞아요' }, { value: 1, label: '진해요' }];
  const FAR_GRIND = 6; // 원래 분쇄도에서 이보다 멀어져야 하면 레시피가 원두에 맞지 않는 것으로 본다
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

  // 등급이 없는 원두는 아직 모르는 것이라 B보다는 앞에 둔다.
  const GRADE_WEIGHT = { SSS: 4, S: 3, A: 2, '': 1, B: 0 };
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
    }).sort((a, b) => GRADE_WEIGHT[b.bean.grade || ''] - GRADE_WEIGHT[a.bean.grade || ''] || b.score - a.score || Date.parse(b.bean.boughtAt) - Date.parse(a.bean.boughtAt));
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

  // 다음 비율. 0.5씩 옮기되 원두량 × 비율이 정수가 되는 첫 값을 고른다(15g이면 1씩 움직인다).
  function shiftRatio(dose, from, dir) {
    for (let r = dir > 0 ? Math.floor(from * 2 + 1.01) / 2 : Math.ceil(from * 2 - 1.01) / 2, i = 0; i < 6; i++, r += dir / 2) if (Math.abs(dose * r - Math.round(dose * r)) < 1e-6) return r;
    return Math.round(dose * (from + dir / 2)) / dose;
  }

  // 다음 잔에서 바꿀 것 하나. 시거나 쓰면 분쇄도, 맛은 좋은데 농도가 아쉬우면 물의 비율이다. 둘을 함께 바꾸지 않는다.
  // base는 레시피의 처음 값 { grind, dose, ratio }. 답의 grind와 ratio는 다음 잔의 값 전부다.
  function nextStep(brews, beanId, slug, base) {
    const seen = brews.filter(b => b.beanId === beanId && b.slug === slug && b.grind && b.taste !== null && b.taste !== undefined).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), last = seen.at(-1);
    if (!last) return null;
    // 배율을 바꿔 내린 잔의 끝수는 버린다.
    const snap = v => Math.abs(v - base.ratio) < 0.15 ? base.ratio : Math.round(base.dose * v) / base.dose, ratioOf = b => b.dose && b.water ? snap(b.water / b.dose) : base.ratio, ratio = ratioOf(last), near = (a, b) => Math.abs(a - b) < 0.2;
    if (last.taste !== 0) {
      const a = nextGrind(brews, beanId, slug), far = a.how === 'step' && Math.abs(a.grind - base.grind) > FAR_GRIND;
      return { ...a, ratio, fromRatio: ratio, ...(far ? { grind: last.grind, how: 'far' } : {}) };
    }
    const keep = { grind: last.grind, from: last.grind, ratio, fromRatio: ratio, taste: 0, tries: seen.length };
    if (!last.strength) return { ...keep, how: 'keep' };
    const next = shiftRatio(base.dose, ratio, last.strength); // 연하면 물을 줄이고 진하면 늘린다
    const back = seen.some(b => b.taste === 0 && near(ratioOf(b), next) && (b.strength || 0) === -last.strength);
    if (back || Math.abs(next - base.ratio) > 2.01) return { ...keep, how: 'limit' };
    return { ...keep, ratio: next, how: last.strength < 0 ? 'less' : 'more' };
  }

  // 분쇄도와 비율만 바꾼 레시피. 첫 푸어(뜸)는 그대로 두고 나머지 푸어를 같은 비율로 늘리거나 줄인다.
  function withSet(r, set) {
    const c = r.config, water = set.ratio ? Math.round(c.dose * set.ratio) : r.water, grind = set.grind || c.grinderSize, hold = c.pourList.length > 1 ? 1 : 0;
    if (water === r.water) return grind === c.grinderSize ? r : { ...r, config: { ...c, grinderSize: grind } };
    const rest = c.pourList.slice(hold).map(p => p.volume), sum = rest.reduce((n, v) => n + v, 0), want = water - (r.water - sum);
    if (want < rest.length) return r;
    const exact = rest.map(v => v * want / sum), out = exact.map(Math.floor);
    const order = exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]);
    for (let k = 0, left = want - out.reduce((n, v) => n + v, 0); k < left; k++) out[order[k][1]]++;
    return { ...r, water, config: { ...c, grinderSize: grind, grandWater: Math.round(water / c.dose * 100) / 100, pourList: c.pourList.map((p, i) => i < hold ? p : { ...p, volume: out[i - hold] }) } };
  }

  // ---- 레시피의 버전. 1은 처음 값이라 적지 않고, 바꾼 값은 2부터 쌓는다. def는 기본으로 쓰는 버전 ----
  const sameSet = (a, b) => a.grind === b.grind && Math.abs(a.ratio - b.ratio) < 0.05;
  const VERSION = /^[\w가-힣-]{1,80}$/;
  function makeVersion(v, at) {
    const grind = Math.round(num(v && v.grind, 0, 80)), ratio = Math.round(num(v && v.ratio, 0, 40) * 1000) / 1000;
    return grind && ratio >= 4 ? { n: Math.max(2, Math.round(num(v.n, 0, 999))), grind, ratio, why: text(v.why, 120), beanName: text(v.beanName, 60), at: isoOr(v.at, at) } : null;
  }
  function addVersion(all, slug, set, base, at) {
    const now = all[slug] || { def: 1, list: [] };
    if (sameSet(set, base)) return { all, n: 1 };
    const old = now.list.find(v => sameSet(v, set));
    if (old) return { all, n: old.n };
    const made = makeVersion({ ...set, n: Math.max(1, ...now.list.map(v => v.n)) + 1, at }, at);
    // 오래된 것부터 줄이되 기본으로 정한 버전은 남긴다.
    const list = [...now.list, made], drop = list.length > 20 ? list.find(v => v.n !== now.def) : null;
    return { all: { ...all, [slug]: { ...now, list: list.filter(v => v !== drop) } }, n: made.n };
  }
  const baseOf = r => ({ grind: r.config.grinderSize, dose: r.config.dose, ratio: r.water / r.config.dose });
  // 분쇄 가이드가 예전에 따로 적던 { 레시피: 분쇄도 }를 버전으로 바꾼다. 버전이 없던 레시피만 기본으로 정한다.
  function takeGrinds(all, grinds, recipes, at) {
    let out = all;
    for (const [slug, grind] of Object.entries(grinds && typeof grinds === 'object' && !Array.isArray(grinds) ? grinds : {})) {
      const r = recipes.find(x => x.slug === slug);
      if (!r || !r.config || !Number.isInteger(grind) || grind < 1 || grind > 80) continue;
      const base = baseOf(r), first = !out[slug], made = addVersion(out, slug, { grind, ratio: base.ratio, why: '분쇄 가이드에서 정한 분쇄도' }, base, at);
      out = first && made.n > 1 ? { ...made.all, [slug]: { ...made.all[slug], def: made.n } } : made.all;
    }
    return out;
  }
  function mergeVersions(have, input, at) {
    const out = { ...have };
    for (const [slug, v] of Object.entries(input && typeof input === 'object' && !Array.isArray(input) ? input : {})) {
      const rows = (v && Array.isArray(v.list) ? v.list : []).map(x => makeVersion(x, at)).filter(Boolean).slice(-20);
      if (!VERSION.test(slug) || !rows.length) continue;
      if (!out[slug]) { const seen = new Set(), list = rows.filter(x => !seen.has(x.n) && seen.add(x.n)); out[slug] = { def: list.some(x => x.n === v.def) ? v.def : 1, list }; continue; }
      for (const x of rows) if (!out[slug].list.some(y => sameSet(x, y)) && out[slug].list.length < 20) out[slug] = { ...out[slug], list: [...out[slug].list, { ...x, n: Math.max(...out[slug].list.map(y => y.n)) + 1 }] };
    }
    return out;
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

  // 홈페이지를 여러 탭에서 열어 두면 탭마다 옛 목록을 쥐고 있다. 그대로 저장하면 다른 탭이 남긴 것이 지워진다.
  // base 는 이 탭이 마지막으로 맞춘 목록, mine 은 이 탭의 지금 목록, disk 는 저장된 목록. 이 탭이 고친 것만 얹는다.
  function sync(base, mine, disk, key = 'id') {
    if (!Array.isArray(disk)) return mine; // 저장값이 사라졌으면 이 탭에 남은 것을 지킨다
    const by = list => new Map(list.filter(x => x && x[key]).map(x => [x[key], x])), was = by(base), here = by(mine), there = by(disk);
    const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
    const kept = mine.filter(x => there.has(x[key]) || !was.has(x[key]) || !same(x, was.get(x[key])))
      .map(x => there.has(x[key]) && was.has(x[key]) && same(x, was.get(x[key])) ? there.get(x[key]) : x);
    const added = [...there.values()].filter(x => !here.has(x[key]) && !was.has(x[key]));
    return [...added, ...kept];
  }

  function trim(brews) {
    return brews.slice(0, KEEP_BREWS).map((b, i) => i < KEEP_TRACES || !b.trace ? b : { ...b, trace: null });
  }

  // ---- 봉투 글자 읽기: AI가 준 JSON이나, 아이폰 사진에서 길게 눌러 복사한 봉투 글자 ----
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const bagPrompt = () => ['첨부한 원두 봉투 사진을 읽고 아래 JSON 하나만 코드블록으로 답해 주세요.', '사진에 없는 값은 빈 문자열로 두고 짐작하지 마세요. 날짜는 로스팅한 날만 넣고 소비기한은 넣지 마세요.', '```json',
    JSON.stringify({ name: '원두 이름', shop: '로스터리', grams: 200, roastedOn: 'YYYY-MM-DD', roast: ROASTS.join(' | '), process: PROCESSES.join(' | '), price: '' }, null, 2), '```'].join('\n');

  function readDate(t, now) {
    const make = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getMonth() === m - 1 && x.getDate() === +d ? x : null; };
    let m = /(20\d\d|\b\d\d)\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(t);
    let d = m && make(m[1].length === 2 ? 2000 + +m[1] : +m[1], +m[2], +m[3]);
    if (!m && (m = /\b(20\d\d)(\d\d)(\d\d)\b/.exec(t))) d = make(+m[1], +m[2], +m[3]);
    if (!m && (m = /(\d{1,2})\s*[./월]\s*(\d{1,2})/.exec(t))) { d = make(new Date(now).getFullYear(), +m[1], +m[2]); if (d && d.getTime() > now) d.setFullYear(d.getFullYear() - 1); }
    return d && d.getTime() <= now ? iso(d) : ''; // 앞날이면 볶은 날이 아니라 소비기한이다
  }
  function readRoast(t) {
    if (/미디엄\s*[-~]?\s*라이트|라이트\s*[-~]?\s*미디엄|약\s*중\s*배전|medium[\s-]*light|light[\s-]*medium/i.test(t)) return '미디엄-라이트';
    if (/미디엄\s*[-~]?\s*다크|중\s*강\s*배전|medium[\s-]*dark/i.test(t)) return '미디엄-다크';
    if (/라이트|약\s*배전|light/i.test(t)) return '라이트';
    if (/다크|강\s*배전|dark/i.test(t)) return '다크';
    return /미디엄|중\s*배전|medium/i.test(t) ? '미디엄' : '';
  }
  function readProcess(t) {
    if (/디카페인|decaf/i.test(t)) return '디카페인';
    if (/무산소|애너로빅|anaerobic|carbonic/i.test(t)) return '무산소 발효';
    if (/허니|honey/i.test(t)) return '허니';
    if (/내추럴|내츄럴|natural/i.test(t)) return '내추럴';
    if (/워시드|수세|washed/i.test(t)) return '워시드';
    return /블렌드|blend/i.test(t) ? '블렌드' : '';
  }
  // 읽은 값만 돌려준다. 못 읽은 칸은 넣지 않아 사용자가 적은 값을 지우지 않는다.
  function parseBag(raw, shops, now) {
    const t = String(raw || '').trim(), out = {}, put = (k, v) => { if (v) out[k] = v; };
    if (!t) return out;
    let data = null;
    const from = t.indexOf('{'), to = t.lastIndexOf('}');
    if (from >= 0 && to > from) { try { data = JSON.parse(t.slice(from, to + 1)); } catch {} }
    const grams = v => { const n = Math.round(Number(v)); return n >= 10 && n <= 5000 ? n : 0; };
    if (data && !Array.isArray(data)) {
      put('name', text(data.name, 60)); put('shop', text(data.shop, 40)); put('grams', grams(String(data.grams).replace(/[^\d.]/g, '')));
      put('roastedOn', readDate(String(data.roastedOn || ''), now)); put('roast', readRoast(String(data.roast || ''))); put('process', readProcess(String(data.process || '')));
      put('price', num(String(data.price || '').replace(/[^\d]/g, ''), 0, 1000000));
      return out;
    }
    const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
    const kg = /(\d+(?:\.\d+)?)\s*kg\b/i.exec(t), g = /(\d{2,4})\s*(?:g|그램)(?![a-z])/i.exec(t);
    put('grams', grams(kg ? kg[1] * 1000 : g && g[1]));
    const label = lines.findIndex(l => /로스팅|볶은|제조|배전\s*일|roast(?:ed)?\s*(?:on|date)/i.test(l));
    if (label >= 0) put('roastedOn', readDate(lines[label], now) || readDate(lines[label + 1] || '', now));
    put('roast', readRoast(lines.filter((_, i) => i !== label).join(' '))); put('process', readProcess(t));
    const flat = v => v.toLowerCase().replace(/\s+/g, ''), shop = shops.find(n => flat(t).includes(flat(n)));
    put('shop', shop);
    const name = lines.find(l => /에티오피아|콜롬비아|케냐|과테말라|코스타리카|파나마|브라질|온두라스|르완다|엘살바도르|인도네시아|페루|볼리비아|부룬디|니카라과|ethiopia|colombia|kenya|guatemala|costa rica|panama|brazil|honduras|rwanda|salvador|indonesia|peru|bolivia|burundi|블렌드|blend/i.test(l) && l.length <= 60);
    put('name', name);
    return out;
  }

  // ---- 물줄기 진단: 잰 값은 늘 보여 주고, 판단은 같은 레시피의 지난 두 잔 이상과 견줄 때만 한다 ----
  function measure(b) {
    if (!b.trace || b.status !== 'done') return null;
    const done = b.trace.find(p => p[1] !== null && p[1] >= b.water * 0.97), cups = b.trace.filter(p => p[2] !== null);
    if (!done || !cups.length) return null;
    const peak = Math.max(...cups.map(p => p[2])), end = cups.find(p => p[2] >= peak - 1);
    if (peak < b.dose * 0.5) return null;
    return { drain: Math.max(0, end[0] - done[0]), pourEnd: done[0], kept: Math.max(0, b.water - (b.cup || peak)) };
  }
  const middle = list => { const v = [...list].sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  function diagnose(brew, brews) {
    const now = measure(brew);
    if (!now) return null;
    const past = brews.filter(b => b.id !== brew.id && b.slug === brew.slug && b.water === brew.water && Date.parse(b.at) < Date.parse(brew.at)).map(b => ({ b, m: measure(b) })).filter(x => x.m);
    const same = past.filter(x => x.b.beanId === brew.beanId), base = same.length >= 2 ? same : past;
    if (base.length < 2) return { ...now, need: 2 - base.length, notes: [] };
    const usual = middle(base.map(x => x.m.drain)), end = middle(base.map(x => x.m.pourEnd)), kept = middle(base.map(x => x.m.kept)), notes = [];
    const slower = Math.round(now.drain - usual), late = Math.round(now.pourEnd - end), extra = Math.round(now.kept - kept);
    if (slower >= Math.max(8, usual * 0.3)) notes.push({ key: 'slow', by: slower });
    if (-slower >= Math.max(8, usual * 0.3)) notes.push({ key: 'fast', by: -slower });
    if (late >= 10) notes.push({ key: 'late', by: late });
    if (extra >= Math.max(10, brew.dose * 0.7)) notes.push({ key: 'kept', by: extra });
    return { ...now, usual: Math.round(usual), count: base.length, notes };
  }

  // ---- 한 달 결산. month 는 'YYYY-MM' ----
  const monthOf = at => iso(new Date(at)).slice(0, 7);
  // 딱 좋았던 잔이 많은 순. 같으면 많이 마신 순.
  function topOf(brews, pick) {
    const m = new Map();
    for (const b of brews) { const k = pick(b); if (k) { const v = m.get(k) || { key: k, cups: 0, good: 0, brew: b }; v.cups++; if (b.taste === 0) v.good++; m.set(k, v); } }
    return [...m.values()].sort((a, b) => b.good - a.good || b.cups - a.cups)[0] || null;
  }
  function month(beans, brews, key) {
    const mine = brews.filter(b => monthOf(b.at) === key), days = {};
    for (const b of mine) { const d = new Date(b.at).getDate(); (days[d] = days[d] || []).push(b); }
    const costs = mine.map(b => { const x = beans.find(y => y.id === b.beanId); return x && x.price > 0 && x.grams > 0 ? x.price / x.grams * b.dose : null; }).filter(v => v !== null);
    const bought = beans.filter(b => monthOf(b.boughtAt) === key);
    const [y, m] = key.split('-').map(Number);
    return {
      key, cups: mine.length, grams: Math.round(mine.reduce((n, b) => n + b.dose, 0)), good: mine.filter(b => b.taste === 0).length, rated: mine.filter(b => b.taste !== null).length,
      spent: bought.reduce((n, b) => n + b.price, 0), bags: bought.length, unpriced: bought.filter(b => !b.price).length,
      drunk: Math.round(costs.reduce((n, v) => n + v, 0)), priced: costs.length,
      bean: topOf(mine, b => b.beanName), recipe: topOf(mine, b => b.title), days, first: new Date(y, m - 1, 1).getDay(), length: new Date(y, m, 0).getDate(),
    };
  }

  // ---- 평생 기록. year 가 0이면 처음부터 지금까지 ----
  const yearOf = at => new Date(at).getFullYear();
  // 서버에만 남은 것을 더한다. 겹치면 이 브라우저의 것을 쓴다.
  function withPast(mine, past) { const here = new Set(mine.map(x => x.id)); return [...mine, ...past.filter(x => !here.has(x.id))]; }
  function lifetime(beans, brews, year) {
    const mine = brews.filter(b => !year || yearOf(b.at) === year), bought = beans.filter(b => !year || yearOf(b.boughtAt) === year), years = [...new Set(brews.map(b => yearOf(b.at)))].sort((a, b) => b - a);
    const bars = year ? Array.from({ length: 12 }, (_, i) => ({ key: i + 1, cups: 0 })) : [...years].reverse().map(y => ({ key: y, cups: 0 }));
    for (const b of mine) bars.find(x => x.key === (year ? new Date(b.at).getMonth() + 1 : yearOf(b.at))).cups++;
    return {
      year, years, bars, cups: mine.length, grams: Math.round(mine.reduce((n, b) => n + b.dose, 0)), good: mine.filter(b => b.taste === 0).length, rated: mine.filter(b => b.taste !== null).length,
      spent: bought.reduce((n, b) => n + b.price, 0), bags: bought.length, unpriced: bought.filter(b => !b.price).length, kinds: new Set(mine.map(b => b.beanName).filter(Boolean)).size,
      since: mine.length ? Math.min(...mine.map(b => Date.parse(b.at))) : null, most: [...bars].sort((a, b) => b.cups - a.cups)[0] || null,
      bean: topOf(mine, b => b.beanName), recipe: topOf(mine, b => b.title), like: favorite(beans, mine),
    };
  }
  // 딱 좋았던 잔의 분쇄도. 같은 원두를 다시 사도 이어지게 봉투가 아니라 이름을 본다.
  // same 은 원두와 레시피마다, roast 는 처음 사는 원두에 쓸 배전도와 레시피마다(두 가지 원두, 세 잔부터 말한다).
  function sweetSpots(beans, brews) {
    const roastOf = new Map(beans.map(b => [b.id, b.roast])), same = new Map(), roast = new Map();
    const add = (map, k, more, b) => { const g = map.get(k) || { ...more, good: [], rated: 0, names: new Set(), at: 0 }; g.rated++; if (b.taste === 0) { g.good.push(b.grind); g.names.add(b.beanName.toLowerCase()); g.at = Math.max(g.at, Date.parse(b.at) || 0); } map.set(k, g); };
    for (const b of brews) {
      if (!b.grind || b.taste === null || b.taste === undefined || !b.beanName) continue;
      add(same, `${b.beanName.toLowerCase()}|${b.slug}`, { name: b.beanName, slug: b.slug, title: b.title }, b);
      if (roastOf.get(b.beanId)) add(roast, `${roastOf.get(b.beanId)}|${b.slug}`, { name: roastOf.get(b.beanId), slug: b.slug, title: b.title }, b);
    }
    const done = map => [...map.values()].filter(g => g.good.length).map(({ good, names, ...g }) => ({ ...g, good: good.length, beans: names.size, lo: Math.min(...good), hi: Math.max(...good), grind: Math.round(middle(good)) })).sort((a, b) => b.good - a.good || b.at - a.at);
    return { same: done(same), roast: done(roast).filter(g => g.good >= 3 && g.beans >= 2) };
  }

  // ---- 오늘의 추천. 점수에 가장 크게 보탠 까닭을 함께 돌려준다 ----
  function recommend({ recipes, bean, brews, now }) {
    const at = new Date(now), hour = at.getHours(), mon = at.getMonth() + 1;
    const scored = recipes.map((r, i) => {
      const why = [], add = (n, key) => { score += n; if (n > 0 && key) why.push({ n, key }); };
      let score = -i * 0.01;
      const mine = brews.filter(b => b.slug === r.slug), here = mine.filter(b => bean && b.beanId === bean.id && b.taste !== null);
      const last = here[0], tuned = bean && bean.grinds[r.slug], ratio = bean && bean.ratios && bean.ratios[r.slug];
      if (last && ((tuned && tuned !== last.grind && last.taste !== 0) || (ratio && last.water && Math.abs(ratio - last.water / last.dose) > 0.2))) add(3.5, 'retry');
      else if (last && last.taste === 0) add(3, 'liked');
      else if (last) add(-1);
      else if (mine.some(b => b.taste === 0)) add(1.5, 'likedBefore');
      if (!mine.length) add(1, 'new');
      else {
        const days = Math.round((dayStart(now) - dayStart(Date.parse(mine[0].at))) / DAY);
        if (days === 0) add(-2.5); else if (days >= 7) add(1.2, 'longAgo');
      }
      if (bean && bean.pick && bean.pick.slug === r.slug) add(last ? 0 : 2.5, 'picked');
      if (r.ice) { if (mon >= 6 && mon <= 9) add(2, 'summer'); else if (mon === 12 || mon <= 2) add(-2); }
      if (hour >= 15 || hour < 4) add(Math.max(0, 16 - r.config.dose) * 0.5, 'late');
      if (bean && bean.left < r.config.dose) score -= 100;
      return { slug: r.slug, score, why: why.sort((a, b) => b.n - a.n).map(w => w.key).slice(0, 2) };
    }).sort((a, b) => b.score - a.score);
    return scored[0] && scored[0].score > -50 ? scored[0] : null;
  }

  // ---- 맛 대결 ----
  function standings(duels) {
    const table = new Map(), row = (slug, title) => table.get(slug) || table.set(slug, { slug, title, win: 0, draw: 0, lose: 0 }).get(slug);
    for (const d of duels) {
      const [x, y] = d.votes, a = row(d.a, d.aTitle), b = row(d.b, d.bTitle);
      if (x === y) { a.draw++; b.draw++; } else { (x > y ? a : b).win++; (x > y ? b : a).lose++; }
    }
    return [...table.values()].sort((a, b) => b.win - a.win || a.lose - b.lose);
  }

  // ---- 원두에 맞는 레시피 어림. 옅게 볶을수록 뜨거운 물을 넉넉히, 짙게 볶을수록 덜 뜨거운 물을 적게 쓴다 ----
  const BREW_AT = { '라이트': [93.5, 16.5], '미디엄-라이트': [92.5, 16], '미디엄': [91, 15.5], '미디엄-다크': [89, 15], '다크': [87, 14.5] };
  const SOFTER = ['내추럴', '무산소 발효', '디카페인']; // 향과 쓴맛이 쉽게 우러나는 가공은 1°C 낮춘다
  const FAR = 2.5; // 이보다 온도가 멀면 맞는 레시피가 없다고 본다
  function heat(r) {
    const hot = r.config.pourList.filter(p => p.temperature > 0), water = hot.reduce((n, p) => n + p.volume, 0);
    return water ? hot.reduce((n, p) => n + p.temperature * p.volume, 0) / water : 0;
  }
  function fit(bean, recipes, brews) {
    const [base, ratio] = BREW_AT[bean.roast] || BREW_AT['미디엄'], want = base - (SOFTER.includes(bean.process) ? 1 : 0);
    const liked = brews.find(b => b.beanId === bean.id && b.taste === 0 && recipes.some(r => r.slug === b.slug));
    if (liked) return { slug: liked.slug, how: 'liked', want };
    const near = recipes.filter(r => !r.ice).map(r => ({ slug: r.slug, gap: Math.abs(heat(r) - want), heat: Math.round(heat(r)), cost: Math.abs(heat(r) - want) + 0.4 * Math.abs(r.water / r.config.dose - ratio) }))
      .sort((a, b) => a.cost - b.cost)[0];
    return near && near.gap <= FAR ? { slug: near.slug, how: 'near', heat: near.heat, want } : { slug: '', how: 'none', want };
  }

  const num = (v, lo, hi) => Number.isFinite(Number(v)) && v !== '' && v !== null ? clamp(Number(v), lo, hi) : 0;
  const text = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);
  const link = v => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href.slice(0, 500) : ''; } catch { return ''; } };
  const isoOr = (v, or) => Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : or;

  const makeLevel = v => { const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(String(v || '')); return m && Number(m[2]) >= 3 && Number(m[2]) <= 10 && Number(m[1]) <= Number(m[2]) ? `${Number(m[1])}/${Number(m[2])}` : ''; };
  const GRADES = ['SSS', 'S', 'A', 'B'];
  const makeAbout = a => a && ['page', 'photo', 'search', 'user'].includes(a.from) ? { from: a.from, desc: text(a.desc, 240), origin: text(a.origin, 80), notes: text(a.notes, 120), body: makeLevel(a.body), acidity: makeLevel(a.acidity) } : null;
  // 다시 읽은 답에 빠진 값이 있어도 알던 것은 지우지 않는다.
  function mergeAbout(old, next) {
    if (!old || !next) return next || old || null;
    const keep = Object.fromEntries(['desc', 'origin', 'notes', 'body', 'acidity'].map(k => [k, next[k] || old[k] || '']));
    return { ...keep, from: next.from };
  }
  function makeBean(input, id, at) {
    const grams = num(input.grams, 0, 5000);
    const grinds = {}, ratios = {};
    for (const [k, v] of Object.entries(input.ratios && typeof input.ratios === 'object' ? input.ratios : {})) if (num(v, 4, 40)) ratios[text(k, 80)] = Math.round(num(v, 4, 40) * 1000) / 1000;
    for (const [k, v] of Object.entries(input.grinds && typeof input.grinds === 'object' ? input.grinds : {})) if (num(v, 1, 80)) grinds[text(k, 80)] = Math.round(num(v, 1, 80));
    return {
      id: text(input.id, 40) || id, name: text(input.name, 60), shop: text(input.shop, 40), url: link(input.url),
      price: Math.round(num(input.price, 0, 1000000)), grams, left: input.left === undefined ? grams : num(input.left, 0, 5000),
      roast: ROASTS.includes(input.roast) ? input.roast : '라이트', process: PROCESSES.includes(input.process) ? input.process : '워시드',
      roastedOn: fromDate(input.roastedOn) === null ? '' : input.roastedOn, boughtAt: isoOr(input.boughtAt, at), grinds, ratios,
      grade: GRADES.includes(input.grade) ? input.grade : '',
      about: makeAbout(input.about), pick: input.pick && input.pick.slug ? { slug: text(input.pick.slug, 80), why: text(input.pick.why, 300) } : null,
    };
  }

  function makeBrew(b) {
    const taste = TASTES.some(t => t.value === b.taste) ? b.taste : null;
    const trace = Array.isArray(b.trace) ? b.trace.filter(p => Array.isArray(p) && p.length === 3 && p.every(v => v === null || Number.isFinite(v))).slice(0, 200) : null;
    return {
      id: text(b.id, 40), at: isoOr(b.at, new Date(0).toISOString()), slug: text(b.slug, 80), title: text(b.title, 80), tone: text(b.tone, 12),
      beanId: text(b.beanId, 40), beanName: text(b.beanName, 60), dose: num(b.dose, 0, 40), grind: num(b.grind, 0, 80), water: num(b.water, 0, 2000),
      cup: b.cup === null || b.cup === undefined ? null : num(b.cup, 0, 2000), seconds: num(b.seconds, 0, 7200), planned: num(b.planned, 0, 7200),
      status: ['done', 'stopped', 'lost'].includes(b.status) ? b.status : 'lost', taste, strength: STRENGTHS.some(s => s.value === b.strength) ? b.strength : null, again: b.again === true, duel: text(b.duel, 40), trace,
      felt: Array.isArray(b.felt) ? [...new Set(b.felt.map(w => text(w, 30)).filter(Boolean))].slice(0, 12) : [],
      // took 은 봉투에서 실제로 뺀 양, unused 는 남은 양에서 빼지 않기로 한 잔. 예전 기록에는 없고, 없으면 원두량만큼 뺀 것으로 본다.
      ...(Number.isFinite(b.took) && b.took >= 0 ? { took: num(b.took, 0, 40) } : {}), ...(b.unused === true ? { unused: true } : {}),
    };
  }

  // 잘못 고른 원두로 남은 잔을 다른 봉투로 옮긴다. 먼저 봉투에는 뺀 만큼 돌려놓고 새 봉투에서 뺀다. to 가 없으면 원두를 고르지 않은 잔이 된다.
  // 지운 봉투의 잔은 새 봉투에서 쓴 것이 아니므로 남은 양을 건드리지 않는다.
  function moveBrew(beans, brew, to = null) {
    const from = beans.find(b => b.id === brew.beanId) || null, tenth = v => Math.round(v * 10) / 10;
    if (from && to && from.id === to.id) return { beans, brew };
    const unused = brew.unused === true || Boolean(brew.beanId && !from), back = from && !unused ? (brew.took ?? brew.dose) : 0, took = to && !unused ? tenth(Math.min(brew.dose, to.left)) : undefined;
    return {
      beans: beans.map(b => from && b.id === from.id ? { ...b, left: tenth(Math.min(Math.max(b.grams, b.left), b.left + back)) } : to && b.id === to.id && took ? { ...b, left: tenth(b.left - took) } : b),
      brew: makeBrew({ ...brew, beanId: to ? to.id : '', beanName: to ? to.name : '', took, unused }),
    };
  }

  const makeDuel = (d, at) => ({
    id: text(d.id, 40), at: isoOr(d.at, at), a: text(d.a, 80), b: text(d.b, 80), aTitle: text(d.aTitle, 80), bTitle: text(d.bTitle, 80),
    votes: [0, 1].map(i => Math.round(num(d.votes && d.votes[i], 0, 99))),
  });

  // Safari와 Bluefy는 저장 공간이 서로 다르다. 옮길 때 쓰는 글자이고, 합칠 때 있던 것은 지우지 않는다.
  // 보관 파일도 같은 형식에 레시피, 링크, 설정을 더한 것이다. 로그인 토큰은 부르는 쪽에서 넘기지 않는다.
  const exportText = data => JSON.stringify({
    format: 'jh-brew-journal', version: 1, beans: data.beans, brews: data.brews, duels: data.duels || [],
    ...(data.extras ? { savedAt: data.at, recipes: data.extras.recipes, links: data.extras.links, brewed: data.extras.brewed, versions: data.extras.versions, settings: data.extras.settings } : {}),
    ...(data.shots ? { shots: data.shots } : {}),
  });
  // 백업 파일을 열어 본다. 되돌리기 전에 무엇이 들었는지 보여 주려고 아무것도 바꾸지 않는다.
  function readBackup(raw) {
    let input;
    try { input = JSON.parse(String(raw).trim()); } catch { throw new Error('기록을 읽지 못했어요. 파일이 잘렸거나, 글을 처음부터 끝까지 복사하지 않았을 수 있어요.'); }
    if (!input || input.format !== 'jh-brew-journal' || !Array.isArray(input.beans) || !Array.isArray(input.brews)) throw new Error('브루 기록 형식이 아니에요. 기록 화면에서 보관한 파일이나 복사한 글을 넣어 주세요.');
    const count = v => Array.isArray(v) ? v.length : 0;
    return { at: isoOr(input.savedAt, ''), beans: count(input.beans), brews: count(input.brews), recipes: count(input.recipes), duels: count(input.duels), shots: Array.isArray(input.shots) ? input.shots : [] };
  }

  // ---- XBRW++ 와 주고받기. 형식은 그 앱의 docs/url-scheme.md 와 brewExport.ts(version 1)를 따른다 ----
  const fold = s => String(s || '').toLowerCase().replace(/[\s·,()]+/g, '');
  function xbrwLink(r, shareUrl, bean) {
    const share = root.Brew.officialUrl(shareUrl);
    if (!share) return '';
    const q = [['v', '1'], ['source', 'brew-recipes'], ['share', share], ['recipe.name', text(r.title, 100)]], add = (k, v) => { if (v) q.push([k, v]); };
    if (bean) { add('bean.name', bean.name); add('bean.roaster', bean.shop); add('bean.roastingDate', bean.roastedOn); add('bean.roast', bean.roast); add('bean.processing', bean.process); if (bean.about) { add('bean.origin', bean.about.origin); add('bean.aromatics', bean.about.notes); } }
    return `xbrw://import?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
  }
  function fromXbrw(raw, { recipes, slug, bean }) {
    let input;
    try { input = JSON.parse(String(raw).trim()); } catch { throw new Error('파일을 읽지 못했어요. XBRW++에서 내보낸 JSON 파일인지 확인해 주세요.'); }
    const x = input && input.brew;
    if (!x || typeof x !== 'object' || !x.id || !Number.isFinite(x.startedAt) || !(x.startedAt > 0 && x.startedAt < 8e15)) throw new Error('XBRW++ 추출 기록이 아니에요. 추출 화면에서 데이터로 내보낸 파일을 골라 주세요.');
    if (input.version !== 1) throw new Error('XBRW++의 새 형식이라 아직 읽지 못해요.');
    if (x.beverageKind === 'tea') throw new Error('차를 우린 기록은 커피 기록에 넣지 않아요.');
    const samples = (Array.isArray(input.samples) ? input.samples : []).filter(p => p && Number.isFinite(p.at) && p.at >= 0).sort((a, b) => a.at - b.at), poured = num(x.waterTotal, 0, 2000);
    if (!poured) throw new Error('물이 나오지 않은 기록이라 넣지 않았어요.');
    const r = recipes.find(v => v.slug === slug) || recipes.find(v => [v.title, v.config.theName].some(n => fold(n) && fold(n) === fold(x.recipeName)));
    const dose = num(x.dose, 1, 40) || (r ? r.config.dose : 0), ratio = num(x.ratio, 1, 40), grind = x.grinderUsed === false ? 0 : num(x.grindSize, 1, 80) || (r && x.grindSize === undefined ? r.config.grinderSize : 0);
    // 200점 안쪽으로 솎는다. 초 단위로 고쳐 우리 기록과 같은 모양으로 둔다.
    const gap = Math.max(2, Math.ceil((samples.length ? samples.at(-1).at / 1000 : 0) / 190)), trace = [], one = v => Number.isFinite(v) ? Math.round(Math.max(0, v) * 10) / 10 : null;
    for (const p of samples) { const s = Math.round(p.at / 1000); if (!trace.length || s >= trace.at(-1)[0] + gap) trace.push([s, one(p.water), one(p.cup)]); }
    const end = Number.isFinite(x.endedAt) ? Math.round((x.endedAt - x.startedAt) / 1000) : 0;
    return makeBrew({
      id: `xbrw-${text(x.id, 35).replace(/[^\w-]/g, '_')}`, at: new Date(x.startedAt).toISOString(), slug: r ? r.slug : 'xbrw', title: r ? r.title : text(x.recipeName, 80) || 'XBRW++ 추출', tone: r ? r.tone : '',
      beanId: bean ? bean.id : '', beanName: bean ? bean.name : '', dose, grind, water: Math.round(ratio && dose ? ratio * dose : r ? r.water : poured), cup: num(x.cupTotal, 0, 2000) || null, seconds: end,
      planned: 0, // 그 앱의 끝은 우리 계획 시간과 재는 법이 달라 완성 시각 계산에 넣지 않는다
      status: { done: 'done', endedOnMachine: 'done', cancelled: 'stopped', failed: 'stopped' }[x.outcome] || 'lost', taste: null, trace: trace.length ? trace : null,
    });
  }

  // 파일에서 온 레시피. 숫자는 고치지 않고, 화면이나 머신이 다룰 수 없는 값이 있으면 통째로 버린다.
  const SLUG = /^[\w가-힣-]{1,80}$/;
  function makeRecipe(r) {
    const c = r && r.config, inside = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi, onOff = v => v === 1 || v === 2;
    if (!c || !SLUG.test(r.slug) || !text(r.title, 60) || !['ai', 'shared', 'cloud'].includes(r.source) || !Array.isArray(c.pourList) || !c.pourList.length || c.pourList.length > 20) return null;
    if (!inside(c.dose, 1, 40) || !inside(c.grinderSize, 1, 100) || !inside(c.rpm, 1, 200) || !inside(c.grandWater, 1, 100) || !inside(r.water, 1, 2000)) return null;
    const pours = c.pourList.map(p => p && inside(p.volume, 1, 1000) && inside(p.temperature, 0, 100) && inside(p.flowRate, 0.5, 10) && [1, 2, 3].includes(p.pattern) && inside(p.pausing, 0, 600) && onOff(p.isEnableVibrationBefore) && onOff(p.isEnableVibrationAfter)
      ? { theName: text(p.theName, 40), volume: p.volume, temperature: p.temperature, flowRate: p.flowRate, pattern: p.pattern, pausing: p.pausing, isEnableVibrationBefore: p.isEnableVibrationBefore, isEnableVibrationAfter: p.isEnableVibrationAfter } : null);
    if (pours.includes(null) || pours.reduce((n, p) => n + p.volume, 0) !== r.water) return null;
    const bypass = c.isEnableBypassWater === 1 && inside(c.bypassVolume, 1, 500), shareUrl = root.Brew.officialUrl(r.shareUrl);
    return {
      slug: r.slug, title: text(r.title, 60), tag: text(r.tag, 24), water: r.water, ...(inside(r.ice, 1, 500) ? { ice: r.ice } : {}),
      notes: (Array.isArray(r.notes) ? r.notes : []).map(n => text(n, 300)).filter(Boolean).slice(0, 6), source: r.source, ...(shareUrl ? { shareUrl } : {}), fingerprint: text(r.fingerprint, 120),
      config: {
        theName: text(c.theName, 60) || text(r.title, 60), dose: c.dose, grandWater: c.grandWater, grinderSize: c.grinderSize, rpm: c.rpm,
        cupType: inside(c.cupType, 0, 9) ? c.cupType : 2, adaptedModel: inside(c.adaptedModel, 0, 9) ? c.adaptedModel : 1,
        isEnableBypassWater: bypass ? 1 : 2, bypassVolume: bypass ? c.bypassVolume : 0, ...(bypass ? { bypassTemperature: inside(c.bypassTemperature, 0, 100) ? c.bypassTemperature : 85 } : {}),
        isSetGrinderSize: 1, pourList: pours,
      },
    };
  }

  // 기록 말고 함께 보관한 것을 합친다. 이미 있는 레시피와 링크는 그대로 두고 없는 것만 더한다.
  function mergeExtras(have, raw, cores) {
    const input = JSON.parse(String(raw).trim()), obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const taken = new Set([...cores, ...have.recipes].map(r => r.slug)), recipes = [];
    const rows = Array.isArray(input.recipes) ? input.recipes : [];
    let skipped = 0;
    for (const row of rows) {
      const r = makeRecipe(row);
      if (!r) skipped++; else if (!taken.has(r.slug)) { taken.add(r.slug); recipes.push(r); }
    }
    const links = { ...have.links }, brewed = { ...have.brewed };
    for (const { slug } of cores) {
      const l = obj(obj(input.links)[slug]), url = root.Brew.officialUrl(l.url || ''), done = obj(input.brewed)[slug];
      if (url && !(links[slug] && links[slug].url)) links[slug] = { url, verified: l.verified === true, fingerprint: l.fingerprint ? text(l.fingerprint, 40) : null, result: null, at: isoOr(l.at, null) };
      if (typeof done === 'string' && !brewed[slug]) brewed[slug] = text(done, 40);
    }
    const all = [...cores, ...have.recipes, ...recipes], versions = mergeVersions(have.versions || {}, input.versions, new Date(0).toISOString());
    return { recipes: [...have.recipes, ...recipes], links, brewed, versions: takeGrinds(versions, input.grinds, all, new Date(0).toISOString()), settings: obj(input.settings), addedRecipes: recipes.length, skipped };
  }

  // 일주일 넘게 보관하지 않았고 그 뒤로 새 기록이 있을 때만 알린다. 한 번 들어와 보면 다시 일주일을 쉰다.
  function backupDue({ beans, brews }, state, now) {
    const times = [...beans.map(b => Date.parse(b.boughtAt)), ...brews.map(b => Date.parse(b.at))].filter(t => t > 0), at = Number(state.at) || 0;
    if (!times.length || Math.max(...times) <= at) return false;
    return now - Math.max(at, Number(state.seen) || 0, Math.min(...times)) > 7 * DAY;
  }
  function merge(data, raw, at) {
    readBackup(raw);
    const input = JSON.parse(String(raw).trim()), ID = /^[\w-]{1,40}$/; // id는 화면의 속성에 그대로 들어간다
    const knownBeans = new Set(data.beans.map(b => b.id)), knownBrews = new Set(data.brews.map(b => b.id));
    const newBeans = input.beans.filter(b => b && ID.test(b.id) && b.name && !knownBeans.has(b.id)).map(b => makeBean(b, b.id, at));
    const newBrews = input.brews.filter(b => b && ID.test(b.id) && b.slug && !knownBrews.has(b.id)).map(makeBrew);
    // 이미 있는 봉투에 저쪽 기기의 잔이 더해지면 그만큼 남은 양도 준다.
    const beans = data.beans.map(b => ({ ...b, left: Math.max(0, Math.round((b.left - newBrews.filter(x => x.beanId === b.id).reduce((n, x) => n + x.dose, 0)) * 10) / 10) }));
    const had = data.duels || [], newDuels = (Array.isArray(input.duels) ? input.duels : []).filter(d => d && d.id && d.a && d.b && !had.some(x => x.id === d.id)).map(d => makeDuel(d, at));
    return {
      duels: [...had, ...newDuels].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
      beans: [...beans, ...newBeans], brews: trim([...data.brews, ...newBrews].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))),
      addedBeans: newBeans.length, addedBrews: newBrews.length,
    };
  }

  root.BrewJournal = {
    DAY, GRADES, ROASTS, PROCESSES, TASTES, STRENGTHS, tasteLabel, restDays, freshness, pace, supply, cupPrice, rank, favorite, nextGrind, nextStep, shiftRatio, withSet, baseOf, addVersion, takeGrinds, mergeVersions,
    overhead, startFor, trim, sync, makeBean, makeBrew, moveBrew, makeDuel, makeRecipe, xbrwLink, fromXbrw, exportText, readBackup, merge, mergeExtras, backupDue,
    fit, makeAbout, mergeAbout, bagPrompt, parseBag, measure, diagnose, monthOf, month, withPast, lifetime, sweetSpots, recommend, standings,
  };
})(globalThis);
