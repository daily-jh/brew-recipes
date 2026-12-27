// 컵 노트를 맛 갈래로 풀어 어떻게 느껴지는지 알려 준다. 화면은 screens.js 의 flavorPage.
// 갈래는 SCA 커피 플레이버 휠을 따랐고, 찾는 때는 커핑에서 커피가 식는 동안 살피는 차례를 따랐다. 설명은 직접 썼다.
(function (root) {
  const WHEN = {
    hot: { name: '뜨거울 때', note: '첫 모금 전에 코로 먼저 맡고, 삼킨 뒤 코로 숨을 내쉬어 보세요.' },
    warm: { name: '따뜻할 때', note: '조금 식으면 산미와 단맛, 무게감이 또렷해져요.' },
    cool: { name: '식었을 때', note: '미지근해지면 단맛과 끝맛이 드러나요. 한 모금은 남겨 두세요.' },
  };
  // words 는 띄어쓰기 없는 소문자. 더 긴 말이 먼저 맞고, ~ 를 붙인 꾸밈말은 다른 말이 없을 때만 본다
  const FAMILIES = [
    { key: 'flower', name: '꽃', color: '#c86fa8', when: 'hot', words: '꽃,플로럴,자스민,재스민,장미,라벤더,아카시아,히비스커스,오렌지블라썸,블라썸,floral,jasmine,rose,flower,blossom', hint: '맛보다 향으로 먼저 와요. 향수처럼 가볍게 코에 남아요.', try: '자스민차 향을 맡아 보고 비교해 보세요.' },
    { key: 'tea', name: '차', color: '#a8793a', when: 'warm', words: '홍차,녹차,얼그레이,우롱,허브티,블랙티,티,차,tea,earlgrey', hint: '가볍고 맑으면서 끝이 살짝 마르는 느낌이에요.', try: '연하게 우린 홍차와 비교해 보세요.' },
    { key: 'citrus', name: '감귤류', color: '#e0a100', when: 'warm', words: '레몬,라임,오렌지,자몽,귤,감귤,시트러스,유자,한라봉,만다린,베르가못,citrus,lemon,lime,orange,grapefruit,bergamot,mandarin', hint: '혀 옆이 짜릿하고 침이 고이는 밝은 신맛이에요.', try: '오렌지는 달고 레몬은 날카로워요. 어느 쪽에 가까운지 골라 보세요.' },
    { key: 'berry', name: '베리', color: '#b4335a', when: 'warm', words: '베리,딸기,블루베리,라즈베리,블랙베리,크랜베리,체리,블랙커런트,berry,strawberry,blueberry,raspberry,cherry,currant', hint: '새콤함과 단맛이 함께 오고 향이 진해요.', try: '딸기잼처럼 단지, 크랜베리처럼 새콤한지 나눠 보세요.' },
    { key: 'stone', name: '복숭아, 자두', color: '#e58a5c', when: 'warm', words: '복숭아,자두,살구,천도복숭아,망고스틴,리치,핵과,stonefruit,peach,plum,apricot,nectarine,lychee', hint: '부드러운 신맛 뒤에 즙이 많은 단맛이 따라와요.', try: '복숭아 향은 삼킨 뒤 코로 숨을 내쉴 때 잘 느껴져요.' },
    { key: 'pome', name: '사과, 배', color: '#7fa83a', when: 'warm', words: '사과,청사과,풋사과,배,멜론,apple,pear,melon', hint: '깔끔하고 아삭한 신맛이에요. 끝이 시원하게 떨어져요.', try: '청사과는 새콤하고 익은 사과는 달아요.' },
    { key: 'tropical', name: '열대 과일', color: '#e8a02e', when: 'warm', words: '망고,파인애플,패션프루트,파파야,바나나,코코넛,열대과일,트로피컬,mango,pineapple,passionfruit,papaya,banana,coconut,tropical', hint: '향이 크고 달아요. 새콤함이 뒤에서 받쳐 줘요.', try: '파인애플처럼 톡 쏘는지, 망고처럼 진한지 살펴보세요.' },
    { key: 'dried', name: '말린 과일', color: '#8a4a5e', when: 'cool', words: '말린과일,건과일,건포도,건자두,프룬,무화과,대추,곶감,driedfruit,raisin,prune,fig,date', hint: '생과일보다 덜 시고 단맛이 눅진해요.', try: '건포도를 천천히 씹을 때의 진한 단맛을 떠올려 보세요.' },
    { key: 'wine', name: '포도, 와인', color: '#6c3566', when: 'cool', words: '포도,청포도,와인,레드와인,샴페인,럼,위스키,발효,와이니,grape,wine,rum,whisky,whiskey,boozy,winey,ferment', hint: '익은 과일 향에 술 같은 깊은 향이 겹쳐요.', try: '포도 껍질을 씹을 때처럼 끝이 살짝 떫은지 보세요.' },
    { key: 'milkchoco', name: '밀크 초콜릿', color: '#a06a42', when: 'cool', words: '밀크초콜릿,밀크초콜렛,밀크초코,화이트초콜릿,milkchocolate,milkchoco,whitechocolate', hint: '쓴맛이 적고 우유처럼 둥글고 부드러운 단맛이에요.', try: '밀크 초콜릿 한 조각을 녹여 먹고 바로 한 모금 마셔 보세요.' },
    { key: 'choco', name: '초콜릿, 카카오', color: '#5d3a26', when: 'cool', words: '초콜릿,초콜렛,초코,다크초콜릿,카카오,코코아,카카오닙스,chocolate,darkchocolate,cocoa,cacao,choco', hint: '쌉싸름한 맛 뒤에 묵직한 단맛이 남아요.', try: '쓴맛이 날카롭지 않고 달게 끝나면 이 맛이에요.' },
    { key: 'nut', name: '견과', color: '#b58a55', when: 'warm', words: '견과,아몬드,헤이즐넛,땅콩,호두,마카다미아,캐슈,피칸,밤,nut,almond,hazelnut,peanut,walnut,macadamia,pecan', hint: '볶은 견과처럼 고소하고 기름진 향이에요.', try: '아몬드를 씹은 뒤 남는 고소함과 비교해 보세요.' },
    { key: 'caramel', name: '캐러멜, 설탕', color: '#c47a2c', when: 'cool', words: '캐러멜,카라멜,캐러멜라이징,흑설탕,황설탕,갈색설탕,당밀,조청,시럽,메이플,메이플시럽,사탕수수,토피,설탕,caramel,brownsugar,molasses,syrup,maple,toffee,sugarcane,panela', hint: '설탕을 졸인 듯한 진한 단맛이에요. 끝에 길게 남아요.', try: '흑설탕을 살짝 핥아 보고 커피의 단맛과 비교해 보세요.' },
    { key: 'honey', name: '꿀', color: '#d99a1c', when: 'cool', words: '꿀,벌꿀,honey', hint: '향긋하면서 입안을 감싸는 단맛이에요.', try: '꿀물처럼 향이 함께 달게 느껴지는지 보세요.' },
    { key: 'vanilla', name: '바닐라, 크림', color: '#c9ae7c', when: 'cool', words: '바닐라,크림,버터,우유,연유,커스터드,vanilla,cream,butter,custard', hint: '향은 달고 촉감은 매끄러워요.', try: '혀 위에서 미끄러지듯 넘어가는지 느껴 보세요.' },
    { key: 'spice', name: '향신료', color: '#9c4a2c', when: 'hot', words: '향신료,시나몬,계피,정향,후추,생강,카다멈,스파이시,spice,cinnamon,clove,pepper,ginger,cardamom', hint: '코끝이 따뜻하고 살짝 매콤한 향이에요.', try: '계피 향처럼 단지, 후추처럼 톡 쏘는지 나눠 보세요.' },
    { key: 'herb', name: '허브, 풀', color: '#5f8f5a', when: 'hot', words: '허브,민트,바질,레몬그라스,삼나무,시더,풀,herb,mint,basil,lemongrass,cedar', hint: '풀잎이나 나무처럼 맑고 시원한 향이에요.', try: '풋내로 느껴지면 덜 우러난 맛일 수도 있어요.' },
    { key: 'roast', name: '구운 향', color: '#4a3a32', when: 'hot', words: '구운,토스트,스모키,훈연,몰트,맥아,보리,곡물,누룽지,roasted,toast,smoky,malt,cereal,grain', hint: '빵이나 곡물을 구운 듯한 고소하고 진한 향이에요.', try: '탄 맛이 앞서면 다음 잔은 조금 굵게 갈아 보세요.' },
    { key: 'acid', name: '산미', color: '#d8b400', when: 'warm', words: '산미,신맛,acidity,~산뜻한,~상큼한,~bright', hint: '식초 같은 자극이 아니라 과일의 새콤함이에요. 침이 고이면 산미예요.', try: '뜨거울 때와 식었을 때 세기가 어떻게 달라지는지 보세요.' },
    { key: 'sweet', name: '단맛', color: '#cf8250', when: 'cool', words: '단맛,sweetness,~달콤한,~스위트,~sweet', hint: '설탕 같은 단맛보다는 쓴맛이 빈 자리의 부드러움에 가까워요.', try: '삼킨 뒤 혀에 단 느낌이 남는지 기다려 보세요.' },
    { key: 'body', name: '바디', color: '#6b5648', when: 'warm', words: '바디,바디감,body,~묵직한,~부드러운,~스무스,~실키,~크리미,~smooth,~silky,~creamy', hint: '맛이 아니라 입안의 무게와 촉감이에요.', try: '물과 우유 가운데 어느 쪽 무게에 가까운지 비교해 보세요.' },
    { key: 'finish', name: '여운', color: '#7a6a8c', when: 'cool', words: '여운,후미,끝맛,애프터테이스트,aftertaste,finish', hint: '삼킨 뒤에도 남는 맛과 향이에요.', try: '삼키고 열을 세는 동안 무엇이 남는지 살펴보세요.' },
    { key: 'balance', name: '균형, 깔끔함', color: '#4f8a80', when: 'cool', words: '균형,균형감,밸런스,클린컵,balance,~깔끔한,~깨끗한,~클린,~clean', hint: '한 가지 맛이 튀지 않고 고르게 어울려요.', try: '신맛, 단맛, 쓴맛 중 가장 큰 것을 골라 보세요. 고르기 어려우면 균형이 좋은 커피예요.' },
  ];
  const flat = s => String(s || '').toLowerCase().replace(/\s+/g, '');
  const INDEX = FAMILIES.flatMap(f => f.words.split(',').map(w => [w.replace('~', ''), f, w[0] === '~'])).sort((a, b) => a[2] - b[2] || b[0].length - a[0].length);
  // 한 글자 낱말(차, 티, 배, 밤, 꽃, 꿀, 풀)은 다른 말 속에도 들어 있어 통째로 같거나 끝낱말일 때만 본다. '가벼운 배'는 맞고 '배전'은 아니다.
  function family(word) {
    const w = flat(word), last = String(word || '').toLowerCase().trim().split(/\s+/).at(-1);
    const hit = INDEX.find(([k]) => k.length === 1 || /^(tea|nut|fig|date|rum|티)$/.test(k) ? w === k || last === k : w.includes(k));
    return hit ? hit[1] : null;
  }
  function parse(notes) {
    const seen = new Set(), out = [];
    for (const raw of String(notes || '').split(/[,،、·•\/\n;|]+/)) {
      const word = raw.trim().replace(/[.。]+$/, '').slice(0, 30);
      if (word && !seen.has(flat(word))) { seen.add(flat(word)); out.push({ word, family: family(word) }); }
    }
    return out.slice(0, 8);
  }
  // '2/4' 처럼 적힌 세기. 판매처가 쓴 칸 수를 그대로 둔다
  function level(v) {
    const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(String(v || '')), n = m && Number(m[1]), of = m && Number(m[2]);
    return m && of >= 3 && of <= 10 && n <= of ? { n, of } : null;
  }
  // 맛을 표시한 잔만 센다. 표시하지 않은 잔은 못 느낀 것이 아니라 모르는 것이다.
  function felt(brews, beanId) {
    const cups = brews.filter(b => b.beanId === beanId && Array.isArray(b.felt) && b.felt.length), count = {};
    for (const b of cups) for (const w of b.felt) count[w] = (count[w] || 0) + 1;
    return { cups: cups.length, count };
  }
  function mine(brews) {
    const count = new Map();
    for (const b of brews) for (const f of new Set((b.felt || []).map(family).filter(Boolean))) count.set(f, (count.get(f) || 0) + 1);
    return [...count].map(([f, n]) => ({ family: f, n })).sort((a, b) => b.n - a.n);
  }

  root.BrewFlavor = { WHEN, FAMILIES, family, parse, level, felt, mine };
})(typeof window !== 'undefined' ? window : globalThis);
