// 원두마다 저장한 상품 화면 캡처. 사진은 localStorage에 담기에 커서 이 브라우저의 IndexedDB에 둔다. 밖으로 보내지 않는다.
(function (root) {
  const DB = 'brew-shots', STORE = 'shots', LIMIT = 6;
  const WIDE = 1080, PIXELS = 8e6; // 글자가 읽히는 폭은 지키고, 아주 긴 캡처만 더 줄인다
  let all = [], opened = null;

  function fitSize(w, h) {
    const s = Math.min(1, WIDE / w, Math.sqrt(PIXELS / (w * h)));
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }

  const asked = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  function open() {
    if (!opened) {
      opened = new Promise((ok, no) => {
        const req = root.indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
        req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error);
      });
      opened.catch(() => { opened = null; });
    }
    return opened;
  }
  // 저장이 디스크까지 끝난 뒤에 성공으로 본다.
  async function change(work) {
    const db = await open(), tx = db.transaction(STORE, 'readwrite');
    work(tx.objectStore(STORE));
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
  }

  // 페이지 보안 규칙이 blob: 그림을 막아 data: 로 읽는다.
  const readUrl = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  async function shrink(file) {
    const img = new Image();
    img.src = await readUrl(file);
    await img.decode();
    const { w, h } = fitSize(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.85);
  }

  const of = beanId => all.filter(s => s.beanId === beanId);

  async function load() {
    const db = await open();
    all = (await asked(db.transaction(STORE).objectStore(STORE).getAll())).sort((a, b) => a.at - b.at);
    return all.length;
  }
  async function add(beanId, files) {
    const room = Math.max(0, LIMIT - of(beanId).length), out = { added: 0, failed: 0, over: Math.max(0, files.length - room) };
    for (const file of files.slice(0, room)) {
      try {
        const shot = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, beanId, at: Date.now(), url: await shrink(file) };
        await change(s => s.put(shot));
        all.push(shot); out.added++;
      } catch { out.failed++; }
    }
    // 브라우저가 공간이 모자랄 때 먼저 지우지 않게 부탁한다
    if (out.added && root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist().catch(() => {});
    return out;
  }
  // 백업 파일에서 온 캡처. 사진 글자가 아닌 것은 화면에 넣지 않는다.
  const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
  const makeShot = s => s && /^[\w-]{1,40}$/.test(s.id) && /^[\w-]{1,40}$/.test(s.beanId) && typeof s.url === 'string' && s.url.length < 2e7 && PHOTO.test(s.url) ? { id: s.id, beanId: s.beanId, at: Number(s.at) > 0 ? Number(s.at) : 0, url: s.url } : null;
  async function take(rows, beanIds) {
    const out = { added: 0, failed: 0 };
    for (const row of rows) {
      const shot = makeShot(row);
      if (!shot) { out.failed++; continue; }
      if (all.some(s => s.id === shot.id) || !beanIds.includes(shot.beanId) || of(shot.beanId).length >= LIMIT) continue;
      try { await change(s => s.put(shot)); all.push(shot); out.added++; } catch { out.failed++; }
    }
    all.sort((a, b) => a.at - b.at);
    return out;
  }
  async function drop(ids) {
    await change(s => ids.forEach(id => s.delete(id)));
    all = all.filter(s => !ids.includes(s.id));
  }

  // 공유창은 누른 순간 바로 열어야 해서 기다리지 않고 만든다.
  function toFile(shot, i) {
    const raw = atob(shot.url.split(',')[1]), bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    return new File([bytes], `product-${i + 1}.jpg`, { type: 'image/jpeg' });
  }

  root.BrewShots = { LIMIT, fitSize, toFile, load, add, take, makeShot, drop, of, every: () => all.slice(), files: beanId => of(beanId).map(toFile) };
})(typeof window !== 'undefined' ? window : globalThis);
