/* 원두 구매 링크 섹션.
   사용법: 넣을 위치에 id="bean-shops"인 빈 section을 두고 이 파일을 불러온다.
   모양은 index.html 의 '원두' 스타일이 정한다. 판매처를 바꾸려면 NAVER 와 SHOPS 만 수정한다.
   NAVER: 지훈이 고른 네이버 스토어. 상호를 확인하지 못했으면 주소의 영문 이름을 쓴다.
   SHOPS: 로스터리 공식몰의 원두 목록(2026-12-26에 열어 확인). */
(function () {
  const NAVER = [
    { name: 'Fillgreen Coffee Roasters', url: 'https://smartstore.naver.com/fillgreencoffeeroasters' },
    { name: '모모스커피', url: 'https://brand.naver.com/momoscoffee' },
    { name: 'Sweetness Coffee', url: 'https://smartstore.naver.com/sweetnesscoffee' },
    { name: 'Comago', url: 'https://smartstore.naver.com/comago' },
    { name: '58 Coffee', url: 'https://smartstore.naver.com/58coffee' },
    { name: 'Module Roasters', url: 'https://smartstore.naver.com/moduleroasters' },
    { name: 'Accept Coffee', url: 'https://smartstore.naver.com/acceptcoffee' },
    { name: 'Heaps Coffee', url: 'https://smartstore.naver.com/heaps_coffee' },
    { name: 'Remarkable Coffee', url: 'https://smartstore.naver.com/remarkablecoffee' }
  ];
  const SHOPS = [
    { name: '프릳츠', note: '블렌드와 싱글오리진, 디카페인', url: 'https://fritz.co.kr/product/list.html?cate_no=48' },
    { name: '모모스커피', note: '시즈널 블렌드와 싱글 에스테이트', url: 'https://momos.co.kr/CoffeeBeans' },
    { name: '커피리브레', note: '제조일과 배전도를 함께 표시', url: 'https://coffeelibre.kr/category/%EC%9B%90%EB%91%90/53/' },
    { name: '테라로사', note: '싱글오리진과 대용량', url: 'https://www.terarosa.com/product/list/?category=12' },
    { name: '나무사이로', note: '산지별 싱글오리진과 블렌드', url: 'https://namusairo.com/category/coffee/91/' }
  ];
  window.BrewShops = [...NAVER.map(s => ({ ...s, kind: '네이버 스토어' })), ...SHOPS.map(s => ({ ...s, kind: '공식몰' }))];
  const naver = q => 'https://search.naver.com/search.naver?query=' + encodeURIComponent(q);

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const link = (text, url, label, cls) => {
    const a = el('a', cls, text);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', label + ' (새 창)');
    return a;
  };

  function render() {
    const root = document.getElementById('bean-shops');
    if (!root || root.childElementCount) return;
    const direct = new Set(NAVER.map(s => s.name));
    let activeKind = 'all';
    let query = '';

    const head = el('div', 'bs-head');
    const titleWrap = el('div');
    titleWrap.append(el('h2', '', '원두 구매'), el('p', '', '구매와 결제는 각 판매처에서 진행됩니다.'));

    const controls = el('div', 'bs-controls');
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', '판매처 분류');
    const tabs = [
      ['all', `전체 ${window.BrewShops.length}`],
      ['네이버 스토어', `네이버 스토어 ${NAVER.length}`],
      ['공식몰', `공식몰 ${SHOPS.length}`],
    ];
    const buttons = tabs.map(([key, label]) => {
      const b = el('button', 'seg-btn', label);
      b.type = 'button';
      b.dataset.kind = key;
      b.setAttribute('aria-pressed', String(key === activeKind));
      b.onclick = () => {
        activeKind = key;
        for (const x of buttons) x.setAttribute('aria-pressed', String(x.dataset.kind === activeKind));
        drawList();
      };
      return b;
    });
    seg.append(...buttons);

    const filterInput = el('input', 'bs-filter');
    filterInput.type = 'search';
    filterInput.placeholder = '로스터리 이름 검색';
    filterInput.setAttribute('aria-label', '로스터리 이름 검색');
    filterInput.oninput = () => {
      query = filterInput.value.trim().toLowerCase();
      drawList();
    };
    controls.append(seg, filterInput);
    head.append(titleWrap, controls);

    const grid = el('ul', 'bs-grid');
    const empty = el('p', 'small soft bs-empty');
    empty.hidden = true;

    function makeCard(item) {
      const li = el('li', 'bs-card');
      const top = el('div', 'bs-info');
      top.append(el('span', 'bs-kind', item.kind), el('strong', '', item.name));
      if (item.note) top.append(el('p', '', item.note));
      const box = el('div', 'bs-links');
      box.append(link('원두 보기', item.url, `${item.name} ${item.kind} 원두 보기`, 'bs-main'));
      if (item.kind === '공식몰' && !direct.has(item.name)) {
        box.append(link('네이버 검색', naver(item.name + ' 원두 스마트스토어'), item.name + ' 원두 네이버 검색'));
      }
      li.append(top, box);
      return li;
    }

    function drawList() {
      const items = window.BrewShops.filter(s => {
        const matchKind = activeKind === 'all' || s.kind === activeKind;
        const matchText = !query || `${s.name} ${s.note || ''} ${s.kind}`.toLowerCase().includes(query);
        return matchKind && matchText;
      });
      grid.replaceChildren(...items.map(makeCard));
      empty.hidden = items.length > 0;
      if (!items.length) empty.textContent = `‘${filterInput.value.trim()}’에 맞는 로스터리가 없어요.`;
    }

    const foot = el('div', 'bs-foot');
    foot.append(link('네이버에서 다른 스페셜티 원두 찾기', naver('스페셜티 원두 스마트스토어'), '네이버에서 다른 원두 찾기'));

    root.append(head, grid, empty, foot);
    drawList();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
