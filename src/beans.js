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
  window.BrewShops = [...NAVER.map(s => ({ ...s, kind: '네이버 스토어' })), ...SHOPS.map(s => ({ ...s, kind: '공식몰' }))]; // 첫 화면의 검색과 원두 칸이 함께 쓴다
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

  const row = (name, note, ...links) => {
    const info = el('div', 'bs-info');
    info.append(el('strong', '', name));
    if (note) info.append(el('p', '', note));
    const box = el('div', 'bs-links');
    box.append(...links);
    const li = el('li');
    li.append(info, box);
    return li;
  };
  const group = (title, rows) => {
    const list = el('ul');
    list.append(...rows);
    return [el('h3', '', title), list];
  };

  function render() {
    const root = document.getElementById('bean-shops');
    if (!root || root.childElementCount) return;
    const direct = new Set(NAVER.map(s => s.name));
    root.append(el('h2', '', '원두 구매'),
      el('p', '', '구매와 결제는 각 판매처에서 진행됩니다.'),
      ...group('네이버 스토어', NAVER.map(s =>
        row(s.name, '', link('원두 보기', s.url, s.name + ' 네이버 스토어 원두 보기', 'bs-main')))),
      ...group('공식몰', SHOPS.map(s => {
        const links = [link('원두 보기', s.url, s.name + ' 공식몰 원두 보기', 'bs-main')];
        if (!direct.has(s.name)) links.push(link('네이버 검색', naver(s.name + ' 원두 스마트스토어'), s.name + ' 원두 네이버 검색'));
        return row(s.name, s.note, ...links);
      })),
      link('네이버에서 다른 원두 찾기', naver('스페셜티 원두 스마트스토어'), '네이버에서 다른 원두 찾기'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
