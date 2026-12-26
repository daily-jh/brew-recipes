/* 원두 판매처 목록. 화면은 screens.js 가 그린다. 판매처를 바꾸려면 여기만 고친다.
   네이버 스토어는 지훈이 고른 곳이고, 상호를 확인하지 못했으면 주소의 영문 이름을 쓴다.
   공식몰은 로스터리의 원두 목록(2026-12-26에 열어 확인). 같은 로스터리는 한 줄에 주소를 모은다. */
(function (root) {
  root.BrewShops = [
    { name: '모모스커피', note: '시즈널 블렌드와 싱글 에스테이트', naver: 'https://brand.naver.com/momoscoffee', site: 'https://momos.co.kr/CoffeeBeans' },
    { name: '프릳츠', note: '블렌드와 싱글오리진, 디카페인', site: 'https://fritz.co.kr/product/list.html?cate_no=48' },
    { name: '커피리브레', note: '제조일과 배전도를 함께 표시', site: 'https://coffeelibre.kr/category/%EC%9B%90%EB%91%90/53/' },
    { name: '테라로사', note: '싱글오리진과 대용량', site: 'https://www.terarosa.com/product/list/?category=12' },
    { name: '나무사이로', note: '산지별 싱글오리진과 블렌드', site: 'https://namusairo.com/category/coffee/91/' },
    { name: 'Fillgreen Coffee Roasters', naver: 'https://smartstore.naver.com/fillgreencoffeeroasters' },
    { name: 'Sweetness Coffee', naver: 'https://smartstore.naver.com/sweetnesscoffee' },
    { name: 'Comago', naver: 'https://smartstore.naver.com/comago' },
    { name: '58 Coffee', naver: 'https://smartstore.naver.com/58coffee' },
    { name: 'Module Roasters', naver: 'https://smartstore.naver.com/moduleroasters' },
    { name: 'Accept Coffee', naver: 'https://smartstore.naver.com/acceptcoffee' },
    { name: 'Heaps Coffee', naver: 'https://smartstore.naver.com/heaps_coffee' },
    { name: 'Remarkable Coffee', naver: 'https://smartstore.naver.com/remarkablecoffee' },
  ];
})(globalThis);
