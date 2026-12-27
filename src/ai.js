// 간편 AI 연동 엔진: 원두 프롬프트 생성, AI JSON/bleUI 레시피 파서,
// 테이스팅 피드백 즉시 미세조정(Dial-in), 자연어 예약 문장 파서.
// 브라우저(window.BrewAI)와 Node 테스트(globalThis.BrewAI) 모두에서 동작한다.
(function (root) {
  const CLAUDE_ARTIFACT = 'https://claude.ai/artifact/NKQzASmYVfzgHmti58Q7F8';
  const PATTERN_MAP = {
    1: 1, 2: 2, 3: 3,
    center: 1, 중앙: 1,
    circle: 2, ring: 2, 원형: 2,
    spiral: 3, 나선: 3,
  };

  function clamp(n, min, max, fallback) {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, v));
  }

  // 값이 다르면 이름이 같아도 다른 주소가 되어 먼저 저장한 레시피를 덮어쓰지 않는다.
  function slugify(name, values = '') {
    const base = String(name || 'ai-recipe')
      .toLowerCase()
      .replace(/[^a-z0-9가-힣]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    let hash = 0;
    for (const ch of `${name || ''}${values}`) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
    return `ai-${base || 'brew'}-${Math.abs(hash).toString(36).slice(0, 5)}`;
  }

  const LIMITS = [
    `${root.BrewGrind.PROMPT}.`,
    '머신 한계: 온도 40~95°C(실온은 0), 유속 3.0~3.5ml/s, 분쇄도 1~80, RPM 60~120(10 단위), 푸어 2개 이상, 원두량은 정수 g. 푸어 물량의 합이 총 추출수예요.',
    '규칙: pattern은 1(중앙), 2(원형), 3(나선), 진동은 1(켬)/2(끔), 마지막 푸어의 pausing은 0으로 맞추세요.',
  ];

  function buildBeanPrompt(input = {}) {
    const bean = String(input.bean || '싱글오리진 스페셜티 원두').trim();
    const roast = String(input.roast || '라이트').trim();
    const process = String(input.process || '워시드').trim();
    const style = String(input.style || 'HOT').toUpperCase() === 'ICE' ? 'ICE' : 'HOT';
    const goal = String(input.goal || '단맛과 밸런스').trim();
    const dose = clamp(input.dose, 10, 20, 15);
    const iceLine = style === 'ICE' ? '- 아이스(ICE) 추출이므로 서버 얼음(ice) 70~90g을 별도 표기하고 추출수는 150~170ml로 설계하세요.' : '- 핫(HOT) 추출이므로 총 추출수는 220~260ml 범위로 설계하세요.';

    return [
      'xBloom Studio 전용 푸어오버 레시피를 아래 JSON 형식 하나로만 만들어 주세요.',
      '',
      `[원두 정보]`,
      `- 원두/로스터리: ${bean}`,
      `- 배전도: ${roast} / 가공: ${process}`,
      `- 방식: ${style} / 원두량: ${dose}g / 목표 컵 노트: ${goal}`,
      iceLine,
      '',
      '[출력 JSON 형식 — 코드블록 안에 JSON만 포함]',
      '```json',
      JSON.stringify({
        title: `${bean} (${style})`,
        tag: `AI · ${roast} ${process}`,
        ice: style === 'ICE' ? 80 : 0,
        notes: ['추출 팁 한 줄'],
        config: {
          theName: `${bean} · AI`,
          dose,
          grinderSize: 60,
          rpm: 80,
          cupType: 2,
          adaptedModel: 1,
          isEnableBypassWater: 2,
          bypassVolume: 0,
          isSetGrinderSize: 1,
          pourList: [
            { volume: 45, temperature: 93, flowRate: 3.5, pattern: 3, pausing: 30, isEnableVibrationBefore: 1, isEnableVibrationAfter: 2 },
            { volume: 95, temperature: 93, flowRate: 3.5, pattern: 3, pausing: 20, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 },
            { volume: 85, temperature: 91, flowRate: 3.0, pattern: 2, pausing: 0, isEnableVibrationBefore: 2, isEnableVibrationAfter: 2 },
          ],
        },
      }, null, 2),
      '```',
      ...LIMITS,
    ].join('\n');
  }

  // 상품 페이지를 읽고, 있는 레시피에서 고르거나 새로 만들게 한다. 답은 parseBeanAnswer 가 읽는다.
  // 네이버 쇼핑은 AI가 열면 로그인 화면으로 넘긴다. 사람이 보는 화면을 캡처해 붙여야 읽을 수 있다.
  function needsPhoto(url) {
    try { return /(^|\.)naver\.(com|me)$/i.test(new URL(url).hostname); } catch { return false; }
  }

  // 링크에 실어 보내므로 짧게 쓴다.
  function buildReadPrompt(bean, recipes, attached = false) {
    const closed = needsPhoto(bean.url), photo = closed || attached;
    const lines = recipes.map(r => {
      const c = r.config;
      return `- ${r.slug}: ${r.title}${r.ice ? `, 얼음 ${r.ice}g` : ''}, 원두 ${c.dose}g, 분쇄도 ${c.grinderSize}, ${c.rpm}rpm, ${c.pourList.map(p => `${p.volume}ml/${p.temperature}°C/${p.pausing}초`).join(' ')}`;
    });
    return [
      `커피 원두 ${photo ? '상품 화면 캡처를 붙였어. 읽고' : '상품 페이지를 열어 읽고'} xBloom Studio(자동 푸어오버 머신) 레시피를 골라 줘.`,
      `원두: ${bean.name} / ${bean.shop || '판매처 모름'} / ${bean.roast}, ${bean.process} (페이지와 다르면 페이지가 맞음)`,
      `주소: ${bean.url || '없음'}`,
      '',
      `1. ${closed ? '이 주소는 AI가 열 수 없으니 캡처를 읽어. 캡처가 없으면' : '붙인 캡처가 있으면 먼저 읽어. 주소가 안 열리면'} 이름으로 검색해. 모르는 값은 빈칸으로 두고 짐작하지 마. from은 캡처를 읽었으면 photo, 페이지면 page, 검색이면 search, 다 아니면 none.`,
      '   아무것도 못 읽어도 되묻지 말고, 위에 적힌 배전도와 가공만으로 골라서 끝까지 답해.',
      '   body와 acidity는 화면에 점이나 숫자로 적힌 세기만 2/4처럼 옮기고, 없으면 빈칸.',
      '   desc는 이 원두가 어떤 커피인지 읽은 내용으로만 쉬운 한국어 두 문장.',
      '2. 내 레시피 중 맞는 게 있으면(분쇄도만 바꿔도 됨) pick.recipe에 콜론 앞 이름, pick.grind에 분쇄도, recipe는 null.',
      '3. 없을 때만 pick.recipe를 비우고 recipe를 새로 만들어.',
      '4. pick.why는 고른 까닭을 쉬운 한국어 두 문장으로.',
      '',
      '내 레시피 (푸어는 물/온도/쉬는 시간)',
      ...lines,
      '',
      '답은 이 JSON 하나만 코드블록으로:',
      '{"from":"","bean":{"name":"","shop":"","roast":"라이트|미디엄-라이트|미디엄|미디엄-다크|다크","process":"워시드|내추럴|허니|무산소 발효|디카페인|블렌드","desc":"","origin":"산지, 품종","notes":"컵 노트를 쉼표로","body":"2/4","acidity":"2/4"},"pick":{"recipe":"","grind":0,"why":""},"recipe":{"title":"","ice":0,"notes":[""],"config":{"theName":"","dose":15,"grinderSize":60,"rpm":80,"pourList":[{"volume":45,"temperature":93,"flowRate":3.5,"pattern":3,"pausing":30}]}}}',
      '한계: 온도 40~95, 유속 3.0~3.5, 분쇄도 1~80, rpm 60~120(10단위), 푸어 2개 이상, 원두 정수 g, pattern 1 중앙 2 원형 3 나선, 마지막 pausing 0',
      root.BrewGrind.PROMPT,
    ].join('\n');
  }

  // Claude와 ChatGPT는 q에 넣은 글을 입력칸에 채워 준다. Gemini는 그런 주소가 없어 복사한 글을 붙여 넣는다.
  const APPS = [
    { key: 'claude', name: 'Claude', url: 'https://claude.ai/new', q: true },
    { key: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', q: true },
    { key: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', q: false },
  ];
  const MAX_LINK = 12000; // 너무 긴 주소는 서버가 거절한다. 넘으면 비워서 열고 복사한 글을 붙여 넣는다
  function askLink(key, prompt) {
    const app = APPS.find(a => a.key === key), full = `${app.url}?q=${encodeURIComponent(prompt)}`;
    return app.q && full.length <= MAX_LINK ? { app, href: full, filled: true } : { app, href: app.url, filled: false };
  }

  // 고른 레시피가 정말 있는지, 새 레시피를 머신이 받는지(check)까지 본 뒤에만 돌려준다.
  function parseBeanAnswer(raw, recipes, check = () => {}) {
    const data = extractJsonBlock(raw), pick = data.pick && typeof data.pick === 'object' ? data.pick : {};
    const why = String(pick.why || '').trim().slice(0, 300), grind = Math.round(clamp(pick.grind, 0, 80, 0));
    const from = ['page', 'photo', 'search'].includes(data.from) ? data.from : 'none', bean = data.bean && typeof data.bean === 'object' ? data.bean : {};
    const known = recipes.find(r => r.slug === String(pick.recipe || '').trim());
    if (known) return { from, bean, why, slug: known.slug, grind: grind && grind !== known.config.grinderSize ? grind : 0, recipe: null };
    if (!data.recipe || typeof data.recipe !== 'object') throw new Error('답에 고른 레시피도 새 레시피도 없어요. AI에 다시 요청해 주세요.');
    const recipe = parseRecipeInput(data.recipe, { source: 'ai' });
    // 계정의 기존 레시피와 이름이 같으면 등록할 때 섞인다
    if (recipes.some(r => r.slug !== recipe.slug && r.config.theName === recipe.config.theName)) recipe.config.theName = `${recipe.config.theName.slice(0, 50)} · 새로`;
    check(recipe.config);
    return { from, bean, why, slug: recipe.slug, grind: 0, recipe };
  }

  function buildConsultPrompt(recipe, tasteLabel, memo = '') {
    const c = recipe.config;
    const poursText = c.pourList.map((p, i) => `${i + 1}차 ${p.volume}ml / ${p.temperature}°C / ${p.flowRate}ml/s / 휴지 ${p.pausing}초`).join(', ');
    return [
      `xBloom Studio 레시피 '${recipe.title}' 추출 결과를 조정하고 싶어요.`,
      `- 현재 세팅: 원두 ${c.dose}g, 추출수 ${recipe.water}ml, 분쇄도 ${c.grinderSize}, RPM ${c.rpm}`,
      `- 푸어: ${poursText}`,
      `- 맛 피드백: ${tasteLabel}${memo ? ` (${memo})` : ''}`,
      '원인 분석 2줄과 개선된 xBloom JSON 레시피를 함께 알려 주세요.',
    ].join('\n');
  }

  // Claude / ChatGPT / Gemini 응답 텍스트나 bleUI JSON, configs/*.json 을 모두 표준 레시피로 정규화
  function extractJsonBlock(text) {
    const raw = String(text || '').trim();
    if (!raw) throw new Error('붙여 넣은 내용이 비어 있어요.');
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
    const candidate = fenced ? fenced[1].trim() : raw;
    try { return JSON.parse(candidate); } catch {}
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(candidate.slice(start, end + 1)); } catch {}
    }
    throw new Error('JSON 형식의 레시피를 찾지 못했어요. AI 응답의 JSON 블록을 복사해 붙여 넣어 주세요.');
  }

  function normalizePour(p, idx) {
    const volume = Math.round(clamp(p.volume ?? p.water, 5, 500, 50));
    const rawTemp = p.temperature ?? p.temp;
    const temperature = Number(rawTemp) === 0 ? 0 : Math.round(clamp(rawTemp, 40, 95, 93));
    const flowRate = Math.round(clamp(p.flowRate ?? p.flow, 3.0, 3.5, 3.5) * 10) / 10;
    const patKey = typeof p.pattern === 'string' ? p.pattern.toLowerCase().trim() : p.pattern;
    const pattern = PATTERN_MAP[patKey] || 3;
    const pausing = Math.round(clamp(p.pausing ?? p.wait, 0, 180, 0));
    const vibBefore = (p.isEnableVibrationBefore === 1 || p.agitation_before === true) ? 1 : 2;
    const vibAfter = (p.isEnableVibrationAfter === 1 || p.agitation_after === true) ? 1 : 2;
    return {
      theName: p.theName || (idx === 0 ? 'Bloom' : `Pour${idx}`),
      volume,
      temperature,
      flowRate,
      pattern,
      pausing,
      isEnableVibrationBefore: vibBefore,
      isEnableVibrationAfter: vibAfter,
    };
  }

  function parseRecipeInput(text, opts = {}) {
    const obj = typeof text === 'string' ? extractJsonBlock(text) : text;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('올바른 레시피 객체 형식이 아니에요.');
    }
    const cfg = (obj.config && typeof obj.config === 'object') ? obj.config
      : (obj.recipe && typeof obj.recipe === 'object') ? obj.recipe
      : obj;

    let rawPours = cfg.pourList || cfg.steps || obj.pourList || obj.steps;
    if (typeof rawPours === 'string') {
      try { rawPours = JSON.parse(rawPours); } catch { rawPours = []; }
    }
    if (!Array.isArray(rawPours) || !rawPours.length) {
      throw new Error('푸어 단계(pourList 또는 steps)가 없는 레시피예요.');
    }

    const pourList = rawPours.map((p, i) => normalizePour(p || {}, i));
    // 머신 범위로 옮긴 값은 알려 준다.
    const moved = rawPours.flatMap((p, i) => [['temperature', p?.temperature ?? p?.temp, '온도', '°C'], ['flowRate', p?.flowRate ?? p?.flow, '유속', 'ml/s']]
      .filter(([key, raw]) => Number.isFinite(Number(raw ?? NaN)) && Math.abs(Number(raw) - pourList[i][key]) >= 0.5 / (key === 'flowRate' ? 10 : 1) + 1e-9)
      .map(([key, raw, label, unit]) => `${i + 1}차 ${label} ${Number(raw)} → ${pourList[i][key]}${unit}`));
    const water = pourList.reduce((sum, p) => sum + p.volume, 0);
    const dose = Math.round(clamp(cfg.dose ?? obj.dose, 5, 30, 15) * 10) / 10;
    const grinderSize = Math.round(clamp(cfg.grinderSize ?? cfg.grind_size ?? obj.grinderSize, 1, 80, 60));
    const rpm = Math.round(clamp(cfg.rpm ?? cfg.grind_rpm ?? obj.rpm, 60, 120, 80));
    const grandWater = Math.round((water / dose) * 100) / 100;
    const bypassVol = Math.round(clamp(cfg.bypassVolume ?? cfg.bypass_volume, 0, 200, 0));
    const bypassOn = (cfg.isEnableBypassWater === 1 || bypassVol > 0) ? 1 : 2;
    const bypassTempRaw = cfg.bypassTemperature ?? cfg.bypassTemp ?? cfg.bypass_temp;
    const bypassTemperature = Number(bypassTempRaw) === 0 ? 0 : (bypassOn === 1 ? Math.round(clamp(bypassTempRaw, 40, 99, 85)) : 0);

    const title = String(obj.title || cfg.theName || cfg.name || 'AI 레시피').trim().slice(0, 60);
    const theName = String(cfg.theName || title).trim().slice(0, 60);
    const ice = Math.round(clamp(obj.ice ?? cfg.ice, 0, 300, 0));
    const notes = Array.isArray(obj.notes)
      ? obj.notes.map(n => String(n).trim()).filter(Boolean).slice(0, 5)
      : (obj.note ? [String(obj.note).trim()] : []);
    if (moved.length) notes.unshift(`머신 범위에 맞춰 바꿨어요: ${moved.join(', ')}`);

    const source = opts.source || obj.source || 'ai';
    const slug = slugify(title, JSON.stringify([dose, grinderSize, rpm, ice, bypassVol, pourList]));
    const tag = String(opts.tag || obj.tag || (source === 'cloud' ? '내 xBloom' : source === 'shared' ? '공유 레시피' : 'AI 생성')).slice(0, 24);
    const shareUrl = opts.shareUrl || obj.shareUrl || '';

    return {
      slug,
      title,
      tag,
      water,
      ...(ice > 0 ? { ice } : {}),
      notes,
      source,
      ...(shareUrl ? { shareUrl } : {}),
      fingerprint: `custom-${slug}-${water}-${grinderSize}`,
      config: {
        theName,
        dose,
        grandWater,
        grinderSize,
        rpm,
        cupType: Number(cfg.cupType) || 2,
        adaptedModel: Number(cfg.adaptedModel) || 1,
        isEnableBypassWater: bypassOn,
        bypassVolume: bypassOn === 1 ? bypassVol : 0,
        ...(bypassOn === 1 ? { bypassTemperature } : {}),
        isSetGrinderSize: 1,
        pourList,
      },
    };
  }

  // 맛 피드백 기반 즉시 미세조정 (Barista Dial-in)
  const TASTES = [
    { key: 'sour', label: '너무 시다 · 과소추출', summary: '분쇄도 -3, 온도 +2°C, 블룸 +5초' },
    { key: 'bitter', label: '쓰고 떫다 · 과다추출', summary: '분쇄도 +3, 온도 -2°C, 유속 -0.3' },
    { key: 'weak', label: '연하고 밍밍하다', summary: '원두 +1g, 분쇄도 -2' },
    { key: 'strong', label: '진하고 무겁다', summary: '분쇄도 +2, 마지막 푸어 +15ml' },
    { key: 'sweet', label: '단맛 · 바디 강화', summary: '하강 온도 프로필, 2차 후 진동 ON' },
  ];

  function dialInRecipe(baseRecipe, tasteKey) {
    const c = baseRecipe.config;
    const pours = c.pourList.map(p => ({ ...p }));
    let dose = c.dose;
    let grinderSize = c.grinderSize;
    let reason = '';
    let suffix = '';

    if (tasteKey === 'sour') {
      grinderSize = Math.max(1, grinderSize - 3);
      for (const p of pours) if (p.temperature > 0) p.temperature = Math.max(p.temperature, Math.min(95, p.temperature + 2));
      pours[0].pausing = Math.max(pours[0].pausing, Math.min(60, pours[0].pausing + 5));
      reason = '과소추출(산미 과다)을 줄이기 위해 분쇄도를 3단계 가늘게, 추출 온도를 2°C 높이고 블룸 휴지를 5초 늘렸어요.';
      suffix = '산미 완화';
    } else if (tasteKey === 'bitter') {
      grinderSize = Math.min(80, grinderSize + 3);
      for (const p of pours) {
        if (p.temperature > 0) p.temperature = Math.min(p.temperature, Math.max(85, p.temperature - 2));
        p.flowRate = Math.max(3.0, Math.round((p.flowRate - 0.3) * 10) / 10);
      }
      reason = '과다추출(쓴맛·떫음)을 낮추기 위해 분쇄도를 3단계 굵게, 온도를 2°C 낮추고 유속은 머신 최저인 3.0 안에서 줄였어요.';
      suffix = '쓴맛 완화';
    } else if (tasteKey === 'weak') {
      dose = Math.min(22, Math.round((dose + 1) * 10) / 10);
      grinderSize = Math.max(1, grinderSize - 2);
      reason = '농도와 질감을 높이기 위해 원두를 1g 늘리고 분쇄도를 2단계 가늘게 조정했어요.';
      suffix = '농도 강화';
    } else if (tasteKey === 'strong') {
      grinderSize = Math.min(80, grinderSize + 2);
      pours[pours.length - 1].volume += 15;
      reason = '무거운 농도를 깔끔하게 풀기 위해 분쇄도를 2단계 굵게 하고 마지막 푸어 물량을 15ml 더했어요.';
      suffix = '깔끔 조정';
    } else {
      pours.forEach((p, i) => {
        if (p.temperature > 0) p.temperature = Math.max(88, 93 - i);
      });
      if (pours[1]) pours[1].isEnableVibrationAfter = 1;
      reason = '단맛과 라운드한 바디를 끌어내기 위해 93°C에서 점진 하강하는 온도 프로필과 2차 푸어 후 진동을 적용했어요.';
      suffix = '단맛 강화';
    }

    const water = pours.reduce((sum, p) => sum + p.volume, 0);
    const title = `${baseRecipe.title} (${suffix})`;
    const adjusted = parseRecipeInput({
      title,
      tag: `AI 조정 · ${suffix}`,
      ice: baseRecipe.ice || 0,
      notes: [reason],
      config: {
        ...c,
        theName: `${c.theName} · ${suffix}`,
        dose,
        grandWater: Math.round((water / dose) * 100) / 100,
        grinderSize,
        pourList: pours,
      },
    }, { source: 'ai' });

    return { recipe: adjusted, reason };
  }

  // 자연어 한국어 예약 문장 파서: 예) "내일 오전 7시 30분 VIA HOT 매일 내려줘"
  function parseNaturalSchedule(text, recipes = []) {
    const raw = String(text || '').trim();
    if (!raw) return null;

    const repeat = /평일/.test(raw) ? 'weekdays' : /(매일|매번|반복)/.test(raw) ? 'daily' : 'once';
    const days = /모레/.test(raw) ? 2 : /내일/.test(raw) ? 1 : 0;
    let hour = null;
    let minute = 0;

    const hhmm = /(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/.exec(raw);
    const meridiem = (/(오전|아침|새벽|오후|저녁|밤)\s*\d/.exec(raw) || [])[1] || '';
    if (hhmm) {
      hour = Number(hhmm[1]);
      minute = Number(hhmm[2]);
    } else {
      const kor = /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/.exec(raw);
      if (kor) {
        hour = Number(kor[1]);
        minute = kor[3] ? 30 : Number(kor[2] || 0);
      }
    }
    if (hour === 12 && ['오전', '아침', '새벽', '밤'].includes(meridiem)) hour = 0;
    else if (hour !== null && hour < 12 && (['오후', '저녁'].includes(meridiem) || (meridiem === '밤' && hour >= 6))) hour += 12;
    if (hour === null || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

    const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const norm = raw.toLowerCase().replace(/\s+/g, '');

    let matched = null;
    let bestScore = 0;
    for (const r of recipes) {
      let score = 0;
      const tokens = [
        r.slug,
        r.title,
        r.tag,
        r.config && r.config.theName,
        r.ice ? '아이스 ice' : '핫 hot',
      ].filter(Boolean).join(' ').toLowerCase();
      for (const tok of tokens.split(/[\s·,()/-]+/).filter(t => t.length >= 2)) {
        if (norm.includes(tok)) score += tok.length;
      }
      if (score > bestScore) { bestScore = score; matched = r; }
    }

    return {
      time,
      repeat,
      days,
      recipe: matched || recipes[0] || null,
      matchedExplicitly: Boolean(matched),
    };
  }

  root.BrewAI = {
    CLAUDE_ARTIFACT,
    TASTES,
    buildBeanPrompt,
    needsPhoto,
    buildReadPrompt,
    APPS,
    askLink,
    parseBeanAnswer,
    buildConsultPrompt,
    parseRecipeInput,
    dialInRecipe,
    parseNaturalSchedule,
  };
})(globalThis);
