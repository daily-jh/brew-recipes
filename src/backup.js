// 자동 백업에 쓰는 두 가지. 화면은 screens.js 의 backupPage.
//   pack, unpack  단축어에 주소로 넘길 글을 줄이고 되돌린다. 줄인 글은 'brew-gz:'로 시작한다
//   keep, days    이 브라우저의 IndexedDB에 하루 한 벌씩, 7일치를 둔다. 밖으로 보내지 않는다
(function (root) {
  const DB = 'brew-daily', STORE = 'days', KEEP = 7, MARK = 'brew-gz:';

  const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  function toText(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function pack(raw) {
    if (typeof CompressionStream === 'undefined') return raw;
    return MARK + toText(await through(new TextEncoder().encode(raw), new CompressionStream('gzip')));
  }
  async function unpack(raw) {
    const text = String(raw).trim();
    if (!text.startsWith(MARK)) return text;
    if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 줄인 백업을 풀지 못해요. 브라우저를 업데이트하거나 다른 브라우저에서 열어 주세요.');
    try {
      const bytes = Uint8Array.from(atob(text.slice(MARK.length).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      return new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')));
    } catch { throw new Error('백업이 잘려서 읽지 못했어요. 다른 날의 백업을 골라 주세요.'); }
  }

  // 남길 날만 고른다. 최근 7일이 아니라 백업이 있는 최근 7벌이다.
  const stale = days => [...days].sort().reverse().slice(KEEP);

  const asked = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  let opened = null;
  function open() {
    if (!opened) {
      opened = new Promise((ok, no) => {
        const req = root.indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'day' });
        req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error);
      });
      opened.catch(() => { opened = null; });
    }
    return opened;
  }
  async function days() {
    const db = await open();
    return (await asked(db.transaction(STORE).objectStore(STORE).getAll())).sort((a, b) => b.day.localeCompare(a.day));
  }
  // 같은 날이면 새것으로 바꾼다.
  async function keep(row) {
    const db = await open(), tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
    store.put(row);
    store.getAllKeys().onsuccess = e => stale(e.target.result).forEach(day => store.delete(day));
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
  }

  root.BrewBackup = { pack, unpack, stale, keep, days };
})(typeof window !== 'undefined' ? window : globalThis);
