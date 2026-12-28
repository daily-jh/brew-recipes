"""브루 레시피 기록 저장소 (파이썬 표준 라이브러리만).

지훈의 브루 레시피가 브라우저마다 따로 두던 원두, 추출 기록, 맛 대결, 내 레시피, 레시피 버전을 한 곳에 모은다.

- 127.0.0.1 에만 열고, 밖에서는 `tailscale serve`(내 tailnet 기기만)로만 닿는다. 인터넷(funnel)으로는 열지 않는다.
- `tailscale serve` 가 붙이는 Tailscale-User-Login 이 BREW_ALLOWED_LOGIN 과 같아야 한다. 키나 비밀번호는 없다.
  혹시 funnel 로 열려도 그 요청(Tailscale-Funnel-Request)은 거부한다.
- 브라우저 출처는 BREW_ORIGIN(기본 https://daily-jh.github.io) 하나만 받는다.
- 기록 하나가 항목 하나다. 항목마다 서버가 매긴 번호(r)가 있고, 올리는 쪽은 자기가 본 번호(was)를 함께 보낸다.
  그사이 다른 기기가 고쳤으면 받지 않고 stale 로 알려, 받은 쪽이 합친 뒤 다시 올린다. 기기 시계는 쓰지 않는다.
- 지운 항목은 v=null 로 남겨 다른 기기에서도 지워지게 하고, 180일 뒤에 버린다.

자동매매, 대시보드, 여행 플래너의 코드와 설정은 읽지도 쓰지도 않는다.
사용: python3 store.py --data /var/lib/brew-store --host 127.0.0.1 --port 8767
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

KEY_RE = re.compile(r"(?:bean|brew|duel|recipe|version)/[A-Za-z0-9_가-힣-]{1,80}")
MAX_BODY = 4 * 1024 * 1024
MAX_VALUE = 64 * 1024               # 기록 하나. 물줄기가 든 추출 기록이 3KB 안팎이다
MAX_TOTAL = 16 * 1024 * 1024        # 저장소 전체
MAX_ITEMS = 10000
TOMB_DAYS = 180
BACKUP_KEEP = 14


class Store:
    def __init__(self, folder: str):
        self.folder = folder
        self.path = os.path.join(folder, "state.json")
        self.lock = threading.Lock()
        self.id, self.seq, self.items = uuid.uuid4().hex, 0, {}
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as f:
                data = json.load(f)
            self.id = data.get("id") or self.id   # 백업에서 되돌릴 때 id 를 지우면 기기들이 처음부터 다시 맞춘다
            self.items = {k: {"v": x["v"], "r": int(x["r"]), "at": int(x["at"])} for k, x in data["items"].items() if KEY_RE.fullmatch(k)}
            self.seq = max([int(data.get("seq", 0))] + [x["r"] for x in self.items.values()])

    def since(self, seq: int) -> dict:
        """seq 뒤에 바뀐 항목만 준다."""
        with self.lock:
            return {"id": self.id, "seq": self.seq, "items": {k: {"v": x["v"], "r": x["r"]} for k, x in self.items.items() if x["r"] > seq}}

    def push(self, store_id: str, incoming: dict) -> dict:
        with self.lock:
            if store_id != self.id:
                raise ValueError("store changed")
            nxt, seq, took, stale, now = dict(self.items), self.seq, {}, [], int(time.time())
            for k, x in incoming.items():
                old = nxt.get(k)
                if (old["r"] if old else 0) != x["was"]:
                    stale.append(k)
                    continue
                seq += 1
                nxt[k] = {"v": x["v"], "r": seq, "at": now}
                took[k] = seq
            if took:
                cut = now - TOMB_DAYS * 86400
                nxt = {k: x for k, x in nxt.items() if x["v"] is not None or x["at"] > cut}
                if len(nxt) > MAX_ITEMS or sum(len(k) + len(x["v"] or "") for k, x in nxt.items()) > MAX_TOTAL:
                    raise OverflowError("store full")
                self._write(nxt, seq)
                self.items, self.seq = nxt, seq
            return {"id": self.id, "seq": self.seq, "took": took, "stale": stale}

    def _write(self, items: dict, seq: int) -> None:
        os.makedirs(self.folder, exist_ok=True)
        if os.path.exists(self.path):   # 하루 한 번, 그날 처음 고치기 전의 상태를 남긴다
            folder = os.path.join(self.folder, "backups")
            os.makedirs(folder, exist_ok=True)
            dst = os.path.join(folder, f"state-{time.strftime('%Y%m%d')}.json")
            if not os.path.exists(dst):
                shutil.copy2(self.path, dst)
                for name in sorted(n for n in os.listdir(folder) if n.startswith("state-"))[:-BACKUP_KEEP]:
                    os.remove(os.path.join(folder, name))
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"id": self.id, "seq": seq, "items": items}, f, ensure_ascii=False, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self.path)


def valid_push(k, x) -> bool:
    if not isinstance(k, str) or not KEY_RE.fullmatch(k) or not isinstance(x, dict) or set(x) != {"v", "was"}:
        return False
    v, was = x["v"], x["was"]
    return (v is None or (isinstance(v, str) and len(v) <= MAX_VALUE)) and type(was) is int and was >= 0


def make_handler(store: Store, login: str, origin: str):
    login = (login or "").strip().lower()

    class H(BaseHTTPRequestHandler):
        server_version, sys_version, timeout = "brew-store", "", 20

        def log_message(self, fmt, *args):   # 경로와 결과만 남긴다
            sys.stderr.write("%s\n" % (fmt % args))

        def cors(self):
            if self.headers.get("Origin") == origin:
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

        def reply(self, code: int, body: dict):
            raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
            self.send_response(code)
            self.cors()
            for k, v in (("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"), ("Content-Length", str(len(raw)))):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(raw)

        def refused(self) -> bool:
            h = self.headers
            if h.get("Origin") != origin:
                self.reply(403, {"error": "origin"})
            elif not login or h.get("Tailscale-Funnel-Request") or (h.get("Tailscale-User-Login") or "").strip().lower() != login:
                self.reply(403, {"error": "login"})
            else:
                return False
            self.close_connection = True
            return True

        def do_OPTIONS(self):
            self.send_response(204)
            self.cors()
            if self.headers.get("Origin") == origin:
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Max-Age", "600")
                if self.headers.get("Access-Control-Request-Private-Network"):
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            url = urlsplit(self.path)
            if url.path == "/api/health":
                return self.reply(200, {"ok": True, "ready": bool(login)})
            if url.path != "/api/state":
                return self.reply(404, {"error": "not found"})
            if self.refused():
                return
            since = (parse_qs(url.query).get("since") or ["0"])[0]
            self.reply(200, store.since(int(since) if since.isascii() and since.isdigit() and len(since) < 16 else 0))

        def do_POST(self):
            if self.path != "/api/push":
                return self.reply(404, {"error": "not found"})
            if self.refused():
                return
            size = self.headers.get("Content-Length") or ""
            if "application/json" not in (self.headers.get("Content-Type") or "") or not size.isdigit() or not 0 < int(size) <= MAX_BODY:
                self.close_connection = True
                return self.reply(413, {"error": "size"})
            try:
                data = json.loads(self.rfile.read(int(size)).decode("utf-8"))
                items = data["items"]
                if not isinstance(items, dict) or not all(valid_push(k, x) for k, x in items.items()):
                    raise ValueError("items")
                self.reply(200, store.push(data["id"], items))
            except OverflowError:
                self.reply(507, {"error": "full"})
            except (ValueError, KeyError, TypeError, RecursionError) as e:
                self.reply(409 if str(e) == "store changed" else 400, {"error": "changed" if str(e) == "store changed" else "bad request"})

    return H


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="/var/lib/brew-store")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8767)
    a = ap.parse_args(argv)
    login = os.environ.get("BREW_ALLOWED_LOGIN", "")
    if not login:
        print("brew-store: BREW_ALLOWED_LOGIN 이 없어서 모든 요청을 거부합니다.", file=sys.stderr)
    origin = os.environ.get("BREW_ORIGIN", "https://daily-jh.github.io").rstrip("/")
    ThreadingHTTPServer((a.host, a.port), make_handler(Store(a.data), login, origin)).serve_forever()


if __name__ == "__main__":
    main()
