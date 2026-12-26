"""실제 비공식 CLI 코드를 쓰고 네트워크만 가짜 xBloom 서버로 바꾼 검사.
사용법: XBLOOM_CLI=<CLI 폴더> python3 -m unittest discover tests"""
import copy, contextlib, io, json, os, sys, tempfile, unittest, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "src"), os.environ["XBLOOM_CLI"]]
import build, recipe_maker, xbloom_client  # noqa: E402

NB = json.loads(next((ROOT / "notebook").glob("*.ipynb")).read_text(encoding="utf-8"))
SOURCE = "".join(NB["cells"][1]["source"])
tool = {"__name__": "notebook"}
exec(SOURCE.split("\ntry:\n    main(")[0], tool)  # 노트북에 실제로 들어간 코드를 검사한다
RECIPES = tool["RECIPES"]
BY = {r["slug"]: r for r in RECIPES}


class Server:
    def __init__(self):
        self.rows, self.creates, self.hidden, self.drop, self.reject, self.links = [], 0, 0, False, set(), True

    def add(self, config, **changes):
        row = copy.deepcopy({**config, **changes})
        row["tableId"] = len(self.rows) + 1
        row["shareRecipeLink"] = f"https://share-h5.xbloom.com/?id=r{row['tableId']}%3D" if self.links else ""
        self.rows.append(row)

    def post(self, endpoint, body, is_encrypted=True):
        form = json.loads(body) if isinstance(body, str) else body
        if endpoint == "tMemberLogin.thtml":
            return {"result": "success", "token": "SECRET-TOKEN", "member": {"tableId": 777, "email": form["email"]}}
        if endpoint == "tuRecipeAdd.tuhtml":
            if form["theName"] in self.reject:
                return {"result": "error", "info": "물량 검증 실패"}
            self.creates += 1
            self.add({**form, "pourList": json.loads(form["pourDataJSONStr"])})
            if self.drop:
                raise TimeoutError
            return {"result": "success", "tableId": len(self.rows)}
        if endpoint == "tuMyTeaRecipeCreated.tuhtml":
            if self.hidden and self.creates:
                self.hidden -= 1
                return {"result": "success", "list": []}
            return {"result": "success", "list": copy.deepcopy(self.rows)}
        if endpoint == "RecipeDetail.html":
            row = next(r for r in self.rows if f"r{r['tableId']}=" == form["tableIdOfRSA"])
            return {"result": "success", "recipeVo": copy.deepcopy(row)}
        raise AssertionError(endpoint)


class RegisterTest(unittest.TestCase):
    def setUp(self):
        self.server, self.tmp = Server(), tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        xbloom_client._post = self.server.post
        xbloom_client.encrypt_form = lambda form: json.dumps(form)
        xbloom_client.AUTH_FILE = self.folder / "session"
        xbloom_client.login("me@example.test", "pw")
        self.addCleanup(self.tmp.cleanup)

    def run_tool(self, recipes=RECIPES):
        self.waits = []
        with contextlib.redirect_stdout(io.StringIO()):
            self.report = tool["register"](recipe_maker, self.folder, recipes, self.waits.append)
        return {r["slug"]: r for r in self.report["results"]}

    def test_first_run_then_rerun(self):
        first = self.run_tool()
        self.assertEqual({r["status"] for r in first.values()}, {"created"})
        self.assertTrue(all(r["url"] for r in first.values()))
        again = self.run_tool()
        self.assertEqual({r["status"] for r in again.values()}, {"matched"})
        self.assertEqual(self.server.creates, 6)
        text = json.dumps(self.report)
        for secret in ("SECRET-TOKEN", "example.test", "777"):
            self.assertNotIn(secret, text)
        (ROOT / "tests/sample-result.json").write_text(json.dumps(self.report, ensure_ascii=False), encoding="utf-8")

    def test_original_260_is_kept_beside_259(self):
        original = next(r for r in build.web_recipes() if r["slug"] == "5876")["original"]["config"]
        self.server.add(original)
        self.assertEqual(self.run_tool([BY["5876"]])["5876"]["status"], "created")
        self.assertEqual([r["theName"] for r in self.server.rows], ["김승백 · 5876", "김승백 · 5876 (259ml)"])

    def test_changed_value_is_reported_not_overwritten(self):
        self.server.add(BY["via-hot"]["config"], rpm=120)
        r = self.run_tool([BY["via-hot"]])["via-hot"]
        self.assertEqual((r["status"], r["url"], self.server.creates), ("mismatch", "", 0))
        self.assertIn("RPM 80 → 저장값 120", r["detail"])

    def test_total_and_pours_shown_together(self):
        saved = copy.deepcopy(BY["5876"]["config"])
        saved["pourList"][3]["volume"] = 60
        self.assertEqual(tool["differences"](BY["5876"]["config"], saved), ["4차 물량 59 → 저장값 60"])
        rounded = next(r for r in build.web_recipes() if r["slug"] == "5876")["original"]["config"]
        self.assertEqual(tool["differences"](rounded, {**rounded, "grandWater": 18.57}),
                         ["레시피 총량 259.98ml / 푸어 합계 260ml"])

    def test_duplicate_names(self):
        for _ in range(2):
            self.server.add(BY["4446"]["config"])
        r = self.run_tool([BY["4446"]])["4446"]
        self.assertEqual((r["status"], r["url"], self.server.creates), ("duplicate", "", 0))

    def test_one_rejection_does_not_stop_the_rest(self):
        self.server.reject = {BY["via-ice"]["config"]["theName"]}
        results = self.run_tool()
        self.assertEqual(results.pop("via-ice")["status"], "failed")
        self.assertEqual({r["status"] for r in results.values()}, {"created"})

    def test_lost_response_and_slow_list(self):
        self.server.drop, self.server.hidden = True, 2
        self.assertEqual(self.run_tool([BY["4446"]])["4446"]["status"], "created")
        self.assertEqual((self.server.creates, self.waits), (1, [0, 2, 4]))

    def test_never_listed_is_pending(self):
        self.server.hidden = 99
        self.assertEqual(self.run_tool([BY["4446"]])["4446"]["status"], "pending")

    def test_no_link_and_full_page(self):
        self.server.links = False
        r = self.run_tool([BY["4446"]])["4446"]
        self.assertEqual((r["status"], r["url"]), ("created", ""))
        self.server.rows = [{"theName": str(i)} for i in range(100)]
        self.assertEqual(self.run_tool([BY["via-hot"]])["via-hot"]["status"], "unreadable")
        self.assertEqual(self.server.creates, 1)

    def test_pasted_recipe(self):
        parse = tool["pasted_recipe"]
        config = {**copy.deepcopy(BY["4446"]["config"]), "theName": "AI 테스트 HOT v1"}
        recipe = parse(json.dumps(config, indent=2).replace("\n", " "))
        self.assertEqual(recipe["config"], config)
        self.assertEqual(self.run_tool([recipe])["pasted"]["status"], "created")
        short = copy.deepcopy(config)
        short["pourList"][3]["volume"] = 59
        with self.assertRaisesRegex(ValueError, "총량 180ml / 푸어 합계 179ml"):
            parse(json.dumps(short))
        for bad in ("{", "[]", "{}", json.dumps(BY["4446"]["config"]), json.dumps({**config, "dose": "12"}),
                    json.dumps({**config, "cupType": 1}), json.dumps({**config, "dose": float("nan")}),
                    json.dumps({**config, "pourList": [1]}), json.dumps({**config, "isEnableBypassWater": 1})):
            with self.assertRaises(ValueError, msg=bad):
                parse(bad)

    def test_link_hosts(self):
        good = tool["official"]
        self.assertTrue(good("https://share-h5.xbloom.com/?id=a"))
        for bad in ("http://share-h5.xbloom.com/?id=a", "https://share-h5.xbloom.com/", "https://share-h5.xbloom.com.evil.test/?id=a",
                    "https://a@share-h5.xbloom.com/?id=a", None):
            self.assertFalse(good(bad), bad)


