// xBloom Studio Web Bluetooth (BLE) 프로토콜 엔진 및 아이폰 Bluefy 예약 추출 컨트롤러.
// 바이트 규격은 tests/ble-golden.json(bleUI 기준값, 공식 앱 캡처와 같은 값)으로 검사한다. 여기만 고치고 기준값을 맞추지 말 것.
// 브라우저(window.BrewBLE)와 Node 테스트(globalThis.BrewBLE) 모두에서 동작한다.
(function (root) {
  const SERVICE_UUID = '0000e0ff-3c17-d293-8e48-14fe2e4da212';
  const CHAR_COMMAND = '0000ffe1-0000-1000-8000-00805f9b34fb';
  const CHAR_STATUS = '0000ffe2-0000-1000-8000-00805f9b34fb';
  const NAME_PREFIX = 'XBLOOM';

  // seq 는 공식 앱이 보내는 값이다. 전송 계열 0x1F, 정지 0x9E.
  const LOAD_SEQ = 0x1F, STOP_SEQ = 0x9E;
  const OPCODE = {
    SESSION_START: 0xA4,
    BYPASS_DOSE: 0xA6,
    STAGE_TEMPS: 0xA8,
    POURS_GRIND: 0x41,
    POURS_NO_GRIND: 0x44,
    COMMIT: 0x42, // 이 명령을 받는 순간 추출이 시작된다
    CANCEL: 0x47,
    STATUS_QUERY: 0x56,
    STATUS_NOTIFY: 0x57,
    SCALE_CUP: 0x15, // 컵 저울, g
    SCALE_WATER: 0x4B, // 나온 물, mg
    CMD_TARE: 0x2134,
    CMD_WATER_STOP: 0x119B,
    CMD_GRINDER_STOP: 0x0DB1,
    CMD_GRINDER_EXIT: 0x1F4C,
    CMD_SAVE_SLOT: 0x2CF6, // 머신의 A·B·C에 레시피를 넣는다. 추출은 시작하지 않는다
    CMD_BACK_TO_NORMAL: 0x9E4E, // 저장 화면에서 나온다
    INFO: 0x49, // 머신 정보 알림. 글자로 된 머신 버전이 들어 있다
  };
  const SLOTS = ['A', 'B', 'C'];
  const SLOT_SAVING = 0x43, SLOT_SAVED = 0x25;
  // bleUI 3.0 베타가 만드는 비공식 버전. 알아보기만 하고, 그 버전에서만 되는 명령은 보내지 않는다.
  const CUSTOM_FIRMWARE = ['V12.0D.535'];
  const ARMED = 0x1F;
  const RUNNING = [0x10, 0x22, 0x23, 0x3B];
  const AFTER_START = [...RUNNING, 0x24, 0x41, 0x0C, 0x0F];
  const LATE_LIMIT_MS = 5 * 60 * 1000;

  // ledger.py 패턴(1=중앙, 2=원형, 3=나선) -> 머신 바이트(0=중앙, 1=원형, 2=나선)
  const PATTERN_BYTE = { 1: 0x00, 2: 0x01, 3: 0x02, center: 0x00, circle: 0x01, ring: 0x01, spiral: 0x02 };

  const MACHINE_STATES = {
    0x01: { key: 'idle', label: '대기 중', ready: true },
    0x02: { key: 'grinder_page', label: '머신의 분쇄 화면' },
    0x03: { key: 'water_page', label: '머신의 온수 화면' },
    0x06: { key: 'grinder_page', label: '머신의 분쇄 화면' },
    0x07: { key: 'grinder_page', label: '머신의 분쇄 화면' },
    0x08: { key: 'water_page', label: '머신의 온수 화면' },
    0x09: { key: 'water_page', label: '머신의 온수 화면' },
    0x0A: { key: 'standby', label: '절전 대기', ready: true },
    0x0C: { key: 'no_water', label: '물 부족', issue: '물탱크에 물이 부족합니다. 물을 채워 주세요.' },
    0x0F: { key: 'no_beans', label: '원두 없음', issue: '그라인더에 원두가 감지되지 않았습니다.' },
    0x10: { key: 'brewing', label: '추출 중', busy: true },
    0x1D: { key: 'loading', label: '레시피 전송 중', busy: true },
    0x1E: { key: 'awaiting_confirm', label: '머신 확인 대기', busy: true },
    0x1F: { key: 'armed', label: '추출 준비 완료', ready: true },
    0x22: { key: 'starting', label: '추출 시작 중', busy: true },
    0x23: { key: 'brewing', label: '추출 진행 중', busy: true },
    0x24: { key: 'ready', label: '준비됨', ready: true },
    0x25: { key: 'slot_saved', label: '레시피 저장됨', ready: true },
    0x3B: { key: 'brewing', label: '푸어 진행 중', busy: true },
    0x41: { key: 'complete', label: '추출 완료', done: true },
    0x43: { key: 'slot_saving', label: '레시피 저장 중' },
  };

  function crc16Kermit(bytes) {
    let crc = 0x0000;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let b = 0; b < 8; b++) {
        crc = (crc & 1) ? ((crc >>> 1) ^ 0x8408) : (crc >>> 1);
      }
    }
    return crc & 0xFFFF;
  }

  function f32le(val) {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, Number(val) || 0, true);
    return new Uint8Array(buf);
  }

  function concatBytes(...parts) {
    const len = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  }

  // 58 01 01 | 명령 | seq | 전체 길이(u32) | 01 + 내용 | CRC. 저장 명령만 3번째 바이트가 02다.
  function frameOf(cmd, seq, payload, kind = 0x01) {
    const len = 9 + 1 + payload.length + 2;
    const raw = concatBytes(new Uint8Array([0x58, 0x01, kind, cmd, seq, len & 0xFF, (len >>> 8) & 0xFF, 0, 0, 0x01]), new Uint8Array(payload));
    const crc = crc16Kermit(raw);
    return concatBytes(raw, new Uint8Array([crc & 0xFF, crc >>> 8]));
  }
  const buildFrame = (opcode, payload = []) => frameOf(opcode, opcode === OPCODE.CANCEL ? STOP_SEQ : LOAD_SEQ, payload);
  // 저울, 물, 그라인더 직접 제어는 명령이 16비트이고 seq 자리에 윗바이트가 온다.
  const buildDirectFrame = cmd16 => frameOf(cmd16 & 0xFF, cmd16 >>> 8, []);
  const buildStopFrames = () => [
    buildFrame(OPCODE.CANCEL), buildDirectFrame(OPCODE.CMD_WATER_STOP),
    buildDirectFrame(OPCODE.CMD_GRINDER_STOP), buildDirectFrame(OPCODE.CMD_GRINDER_EXIT), buildFrame(OPCODE.CANCEL),
  ];

  // 머신은 (비율×10 ÷ 10 × 원두량)을 float32로 계산해 버린 값이 푸어 합계와 다르면 레시피를 거절한다.
  // 원두량은 정수 1바이트다. 맞는 비율이 없으면 원두량을 가장 가까운 값으로 옮겨 맞춘다.
  function wireDoseAndRatio(dose, totalWater) {
    const f = Math.fround;
    const base = Math.max(1, Math.min(255, Math.round(Number(dose) || 15)));
    const total = Math.round(Number(totalWater) || 0);
    const ratioFor = d => {
      const near = Math.max(1, Math.min(255, Math.round(total / d * 10)));
      for (let step = 0; step < 255; step++) {
        for (const t of [near - step, near + step]) {
          if (t >= 1 && t <= 255 && Math.trunc(f(f(f(t) / f(10)) * f(d))) === total) return t;
        }
      }
      return 0;
    };
    const exact = ratioFor(base);
    if (exact) return { wireDose: base, ratioTail: exact };
    // 15g 경계를 넘지 않는 쪽을 먼저 찾는다.
    for (const sameSide of [true, false]) {
      for (let delta = 1; delta < 255; delta++) {
        for (const d of [base + delta, base - delta]) {
          if (d < 1 || d > 255 || (sameSide && (d > 15) !== (base > 15))) continue;
          const t = ratioFor(d);
          if (t) return { wireDose: d, ratioTail: t };
        }
      }
    }
    throw new Error('머신이 받을 수 있는 비율로 맞출 수 없는 레시피예요.');
  }

  // 머신이 받지 않는 값은 몰래 바꾸지 않고 이유를 알려 준다.
  function checkPours(pours) {
    pours.forEach((p, i) => {
      const n = `${i + 1}차 푸어`, t = Number(p.temperature), flow = Number(p.flowRate);
      if (!(Number(p.volume) >= 1)) throw new Error(`${n}의 물량이 없어요.`);
      if (!(t === 0 || t === 100 || (t >= 40 && t <= 95))) throw new Error(`${n} 온도 ${p.temperature}°C는 머신 범위(40~95°C)를 벗어나요.`);
      if (!(flow >= 3 && flow <= 3.5)) throw new Error(`${n} 유속 ${p.flowRate}ml/s는 머신 범위(3.0~3.5)를 벗어나요.`);
    });
  }

  // 푸어 순서와 분쇄도. 바로 추출과 A·B·C 저장이 같은 바이트를 쓴다.
  function encodePours(config, grindEnabled) {
    const pours = config.pourList || [];
    if (!pours.length) throw new Error('푸어 단계가 없는 레시피는 전송할 수 없어요.');
    checkPours(pours);

    const pourBytes = [];
    const rpm = Math.max(60, Math.min(120, Math.round((Number(config.rpm) || 80) / 10) * 10));
    pours.forEach((p, i) => {
      let rem = Math.round(Number(p.volume));
      const head = [
        Math.round(Number(p.temperature)),
        PATTERN_BYTE[p.pattern] ?? 0x02,
        (p.isEnableVibrationBefore === 1 ? 0x01 : 0) | (p.isEnableVibrationAfter === 1 ? 0x02 : 0),
      ];
      const pause = Math.max(0, Math.min(255, Math.round(Number(p.pausing) || 0)));
      for (; rem > 127; rem -= 127) pourBytes.push(127, ...head);
      // RPM은 첫 푸어에만 싣는다.
      pourBytes.push(rem, ...head, (256 - pause) & 0xFF, 0x00, i || head[1] === 0 ? 0 : rpm, Math.round(Number(p.flowRate) * 10));
    });
    const bypassVol = config.isEnableBypassWater === 1 ? Math.max(0, Number(config.bypassVolume) || 0) : 0;
    return {
      pourBytes, bypassVol,
      totalWater: pours.reduce((sum, p) => sum + Math.round(Number(p.volume)), 0),
      // 0은 실온이다. 값이 아예 없을 때만 85°C로 본다.
      bypassTemp: !bypassVol ? 0 : (config.bypassTemperature ?? '') === '' ? 85 : Number(config.bypassTemperature),
      grindByte: grindEnabled ? Math.max(1, Math.min(80, Math.round(Number(config.grinderSize)))) : 0xFE,
    };
  }
  const TOO_LONG = '푸어 단계가 너무 많아 머신으로 보낼 수 없어요.';

  function buildRecipeFrames(config, options = {}) {
    const grindEnabled = options.grindEnabled !== false && (config.grinderSize || 0) > 0;
    const { pourBytes, totalWater, bypassVol, bypassTemp, grindByte } = encodePours(config, grindEnabled);
    const { wireDose, ratioTail } = wireDoseAndRatio(config.dose, totalWater);
    if (pourBytes.length > 255) throw new Error(TOO_LONG);

    return {
      frames: [
        buildFrame(OPCODE.SESSION_START, [0xB9, 0, 0, 0, 0x01, 0, 0, 0]),
        buildFrame(OPCODE.BYPASS_DOSE, concatBytes(f32le(bypassVol), f32le(bypassTemp * 10), new Uint8Array([wireDose, 0, 0, 0]))),
        buildFrame(OPCODE.STAGE_TEMPS, concatBytes(f32le(110), f32le(90))),
        buildFrame(grindEnabled ? OPCODE.POURS_GRIND : OPCODE.POURS_NO_GRIND, [pourBytes.length, ...pourBytes, grindByte, ratioTail]),
      ],
      commitFrame: buildFrame(OPCODE.COMMIT),
      meta: { totalWater, wireDose, ratioTail, grindByte, grindEnabled, bypassVol, bypassTemp },
    };
  }

  // 머신의 A·B·C 한 칸에 넣는 명령. 원두량은 싣는 자리가 없고 비율만 간다.
  function buildSlotFrame(config, slot) {
    const at = SLOTS.indexOf(slot);
    if (at < 0) throw new Error('머신의 A, B, C 가운데 하나를 골라 주세요.');
    if (!(config.grinderSize > 0)) throw new Error('분쇄도가 없는 레시피는 머신에 넣을 수 없어요.');
    const { pourBytes, totalWater, bypassVol, bypassTemp, grindByte } = encodePours(config, true);
    const ratio = Math.round(totalWater / Number(config.dose) * 10), extra = Math.round(bypassVol);
    if (!(ratio >= 1 && ratio <= 255)) throw new Error('머신이 받을 수 있는 비율(1:25.5)을 넘는 레시피예요.');
    // 추출 뒤에 더하는 물은 마지막에 가운데 푸어로 붙인다. 유속 0이 그 표시다.
    if (extra) {
      const head = [Math.round(bypassTemp), 0x00, 0x00];
      let rem = extra;
      for (; rem > 127; rem -= 127) pourBytes.push(127, ...head);
      pourBytes.push(rem, ...head, 0x00, 0x00, 0x00, 0x00);
    }
    if (pourBytes.length > 255) throw new Error(TOO_LONG);
    const flags = 0x12 | (extra ? 0x01 : 0); // 0x12 는 저울을 켜고 내린다는 뜻
    return frameOf(OPCODE.CMD_SAVE_SLOT & 0xFF, OPCODE.CMD_SAVE_SLOT >>> 8, [at, flags, pourBytes.length, ...pourBytes, grindByte, ratio], 0x02);
  }

  function buildHotWaterFrames(tempC, volumeMl) {
    const temp = Math.max(40, Math.min(95, Math.round(Number(tempC) || 90)));
    const volume = Math.max(20, Math.min(500, Math.round(Number(volumeMl) || 150)));
    return buildRecipeFrames({
      dose: 15,
      grinderSize: 0,
      rpm: 80,
      isEnableBypassWater: 2,
      bypassVolume: 0,
      pourList: [{
        volume,
        temperature: temp,
        flowRate: 3.2,
        pattern: 1,
        pausing: 0,
        isEnableVibrationBefore: 2,
        isEnableVibrationAfter: 2,
      }],
    }, { grindEnabled: false });
  }

  // 알림: 58 02 07 | 종류 | seq | 길이(u32) | C1 | 내용 | CRC. 상태(0x57)와 저울은 서로 다른 알림으로 온다.
  function parseTelemetry(input) {
    const b = input instanceof Uint8Array ? input
      : input instanceof DataView ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : new Uint8Array(input || []);
    if (b[0] === 0x58 && b[3] === OPCODE.INFO) {
      const found = /V\d+\.\d+[A-Z]?\.\d+/.exec(String.fromCharCode(...b));
      return found ? { firmware: found[0] } : null;
    }
    if (b.length < 13 || b[0] !== 0x58 || b[9] !== 0xC1) return null;
    const at = new Date().toISOString();
    if (b[3] === OPCODE.STATUS_NOTIFY) {
      const info = MACHINE_STATES[b[10]] || { key: 'unknown', label: '연결됨' };
      return {
        stateCode: b[10], stateKey: info.key, stateLabel: info.label,
        ready: Boolean(info.ready), busy: Boolean(info.busy), done: Boolean(info.done),
        supplyIssue: info.issue || '', at,
      };
    }
    if ((b[3] === OPCODE.SCALE_CUP || b[3] === OPCODE.SCALE_WATER) && b.length >= 14) {
      const raw = new DataView(b.buffer, b.byteOffset, b.byteLength).getFloat32(10, true);
      const grams = b[3] === OPCODE.SCALE_WATER ? raw / 1000 : raw;
      if (!(grams >= -0.5 && grams <= 2000)) return null; // 영점이 안 잡힌 저울의 튀는 값
      const g = Math.round(Math.max(0, grams) * 10) / 10;
      return b[3] === OPCODE.SCALE_WATER ? { waterGrams: g, at } : { weightGrams: g, at };
    }
    return null;
  }
  // 알림이 몰리면 알림 하나에 프레임이 여러 개 붙어 온다. 길이 칸을 보고 나눈다.
  function splitFrames(view) {
    const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength), out = [];
    for (let at = 0; at < b.length;) {
      const len = at + 9 <= b.length ? new DataView(b.buffer, b.byteOffset + at).getUint32(5, true) : 0;
      if (len < 12 || at + len > b.length) { out.push(b.subarray(at)); break; }
      out.push(b.subarray(at, at + len));
      at += len;
    }
    return out;
  }
  const EMPTY_TELEMETRY = { stateCode: null, stateKey: 'unknown', stateLabel: '연결됨', ready: false, busy: false, done: false, supplyIssue: '', weightGrams: null, waterGrams: null };

  function detectEnvironment(nav = typeof navigator !== 'undefined' ? navigator : {}) {
    const ua = String(nav.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
    const isBluefy = /Bluefy/i.test(ua) || Boolean(nav.bluetooth && typeof nav.bluetooth.setScreenDimEnabled === 'function');
    const hasWebBluetooth = Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
    const isSafari = isIOS && !isBluefy;
    let label = 'Web Bluetooth 지원 브라우저';
    let hint = '머신 전원을 켠 뒤 연결 버튼을 누르면 바로 제어할 수 있어요.';
    if (isBluefy) {
      label = '아이폰 Bluefy · BLE 바로 연결 가능';
      hint = '야간 거치 모드에서 화면 꺼짐 방지와 정각 자동 추출을 바로 쓸 수 있어요.';
    } else if (isIOS && !hasWebBluetooth) {
      label = '아이폰 Safari · Bluefy 앱 필요';
      hint = 'iOS Safari는 블루투스를 막고 있어요. 무료 Bluefy 앱으로 열면 PC 없이 바로 연결돼요.';
    } else if (!hasWebBluetooth) {
      label = '블루투스 미지원 브라우저';
      hint = '아이폰은 Bluefy, PC·안드로이드는 Chrome 또는 Edge에서 열어 주세요.';
    }
    return { hasWebBluetooth, isIOS, isBluefy, isSafari, label, hint };
  }

  function buildBluefyUrl(href) {
    const clean = String(href || '').trim();
    if (!clean) return 'bluefy://';
    return 'bluefy://open?url=' + encodeURIComponent(clean);
  }

  // days: 0 가장 빠른 시각, 1 내일, 2 모레. weekdays: 토·일은 건너뛴다.
  function nextScheduleTimestamp(hhmm, nowDate = new Date(), { days = 0, weekdays = false } = {}) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    const target = new Date(nowDate.getTime());
    target.setDate(target.getDate() + days);
    target.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (target.getTime() <= nowDate.getTime()) target.setDate(target.getDate() + 1);
    while (weekdays && [0, 6].includes(target.getDay())) target.setDate(target.getDate() + 1);
    return target.getTime();
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}시간 ${pad(m)}분 ${pad(s)}초` : `${pad(m)}:${pad(s)}`;
  }

  // 런타임 BLE 컨트롤러. 화면에서는 하나만 쓰고, 테스트는 가짜 시계와 머신을 넣어 만든다.
  function createController({
    nav = typeof navigator !== 'undefined' ? navigator : {},
    doc = typeof document !== 'undefined' ? document : null,
    now = () => Date.now(),
    sleep = ms => new Promise(r => setTimeout(r, ms)),
  } = {}) {
    const state = {
      connected: false,
      connecting: false,
      deviceName: '',
      firmware: '',
      telemetry: null,
      wakeActive: false,
      uploading: false,
      abortRequested: false,
      lastError: '',
      schedule: null,
    };
    let device = null, cmdChar = null, statusChar = null, writeWay = '';
    let opening = null, writing = Promise.resolve();
    let seen = []; // 마지막 명령 이후 머신이 알려 온 상태
    let wakeWanted = false, wakeLock = null;
    let tickTimer = null, scheduleId = 0, scheduleCallbacks = {};
    const listeners = new Set();

    const emit = () => {
      const snap = { ...state };
      for (const fn of listeners) {
        try { fn(snap); } catch (e) { console.error(e); }
      }
    };

    // 블루투스는 한 번에 하나만 쓸 수 있어 차례로 보낸다.
    // 머신은 '응답 없는 쓰기'만 받는다. 속성에 write가 있어도 '응답 있는 쓰기'는 거절한다(CBATTErrorDomain 14).
    // 브라우저마다 있는 함수가 달라 연결 직후 첫 명령에서 되는 방식을 정하고, 그 뒤로는 바꾸지 않는다.
    // 추출 명령을 다른 방식으로 다시 보내면 두 번 시작될 수 있기 때문이다.
    const WRITE_WAYS = ['writeValueWithoutResponse', 'writeValue', 'writeValueWithResponse'];
    const WRITE_GAP_MS = 120; // 응답이 없어 몰아 보내면 머신이 놓친다
    function writeBytes(bytes) {
      const job = writing.then(async () => {
        const c = cmdChar;
        if (!c) throw new Error('xBloom Studio가 연결되어 있지 않아요.');
        if (writeWay) return c[writeWay](bytes);
        let lastErr = new Error('이 브라우저는 BLE 쓰기를 지원하지 않아요.');
        for (const way of WRITE_WAYS) {
          if (typeof c[way] !== 'function') continue;
          try { await c[way](bytes); writeWay = way; return undefined; } catch (err) { lastErr = err; }
        }
        throw lastErr;
      });
      writing = job.catch(() => {}).then(() => sleep(WRITE_GAP_MS));
      return job;
    }

    async function keepAwake(enable) {
      wakeWanted = Boolean(enable);
      let active = false;
      try {
        if (nav.bluetooth && typeof nav.bluetooth.setScreenDimEnabled === 'function') {
          nav.bluetooth.setScreenDimEnabled(!wakeWanted);
          active = wakeWanted;
        }
      } catch {}
      try {
        if (wakeWanted && nav.wakeLock) {
          if (!wakeLock || wakeLock.released) wakeLock = await nav.wakeLock.request('screen');
          active = true;
        } else if (!wakeWanted && wakeLock) {
          const held = wakeLock;
          wakeLock = null;
          await held.release();
        }
      } catch {}
      state.wakeActive = active;
      emit();
      return active;
    }
    // 화면이 가려지면 브라우저가 꺼짐 방지를 풀어 버린다. 돌아오면 다시 건다.
    if (doc) doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible' && wakeWanted) keepAwake(true); });

    function onNotify(event) {
      const parts = splitFrames(event.target.value).map(parseTelemetry).filter(Boolean);
      if (!parts.length) return;
      for (const part of parts) {
        if (part.firmware) { state.firmware = part.firmware; continue; }
        if (part.stateCode !== undefined) seen.push(part.stateCode);
        state.telemetry = { ...EMPTY_TELEMETRY, ...state.telemetry, ...part };
      }
      emit();
    }

    function onDisconnect() {
      state.connected = false;
      state.firmware = '';
      state.telemetry = null; // 끊긴 뒤의 값은 지금 상태가 아니다
      cmdChar = null;
      if (statusChar) statusChar.removeEventListener('characteristicvaluechanged', onNotify);
      statusChar = null;
      emit();
    }

    // 머신이 꺼져 있으면 아이폰의 연결 요청은 끝없이 기다릴 수 있어 시간을 정해 둔다.
    function openDevice() {
      if (opening) return opening;
      const target = device;
      const work = (async () => {
        const server = await target.gatt.connect();
        const service = await server.getPrimaryService(SERVICE_UUID).catch(err => {
          if (err && err.name === 'NotFoundError') throw new Error('고른 기기가 xBloom Studio가 아니에요. 이름이 XBLOOM으로 시작하는 기기를 골라 주세요.');
          throw err;
        });
        const command = await service.getCharacteristic(CHAR_COMMAND);
        const status = await service.getCharacteristic(CHAR_STATUS);
        // 상태를 못 받으면 물 부족도, 이미 추출 중인지도 알 수 없다. 몇 번 더 해 보고 안 되면 연결됐다고 하지 않는다.
        for (let left = 2; ; left--) {
          try { await status.startNotifications(); break; } catch (err) {
            if (!left) throw new Error(`머신 상태를 받지 못했어요. 머신 전원을 다시 켜고 다시 연결해 주세요. (${(err && err.message) || err})`);
            await sleep(300);
          }
        }
        return { command, status };
      })();
      work.catch(() => {});
      opening = Promise.race([work, sleep(20000).then(() => { throw new Error('머신이 응답하지 않아요. 전원과 거리를 확인하고, 공식 xBloom 앱이 백그라운드에 켜져 있으면 완전히 닫아 주세요.'); })])
        .then(async found => {
          cmdChar = found.command;
          writeWay = '';
          statusChar = found.status;
          statusChar.addEventListener('characteristicvaluechanged', onNotify);
          await sleep(180); // 아이폰은 알림을 켠 직후의 명령을 놓칠 때가 있다
          try {
            await writeBytes(buildFrame(OPCODE.SESSION_START, [0xB9, 0, 0, 0, 0x01, 0, 0, 0]));
            await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
          } catch (err) {
            throw new Error(`머신에 명령을 보내지 못했어요. 머신 전원을 다시 켜고 다시 연결해 주세요. (${(err && err.message) || err})`);
          }
          if (!cmdChar) throw new Error('연결하자마자 끊겼어요. 공식 xBloom 앱을 완전히 닫고 다시 연결해 주세요.');
          state.connected = true;
          state.deviceName = target.name || 'xBloom Studio';
          state.lastError = '';
          emit();
        })
        .catch(err => {
          try { target.gatt.disconnect(); } catch {}
          onDisconnect();
          throw err;
        })
        .finally(() => { opening = null; });
      return opening;
    }

    async function connect() {
      const env = detectEnvironment(nav);
      if (!env.hasWebBluetooth) {
        state.lastError = env.hint;
        emit();
        throw new Error(env.hint);
      }
      if (state.connected) return state.deviceName;
      state.connecting = true;
      let choosing = false;
      state.lastError = '';
      emit();
      try {
        let picked;
        choosing = true;
        if (env.isBluefy) {
          picked = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE_UUID] });
        } else {
          try {
            picked = await nav.bluetooth.requestDevice({
              filters: [{ services: [SERVICE_UUID] }, { namePrefix: NAME_PREFIX }, { namePrefix: 'xBloom' }],
              optionalServices: [SERVICE_UUID],
            });
          } catch (err) {
            if (err && ['NotFoundError', 'SecurityError', 'NotAllowedError'].includes(err.name)) throw err;
            picked = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE_UUID] });
          }
        }
        choosing = false;
        if (device && device !== picked) device.removeEventListener('gattserverdisconnected', onDisconnect);
        device = picked;
        device.addEventListener('gattserverdisconnected', onDisconnect);
        await openDevice();
        return state.deviceName;
      } catch (err) {
        state.lastError = choosing && err && err.name === 'NotFoundError'
          ? '기기 선택을 취소했어요. 목록에 xBloom이 보이지 않으면 공식 xBloom 앱을 완전히 닫고 다시 시도해 주세요.'
          : (err && err.message) || '블루투스 연결에 실패했어요.';
        throw new Error(state.lastError);
      } finally {
        state.connecting = false;
        emit();
      }
    }

    async function reconnectIfKnown() {
      if (state.connected && cmdChar) return true;
      if (!device || !device.gatt) return false;
      try { await openDevice(); return true; } catch { return false; }
    }

    function disconnect() {
      try { if (device && device.gatt.connected) device.gatt.disconnect(); } catch {}
      onDisconnect();
    }

    // 정지 명령을 끝까지 보낸다. 하나가 실패해도 나머지를 보내고, 실패는 숨기지 않는다.
    async function sendStop() {
      let failed = null;
      for (const frame of buildStopFrames()) {
        try { await writeBytes(frame); } catch (err) { failed = err; }
      }
      if (failed) throw new Error('정지 명령이 다 전달되지 않았어요. 머신에서 직접 멈춰 주세요.');
    }

    function guard() {
      if (state.abortRequested) throw new Error('정지 요청으로 추출을 중단했어요.');
      if (!state.connected) throw new Error('추출을 준비하는 중에 머신 연결이 끊겼어요.');
      if (state.telemetry && state.telemetry.supplyIssue) throw new Error(state.telemetry.supplyIssue);
    }
    async function pause(ms) {
      for (let left = ms; left > 0; left -= 100) { await sleep(100); guard(); }
    }
    async function waitFor(codes, ms, check = guard) {
      for (let left = ms; left > 0; left -= 100) {
        const hit = seen.find(c => codes.includes(c));
        if (hit !== undefined) return hit;
        await sleep(100);
        check();
      }
      return null;
    }

    // 접속 확인, 레시피 전송, 준비 확인, 시작, 시작 확인을 차례로 한다.
    async function run(build) {
      if (state.uploading) throw new Error('이미 레시피를 보내고 있어요.');
      state.uploading = true;
      state.abortRequested = false;
      state.lastError = '';
      emit();
      let touched = false;
      try {
        const pkg = build();
        if (!state.connected && !await reconnectIfKnown()) throw new Error('먼저 xBloom Studio를 블루투스로 연결해 주세요.');
        // 물이나 원두를 채웠을 수 있으니 예전 경고는 버리고 다시 물어본다.
        if (state.telemetry) state.telemetry = { ...state.telemetry, supplyIssue: '' };
        await writeBytes(pkg.frames[0]);
        await pause(500);
        await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
        await pause(2000);
        if (state.telemetry && RUNNING.includes(state.telemetry.stateCode)) throw new Error('머신이 이미 추출 중이에요.');
        seen = [];
        touched = true;
        for (const frame of pkg.frames.slice(1)) {
          await writeBytes(frame);
          await pause(400);
        }
        await waitFor([ARMED], 10000); // 준비 알림을 건너뛰는 때가 있어 오지 않아도 진행한다
        guard();
        seen = [];
        // 지난 잔의 저울 값이 새 추출의 값으로 읽히지 않게 비운다
        if (state.telemetry) state.telemetry = { ...state.telemetry, waterGrams: null, weightGrams: null };
        await writeBytes(pkg.commitFrame);
        let started = null;
        try { started = await waitFor(AFTER_START, 8000); guard(); } catch (err) {
          if (state.connected || state.abortRequested) throw err; // 시작한 뒤 연결만 끊기면 머신은 계속 내린다
        }
        return { ...pkg.meta, confirmed: started !== null };
      } catch (err) {
        if (touched && cmdChar) { try { await sendStop(); } catch {} }
        state.lastError = (err && err.message) || '추출 명령 전송에 실패했어요.';
        throw err;
      } finally {
        state.uploading = false;
        emit();
      }
    }
    const sendBrew = (config, opts) => run(() => buildRecipeFrames(config, opts));
    const sendHotWater = (tempC, volumeMl) => run(() => buildHotWaterFrames(tempC, volumeMl));

    // 머신의 A·B·C에 레시피를 넣는다. 추출을 시작하는 명령은 보내지 않는다.
    async function saveSlot(config, slot) {
      const frame = buildSlotFrame(config, slot);
      if (state.uploading) throw new Error('이미 레시피를 보내고 있어요.');
      if (state.schedule) throw new Error('걸어 둔 예약이 끝나거나 취소한 뒤에 넣어 주세요.');
      state.uploading = true;
      state.abortRequested = false;
      state.lastError = '';
      emit();
      // 물이나 원두가 없어도 저장은 할 수 있다
      const linked = () => {
        if (state.abortRequested) throw new Error('정지 요청으로 저장을 그만뒀어요.');
        if (!state.connected) throw new Error('저장하는 중에 머신 연결이 끊겼어요. 머신에서 값을 확인해 주세요.');
      };
      try {
        if (!state.connected && !await reconnectIfKnown()) throw new Error('먼저 xBloom Studio를 블루투스로 연결해 주세요.');
        await writeBytes(buildFrame(OPCODE.SESSION_START, [0xB9, 0, 0, 0, 0x01, 0, 0, 0]));
        await sleep(500);
        await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
        await sleep(1000);
        linked();
        if (state.telemetry && RUNNING.includes(state.telemetry.stateCode)) throw new Error('머신이 추출 중이에요. 끝난 뒤에 넣어 주세요.');
        seen = [];
        await writeBytes(frame);
        const got = await waitFor([SLOT_SAVING, SLOT_SAVED], 5000, linked);
        if (got === null) throw new Error('머신이 저장했다는 답을 보내지 않았어요. 머신을 처음 화면으로 돌리고 다시 해 주세요.');
        if (got !== SLOT_SAVED && await waitFor([SLOT_SAVED], 1000, linked) === null) {
          // 한 칸만 넣으면 머신이 저장 화면에 머무를 수 있어 처음 화면으로 돌려보낸다
          seen = [];
          await writeBytes(buildDirectFrame(OPCODE.CMD_BACK_TO_NORMAL));
          await waitFor([0x01, 0x41], 6000, linked);
        }
        return { slot };
      } catch (err) {
        state.lastError = (err && err.message) || '머신에 넣지 못했어요.';
        throw err;
      } finally {
        state.uploading = false;
        emit();
      }
    }

    async function emergencyStop() {
      state.abortRequested = true;
      emit();
      if (!await reconnectIfKnown()) throw new Error('머신과 연결되어 있지 않아 정지 명령을 보내지 못했어요. 머신에서 직접 멈춰 주세요.');
      await sendStop();
    }

    async function tare() {
      if (!state.connected) throw new Error('먼저 xBloom Studio를 연결해 주세요.');
      if (state.uploading || (state.telemetry && RUNNING.includes(state.telemetry.stateCode))) throw new Error('추출 중에는 영점을 맞출 수 없어요.');
      await writeBytes(buildFrame(OPCODE.SESSION_START, [0xB9, 0, 0, 0, 0x01, 0, 0, 0]));
      await sleep(500);
      await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
      await sleep(500);
      await writeBytes(buildDirectFrame(OPCODE.CMD_TARE));
    }

    async function queryStatus() {
      if (!state.connected) throw new Error('먼저 xBloom Studio를 연결해 주세요.');
      await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
      await sleep(500);
      return state.telemetry;
    }

    // ---- 예약: 준비 확인 한 번에 추출 한 번. 확인이 없거나 5분 넘게 늦으면 추출하지 않는다. ----
    const repeats = item => item.repeat === 'daily' || item.repeat === 'weekdays';
    const report = (type, item, info) => { if (scheduleCallbacks.onEvent) scheduleCallbacks.onEvent(type, item, info || {}); };

    function setSchedule(item) {
      clearInterval(tickTimer);
      state.schedule = { ...item, phase: 'armed' };
      tickTimer = setInterval(tick, 1000);
      if (tickTimer.unref) tickTimer.unref();
      keepAwake(true);
    }

    function clearSchedule() {
      clearInterval(tickTimer);
      tickTimer = null;
      state.schedule = null;
      keepAwake(false);
    }

    function stopSchedule() {
      const wasStarting = Boolean(state.schedule && state.schedule.phase === 'starting');
      scheduleId++;
      clearSchedule();
      return wasStarting ? emergencyStop() : Promise.resolve();
    }

    function armSchedule(item, callbacks = {}) {
      scheduleId++;
      scheduleCallbacks = callbacks;
      setSchedule({ ...item, ready: true });
    }

    function confirmReady() {
      if (state.schedule) { state.schedule = { ...state.schedule, ready: true }; emit(); }
    }

    function finish(type, item, info) {
      if (repeats(item)) {
        const from = new Date(Math.max(now(), item.targetTs) + 60000);
        setSchedule({ ...item, ready: false, targetTs: nextScheduleTimestamp(item.time, from, { weekdays: item.repeat === 'weekdays' }) });
      } else clearSchedule();
      report(type, item, info);
    }

    async function tick() {
      const item = state.schedule;
      if (!item || item.phase === 'starting') return;
      const remain = item.targetTs - now(), id = scheduleId;
      if (remain > 30000) return;
      if (remain > 0) {
        if (item.phase === 'precheck') return;
        state.schedule = { ...item, phase: 'precheck' };
        emit();
        const ok = await reconnectIfKnown();
        if (ok) { try { await queryStatus(); } catch {} }
        if (id === scheduleId) report('precheck', item, { connected: ok });
        return;
      }
      if (remain < -LATE_LIMIT_MS) return finish('skipped', item, { error: '화면이 꺼져 있던 사이 예약 시각이 5분 넘게 지나 추출하지 않았어요' });
      if (!item.ready) return finish('skipped', item, { error: '준비 확인이 없어 추출하지 않았어요' });
      state.schedule = { ...item, phase: 'starting' };
      emit();
      try {
        const meta = await sendBrew(item.config);
        if (id === scheduleId) finish('started', item, meta);
      } catch (err) {
        if (id === scheduleId) finish('failed', item, { error: (err && err.message) || '추출 시작 실패' });
      }
    }

    return {
      subscribe(fn) {
        listeners.add(fn);
        fn({ ...state });
        return () => listeners.delete(fn);
      },
      getState: () => ({ ...state }),
      connect,
      reconnectIfKnown,
      disconnect,
      sendBrew,
      sendHotWater,
      saveSlot,
      emergencyStop,
      tare,
      queryStatus,
      keepAwake,
      armSchedule,
      confirmReady,
      stopSchedule,
      tick,
    };
  }

  root.BrewBLE = {
    SERVICE_UUID,
    CHAR_COMMAND,
    CHAR_STATUS,
    NAME_PREFIX,
    OPCODE,
    MACHINE_STATES,
    crc16Kermit,
    buildFrame,
    buildDirectFrame,
    buildStopFrames,
    wireDoseAndRatio,
    buildRecipeFrames,
    buildHotWaterFrames,
    buildSlotFrame,
    SLOTS,
    isCustomFirmware: version => CUSTOM_FIRMWARE.includes(version),
    parseTelemetry,
    detectEnvironment,
    buildBluefyUrl,
    nextScheduleTimestamp,
    formatCountdown,
    createController,
    controller: createController(),
  };
})(globalThis);
