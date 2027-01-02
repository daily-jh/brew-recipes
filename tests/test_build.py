"""독립 실행 가능한 원장·빌드·CSP·글꼴 무결성 검사 (GitHub Actions CI용)."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
import ledger  # noqa: E402


class BuildIntegrityTest(unittest.TestCase):
    def test_ledger_recipe_totals(self):
        self.assertGreaterEqual(len(ledger.RECIPES), 6)
        slugs = set()
        for r in ledger.RECIPES:
            self.assertNotIn(r["slug"], slugs)
            slugs.add(r["slug"])
            c = r["config"]
            poured = sum(p["volume"] for p in c["pourList"])
            self.assertEqual(poured, r["water"])
            self.assertAlmostEqual(c["dose"] * c["grandWater"], r["water"], places=6)

    def test_build_outputs_and_csp(self):
        proc = subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, msg=proc.stderr or proc.stdout)

        dist = ROOT / "dist"
        for rel in (
            "index.html",
            "style.css",
            "app.js",
            "ble.js",
            "ai.js",
            "grind.js",
            "flavor.js",
            "taste.js",
            "logic.js",
            "account.js",
            "beans.js",
            "bean-list.js",
            "bean-list-data.js",
            "schedule-link.js",
            "brew-clock.html",
            "recipes.json",
            "journal.js",
            "live.js",
            "screens.js",
            "machine.js",
            "img/oled-kiosk.jpg",
            "fonts/brew-sans.woff2",
            "xBloom_Studio_6종.zip",
        ):
            self.assertTrue((dist / rel).exists(), f"missing dist/{rel}")

        html = (dist / "index.html").read_text(encoding="utf-8")
        self.assertIn("default-src 'none'", html)
        self.assertIn("connect-src https://client-api.xbloom.com", html)
        self.assertNotIn("unsafe-eval", html)

        recipes = json.loads((dist / "recipes.json").read_text(encoding="utf-8"))
        self.assertEqual(len(recipes), len(ledger.RECIPES))


if __name__ == "__main__":
    unittest.main()
