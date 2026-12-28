"""python3 -m unittest discover -s server/brew-store"""
import http.client, json, os, tempfile, threading, time, unittest
from http.server import ThreadingHTTPServer

import store as S

ORIGIN, ME = "https://daily-jh.github.io", "me@example.com"


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = S.Store(self.tmp.name)
        handler = S.make_handler(self.store, ME, ORIGIN)
        handler.log_message = lambda *a: None
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close(); self.tmp.cleanup()

    def call(self, method="GET", path="/api/state", body=None, **headers):
        h = {"Origin": ORIGIN, "Tailscale-User-Login": ME, **{k.replace("_", "-"): v for k, v in headers.items()}}
        if body is not None:
            h.setdefault("Content-Type", "application/json")
            body = body if isinstance(body, str) else json.dumps(body)
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=5)
        c.request(method, path, body, {k: v for k, v in h.items() if v is not None})
        r = c.getresponse(); raw = r.read(); c.close()
        return r.status, json.loads(raw) if raw else {}, r.headers

    def push(self, items, store_id=None):
        return self.call("POST", "/api/push", {"id": store_id or self.store.id, "items": items})

    def test_who(self):
        self.assertEqual(self.call()[0], 200)
        for bad in ({"Tailscale_User_Login": None}, {"Tailscale_User_Login": "x@example.com"}, {"Tailscale_Funnel_Request": "?1"}, {"Origin": None}, {"Origin": "https://evil.example"}):
            self.assertEqual(self.call(**bad)[0], 403, bad)
            self.assertEqual(self.call("POST", "/api/push", {"id": self.store.id, "items": {}}, **bad)[0], 403, bad)
        self.assertIsNone(self.call(Origin="https://evil.example")[2]["Access-Control-Allow-Origin"])

    def test_no_login_refuses_all(self):
        self.srv.RequestHandlerClass = S.make_handler(self.store, "", ORIGIN)
        self.assertEqual(self.call(Tailscale_User_Login="")[0], 403)

    def test_revision(self):
        self.assertEqual(self.push({"bean/a": {"v": "1", "was": 0}})[1]["took"], {"bean/a": 1})
        out = self.push({"bean/a": {"v": "2", "was": 0}, "bean/b": {"v": "3", "was": 0}})[1]
        self.assertEqual((out["took"], out["stale"]), ({"bean/b": 2}, ["bean/a"]))
        self.assertEqual(self.call(path="/api/state?since=1")[1]["items"], {"bean/b": {"v": "3", "r": 2}})
        again = S.Store(self.tmp.name)
        self.assertEqual((again.id, again.seq, again.items), (self.store.id, 2, self.store.items))

    def test_bad_input(self):
        good = {"v": "1", "was": 0}
        for items in ({"brew-xbloom-session": good}, {"bean/../x": good}, {"bean/a": {"v": 1, "was": 0}}, {"bean/a": {"v": "1", "was": True}}, {"bean/a": {"v": "x" * (S.MAX_VALUE + 1), "was": 0}}, []):
            self.assertEqual(self.push(items)[0], 400)
        for body in ("{", "[]", "1", "[" * 100000):
            self.assertEqual(self.call("POST", "/api/push", body)[0], 400)
        self.assertEqual(self.push({}, "other")[0], 409)
        self.assertEqual(self.call("POST", "/api/push", "x", Content_Type="text/plain")[0], 413)
        self.assertEqual(self.store.items, {})

    def test_full_keeps_old(self):
        self.push({"bean/a": {"v": "1", "was": 0}})
        old, S.MAX_TOTAL = S.MAX_TOTAL, 10
        try:
            self.assertEqual(self.push({"bean/b": {"v": "x" * 20, "was": 0}})[0], 507)
        finally:
            S.MAX_TOTAL = old
        self.assertEqual(list(S.Store(self.tmp.name).items), ["bean/a"])

    def test_tombs_and_backups(self):
        self.push({"bean/a": {"v": "1", "was": 0}}); self.push({"bean/a": {"v": None, "was": 1}})
        self.store.items["bean/a"]["at"] = int(time.time()) - (S.TOMB_DAYS + 1) * 86400
        folder = os.path.join(self.tmp.name, "backups")
        for i in range(20):
            open(os.path.join(folder, f"state-200001{i + 1:02d}.json"), "w").close()
        for n in os.listdir(folder):
            if not n.startswith("state-2000"):
                os.remove(os.path.join(folder, n))
        self.push({"bean/b": {"v": "1", "was": 0}})
        self.assertEqual(list(self.store.items), ["bean/b"])
        self.assertEqual(len(os.listdir(folder)), S.BACKUP_KEEP)

    def test_preflight(self):
        s, _, h = self.call("OPTIONS", "/api/push", Access_Control_Request_Private_Network="true")
        self.assertEqual((s, h["Access-Control-Allow-Origin"], h["Access-Control-Allow-Private-Network"]), (204, ORIGIN, "true"))


if __name__ == "__main__":
    unittest.main()
