// 분쇄도 단계(1~80)와 굵기(µm), 다른 그라인더 눈금을 서로 바꾼다. 화면은 screens.js 의 grindPage.
// 1단계 180µm, 80단계 1050µm는 xBloom-bleUI와 The Basic Barista 가이드가 함께 쓰는 값이다. 사이는 곧게 이은 어림이다.
// 다른 그라인더의 식도 bleUI가 공개한 어림값이라 영점과 원두에 따라 달라진다.
(function (root) {
  const MIN = 1, MAX = 80, FINE = 180, COARSE = 1050, STEP = (COARSE - FINE) / (MAX - MIN);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const exact = click => FINE + (click - MIN) * STEP;
  const toMicron = click => Math.round(exact(clamp(Math.round(Number(click)) || MIN, MIN, MAX)));

  // 가장 가까운 단계. 갈 수 없는 굵기면 끝 단계와 어느 쪽으로 벗어났는지를 준다.
  function fromMicron(um) {
    const v = Number(um);
    if (!Number.isFinite(v) || v <= 0) return null;
    const click = Math.round((v - FINE) / STEP) + MIN;
    return { um: Math.round(v), click: clamp(click, MIN, MAX), out: click < MIN ? 'fine' : click > MAX ? 'coarse' : '' };
  }

  const ZONES = [
    { to: 15, name: '에스프레소', note: '아주 가늘어서 드립에는 물이 잘 빠지지 않아요.' },
    { to: 32, name: '모카포트', note: '드립에는 가는 편이라 쓴맛과 떫은맛이 나기 쉬워요.' },
    { to: 48, name: '에어로프레스, 진한 드립', note: '물이 천천히 빠져 진하고 묵직해져요.' },
    { to: 64, name: '핸드드립', note: 'xBloom 드립 레시피가 가장 많이 쓰는 굵기예요.' },
    { to: 80, name: '굵은 드립, 프렌치프레스', note: '물이 빨리 빠져 깔끔하고 가벼워져요.' },
  ].map((z, i, all) => ({ ...z, from: i ? all[i - 1].to + 1 : MIN }));
  const zone = click => ZONES.find(z => click <= z.to) || ZONES.at(-1);

  const GRINDERS = [
    { key: 'c40', name: '코만단테 C40', unit: '클릭', min: 0, max: 40, step: 1, base: 100, per: 30, at: 0, start: 24 },
    { key: 'c40red', name: '코만단테 C40 (레드 클릭스)', unit: '클릭', min: 0, max: 80, step: 1, base: 100, per: 15, at: 0, start: 48 },
    { key: 'ek43', name: '말코닉 EK43', unit: '눈금', min: 1, max: 16, step: 0.1, base: 180, per: 60, at: 1, start: 11 },
    { key: 'ode2', name: '펠로우 오드 2세대', unit: '눈금', min: 1, max: 11, step: 0.1, base: 380, per: 130, at: 1, start: 4 },
  ];
  const grinder = key => GRINDERS.find(g => g.key === key);
  // 다른 그라인더 눈금 → { um, click, out }. 그 그라인더에 없는 눈금이면 null
  function convert(key, value) {
    const g = grinder(key), v = Number(value);
    if (!g || value === '' || !Number.isFinite(v) || v < g.min || v > g.max) return null;
    return fromMicron(g.base + (v - g.at) * g.per);
  }
  // xBloom 단계 → 다른 그라인더 눈금. 그 그라인더로 갈 수 없는 굵기면 null
  function settingFor(key, click) {
    const g = grinder(key), v = (exact(click) - g.base) / g.per + g.at, at = g.step === 1 ? Math.round(v) : Math.round(v * 10) / 10;
    return at < g.min || at > g.max ? null : at;
  }

  const PROMPT = `분쇄도 1~80은 약 ${FINE}~${COARSE}µm, 한 단계 ${Math.round(STEP)}µm. 다른 눈금은 µm로 바꿔 맞춰: C40 100+30×클릭, EK43 180+60×(눈금-1), 오드2 380+130×(눈금-1)`;

  root.BrewGrind = { MIN, MAX, STEP, ZONES, GRINDERS, toMicron, fromMicron, zone, grinder, convert, settingFor, PROMPT };
})(typeof window !== 'undefined' ? window : globalThis);
