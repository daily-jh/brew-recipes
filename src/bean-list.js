// 매주 두 번 쌓는 원두 목록의 계산. 내용은 src/bean-list.json 이고 build.py 가 bean-list-data.js 로 옮긴다. 화면은 screens.js 의 listBox.
(function (root) {
  const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const FIELDS = ['name', 'shop', 'roast', 'process', 'origin', 'notes', 'packs', 'seen', 'checked', 'source', 'url', 'gone', 'was'];
  const keyOf = b => `${b.shop}|${b.name}`;
  // 값이 가장 낮은 봉투로 센 한 잔 값
  const cup = (b, dose = 15) => Math.min(...b.packs.map(p => Math.round(p.won / p.g * dose)));
  const md = on => { const [, m, d] = on.split('-'); return `${Number(m)}월 ${Number(d)}일`; };

  // 목록이 약속한 모양인지 본다. 어긋난 곳을 말로 돌려주고, 시험이 이것으로 배포를 막는다.
  function problems(data, { roasts, processes }) {
    const out = [], day = v => typeof v === 'string' && DAY.test(v), seen = new Set();
    if (!data || !day(data.updated) || !Array.isArray(data.beans) || !data.beans.length || !Array.isArray(data.log)) return ['updated, beans, log 가 있어야 한다'];
    data.beans.forEach((b, i) => {
      const bad = why => out.push(`${i + 1}번째 ${b && b.name || ''}: ${why}`);
      if (!b || typeof b !== 'object') return bad('객체가 아님');
      const extra = Object.keys(b).filter(k => !FIELDS.includes(k)), missing = FIELDS.filter(k => !(k in b));
      if (extra.length || missing.length) return bad(`모르는 칸 ${extra.join(', ') || '없음'}, 빠진 칸 ${missing.join(', ') || '없음'}`);
      for (const [k, max] of [['name', 60], ['shop', 40], ['source', 40], ['origin', 60], ['notes', 120]]) if (typeof b[k] !== 'string' || b[k].length > max || /[<>]/.test(b[k])) bad(`${k} 글이 이상함`);
      if (!b.name || !b.shop || !b.source) bad('name, shop, source 는 비울 수 없음');
      if (b.roast !== '' && !roasts.includes(b.roast)) bad(`배전도 ${b.roast}`);
      if (b.process !== '' && !processes.includes(b.process)) bad(`가공 ${b.process}`);
      if (b.url !== '' && !/^https:\/\/[a-z0-9.-]+\/[^\s"'<>]*$/.test(b.url)) bad('주소는 https 이거나 빈칸');
      if (!Array.isArray(b.packs) || !b.packs.length || b.packs.some(p => !(p.g >= 50 && p.g <= 2000 && p.won >= 1000 && p.won <= 300000))) bad('packs 의 무게나 값');
      if (!day(b.seen) || !day(b.checked) || (b.gone !== '' && !day(b.gone))) bad('날짜');
      if (b.seen > data.updated || b.checked > data.updated) bad('날짜가 updated 보다 뒤');
      if (!Array.isArray(b.was) || b.was.some(w => !day(w.on) || !(w.g > 0 && w.from > 0 && w.to > 0))) bad('was');
      if (seen.has(keyOf(b))) bad('같은 원두가 두 번'); seen.add(keyOf(b));
    });
    if (data.log.some(l => !day(l.on) || typeof l.text !== 'string' || !l.text || l.text.length > 120)) out.push('log');
    return out;
  }

  // 마지막으로 고친 날에 달라진 것. 목록을 시작한 날의 원두는 새것으로 치지 않는다.
  function state(b, data) {
    if (b.gone) return 'gone';
    const first = data.beans.reduce((m, x) => x.seen < m ? x.seen : m, b.seen), last = b.was.at(-1);
    if (b.seen === data.updated && b.seen !== first) return 'new';
    return last && last.on === data.updated && last.from !== last.to ? last.to < last.from ? 'down' : 'up' : '';
  }

  // 품절은 늘 뒤로 보낸다. near 는 원두마다 내 입맛과 가까운 점수를 돌려주는 함수.
  function order(data, how, near = () => 0) {
    const by = { cheap: () => 0, taste: (a, b) => near(b) - near(a), fresh: (a, b) => b.seen.localeCompare(a.seen) }[how] || (() => 0);
    return [...data.beans].sort((a, b) => Boolean(a.gone) - Boolean(b.gone) || by(a, b) || cup(a) - cup(b) || a.name.localeCompare(b.name, 'ko'));
  }

  root.BrewBeanList = { keyOf, cup, md, problems, state, order };
})(typeof window !== 'undefined' ? window : globalThis);
