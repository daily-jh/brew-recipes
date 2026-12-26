// xBloom Studio Web Bluetooth (BLE) 프로토콜 엔진 및 아이폰 Bluefy 예약 추출 컨트롤러.
// 브라우저(window.BrewBLE)와 Node 테스트(globalThis.BrewBLE) 모두에서 동작한다.
(function (root) {
  const SERVICE_UUID = '0000e0ff-3c17-d293-8e48-14fe2e4da212';
  const CHAR_COMMAND = '0000ffe1-0000-1000-8000-00805f9b34fb';
  const CHAR_STATUS = '0000ffe2-0000-1000-8000-00805f9b34fb';
  const NAME_PREFIX = 'XBLOOM';

  const OPCODE = {
    SESSION_START: 0xA4,
    BYPASS_DOSE: 0xA6,
    STAGE_TEMPS: 0xA8,
    POURS_GRIND: 0x41,
    POURS_NO_GRIND: 0x44,
    COMMIT: 0x42,
    START: 0x46,
    CANCEL: 0x47,
    STATUS_QUERY: 0x56,
    STATUS_NOTIFY: 0x57,
    CMD_TARE: 0x2134,
  };

  // ledger.py 패턴(1=중앙, 2=원형, 3=나선) -> 머신 바이트(0=중앙, 1=원형, 2=나선)
  const PATTERN_BYTE = { 1: 0x00, 2: 0x01, 3: 0x02, center: 0x00, circle: 0x01, ring: 0x01, spiral: 0x02 };

  const MACHINE_STATES = {
    0x01: { key: 'idle', label: '대기 중', ready: true },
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
    0x3B: { key: 'brewing', label: '푸어 진행 중', busy: true },
    0x41: { key: 'complete', label: '추출 완료', done: true },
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

  function buildFrame(opcode, payload = new Uint8Array(0)) {
    const body = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
    const len = 1 + body.length;
    const head = new Uint8Array([0x58, 0x01, 0x01, len & 0xFF, (len >>> 8) & 0xFF, opcode & 0xFF]);
    const raw = concatBytes(head, body);
    const crc = crc16Kermit(raw);
    return concatBytes(raw, new Uint8Array([crc & 0xFF, (crc >>> 8) & 0xFF]));
  }

  function buildFrame2(cmd16, payload = new Uint8Array(0)) {
    const body = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
    const len = 2 + body.length;
    const head = new Uint8Array([
      0x58, 0x01, 0x02,
      len & 0xFF, (len >>> 8) & 0xFF,
      cmd16 & 0xFF, (cmd16 >>> 8) & 0xFF,
    ]);
    const raw = concatBytes(head, body);
    const crc = crc16Kermit(raw);
    return concatBytes(raw, new Uint8Array([crc & 0xFF, (crc >>> 8) & 0xFF]));
  }

  // 머신 내부 부동소수점 반올림 오차(round(total/dose*10)/10 * dose) 보정
  function wireDoseAndRatio(dose, totalWater) {
    const d = Math.max(1, Number(dose) || 15);
    const w = Math.max(1, Math.round(Number(totalWater) || 0));
    const ratio10 = Math.max(10, Math.min(255, Math.round((w / d) * 10)));
    const exactRatio = ratio10 / 10;
    const wireDose = Math.abs(Math.round(exactRatio * d) - w) === 0 ? d : Number((w / exactRatio).toFixed(2));
    return { wireDose, ratioTail: ratio10 };
  }

  function buildRecipeFrames(config, options = {}) {
    const grindEnabled = options.grindEnabled !== false && (config.grinderSize || 0) > 0;
    const pours = config.pourList || [];
    if (!pours.length) throw new Error('푸어 단계가 없는 레시피는 전송할 수 없어요.');

    const totalWater = pours.reduce((sum, p) => sum + Math.round(Number(p.volume) || 0), 0);
    const bypassVol = config.isEnableBypassWater === 1 ? Math.max(0, Number(config.bypassVolume) || 0) : 0;
    // RT(0°C)가 85°C 등으로 변질되지 않도록 명시적으로 0 유지
    const bypassTempRaw = config.bypassTemperature === 0 ? 0 : (Number(config.bypassTemperature) || 0);
    const bypassTempX10 = bypassTempRaw <= 0 ? 0 : Math.round(bypassTempRaw * 10);
    const { wireDose, ratioTail } = wireDoseAndRatio(config.dose || 15, totalWater);

    const a4 = buildFrame(OPCODE.SESSION_START, [0x01, 0xB9, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00]);
    const a6 = buildFrame(OPCODE.BYPASS_DOSE, concatBytes(f32le(bypassVol), f32le(bypassTempX10), f32le(wireDose), new Uint8Array([0x00])));
    const a8 = buildFrame(OPCODE.STAGE_TEMPS, concatBytes(f32le(110.0), f32le(90.0)));

    const pourBytes = [];
    const rpm = Math.max(60, Math.min(120, Math.round(Number(config.rpm) || 80)));
    for (const p of pours) {
      let rem = Math.max(1, Math.round(Number(p.volume) || 0));
      const temp = p.temperature === 0 ? 0 : Math.max(40, Math.min(99, Math.round(Number(p.temperature) || 93)));
      const pat = PATTERN_BYTE[p.pattern] ?? 0x02;
      const agit = ((p.isEnableVibrationBefore === 1 || p.agitation_before) ? 0x01 : 0)
        | ((p.isEnableVibrationAfter === 1 || p.agitation_after) ? 0x02 : 0);
      const pause = Math.max(0, Math.min(255, Math.round(Number(p.pausing ?? p.wait) || 0)));
      const flowX10 = Math.max(10, Math.min(45, Math.round((Number(p.flowRate ?? p.flow) || 3.0) * 10)));

      while (rem > 127) {
        pourBytes.push(127, temp, pat, agit);
        rem -= 127;
      }
      pourBytes.push(rem, temp, pat, agit, (256 - pause) & 0xFF, 0x00, rpm, flowX10);
    }

    const grindByte = grindEnabled ? Math.max(1, Math.min(80, Math.round(Number(config.grinderSize) || 58))) : 0xFE;
    pourBytes.push(grindByte, ratioTail);

    const pourFrame = buildFrame(grindEnabled ? OPCODE.POURS_GRIND : OPCODE.POURS_NO_GRIND, pourBytes);
    const commit = buildFrame(OPCODE.COMMIT);
    const start = buildFrame(OPCODE.START);

    return {
      frames: [a4, a6, a8, pourFrame, commit],
      startFrame: start,
      cancelFrame: buildFrame(OPCODE.CANCEL),
      statusFrame: buildFrame(OPCODE.STATUS_QUERY),
      tareFrame: buildFrame2(OPCODE.CMD_TARE),
      meta: { totalWater, wireDose, ratioTail, grindByte, grindEnabled, bypassVol, bypassTempRaw },
    };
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
        flowRate: 3.5,
        pattern: 1,
        pausing: 0,
        isEnableVibrationBefore: 2,
        isEnableVibrationAfter: 2,
      }],
    }, { grindEnabled: false });
  }

  function parseTelemetry(input) {
    const bytes = input instanceof Uint8Array
      ? input
      : input instanceof DataView
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input || []);
    if (bytes.length < 6) return null;

    let stateCode = null;
    let markerIdx = -1;
    let weightGrams = null;

    // 0xC1 상태 마커 검색
    for (let i = 0; i < bytes.length - 1; i++) {
      if (bytes[i] === 0xC1 && MACHINE_STATES[bytes[i + 1]]) {
        stateCode = bytes[i + 1];
        markerIdx = i;
        break;
      }
    }
    // STATUS_NOTIFY(0x57) 프레임에서 IEEE-754 float32 저울 무게 추출
    if (bytes.length >= 12 && (bytes[5] === OPCODE.STATUS_NOTIFY || bytes[0] === 0x58)) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const offsets = markerIdx >= 0 ? [markerIdx + 2, bytes.length - 6] : [8, bytes.length - 6];
      for (const off of offsets) {
        if (off >= 0 && off + 4 <= bytes.length) {
          const val = dv.getFloat32(off, true);
          if (Number.isFinite(val) && val >= -50 && val <= 2000) {
            weightGrams = Math.round(val * 10) / 10;
            break;
          }
        }
      }
    }

    const info = stateCode !== null ? MACHINE_STATES[stateCode] : null;
    if (!info && weightGrams === null) return null;
    return {
      stateCode,
      stateKey: info ? info.key : 'unknown',
      stateLabel: info ? info.label : '연결됨',
      ready: Boolean(info && info.ready),
      busy: Boolean(info && info.busy),
      done: Boolean(info && info.done),
      supplyIssue: info && info.issue ? info.issue : '',
      weightGrams,
      at: new Date().toISOString(),
    };
  }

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

  function nextScheduleTimestamp(hhmm, nowDate = new Date()) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    const target = new Date(nowDate.getTime());
    target.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (target.getTime() <= nowDate.getTime()) target.setDate(target.getDate() + 1);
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

  // 런타임 BLE 컨트롤러 (브라우저 단일 인스턴스)
  function createController() {
    const state = {
      connected: false,
      connecting: false,
      deviceName: '',
      telemetry: null,
      wakeActive: false,
      uploading: false,
      abortRequested: false,
      lastError: '',
      schedule: null,
    };
    let device = null;
    let cmdChar = null;
    let statusChar = null;
    let wakeLock = null;
    let tickTimer = null;
    let preChecked = false;
    const listeners = new Set();

    const emit = () => {
      const snap = { ...state };
      for (const fn of listeners) {
        try { fn(snap); } catch {}
      }
    };

    const delay = ms => new Promise(r => setTimeout(r, ms));

    async function writeBytes(bytes) {
      if (!cmdChar) throw new Error('xBloom Studio가 연결되어 있지 않아요.');
      if (typeof cmdChar.writeValueWithResponse === 'function') {
        await cmdChar.writeValueWithResponse(bytes);
      } else if (typeof cmdChar.writeValue === 'function') {
        await cmdChar.writeValue(bytes);
      } else {
        throw new Error('이 브라우저는 BLE 쓰기를 지원하지 않아요.');
      }
    }

    async function keepAwake(enable) {
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      try {
        if (nav.bluetooth && typeof nav.bluetooth.setScreenDimEnabled === 'function') {
          nav.bluetooth.setScreenDimEnabled(!enable);
          state.wakeActive = Boolean(enable);
        }
      } catch {}
      try {
        if (enable && nav.wakeLock && typeof nav.wakeLock.request === 'function') {
          if (!wakeLock) wakeLock = await nav.wakeLock.request('screen');
          state.wakeActive = true;
        } else if (!enable && wakeLock) {
          await wakeLock.release();
          wakeLock = null;
          state.wakeActive = false;
        }
      } catch {}
      emit();
      return state.wakeActive;
    }

    function onNotify(event) {
      const parsed = parseTelemetry(event.target.value);
      if (parsed) {
        state.telemetry = parsed;
        emit();
      }
    }

    function onDisconnect() {
      state.connected = false;
      state.connecting = false;
      cmdChar = null;
      statusChar = null;
      emit();
    }

    async function connect() {
      const env = detectEnvironment();
      if (!env.hasWebBluetooth) {
        state.lastError = env.hint;
        emit();
        throw new Error(env.hint);
      }
      state.connecting = true;
      state.lastError = '';
      emit();
      try {
        try {
          device = await navigator.bluetooth.requestDevice({
            filters: [{ namePrefix: NAME_PREFIX }],
            optionalServices: [SERVICE_UUID],
          });
        } catch (err) {
          if (err && err.name === 'NotFoundError') throw err;
          // Bluefy 구버전 필터 호환 폴백
          device = await navigator.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: [SERVICE_UUID],
          });
        }
        device.addEventListener('gattserverdisconnected', onDisconnect);
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService(SERVICE_UUID);
        cmdChar = await service.getCharacteristic(CHAR_COMMAND);
        try {
          statusChar = await service.getCharacteristic(CHAR_STATUS);
          statusChar.addEventListener('characteristicvaluechanged', onNotify);
          await statusChar.startNotifications();
        } catch {}
        state.connected = true;
        state.connecting = false;
        state.deviceName = device.name || 'xBloom Studio';
        emit();
        try { await writeBytes(buildFrame(OPCODE.STATUS_QUERY)); } catch {}
        return state.deviceName;
      } catch (err) {
        state.connecting = false;
        state.connected = false;
        state.lastError = err && err.name === 'NotFoundError' ? '기기 선택을 취소했어요.' : (err && err.message) || '블루투스 연결에 실패했어요.';
        emit();
        throw err;
      }
    }

    async function reconnectIfKnown() {
      if (state.connected && cmdChar) return true;
      if (!device || !device.gatt) return false;
      try {
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService(SERVICE_UUID);
        cmdChar = await service.getCharacteristic(CHAR_COMMAND);
        try {
          statusChar = await service.getCharacteristic(CHAR_STATUS);
          statusChar.addEventListener('characteristicvaluechanged', onNotify);
          await statusChar.startNotifications();
        } catch {}
        state.connected = true;
        emit();
        try { await writeBytes(buildFrame(OPCODE.STATUS_QUERY)); } catch {}
        return true;
      } catch {
        return false;
      }
    }

    function disconnect() {
      if (device && device.gatt && device.gatt.connected) {
        try { device.gatt.disconnect(); } catch {}
      }
      onDisconnect();
    }

    async function sendBrew(recipeConfig, opts = {}) {
      if (!state.connected) {
        const ok = await reconnectIfKnown();
        if (!ok) throw new Error('먼저 xBloom Studio를 블루투스로 연결해 주세요.');
      }
      if (state.telemetry && state.telemetry.supplyIssue && !opts.ignoreSupply) {
        throw new Error(state.telemetry.supplyIssue);
      }
      const pkg = buildRecipeFrames(recipeConfig, opts);
      state.uploading = true;
      state.abortRequested = false;
      state.lastError = '';
      emit();
      try {
        for (const frame of pkg.frames) {
          if (state.abortRequested) {
            await writeBytes(pkg.cancelFrame);
            throw new Error('정지 요청으로 레시피 전송을 중단했어요.');
          }
          await writeBytes(frame);
          await delay(90);
        }
        if (state.abortRequested) {
          await writeBytes(pkg.cancelFrame);
          throw new Error('정지 요청으로 추출 시작을 취소했어요.');
        }
        await delay(120);
        await writeBytes(pkg.startFrame);
        state.uploading = false;
        emit();
        return pkg.meta;
      } catch (err) {
        state.uploading = false;
        state.lastError = (err && err.message) || '추출 명령 전송에 실패했어요.';
        emit();
        throw err;
      }
    }

    async function sendHotWater(tempC, volumeMl) {
      if (!state.connected) {
        const ok = await reconnectIfKnown();
        if (!ok) throw new Error('먼저 xBloom Studio를 블루투스로 연결해 주세요.');
      }
      const pkg = buildHotWaterFrames(tempC, volumeMl);
      state.uploading = true;
      state.abortRequested = false;
      emit();
      try {
        for (const frame of pkg.frames) {
          if (state.abortRequested) {
            await writeBytes(pkg.cancelFrame);
            throw new Error('정지 요청으로 온수 추출을 중단했어요.');
          }
          await writeBytes(frame);
          await delay(90);
        }
        await writeBytes(pkg.startFrame);
        state.uploading = false;
        emit();
        return pkg.meta;
      } catch (err) {
        state.uploading = false;
        state.lastError = (err && err.message) || '온수 전송에 실패했어요.';
        emit();
        throw err;
      }
    }

    async function emergencyStop() {
      state.abortRequested = true;
      emit();
      if (state.connected && cmdChar) {
        await writeBytes(buildFrame(OPCODE.CANCEL));
      }
      state.uploading = false;
      emit();
    }

    async function tare() {
      if (!state.connected) throw new Error('먼저 xBloom Studio를 연결해 주세요.');
      await writeBytes(buildFrame2(OPCODE.CMD_TARE));
    }

    async function queryStatus() {
      if (!state.connected) return null;
      await writeBytes(buildFrame(OPCODE.STATUS_QUERY));
      return state.telemetry;
    }

    function stopSchedule() {
      clearInterval(tickTimer);
      tickTimer = null;
      preChecked = false;
      state.schedule = null;
      keepAwake(false);
      emit();
    }

    function armSchedule(item, callbacks = {}) {
      clearInterval(tickTimer);
      preChecked = false;
      state.schedule = { ...item, phase: 'armed', armedAt: new Date().toISOString() };
      keepAwake(true);
      emit();

      tickTimer = setInterval(async () => {
        if (!state.schedule) return;
        const remain = state.schedule.targetTs - Date.now();
        if (remain <= 30000 && remain > 0 && !preChecked) {
          preChecked = true;
          state.schedule = { ...state.schedule, phase: 'precheck' };
          emit();
          const ok = await reconnectIfKnown();
          if (ok) {
            try { await queryStatus(); } catch {}
          }
          if (callbacks.onEvent) callbacks.onEvent('precheck', state.schedule, state.telemetry);
        }
        if (remain <= 0) {
          const active = state.schedule;
          clearInterval(tickTimer);
          tickTimer = null;
          state.schedule = { ...active, phase: 'starting' };
          emit();
          try {
            await sendBrew(active.config);
            if (active.repeat === 'daily') {
              const nextTs = nextScheduleTimestamp(active.time, new Date(Date.now() + 60000));
              if (callbacks.onEvent) callbacks.onEvent('started', active, state.telemetry);
              armSchedule({ ...active, targetTs: nextTs }, callbacks);
            } else {
              state.schedule = null;
              keepAwake(false);
              emit();
              if (callbacks.onEvent) callbacks.onEvent('started', active, state.telemetry);
            }
          } catch (err) {
            state.schedule = null;
            keepAwake(false);
            emit();
            if (callbacks.onEvent) callbacks.onEvent('failed', active, { error: (err && err.message) || '추출 시작 실패' });
          }
        } else {
          emit();
        }
      }, 1000);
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
      emergencyStop,
      tare,
      queryStatus,
      keepAwake,
      armSchedule,
      stopSchedule,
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
    buildFrame2,
    wireDoseAndRatio,
    buildRecipeFrames,
    buildHotWaterFrames,
    parseTelemetry,
    detectEnvironment,
    buildBluefyUrl,
    nextScheduleTimestamp,
    formatCountdown,
    controller: createController(),
  };
})(globalThis);
