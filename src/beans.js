/* 원두 구매 링크 섹션.
   사용법: 넣을 위치에 id="bean-shops"인 빈 section을 두고 이 파일을 불러온다.
   모양은 index.html 의 '원두' 스타일이 정한다. 판매처를 바꾸려면 SHOPS만 수정한다. url은 각 로스터리 공식몰의 원두 목록이며 2026-12-26에 열어 확인했다. */
(function () {
  const SHOPS = [
    { name: '프릳츠', note: '블렌드와 싱글오리진, 디카페인', url: 'https://fritz.co.kr/product/list.html?cate_no=48' },
    { name: '모모스커피', note: '시즈널 블렌드와 싱글 에스테이트', url: 'https://momos.co.kr/CoffeeBeans' },
    { name: '커피리브레', note: '제조일과 배전도를 함께 표시', url: 'https://coffeelibre.kr/category/%EC%9B%90%EB%91%90/53/' },
    { name: '테라로사', note: '싱글오리진과 대용량', url: 'https://www.terarosa.com/product/list/?category=12' },
    { name: '나무사이로', note: '산지별 싱글오리진과 블렌드', url: 'https://namusairo.com/category/coffee/91/' }
  ];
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
    root.append(el('h2', '', '원두 구매'),
      el('p', '', '구매와 결제는 각 판매처에서 진행됩니다.'));
    const list = el('ul');
    for (const s of SHOPS) {
      const info = el('div', 'bs-info');
      info.append(el('strong', '', s.name), el('p', '', s.note));
      const links = el('div', 'bs-links');
      links.append(
        link('원두 보기', s.url, s.name + ' 공식몰 원두 보기', 'bs-main'),
        link('네이버 검색', naver(s.name + ' 원두 스마트스토어'), s.name + ' 원두 네이버 검색'));
      const li = el('li');
      li.append(info, links);
      list.append(li);
    }
    root.append(list, link('네이버에서 다른 원두 찾기', naver('스페셜티 원두 스마트스토어'), '네이버에서 다른 원두 찾기'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
