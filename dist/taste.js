// 내 입맛 요약, 다음에 살 원두, 두 잔 비교의 계산과 AI 질문. 화면은 screens.js 의 tasteBox, nextBox, pairBox.
(function (root) {
  const SURE = 3; // 맛을 남긴 잔이 이보다 적은 항목은 판단하지 않는다
  const AXES = [['origin', '산지'], ['process', '가공'], ['roast', '배전도']];
  const GRADE_CUPS = { SSS: 2, S: 1.6, A: 1, B: 0.2 }; // 내가 매긴 등급은 두 잔의 평가로 친다
  const J = () => root.BrewJournal;
  const rated = b => b.taste !== null && b.taste !== undefined;
  const traits = bean => { const w = root.BrewCommunity.wanted(bean); return { origin: [...new Set(w.origins)], process: w.process ? [w.process] : [], roast: w.roast ? [w.roast] : [] }; };

  // 산지, 가공, 배전도마다 맛을 남긴 잔과 딱 좋았던 잔을 센다. like 는 절반 넘게 좋았던 것, less 는 넷 중 하나도 안 되는 것.
  function profile(beans, brews) {
    const of = new Map(beans.map(b => [b.id, b])), maps = Object.fromEntries(AXES.map(([k]) => [k, new Map()]));
    let cups = 0, good = 0;
    for (const b of brews) {
      const bean = of.get(b.beanId);
      if (!bean || !rated(b)) continue;
      cups++; if (b.taste === 0) good++;
      for (const [axis, names] of Object.entries(traits(bean))) for (const name of names) {
        const g = maps[axis].get(name) || { axis, name, rated: 0, good: 0, beans: new Map() };
        g.rated++; if (b.taste === 0) g.good++; g.beans.set(`${bean.shop}|${bean.name}`.toLowerCase(), bean.grade || ''); maps[axis].set(name, g);
      }
    }
    const done = g => {
      const grades = [...g.beans.values()].filter(Boolean), score = (g.good + 1 + grades.reduce((n, x) => n + GRADE_CUPS[x], 0)) / (g.rated + 2 + grades.length * 2), sure = g.rated >= SURE;
      return { axis: g.axis, name: g.name, rated: g.rated, good: g.good, beans: g.beans.size, grades, score, sure, fit: !sure ? '' : score >= 0.5 ? 'like' : score < 0.3 ? 'less' : 'even' };
    };
    return { cups, good, ...Object.fromEntries(AXES.map(([k]) => [k, [...maps[k].values()].map(done).sort((a, b) => b.sure - a.sure || b.score - a.score || b.rated - a.rated)])) };
  }
  const all = p => AXES.flatMap(([k]) => p[k]);
  const sure = p => all(p).filter(g => g.sure);

  // 이 원두가 내 기록과 얼마나 가까운지와 그 까닭. 아는 항목이 하나도 없으면 key 는 unknown.
  function likeness(bean, p) {
    const has = traits(bean), known = AXES.flatMap(([k]) => p[k].filter(g => g.sure && has[k].includes(g.name)));
    const plus = known.filter(g => g.fit === 'like'), minus = known.filter(g => g.fit === 'less');
    return { key: !known.length ? 'unknown' : plus.length && !minus.length ? 'near' : minus.length && !plus.length ? 'far' : plus.length ? 'mixed' : 'even', plus, minus, score: known.reduce((n, g) => n + g.score - 0.4, 0) };
  }

  // 새로 살 때 찾아볼 방향. 잘 맞은 것이 없는 항목은 비워 둔다.
  function direction(p) {
    const out = { origin: null, process: null, roast: null };
    for (const [k] of AXES) out[k] = p[k].find(g => g.fit === 'like') || null;
    return out.origin || out.process || out.roast ? out : null;
  }

  // 다시 살 만한 원두. 좋았던 잔이 있거나 내 등급이 S 이상이고, 더 낮은 등급을 준 적이 없는 것.
  function rebuyPick(beans, brews) {
    return J().rank(beans, brews).filter(x => x.bean.grade !== 'B' && x.cups > 0 && (x.good + x.again > 0 || ['SSS', 'S'].includes(x.bean.grade)) && (x.rated < SURE || x.score >= 0.4))[0] || null;
  }

  // ---- AI에 살 원두를 묻는다 ----
  const line = g => `${g.name} ${g.rated}잔 중 ${g.good}잔`;
  function summary(p) {
    const say = (fit, head) => { const rows = sure(p).filter(g => g.fit === fit); return rows.length ? [`- ${head}: ${rows.map(line).join(', ')}`] : []; };
    return p.cups ? [`- 맛을 남긴 ${p.cups}잔 중 ${p.good}잔이 딱 좋았음`, ...say('like', '잘 맞음'), ...say('less', '덜 맞음')] : [];
  }
  function buyPrompt({ profile: p, had, want, shops, pack }) {
    const known = summary(p), liked = had.filter(x => x.good + x.again > 0 || ['SSS', 'S'].includes(x.bean.grade)).slice(0, 5), no = had.filter(x => x.bean.grade === 'B').slice(0, 5);
    const name = x => `${x.bean.name}${x.bean.shop ? `(${x.bean.shop})` : ''}`;
    return [
      '지금 한국에서 살 수 있는 커피 원두를 웹에서 찾아 세 가지 추천해 줘. xBloom Studio로 필터 커피를 내려 마셔.',
      '',
      '내 기록', ...(known.length ? known : ['- 아직 맛을 남긴 잔이 없음']),
      ...(liked.length ? [`- 좋았던 원두: ${liked.map(name).join(', ')}`] : []), ...(no.length ? [`- 피할 원두: ${no.map(name).join(', ')}`] : []),
      `- 찾는 방향: ${want.roast}, ${want.process}. 봉투는 ${pack}g 안팎`,
      '',
      `먼저 볼 판매처: ${shops.map(s => s.name).join(', ')}. 다른 곳도 돼.`,
      '1. 지금 파는 상품 페이지를 확인한 것만 골라. 확인하지 못한 주소와 가격은 지어내지 말고 빈칸과 0으로 둬.',
      '2. 둘은 내 기록과 가까운 것, 하나는 새로 해 볼 만한 것으로.',
      '3. why는 내 기록과 견준 까닭을 쉬운 한국어 한두 문장으로. 되묻지 말고 끝까지 답해.',
      '',
      '답은 이 JSON 하나만 코드블록으로:',
      '{"beans":[{"name":"","shop":"","url":"","price":0,"grams":200,"roast":"라이트|미디엄-라이트|미디엄|미디엄-다크|다크","process":"워시드|내추럴|허니|무산소 발효|디카페인|블렌드","origin":"산지, 품종","notes":"컵 노트를 쉼표로","why":""}]}',
    ].join('\n');
  }
  // 모르는 배전도와 가공은 짐작하지 않고 비워 둔다.
  function makePick(row, i = 0) {
    if (!row || typeof row !== 'object') return null;
    const b = J().makeBean({ ...row, id: '', about: { origin: row.origin, notes: row.notes, from: 'search' } }, `p${i}`, new Date(0).toISOString()), about = b.about || {};
    return b.name ? { name: b.name, shop: b.shop, url: b.url, price: b.price, grams: b.grams, roast: J().ROASTS.includes(row.roast) ? row.roast : '', process: J().PROCESSES.includes(row.process) ? row.process : '', origin: about.origin || '', notes: about.notes || '', why: String(row.why || '').trim().slice(0, 300) } : null;
  }
  const makePicks = rows => { const seen = new Set(); return (Array.isArray(rows) ? rows : []).map(makePick).filter(p => { const k = p && `${p.shop}|${p.name}`.toLowerCase(); return p && !seen.has(k) && seen.add(k); }).slice(0, 6); };
  function parsePicks(raw) {
    const t = String(raw || '').trim(), cut = (a, b) => { const i = t.indexOf(a), j = t.lastIndexOf(b); return i >= 0 && j > i ? t.slice(i, j + 1) : ''; };
    if (!t) throw new Error('붙여 넣은 내용이 비어 있어요.');
    for (const part of [t, cut('{', '}'), cut('[', ']')]) {
      let data; try { data = JSON.parse(part); } catch { continue; }
      const list = makePicks(Array.isArray(data) ? data : data && data.beans);
      if (list.length) return list;
    }
    throw new Error('답에서 원두를 찾지 못했어요. AI 답의 코드블록을 복사해 붙여 넣어 주세요.');
  }
  const asBean = p => ({ name: p.name, shop: p.shop, process: p.process, roast: p.roast, about: { origin: p.origin } });

  // ---- 두 잔 비교 ----
  // 먼저 내린 잔을 a로 둔다. changed 는 내리는 방법에서 달라진 것이고, 하나뿐일 때만 맛이 바뀐 까닭으로 말할 수 있다.
  function pair(x, y) {
    const [a, b] = Date.parse(x.at) <= Date.parse(y.at) ? [x, y] : [y, x], diff = k => a[k] && b[k] ? Math.round((b[k] - a[k]) * 10) / 10 : 0;
    const changed = a.slug === b.slug ? ['grind', 'dose', 'water'].filter(k => diff(k)) : ['slug'];
    const both = rated(a) && rated(b), near = both ? Math.abs(a.taste) - Math.abs(b.taste) : 0;
    return { a, b, changed, diff: { grind: diff('grind'), dose: diff('dose'), water: diff('water'), cup: diff('cup'), seconds: diff('seconds') }, both, better: !both ? '' : near > 0 ? 'b' : near < 0 ? 'a' : 'same' };
  }
  // 견줄 수 있는 잔. 같은 원두를 다시 사도 이어지게 이름을 본다.
  const mates = (brew, brews) => brew.beanName ? brews.filter(b => b.id !== brew.id && b.beanName && b.beanName.toLowerCase() === brew.beanName.toLowerCase()) : [];

  root.BrewTaste = { SURE, AXES, profile, sure, likeness, direction, rebuyPick, summary, buyPrompt, makePicks, parsePicks, asBean, pair, mates };
})(typeof window !== 'undefined' ? window : globalThis);
