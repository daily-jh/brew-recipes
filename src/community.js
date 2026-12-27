// xBloom 커뮤니티 레시피: 목록을 받아 정리하고, 원두에 가까운 것을 고른다.
// 서버의 산지·가공 거르기는 값이 제각각이라 믿을 수 없어, Studio 목록을 한 번 받아 여기서 고른다.
(function (root) {
  const API = 'https://collective-api.xbloom.com/communityRecipe/index/page';
  const SITE = 'https://collective.xbloom.com';

  // 산지는 영어, 중국어, 일본어, 지역 이름이 섞여 있다. 나라 하나로 모은다.
  const ORIGINS = [
    ['에티오피아', /ethiopia|etiopia|ehiopia|yirgacheffe?|yirga|sidam[ao]|guji|gede[bo]|chelbesa|oromia|埃塞|衣索比亞|耶加|西达摩|古吉|古姬|エチオピア|에티오피아|예가체프|시다[마모]|구지|게뎁|코케|아리차/i],
    ['콜롬비아', /colombia|columbia|huila|tolima|cauca|nari[nñ]o|antioquia|quind[ií]o|哥伦比亚|哥倫比亞|慧兰|惠兰|蕙兰|コロンビア|콜롬비아|우일라|톨리마|카우카|나리뇨/i],
    ['케냐', /kenya|nyeri|kirinyaga|murang|kiambu|肯尼亚|肯亞|ケニア|케냐|니에리|키리냐가/i],
    ['파나마', /panama|boquete|巴拿马|巴拿馬|パナマ|파나마|보케테/i],
    ['코스타리카', /costa ?rica|哥斯达黎加|哥斯大黎加|コスタリカ|코스타리카|따라주|타라주/i],
    ['브라질', /brazil|brasil|cerrado|minas gerais|巴西|ブラジル|브라질|세하도/i],
    ['온두라스', /honduras|santa b[aá]rbara|洪都拉斯|온두라스/i],
    ['에콰도르', /ecuador|eucador|厄瓜多尔|에콰도르/i],
    ['과테말라', /guatemala|huehuetenango|危地马拉|瓜地馬拉|グアテマラ|과테말라|우에우에테낭고|안티구아/i],
    ['페루', /peru|秘鲁|秘魯|페루/i],
    ['인도네시아', /indonesia|sumatra|java\b|lintong|kintamani|kerinci|印度尼西亚|印尼|인도네시아|수마트라|만델링/i],
    ['인도', /india\b|印度(?!尼)|인도(?!네)/i],
    ['니카라과', /nicaragua|尼加拉瓜|니카라과/i],
    ['부룬디', /burundi|brundi|부룬디/i],
    ['르완다', /rwanda|nyamasheke|卢旺达|르완다/i],
    ['태국', /thai|chiang ?(mai|rai)|泰国|태국|치앙/i],
    ['엘살바도르', /el salvador|萨尔瓦多|엘살바도르/i],
    ['미얀마', /myanmar|shan state|미얀마/i],
    ['멕시코', /mexico|墨西哥|멕시코/i],
    ['중국', /china|yunnan|中国|云南|중국|윈난/i],
    ['예멘', /yemen|也门|예멘/i],
    ['우간다', /uganda|乌干达|우간다/i],
    ['탄자니아', /tanzania|坦桑|タンザニア|탄자니아/i],
    ['볼리비아', /bolivia|caranavi|玻利维亚|볼리비아/i],
    ['대만', /taiwan|台灣|台湾|대만/i],
    ['자메이카', /jamaica|牙买加|蓝山|자메이카|블루마운틴/i],
    ['파푸아뉴기니', /papua|파푸아/i],
  ];
  // 앞의 것이 이긴다. ‘무산소 내추럴’은 내추럴이 아니라 무산소 발효로 본다.
  const PROCESSES = [
    ['디카페인', /decaf|低因|디카페인/i],
    ['무산소 발효', /an[ae]+ro|ferment|co-?ferm|macerat|厌氧|厭氧|酵|嫌気|무산소|발효/i],
    ['허니', /honey|pulped|蜜|ハニー|허니/i],
    ['내추럴', /natural|日晒|日曬|ナチュラル|내추럴/i],
    ['워시드', /wash|wet process|水洗|ウォッシュド|워시드/i],
  ];
  // 한국어로 찾는 품종. 나라와 가공은 위의 표로 찾는다.
  const ALIAS = { 게이샤: /geisha|gesha|瑰夏/i, 부르봉: /bourbon|borbon/i, 버번: /bourbon|borbon/i, 시드라: /sidra/i, 파카마라: /pacamara/i, 예가체프: /yirga|耶加/i, 시다마: /sidam/i, 구지: /guji|古吉|古姬/i, 우일라: /huila|慧兰|惠兰|蕙兰/i };
  const ROASTS = ['라이트', '미디엄-라이트', '미디엄', '미디엄-다크', '다크'];

  const text = v => String(v === null || v === undefined ? '' : v).replace(/¬∑/g, '·').replace(/‚Ä¢/g, '•').replace(/‚Äô/g, '’').replace(/\s+/g, ' ').trim();
  // ["Washed"] 처럼 글자로 들어온 배열과, 한 칸에 이어 적은 값을 푼다.
  function facet(values) {
    return (Array.isArray(values) ? values : []).flatMap(v => {
      const s = text(v);
      if (s.startsWith('[')) { try { const a = JSON.parse(s); if (Array.isArray(a)) return a.map(text); } catch { /* 글자로 둔다 */ } }
      return s.split(/[·•・･、,;]/).map(x => x.replace(/^["\s-]+|["\s]+$/g, ''));
    }).filter(s => /[\p{L}\p{N}]/u.test(s) && !/^(n|a|n\/a|na|none|null|unknown|various)$/i.test(s));
  }
  const originsOf = s => ORIGINS.filter(([, re]) => re.test(s)).map(([name]) => name);
  const processOf = s => (PROCESSES.find(([, re]) => re.test(s)) || [''])[0];

  function normalize(row) {
    const url = root.Brew.officialUrl(row && row.shareRecipeLink), dose = Number(row && row.dose), ratio = Number(row && row.grandWater), name = text(row && row.recipeName).slice(0, 80);
    if (!url || !name || !(dose >= 5 && dose <= 30) || !(ratio >= 5 && ratio <= 25) || !(row.pourCount > 0) || row.model !== 'Studio') return null;
    const origin = facet(row.origin), process = facet(row.process), flavor = facet(row.flavor), byOrigin = originsOf(origin.join(' '));
    return {
      id: Number(row.communityRecipeId), name, author: text(row.userName).slice(0, 40), official: Number(row.official) === 1, pod: row.cupType === 'xPod', url,
      origins: byOrigin.length ? byOrigin : originsOf(name), process: /blend/i.test(text(row.type)) ? '블렌드' : processOf(process.join(' ')) || processOf(name), roast: ROASTS[Number(row.roast) - 1] || '',
      dose, water: Math.round(dose * ratio), ratio, grind: Math.round(Number(row.grinderSize)) || 0, pours: Number(row.pourCount), likes: Math.max(0, Number(row.likesCount) || 0),
      words: [name, row.userName, ...origin, ...process, ...flavor, ...facet(row.varietal)].map(text).join(' ').toLowerCase(),
    };
  }

  function clean(list) {
    const seen = new Set(), out = [];
    for (const r of (Array.isArray(list) ? list : []).map(normalize)) {
      const key = r && `${r.name}|${r.dose}|${r.water}|${r.grind}`;
      if (!r || seen.has(r.url) || seen.has(key)) continue;
      seen.add(r.url).add(key); out.push(r);
    }
    return out;
  }

  const wanted = bean => ({ origins: originsOf(`${bean.about ? bean.about.origin : ''} ${bean.name}`), process: bean.process, roast: bean.roast });

  // 산지와 가공이 모두 같은 것, 산지, 배전도 순서로 본다. 같으면 좋아요가 많은 쪽이 앞선다.
  function similar(rows, bean, n = 3) {
    const w = wanted(bean), at = ROASTS.indexOf(w.roast);
    return rows.map(r => {
      const same = w.origins.filter(o => r.origins.includes(o)), whole = same.length > 0 && same.length === r.origins.length && same.length === w.origins.length;
      const process = Boolean(w.process && r.process === w.process), gap = r.roast ? Math.abs(ROASTS.indexOf(r.roast) - at) : 9;
      const why = [...(same.length ? [`산지 ${same.join(', ')}`] : []), ...(process ? [w.process === '블렌드' ? '블렌드' : `${w.process} 가공`] : []), ...(gap === 0 ? [`${w.roast} 배전`] : [])];
      // 물이 아주 적은 레시피는 얼음을 더하는 것이 많아 뒤로 둔다.
      const score = (whole ? 5 : same.length ? 2 : 0) + (process ? 3 : 0) + (gap === 0 ? 1.5 : gap === 1 ? 0.75 : 0) - (r.ratio < 12 ? 3 : 0);
      return { ...r, why, score, near: same.length > 0 || (process && gap === 0) };
    }).filter(r => r.near).sort((a, b) => b.score - a.score || b.likes - a.likes || a.id - b.id).slice(0, n);
  }

  // 한국어로 찾아도 되게 나라, 가공, 배전도 이름은 정리한 값에서도 찾는다.
  function search(rows, query) {
    const words = text(query).toLowerCase().split(' ').filter(Boolean);
    if (!words.length) return [];
    return rows.filter(r => { const all = `${r.words} ${r.origins.join(' ')} ${r.process} ${r.roast}`.toLowerCase(); return words.every(w => all.includes(w) || (ALIAS[w] ? ALIAS[w].test(all) : /[가-힣]/.test(w) && originsOf(w).some(o => r.origins.includes(o)))); })
      .sort((a, b) => b.likes - a.likes || a.id - b.id);
  }

  let kept = null;
  async function load(get = root.fetch) {
    if (kept) return kept;
    let data;
    try {
      const res = await get(API, {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ pageIndex: 1, pageSize: 5000, recipeType: 1, machineList: ['J15'] }), // recipeType 1은 커피. 빼면 차가 섞인다
      });
      data = res.ok ? await res.json() : null;
    } catch { throw new Error('커뮤니티에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'); }
    const rows = data && data.code === 200 && data.data ? clean(data.data.list) : [];
    if (!rows.length) throw new Error('커뮤니티 목록을 읽지 못했어요. 잠시 뒤에 다시 시도해 주세요.');
    return kept = rows;
  }

  root.BrewCommunity = { SITE, load, clean, similar, search, wanted };
})(globalThis);
