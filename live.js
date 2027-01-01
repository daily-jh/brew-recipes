// 지금 내리는 한 잔을 따라간다. 머신의 저울 두 개(나온 물, 컵 무게)와 레시피를 맞춰 지금 단계와 끝을 알아낸다.
// 완료 신호(0x41)는 컵을 들어야 올 수 있어, 물이 다 나오고 컵 무게가 6초 동안 늘지 않으면 끝난 것으로 본다.
(function (root) {
  const PLATEAU_MS = 6000, SILENT_MS = 4 * 60000, LIMIT_MS = 15 * 60000;

  // 저울 값이 잠깐 튀면 가장 큰 물량이나 컵 무게로 남아 단계와 끝을 잘못 안다.
  // 물줄기(3.5ml/s)로 늘 수 없는 만큼 뛴 값은 3초 동안 이어질 때만 받는다. 컵을 올려놓은 것도 이렇게 받는다.
  const HOLD_MS = 3000, STEP = 15, RATE = 8;
  function steady() {
    let value = null, at = 0, held = null;
    return (v, now) => {
      if (value !== null && v > value + STEP + (now - at) / 1000 * RATE) {
        if (!held || v < held.v - STEP) held = { v, since: now };
        if (now - held.since < HOLD_MS) return value;
      }
      held = null; value = v; at = now;
      return v;
    };
  }

  function createTracker({ pours, dose, startedAt }) {
    const steps = root.Brew.timeline(pours), target = pours.reduce((n, p) => n + p.volume, 0), planned = steps.at(-1).end;
    const sums = pours.map((_, i) => pours.slice(0, i + 1).reduce((n, p) => n + p.volume, 0));
    let water = null, cup = null, firstWaterAt = null, reachedAt = [], peak = 0, roseAt = startedAt, busySeen = false, status = 'running', endedAt = null;
    const trace = [], waterOf = steady(), cupOf = steady();
    const end = (kind, now) => { if (status === 'running') { status = kind; endedAt = now; } };

    function push(t, now) {
      if (status !== 'running') return;
      if (t) {
        if (t.waterGrams !== null && t.waterGrams !== undefined) water = Math.max(water || 0, waterOf(t.waterGrams, now));
        if (t.weightGrams !== null && t.weightGrams !== undefined) cup = cupOf(t.weightGrams, now);
        if (t.busy) busySeen = true;
      }
      if (water > 0.5 && firstWaterAt === null) { firstWaterAt = now; roseAt = now; }
      if (cup !== null && cup > peak + 0.3) { peak = cup; roseAt = now; }
      sums.forEach((s, i) => { if (water !== null && water >= s - 2 && !reachedAt[i]) reachedAt[i] = now; });
      if (firstWaterAt !== null) {
        const sec = Math.round((now - firstWaterAt) / 1000), last = trace.at(-1);
        const point = [sec, water === null ? null : Math.round(water), cup === null ? null : Math.round(cup)];
        if (!last || sec >= last[0] + 2) trace.push(point);
      }
      const key = t && t.stateKey, poured = water !== null && water >= target * 0.85;
      if (t && t.supplyIssue) return end('stopped', now);
      if (key === 'complete' && (busySeen || firstWaterAt !== null)) return end('done', now);
      if (key === 'ready' && poured) return end('done', now);
      if (key === 'idle' && busySeen && now - startedAt > 5000) return end(poured || water === null ? 'done' : 'stopped', now);
      if (poured && peak >= dose * 0.5 && now - roseAt >= PLATEAU_MS) return end('done', now);
      if (now - startedAt > LIMIT_MS || (firstWaterAt === null && !busySeen && now - startedAt > SILENT_MS)) end('lost', now);
    }

    function view(now) {
      const at = endedAt || now, elapsed = Math.max(0, (at - startedAt) / 1000);
      const base = { status, elapsed, water, cup: cup === null ? null : Math.max(cup, 0), peak, trace, target, planned, flowing: firstWaterAt === null ? 0 : (at - firstWaterAt) / 1000 };
      if (status !== 'running') return { ...base, phase: 'end', index: pours.length };
      if (firstWaterAt === null) return { ...base, phase: 'prep', index: 0 };
      const index = sums.findIndex(s => water < s - 2);
      if (index === -1) return { ...base, phase: 'drain', index: pours.length };
      const before = index > 0 ? reachedAt[index - 1] : null, from = index > 0 ? sums[index - 1] : 0;
      // 앞 푸어의 물이 다 나왔고 다음 물이 아직이면 쉬는 중이다.
      if (before && water < from + 3) return { ...base, phase: 'rest', index: index - 1, left: Math.max(0, Math.ceil(pours[index - 1].pausing - (now - before) / 1000)) };
      return { ...base, phase: 'pour', index, poured: Math.max(0, Math.round(water - from)) };
    }
    return { push, view, finish: end, steps, sums, target, planned };
  }

  // 연습 재생. 머신 대신 계획대로 저울 값을 만든다. at은 첫 물이 나온 뒤의 초.
  function rehearse(pours, dose, at) {
    const steps = root.Brew.timeline(pours);
    let water = 0;
    for (const [i, s] of steps.entries()) water += pours[i].volume * Math.max(0, Math.min(1, (at - s.start) / s.pour));
    const total = pours.reduce((n, p) => n + p.volume, 0), lag = Math.max(0, water - dose * 2);
    // 다 붓고 나면 남은 물이 20초쯤 더 떨어진다.
    const last = steps.at(-1), after = Math.max(0, at - last.start - last.pour), cup = lag * Math.min(1, 0.86 + after / 20 * 0.14);
    return { stateKey: at < 0 ? 'starting' : 'brewing', busy: true, supplyIssue: '', waterGrams: Math.round(Math.min(total, water) * 10) / 10, weightGrams: Math.round(cup * 10) / 10 };
  }

  // 서버 그림. 높이는 실제 물량(300ml가 가득)이라 레시피끼리 크기를 견줄 수 있다.
  // 층은 푸어 하나씩이다. 먼저 나온 커피가 진해서 아래가 어둡다.
  const TOP = 40, BOTTOM = 204, FULL = 300;
  const yOf = ml => BOTTOM - Math.min(1, ml / FULL) * (BOTTOM - TOP);
  const shade = (i, n) => `color-mix(in srgb,var(--tone-deep) ${Math.round(100 - (n < 2 ? 0 : i / (n - 1)) * 78)}%,var(--tone))`;
  let uid = 0;
  function server(r, { live = false, labels = false } = {}) {
    const pours = r.config.pourList, id = `sv${++uid}`, n = pours.length;
    const all = pours.reduce((s, p) => s + p.volume, 0);
    let sum = 0;
    const layers = pours.map((p, i) => {
      const y1 = yOf(sum); sum += p.volume; const y0 = yOf(sum);
      return `<rect class="lay" x="10" y="${y0.toFixed(1)}" width="180" height="${(y1 - y0 + .6).toFixed(1)}" style="fill:${shade(i, n)}"/>
        ${i < n - 1 ? `<path class="seam" d="M10 ${y0.toFixed(1)}H190"/>` : ''}
        ${labels ? `<text x="100" y="${((y0 + y1) / 2 + 5).toFixed(1)}">${p.volume}</text>` : ''}`;
    }).join('');
    const ice = r.ice ? `<g class="ice">${[[33, 3, 12], [60, -5, -9], [117, 1, 16], [145, 6, -7]].map(([x, up, a]) => `<rect x="${x}" y="${yOf(all) - 14 + up}" width="25" height="25" rx="5" transform="rotate(${a} ${x + 12} ${yOf(all) + up})"/>`).join('')}</g>` : '';
    return `<svg class="server${live ? ' is-live' : ''}" viewBox="0 0 230 222" aria-hidden="true">
      <defs><clipPath id="${id}"><path d="M52 14 L46 46 C44 62 22 92 20 150 C19 178 24 204 46 204 H154 C176 204 181 178 180 150 C178 92 156 62 154 46 L148 14Z"/></clipPath>
      ${live ? `<clipPath id="${id}f"><rect data-fill x="0" y="${BOTTOM}" width="200" height="200"/></clipPath>` : ''}</defs>
      <g clip-path="url(#${id})"><rect class="glass" width="200" height="222"/>${live ? `<g class="ghost">${layers}</g><g clip-path="url(#${id}f)">${layers}</g>` : layers}${ice}</g>
      <path class="rim" d="M50 14 L46 46 C44 62 22 92 20 150 C19 178 24 206 46 206 H154 C176 206 181 178 180 150 C178 92 156 62 154 46 L150 14"/>
      <path class="rim handle" d="M161 66 C206 58 222 92 214 128 C208 154 194 164 180 162"/><path class="collar" d="M45 44 H155"/>
    </svg>`;
  }
  // 컵 무게만큼 찬다. 추출된 커피는 부은 물보다 적으므로, 다 찬 높이를 예상 커피량에 맞춘다.
  function fill(svg, grams, r) {
    const all = r.config.pourList.reduce((n, p) => n + p.volume, 0), expected = Math.max(1, all - r.config.dose * 2);
    const rect = svg && svg.querySelector('[data-fill]');
    if (rect) rect.style.transform = `translateY(${(yOf(Math.min(1.08, Math.max(0, grams) / expected) * all) - BOTTOM).toFixed(1)}px)`;
  }

  // 계획(면)과 실제(선). trace 의 0초는 첫 물이 나온 때다.
  function chart(pours, trace, now = null) {
    const steps = root.Brew.timeline(pours), target = pours.reduce((n, p) => n + p.volume, 0);
    const span = Math.max(steps.at(-1).end + 20, trace && trace.length ? trace.at(-1)[0] : 0, now || 0), top = target * 1.06;
    const x = t => (t / span * 100).toFixed(2), y = v => (100 - Math.min(v, top) / top * 100).toFixed(2);
    let sum = 0;
    const plan = [[x(0), y(0)]];
    steps.forEach((s, i) => { sum += pours[i].volume; plan.push([x(s.start + s.pour), y(sum)], [x(s.end), y(sum)]); });
    plan.push([x(span), y(sum)]);
    const line = k => (trace || []).filter(p => p[k] !== null).map(p => `${x(p[0])} ${y(p[k])}`).join(' ');
    return `<svg class="versus" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="plan" d="M${plan.map(p => p.join(' ')).join('L')}L100 100L0 100z"/>
      <polyline class="cupline" points="${line(2)}"/><polyline class="waterline" points="${line(1)}"/></svg>`;
  }

  // 두 잔의 부은 물(굵게)과 컵(가늘게)을 한 눈금에 겹친다.
  function chartPair(a, b) {
    const all = [...a, ...b], span = Math.max(1, ...all.map(p => p[0])), top = Math.max(1, ...all.flatMap(p => [p[1] || 0, p[2] || 0])) * 1.06;
    const line = (t, k, c) => `<polyline class="${c}" points="${t.filter(p => p[k] !== null).map(p => `${(p[0] / span * 100).toFixed(2)} ${(100 - p[k] / top * 100).toFixed(2)}`).join(' ')}"/>`;
    return `<svg class="versus" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${line(a, 2, 'pair-a thin')}${line(b, 2, 'pair-b thin')}${line(a, 1, 'pair-a')}${line(b, 1, 'pair-b')}</svg>`;
  }

  root.BrewLive = { createTracker, rehearse, server, fill, chart, chartPair };
})(globalThis);