class LedgerTest(unittest.TestCase):
    # 인수인계서 5절을 따로 옮겨 적은 값. 원장과 서로 대조한다.
    TABLE = """via-hot|16|240|58|80|40·100·100|93·93·93|3.5·3.5·3.5|3·3·2|35·30·0|1전
via-ice|16|160|58|80|40·40·40·40|93·93·93·93|3.5·3.5·3.5·3.5|3·3·3·2|35·30·25·0|1전
5876|14|259|65|120|50·80·70·59|94·94·94·94|3.0·3.5·3.5·3.0|3·3·3·3|18·12·15·0|2후
round-one|15|225|65|120|60·60·60·45|92·91·90·89|3.5·3.5·3.5·3.0|3·3·3·1|18·18·18·0|
4446|12|180|66|120|40·40·40·60|92·92·92·92|3.0·3.0·3.0·3.0|3·3·3·1|22·22·22·0|
round-two|12|180|66|120|40·40·40·60|92·92·92·92|3.5·3.5·3.5·3.5|3·3·3·1|23·23·23·0|"""

    def test_every_output_matches_the_handoff(self):
        pc = {"__name__": "pc"}
        with zipfile.ZipFile(ROOT / "dist/xBloom_Studio_6종.zip") as z:
            exec(z.read("register.py").decode(), pc)
            zipped = {s: json.loads(z.read(f"configs/{s}.json")) for s in BY}
        web = {r["slug"]: r["config"] for r in json.loads((ROOT / "dist/recipes.json").read_text(encoding="utf-8"))}
        self.assertEqual(pc["RECIPES"], RECIPES)
        steps = 0
        for line in self.TABLE.splitlines():
            slug, dose, water, grind, rpm, *cols, shake = line.split("|")
            single = json.loads((ROOT / f"dist/configs/{slug}.json").read_text(encoding="utf-8"))
            for c in (BY[slug]["config"], web[slug], zipped[slug], single):
                self.assertEqual([c["dose"], c["grinderSize"], c["rpm"], c["cupType"]], [int(dose), int(grind), int(rpm), 2])
                self.assertEqual(c["dose"] * c["grandWater"], int(water))
                self.assertEqual(sum(p["volume"] for p in c["pourList"]), int(water))
                for key, col in zip(("volume", "temperature", "flowRate", "pattern", "pausing"), cols):
                    self.assertEqual([p[key] for p in c["pourList"]], [float(x) for x in col.split("·")], (slug, key))
                on = [f"{i}{w}" for i, p in enumerate(c["pourList"], 1)
                      for w, k in (("전", "Before"), ("후", "After")) if p["isEnableVibration" + k] == 1]
                self.assertEqual("".join(on), shake)
            steps += len(single["pourList"])
        self.assertEqual((len(BY), steps), (6, 23))


if __name__ == "__main__":
    unittest.main()
